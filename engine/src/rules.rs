//! What the engine checks. Each rule reads the facts the portal collected and answers: in place,
//! exposed, not collected, or not applicable. A rule never guesses: a fact that was not read
//! makes it "not collected".

use crate::json::Value;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Lang {
    Pt,
    En,
    Es,
}

impl Lang {
    pub fn parse(code: &str) -> Lang {
        match code.get(..2).unwrap_or("").to_ascii_lowercase().as_str() {
            "en" => Lang::En,
            "es" => Lang::Es,
            _ => Lang::Pt,
        }
    }
}

/// One text in Portuguese, English and Spanish.
pub struct L(pub &'static str, pub &'static str, pub &'static str);

impl L {
    pub fn get(&self, lang: Lang) -> &'static str {
        match lang {
            Lang::Pt => self.0,
            Lang::En => self.1,
            Lang::Es => self.2,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub enum Severity {
    Low,
    Medium,
    High,
    Critical,
}

impl Severity {
    pub fn id(self) -> &'static str {
        match self {
            Severity::Low => "low",
            Severity::Medium => "medium",
            Severity::High => "high",
            Severity::Critical => "critical",
        }
    }

    /// How much the rule counts in the score.
    pub fn weight(self) -> f64 {
        match self {
            Severity::Low => 1.0,
            Severity::Medium => 3.0,
            Severity::High => 6.0,
            Severity::Critical => 10.0,
        }
    }
}

pub enum Outcome {
    Pass,
    /// Exposed, with the numbers that fill the evidence text.
    Fail(Vec<String>),
    /// Exposed, with a severity that depends on how far the tenant is from the target.
    FailAs(Severity, Vec<String>),
    /// The fact was not collected. The text names the source that would provide it.
    Unknown(&'static str),
    /// The rule does not apply to this tenant.
    Skip,
}

pub struct Rule {
    pub id: &'static str,
    pub domain: &'static str,
    pub severity: Severity,
    pub mitre: &'static [&'static str],
    pub kql: &'static str,
    pub title: L,
    pub fail: L,
    pub attack: L,
    pub detect: L,
    pub fix: L,
    pub check: fn(&Value) -> Outcome,
}

use Outcome::{Fail, FailAs, Pass, Skip, Unknown};
use Severity::{Critical, High, Low, Medium};

const GLOBAL_ADMIN: &str = "62e90394-69f5-4237-9190-012177145e10";

/// Accounts a policy may leave out and still be for everybody: the emergency access accounts.
const EMERGENCY_ACCOUNTS: f64 = 2.0;

fn n(value: f64) -> String {
    format!("{}", value.round() as i64)
}

/// A count where zero is the good answer. `partial`: the list behind it was cut short, or has
/// items nobody could read, so a zero proves nothing.
fn none_found(count: Option<f64>, partial: bool, source: &'static str) -> Outcome {
    match count {
        None => Unknown(source),
        Some(found) if found > 0.0 => Fail(vec![n(found)]),
        Some(_) if partial => Unknown(source),
        Some(_) => Pass,
    }
}

/* ------------------------------------------------------------------ Conditional Access */

struct Policy<'a> {
    fact: &'a Value,
    /// Legacy clients are blocked for everybody, with no exception: browsers and modern clients
    /// are then every client there is.
    legacy_blocked: bool,
}

impl Policy<'_> {
    fn on(&self) -> bool {
        self.fact.get("state").as_str() == Some("enabled")
    }
    fn report_only(&self) -> bool {
        self.fact.get("state").as_str() == Some("report")
    }
    fn flag(&self, key: &str) -> bool {
        self.fact.get(key).as_bool() == Some(true)
    }
    fn control(&self, name: &str) -> bool {
        self.fact.get("controls").has(name)
    }
    fn strength(&self) -> &str {
        self.fact.get("strength").as_str().unwrap_or("")
    }
    /// Every control is required. Anything else is "one of them", which is what Microsoft Graph
    /// means by OR and the strict way to read a fact that does not say.
    fn all_of(&self) -> bool {
        self.fact.get("operator").as_str().is_some_and(|operator| operator.eq_ignore_ascii_case("AND"))
    }
    /// Terms of use and custom controls: in an OR, each is one more way to satisfy the policy.
    fn extras(&self) -> bool {
        self.fact.get("extras").as_f64().unwrap_or(0.0) > 0.0
    }
    /// A strength that asks for a second factor. The tenant can make one that a single factor
    /// satisfies ("none"), and one nobody could read ("unknown") proves nothing.
    fn second_factor(&self) -> bool {
        matches!(self.strength(), "mfa" | "passwordless" | "phishing-resistant")
    }
    /// A strength that a password alone satisfies, or that nobody could read.
    fn weak_strength(&self) -> bool {
        !self.strength().is_empty() && !self.second_factor()
    }
    /// MFA or a strength that includes a second factor, with nothing weaker accepted in its place.
    fn strong(&self) -> bool {
        (self.control("mfa") || self.second_factor()) && (self.all_of() || (!self.extras() && !self.weak_strength()))
    }
    /// The phishing-resistant strength, with no plain MFA or other proof accepted in its place.
    fn phishing_resistant(&self) -> bool {
        self.strength() == "phishing-resistant" && (self.all_of() || (!self.control("mfa") && !self.extras()))
    }
    fn device_control(&self) -> bool {
        self.control("compliantDevice") || self.control("domainJoinedDevice")
    }
    /// The device is really required: every control is, or every way to satisfy the policy is a
    /// device. "Compliant device OR MFA" is satisfied by an MFA that a page in the middle relays.
    fn requires_device(&self) -> bool {
        let only_devices = self.fact.get("controls").items().iter().all(|c| matches!(c.as_str(), Some(name) if name.eq_ignore_ascii_case("compliantDevice") || name.eq_ignore_ascii_case("domainJoinedDevice")));
        self.device_control() && (self.all_of() || (only_devices && self.strength().is_empty() && !self.extras()))
    }
    fn blocks(&self) -> bool {
        self.control("block")
    }
    fn sign_in_risk(&self) -> bool {
        !self.fact.get("signInRisk").items().is_empty()
    }
    fn user_risk(&self) -> bool {
        !self.fact.get("userRisk").items().is_empty()
    }
    fn flows(&self) -> &Value {
        self.fact.get("flows")
    }
    /// No client application is left out. The four kinds listed one by one are all of them, and so
    /// are the two modern kinds when the legacy ones cannot sign in at all.
    fn all_clients(&self) -> bool {
        let clients = self.fact.get("clients");
        if clients.items().is_empty() || clients.has("all") {
            return true;
        }
        let modern = clients.has("browser") && clients.has("mobileAppsAndDesktopClients");
        let legacy = clients.has("exchangeActiveSync") && clients.has("other");
        modern && (legacy || self.legacy_blocked)
    }
    fn excluded(&self, key: &str) -> f64 {
        self.fact.get("excluded").get(key).as_f64().unwrap_or(0.0)
    }
    /// All applications, with none taken out.
    fn all_apps(&self) -> bool {
        self.flag("allApps") && self.excluded("apps") <= 0.0
    }
    /// Applies in every situation: no application, platform, place, device, risk, client or flow narrows it.
    fn everywhere(&self) -> bool {
        self.all_apps() && !self.flag("narrowed") && !self.sign_in_risk() && !self.user_risk() && self.all_clients() && self.flows().items().is_empty()
    }
    fn covers_admins(&self) -> bool {
        self.flag("allUsers") || self.fact.get("roles").has(GLOBAL_ADMIN)
    }
    /// The kinds of guest and external user the policy is aimed at, in every tenant they come from.
    fn guests(&self) -> impl Iterator<Item = &str> {
        self.fact.get("guests").items().iter().filter_map(|kind| kind.as_str())
    }
    /// A kind of guest the policy leaves out and that no policy in `covered` asks for the same.
    fn drops_guests(&self, covered: &[&str]) -> bool {
        self.fact.get("excluded").get("guests").items().iter().any(|kind| !matches!(kind.as_str(), Some(name) if covered.iter().any(|c| c.eq_ignore_ascii_case(name))))
    }
    /// Whether the exclusions leave the policy whole: no role taken out (the portal already left
    /// out the role of the directory synchronization accounts, which Microsoft tells to exclude)
    /// and no more accounts than the emergency ones, counting who is inside the excluded groups.
    /// None: a group is excluded and nobody could count its members.
    fn spares_few(&self) -> Option<bool> {
        let users = self.excluded("users");
        if self.excluded("roles") > 0.0 || users > EMERGENCY_ACCOUNTS {
            return Some(false);
        }
        if self.excluded("groups") <= 0.0 {
            return Some(true);
        }
        self.fact.get("excluded").get("members").as_f64().map(|members| users + members <= EMERGENCY_ACCOUNTS)
    }
    /// The same, for a policy that has to reach the guests too. `covered`: the kinds of guest that
    /// another policy asks for the same, which is how Microsoft tells to exclude them.
    fn whole(&self, covered: &[&str]) -> Option<bool> {
        if self.drops_guests(covered) {
            Some(false)
        } else {
            self.spares_few()
        }
    }
}

/// What a list of policies says about a control: one of them is enough, none is, or the only
/// candidates depend on a number nobody could read.
fn verdict<'a, 'f: 'a>(candidates: impl Iterator<Item = &'a Policy<'f>>, whole: impl Fn(&Policy) -> Option<bool>) -> Option<bool> {
    let mut unsure = false;
    for policy in candidates {
        match whole(policy) {
            Some(true) => return Some(true),
            Some(false) => {}
            None => unsure = true,
        }
    }
    if unsure {
        None
    } else {
        Some(false)
    }
}

fn policies(facts: &Value) -> Option<Vec<Policy<'_>>> {
    let list = facts.get("ca");
    if list.is_null() {
        None
    } else {
        let legacy_blocked = facts.get("legacyBlock").as_str() == Some("yes");
        Some(list.items().iter().map(|fact| Policy { fact, legacy_blocked }).collect())
    }
}

fn security_defaults(facts: &Value) -> bool {
    facts.get("securityDefaults").as_bool() == Some(true)
}

/// The kinds of guest that an active policy asks for MFA, everywhere.
fn guests_do_mfa<'a>(list: &'a [Policy]) -> Vec<&'a str> {
    list.iter().filter(|p| p.on() && p.everywhere() && p.strong() && p.spares_few() == Some(true)).flat_map(|p| p.guests()).collect()
}

fn mfa_all(facts: &Value) -> Outcome {
    if security_defaults(facts) {
        return Pass;
    }
    let Some(list) = policies(facts) else { return Unknown("ca") };
    let fits = |p: &Policy| p.flag("allUsers") && p.everywhere() && p.strong();
    let guests = guests_do_mfa(&list);
    match verdict(list.iter().filter(|p| p.on() && fits(p)), |p| p.whole(&guests)) {
        Some(true) => Pass,
        None => Unknown("directory"),
        Some(false) => Fail(vec![
            n(list.iter().filter(|p| p.report_only() && fits(p)).count() as f64),
            n(list.iter().filter(|p| p.on() && fits(p)).count() as f64),
        ]),
    }
}

fn mfa_admins(facts: &Value) -> Outcome {
    if security_defaults(facts) {
        return Pass;
    }
    let Some(list) = policies(facts) else { return Unknown("ca") };
    let guests = guests_do_mfa(&list);
    match verdict(list.iter().filter(|p| p.on() && p.covers_admins() && p.everywhere() && p.strong()), |p| p.whole(&guests)) {
        Some(true) => Pass,
        None => Unknown("directory"),
        Some(false) => Fail(vec![]),
    }
}

fn phishing_resistant(facts: &Value) -> Outcome {
    let Some(list) = policies(facts) else { return Unknown("ca") };
    match verdict(list.iter().filter(|p| p.on() && p.covers_admins() && p.all_apps() && !p.flag("narrowed") && p.phishing_resistant()), |p| p.whole(&[])) {
        Some(true) => Pass,
        None => Unknown("directory"),
        Some(false) => Fail(vec![]),
    }
}

/// The portal answers this once, for this control and for the Conditional Access report
/// (Conditional_Access::legacy_block): "yes", "exceptions", "partial" or "no".
fn legacy_auth(facts: &Value) -> Outcome {
    if security_defaults(facts) {
        return Pass;
    }
    match facts.get("legacyBlock").as_str() {
        None => Unknown("ca"),
        Some("yes") | Some("exceptions") => Pass,
        Some(_) => {
            let partial = |p: &Policy| p.on() && p.blocks() && (p.fact.get("clients").has("exchangeActiveSync") || p.fact.get("clients").has("other"));
            Fail(vec![n(policies(facts).map_or(0, |list| list.iter().filter(|p| partial(p)).count()) as f64)])
        }
    }
}

/// The accounts that need the flow are excluded by design, so exclusions do not count here.
fn device_code(facts: &Value) -> Outcome {
    let Some(list) = policies(facts) else { return Unknown("ca") };
    let scope = |p: &Policy| p.flag("allUsers") && p.all_apps() && !p.flag("narrowed") && p.all_clients() && !p.sign_in_risk() && !p.user_risk();
    if list.iter().any(|p| p.on() && scope(p) && p.blocks() && p.flows().has("deviceCodeFlow")) {
        Pass
    } else {
        Fail(vec![])
    }
}

/// A risk policy for a pilot group reacts to nobody else: it has to be for all users and all
/// applications, with nothing narrowing it. Guests may be left out: their risk is their own tenant's.
fn risk_scope(p: &Policy) -> bool {
    p.on() && p.flag("allUsers") && p.all_apps() && !p.flag("narrowed") && p.all_clients() && p.flows().items().is_empty()
}

fn risk_sign_in(facts: &Value) -> Outcome {
    let Some(list) = policies(facts) else { return Unknown("ca") };
    // With both risk conditions the policy applies only when both are met, so it answers to neither alone.
    match verdict(list.iter().filter(|p| risk_scope(p) && p.sign_in_risk() && !p.user_risk() && (p.strong() || p.blocks())), |p| p.spares_few()) {
        Some(true) => Pass,
        None => Unknown("directory"),
        Some(false) => Fail(vec![]),
    }
}

fn risk_user(facts: &Value) -> Outcome {
    let Some(list) = policies(facts) else { return Unknown("ca") };
    // Microsoft Graph names the risk remediation control only to callers that ask for new enum
    // members; the others get "unknownFutureValue" in its place.
    let remedies = |p: &Policy| p.control("passwordChange") || p.control("riskRemediation") || p.control("unknownFutureValue") || p.blocks();
    match verdict(list.iter().filter(|p| risk_scope(p) && p.user_risk() && !p.sign_in_risk() && remedies(p)), |p| p.spares_few()) {
        Some(true) => Pass,
        None => Unknown("directory"),
        Some(false) => Fail(vec![]),
    }
}

fn report_only(facts: &Value) -> Outcome {
    let Some(list) = policies(facts) else { return Unknown("ca") };
    match list.iter().filter(|p| p.report_only() && (p.strong() || p.blocks())).count() {
        0 => Pass,
        count => Fail(vec![n(count as f64)]),
    }
}

fn compliant_device(facts: &Value) -> Outcome {
    let Some(list) = policies(facts) else { return Unknown("ca") };
    // One policy per platform is how this is deployed, so a platform does not count against it.
    // A policy for some people or some applications leaves everything else open. Guests may be
    // left out: their computers are not this tenant's to manage.
    match verdict(list.iter().filter(|p| p.on() && p.requires_device() && p.flag("allUsers") && p.all_apps()), |p| p.spares_few()) {
        Some(true) => Pass,
        None => Unknown("directory"),
        Some(false) => Fail(vec![
            n(list.iter().filter(|p| p.on() && p.requires_device()).count() as f64),
            n(list.iter().filter(|p| p.on() && p.device_control() && !p.requires_device()).count() as f64),
        ]),
    }
}

/* ------------------------------------------------------------------ identity */

fn mfa_registration(facts: &Value) -> Outcome {
    let (Some(users), Some(capable)) = (facts.at("mfa.users").as_f64(), facts.at("mfa.capable").as_f64()) else { return Unknown("mfa") };
    if users <= 0.0 {
        return Skip;
    }
    let percent = 100.0 * capable / users;
    let evidence = vec![n(users - capable), n(users), n(percent)];
    if percent >= 95.0 {
        Pass
    } else if percent < 80.0 {
        FailAs(High, evidence)
    } else {
        FailAs(Medium, evidence)
    }
}

fn admin_mfa_registration(facts: &Value) -> Outcome {
    let (Some(admins), Some(capable)) = (facts.at("mfa.admins").as_f64(), facts.at("mfa.adminsCapable").as_f64()) else { return Unknown("mfa") };
    if admins <= 0.0 {
        Skip
    } else if capable >= admins {
        Pass
    } else {
        Fail(vec![n(admins - capable), n(admins)])
    }
}

fn method(facts: &Value, name: &str) -> bool {
    facts.get("authMethods").get(name).as_str().is_some_and(|state| state.eq_ignore_ascii_case("enabled"))
}

fn weak_methods(facts: &Value) -> Outcome {
    if facts.get("authMethods").is_null() {
        Unknown("authMethods")
    } else if method(facts, "sms") || method(facts, "voice") {
        Fail(vec![])
    } else {
        Pass
    }
}

fn no_phishing_resistant_method(facts: &Value) -> Outcome {
    if facts.get("authMethods").is_null() {
        Unknown("authMethods")
    } else if method(facts, "fido2") || method(facts, "x509certificate") {
        Pass
    } else {
        Fail(vec![])
    }
}

/// The source to name when a number about the administrators is missing: the roles themselves,
/// or the accounts behind them, which the portal looks up in the directory (who is in a group
/// that holds the role, who comes from the on-premises AD).
fn admins_source(facts: &Value) -> &'static str {
    if facts.get("roles").is_null() {
        "roles"
    } else {
        "directory"
    }
}

/// Accounts that hold the role or can activate it in PIM, each counted once.
fn global_admins(facts: &Value) -> Outcome {
    let Some(count) = facts.at("roles.globalAdmins").as_f64() else { return Unknown(admins_source(facts)) };
    if count > 8.0 {
        FailAs(High, vec![n(count)])
    } else if count > 5.0 {
        FailAs(Medium, vec![n(count)])
    } else if facts.at("roles.globalAdminsEligible").as_f64().is_none() {
        // Who is only eligible was not read: the real number can be higher than this one.
        Unknown("pim")
    } else if count < 2.0 {
        FailAs(Medium, vec![n(count)])
    } else {
        Pass
    }
}

fn count_rule(facts: &Value, path: &str, source: &'static str) -> Outcome {
    none_found(facts.at(path).as_f64(), false, source)
}

fn admins_synced(facts: &Value) -> Outcome {
    count_rule(facts, "roles.globalAdminsSynced", admins_source(facts))
}

fn privileged_service_principals(facts: &Value) -> Outcome {
    count_rule(facts, "roles.servicePrincipalsPrivileged", "roles")
}

/// The two emergency accounts keep the role on. Beyond them, most of the privileged assignments have
/// to be eligible: one that is does not make up for forty that are always on.
fn standing_access(facts: &Value) -> Outcome {
    let Some(active) = facts.at("roles.privilegedActive").as_f64() else { return Unknown("roles") };
    let Some(eligible) = facts.at("roles.privilegedEligible").as_f64() else { return Unknown("pim") };
    if active > 2.0 && active > eligible {
        Fail(vec![n(active), n(eligible)])
    } else {
        Pass
    }
}

fn risky_users(facts: &Value) -> Outcome {
    let risk = facts.get("riskyUsers");
    if risk.is_null() {
        return Unknown("riskyUsers");
    }
    let level = |name: &str| risk.get(name).as_f64().unwrap_or(0.0);
    let (high, compromised) = (level("high"), level("compromised"));
    let total = high + level("medium") + level("low");
    if total <= 0.0 && compromised <= 0.0 {
        return Pass;
    }
    let evidence = vec![n(total), n(high), n(compromised)];
    if high > 0.0 || compromised > 0.0 {
        FailAs(High, evidence)
    } else {
        FailAs(Medium, evidence)
    }
}

fn authorization<'a>(facts: &'a Value, key: &str) -> Option<&'a Value> {
    let policy = facts.get("authorization");
    if policy.is_null() {
        None
    } else {
        Some(policy.get(key))
    }
}

fn text_rule(facts: &Value, key: &str, exposed: &str) -> Outcome {
    match authorization(facts, key) {
        None => Unknown("authorization"),
        Some(value) if value.as_str() == Some(exposed) => Fail(vec![]),
        Some(_) => Pass,
    }
}

fn guest_access(facts: &Value) -> Outcome {
    text_rule(facts, "guestRole", "member")
}

fn guest_invite(facts: &Value) -> Outcome {
    text_rule(facts, "invites", "everyone")
}

fn user_consent(facts: &Value) -> Outcome {
    text_rule(facts, "userConsent", "all")
}

fn consent_workflow(facts: &Value) -> Outcome {
    let Some(consent) = authorization(facts, "userConsent") else { return Unknown("authorization") };
    if consent.as_str() == Some("all") {
        return Skip; // the rule about user consent already covers it
    }
    match facts.get("adminConsentWorkflow").as_bool() {
        None => Unknown("authorization"),
        Some(false) => Fail(vec![]),
        Some(true) => Pass,
    }
}

fn app_registration(facts: &Value) -> Outcome {
    match authorization(facts, "createApps") {
        None => Unknown("authorization"),
        Some(value) if value.as_bool() == Some(true) => Fail(vec![]),
        Some(_) => Pass,
    }
}

fn federation(facts: &Value) -> Outcome {
    count_rule(facts, "domains.federated", "domains")
}

/// Only a tenant that synchronizes with an on-premises AD has these protections to check. When
/// nobody could tell whether it does, the control is not collected: it is not waved through.
fn sync_rule(facts: &Value, key: &str) -> Outcome {
    match facts.at("org.hybrid").as_bool() {
        None => return Unknown("sync"),
        Some(false) => return Skip,
        Some(true) => {}
    }
    match facts.get("sync").get(key).as_bool() {
        None => Unknown("sync"),
        Some(false) => Fail(vec![]),
        Some(true) => Pass,
    }
}

fn hash_sync(facts: &Value) -> Outcome {
    sync_rule(facts, "passwordHashSync")
}

fn hard_match(facts: &Value) -> Outcome {
    sync_rule(facts, "blockHardMatch")
}

/* ------------------------------------------------------------------ applications */

fn names(list: &Value) -> String {
    list.items().iter().filter_map(Value::as_str).take(5).collect::<Vec<_>>().join(", ")
}

/// Applications the portal flagged and could not identify (whose they are, what they are called):
/// with any of those, finding none proves nothing.
fn apps_unidentified(facts: &Value) -> bool {
    facts.at("apps.unidentified").as_f64().unwrap_or(0.0) > 0.0
}

fn app_rule(facts: &Value, count: &str, list: &str) -> Outcome {
    match none_found(facts.get("apps").get(count).as_f64(), apps_unidentified(facts), "apps") {
        Fail(mut evidence) => {
            evidence.push(names(facts.get("apps").get(list)));
            Fail(evidence)
        }
        other => other,
    }
}

fn app_tier0(facts: &Value) -> Outcome {
    app_rule(facts, "tier0", "tier0Names")
}

fn app_data(facts: &Value) -> Outcome {
    app_rule(facts, "dataAccess", "dataNames")
}

fn risky_grants(facts: &Value) -> Outcome {
    none_found(facts.at("apps.riskyGrants").as_f64(), apps_unidentified(facts), "apps")
}

/* ------------------------------------------------------------------ devices */

fn personal_enrollment(facts: &Value) -> Outcome {
    match facts.at("intune.personalWindowsBlocked").as_bool() {
        None => Unknown("intune"),
        Some(false) => Fail(vec![]),
        Some(true) => Pass,
    }
}

fn laps(facts: &Value) -> Outcome {
    let (Some(covered), Some(windows)) = (facts.at("laps.devices").as_f64(), facts.at("laps.windows").as_f64()) else { return Unknown("laps") };
    if windows <= 0.0 {
        return Skip;
    }
    let percent = (100.0 * covered / windows).min(100.0);
    if percent >= 50.0 {
        Pass
    } else {
        Fail(vec![n(covered), n(windows), n(percent)])
    }
}

fn apple_tokens(facts: &Value) -> Outcome {
    let intune = facts.get("intune");
    if intune.is_null() {
        return Unknown("intune");
    }
    let days: Vec<f64> = ["apnsDays", "depMinDays", "vppMinDays"].iter().filter_map(|key| intune.get(key).as_f64()).collect();
    // App tokens that Apple no longer accepts (expired, invalid or moved to another MDM), whatever their date says.
    let refused = intune.get("vppInvalid").as_f64().unwrap_or(0.0);
    // One of the lists of tokens could not be read: what was read can fail the control, not clear it.
    let partial = intune.get("tokensUnread").as_bool() == Some(true);
    let Some(soonest) = days.iter().cloned().reduce(f64::min) else {
        return if refused > 0.0 {
            FailAs(High, vec!["–".to_string(), n(refused)])
        } else if partial {
            Unknown("intune")
        } else {
            Skip
        };
    };
    if refused > 0.0 || soonest <= 7.0 {
        FailAs(High, vec![n(soonest), n(refused)])
    } else if soonest < 30.0 {
        FailAs(Medium, vec![n(soonest), n(refused)])
    } else if partial {
        Unknown("intune")
    } else {
        Pass
    }
}

/* ------------------------------------------------------------------ data */

fn sharepoint<'a>(facts: &'a Value, key: &str) -> Option<&'a Value> {
    let settings = facts.get("sharepoint");
    if settings.is_null() {
        None
    } else {
        Some(settings.get(key))
    }
}

fn sharing_open(facts: &Value) -> bool {
    facts.at("sharepoint.sharing").as_str().is_some_and(|mode| !mode.eq_ignore_ascii_case("disabled"))
}

fn anyone_links(facts: &Value) -> Outcome {
    match sharepoint(facts, "sharing") {
        None => Unknown("sharepoint"),
        Some(mode) if mode.as_str().is_some_and(|m| m.eq_ignore_ascii_case("externalUserAndGuestSharing")) => Fail(vec![]),
        Some(_) => Pass,
    }
}

fn flag_rule(value: Option<&Value>, exposed_when: bool) -> Outcome {
    match value.map(Value::as_bool) {
        None | Some(None) => Unknown("sharepoint"),
        Some(Some(flag)) if flag == exposed_when => Fail(vec![]),
        Some(Some(_)) => Pass,
    }
}

fn sharepoint_legacy_auth(facts: &Value) -> Outcome {
    flag_rule(sharepoint(facts, "legacyAuth"), true)
}

fn unmanaged_sync(facts: &Value) -> Outcome {
    flag_rule(sharepoint(facts, "unmanagedSyncRestricted"), false)
}

fn idle_sign_out(facts: &Value) -> Outcome {
    flag_rule(sharepoint(facts, "idleSignOut"), false)
}

fn resharing(facts: &Value) -> Outcome {
    if sharepoint(facts, "sharing").is_some() && !sharing_open(facts) {
        return Pass;
    }
    flag_rule(sharepoint(facts, "reshare"), true)
}

/* ------------------------------------------------------------------ detection and response */

/// Open incidents of one kind. When the queue is longer than what was read, none found in the
/// part that was read does not mean there is none.
fn incident_rule(facts: &Value, key: &str) -> Outcome {
    let queue = facts.get("defender");
    none_found(queue.get(key).as_f64(), queue.get("capped").as_bool() == Some(true), "defender")
}

fn incidents_high(facts: &Value) -> Outcome {
    incident_rule(facts, "incidentsHigh")
}

fn incidents_unassigned(facts: &Value) -> Outcome {
    incident_rule(facts, "incidentsUnassigned")
}

fn incidents_stale(facts: &Value) -> Outcome {
    incident_rule(facts, "incidentsStale")
}

fn secure_score(facts: &Value) -> Outcome {
    let Some(percent) = facts.at("secureScore.pct").as_f64() else { return Unknown("secureScore") };
    if percent >= 70.0 {
        Pass
    } else if percent < 50.0 {
        FailAs(Medium, vec![n(percent)])
    } else {
        FailAs(Low, vec![n(percent)])
    }
}

fn phishing_simulation(facts: &Value) -> Outcome {
    let simulations = facts.get("simulations");
    match simulations.get("last90").as_f64() {
        None => Unknown("simulations"),
        Some(count) if count > 0.0 => Pass,
        // The list was cut short: a recent simulation may be in the part that was not read.
        Some(_) if simulations.get("capped").as_bool() == Some(true) => Unknown("simulations"),
        Some(_) => Fail(vec![]),
    }
}

fn password_spray(facts: &Value) -> Outcome {
    let sign_ins = facts.get("signIns");
    let Some(sources) = sign_ins.get("sprayIps").as_f64() else { return Unknown("signIns") };
    if sources <= 0.0 {
        // A sample that was cut short does not clear the tenant.
        return if sign_ins.get("capped").as_bool() == Some(true) { Unknown("signIns") } else { Pass };
    }
    let number = |key: &str| n(sign_ins.get(key).as_f64().unwrap_or(0.0));
    Fail(vec![n(sources), number("sprayTopUsers"), number("invalidPassword"), number("days")])
}

/* ------------------------------------------------------------------ the catalog */

pub static RULES: &[Rule] = &[
    Rule {
        id: "mfa-all", domain: "identity", severity: Critical, mitre: &["T1078.004", "T1110.003"], kql: "spray", check: mfa_all,
        title: L("MFA exigida de todos os usuários", "MFA required from all users", "MFA exigida a todos los usuarios"),
        fail: L("Nenhuma política ativa exige MFA de todos os usuários em todos os aplicativos, sem exceção de local, plataforma ou dispositivo. Políticas equivalentes paradas em somente relatório: {0}. Políticas ativas descartadas pelo que excluem (mais de duas contas, uma função, ou os convidados sem outra política que os cubra): {1}.",
            "No active policy requires MFA from all users in all apps, with no exception of place, platform or device. Equivalent policies left in report-only: {0}. Active policies set aside because of what they exclude (more than two accounts, a role, or the guests with no other policy covering them): {1}.",
            "Ninguna política activa exige MFA a todos los usuarios en todas las aplicaciones, sin excepción de lugar, plataforma o dispositivo. Políticas equivalentes detenidas en solo informe: {0}. Políticas activas descartadas por lo que excluyen (más de 2 cuentas, un rol, o los invitados sin otra política que los cubra): {1}."),
        attack: L("Uma senha vazada ou adivinhada basta para entrar. É o alvo padrão de pulverização de senhas e de credenciais compradas.",
            "One leaked or guessed password is enough to sign in. This is the usual target of password spraying and bought credentials.",
            "Una contraseña filtrada o adivinada basta para entrar. Es el objetivo habitual de la difusión de contraseñas y de las credenciales compradas."),
        detect: L("Acompanhe entradas bem-sucedidas feitas só com senha e picos de senha inválida vindos do mesmo endereço.",
            "Watch successful sign-ins that used only a password, and bursts of invalid passwords from one address.",
            "Vigile los inicios de sesión correctos hechos solo con contraseña y los picos de contraseña inválida desde una misma dirección."),
        fix: L("Crie uma política de Acesso Condicional para todos os usuários e todos os aplicativos que exija MFA. Exclua apenas as contas de emergência.",
            "Create a Conditional Access policy for all users and all apps that requires MFA. Exclude only the emergency accounts.",
            "Cree una política de Acceso Condicional para todos los usuarios y todas las aplicaciones que exija MFA. Excluya solo las cuentas de emergencia."),
    },
    Rule {
        id: "mfa-admins", domain: "identity", severity: Critical, mitre: &["T1078.004"], kql: "", check: mfa_admins,
        title: L("MFA exigida dos administradores", "MFA required from administrators", "MFA exigida a los administradores"),
        fail: L("Nenhuma política ativa exige MFA das funções administrativas em todos os aplicativos sem deixar de fora mais que as duas contas de emergência.",
            "No active policy requires MFA from the administrative roles in all apps without leaving out more than the two emergency accounts.",
            "Ninguna política activa exige MFA a los roles administrativos en todas las aplicaciones sin dejar fuera más que las 2 cuentas de emergencia."),
        attack: L("A senha de um administrador dá o controle do tenant inteiro, sem nenhuma outra barreira.",
            "An administrator's password gives control of the whole tenant, with no other barrier.",
            "La contraseña de un administrador da el control de todo el tenant, sin ninguna otra barrera."),
        detect: L("Alerte para qualquer entrada de conta com função administrativa que não tenha passado por MFA.",
            "Alert on any sign-in of an account with an administrative role that did not go through MFA.",
            "Alerte sobre cualquier inicio de sesión de una cuenta con rol administrativo que no haya pasado por MFA."),
        fix: L("Aplique uma política dedicada às funções administrativas, exigindo MFA em todos os aplicativos.",
            "Apply a policy dedicated to the administrative roles that requires MFA in all apps.",
            "Aplique una política dedicada a los roles administrativos que exija MFA en todas las aplicaciones."),
    },
    Rule {
        id: "phishing-resistant-admins", domain: "identity", severity: High, mitre: &["T1557", "T1539"], kql: "risky", check: phishing_resistant,
        title: L("Autenticação resistente a phishing para administradores", "Phishing-resistant authentication for administrators", "Autenticación resistente a phishing para administradores"),
        fail: L("Nenhuma política ativa exige força de autenticação resistente a phishing dos administradores em todos os aplicativos, sem aceitar MFA comum no lugar e sem deixar de fora mais que as duas contas de emergência.",
            "No active policy requires a phishing-resistant authentication strength from administrators in all apps, with no plain MFA accepted instead and without leaving out more than the two emergency accounts.",
            "Ninguna política activa exige una fuerza de autenticación resistente a phishing a los administradores en todas las aplicaciones, sin aceptar la MFA habitual en su lugar y sin dejar fuera más que las 2 cuentas de emergencia."),
        attack: L("Uma página falsa que fica no meio da conversa repassa a senha e o código de MFA e leva o token de sessão do administrador.",
            "A fake page sitting in the middle relays the password and the MFA code and takes the administrator's session token.",
            "Una página falsa situada en medio reenvía la contraseña y el código de MFA y se lleva el token de sesión del administrador."),
        detect: L("Procure a mesma sessão usada em seguida por outro endereço ou outro dispositivo, e entradas com risco médio ou alto.",
            "Look for one session used right after from another address or device, and for sign-ins with medium or high risk.",
            "Busque una misma sesión usada a continuación desde otra dirección u otro dispositivo, e inicios de sesión con riesgo medio o alto."),
        fix: L("Exija a força \"MFA resistente a phishing\" (passkey, FIDO2, Windows Hello ou certificado) das funções administrativas.",
            "Require the \"Phishing-resistant MFA\" strength (passkey, FIDO2, Windows Hello or certificate) from the administrative roles.",
            "Exija la fuerza \"MFA resistente a phishing\" (passkey, FIDO2, Windows Hello o certificado) a los roles administrativos."),
    },
    Rule {
        id: "legacy-auth", domain: "identity", severity: High, mitre: &["T1110.003", "T1078.004"], kql: "legacy", check: legacy_auth,
        title: L("Autenticação legada bloqueada", "Legacy authentication blocked", "Autenticación heredada bloqueada"),
        fail: L("Os protocolos legados (IMAP, POP, SMTP autenticado, ActiveSync) não estão bloqueados para todos os usuários em todos os aplicativos. Políticas ativas que bloqueiam só uma parte: {0}.",
            "The legacy protocols (IMAP, POP, authenticated SMTP, ActiveSync) are not blocked for all users in all apps. Active policies that block only a part: {0}.",
            "Los protocolos heredados (IMAP, POP, SMTP autenticado, ActiveSync) no están bloqueados para todos los usuarios en todas las aplicaciones. Políticas activas que bloquean solo una parte: {0}."),
        attack: L("Protocolos legados não pedem MFA. Quem tem a senha entra por eles mesmo que o MFA esteja exigido no navegador.",
            "Legacy protocols do not ask for MFA. Whoever has the password gets in through them even when MFA is required in the browser.",
            "Los protocolos heredados no piden MFA. Quien tiene la contraseña entra por ellos aunque el MFA esté exigido en el navegador."),
        detect: L("Liste as entradas por aplicativo cliente legado e quem ainda depende delas antes de bloquear.",
            "List the sign-ins by legacy client app, and who still depends on them, before blocking.",
            "Liste los inicios de sesión por aplicación cliente heredada y quién aún depende de ellas antes de bloquear."),
        fix: L("Crie uma política que bloqueie os clientes \"Exchange ActiveSync\" e \"Outros clientes\" para todos os usuários e todos os aplicativos.",
            "Create a policy that blocks the \"Exchange ActiveSync\" and \"Other clients\" client apps for all users and all apps.",
            "Cree una política que bloquee los clientes \"Exchange ActiveSync\" y \"Otros clientes\" para todos los usuarios y todas las aplicaciones."),
    },
    Rule {
        id: "device-code", domain: "identity", severity: Medium, mitre: &["T1566.002", "T1528"], kql: "devicecode", check: device_code,
        title: L("Fluxo de código de dispositivo bloqueado", "Device code flow blocked", "Flujo de código de dispositivo bloqueado"),
        fail: L("Nenhuma política ativa bloqueia o fluxo de código de dispositivo para todos os usuários em todos os aplicativos.",
            "No active policy blocks the device code flow for all users in all apps.",
            "Ninguna política activa bloquea el flujo de código de dispositivo para todos los usuarios en todas las aplicaciones."),
        attack: L("O atacante envia um código verdadeiro da Microsoft. A vítima digita, faz o próprio MFA e entrega os tokens ao atacante.",
            "The attacker sends a real Microsoft code. The victim types it, completes their own MFA and hands the tokens to the attacker.",
            "El atacante envía un código real de Microsoft. La víctima lo escribe, completa su propio MFA y entrega los tokens al atacante."),
        detect: L("Procure entradas com o protocolo de código de dispositivo, por usuário, aplicativo e endereço.",
            "Look for sign-ins that used the device code protocol, by user, app and address.",
            "Busque inicios de sesión con el protocolo de código de dispositivo, por usuario, aplicación y dirección."),
        fix: L("Bloqueie o fluxo de código de dispositivo no Acesso Condicional. Libere só para os grupos que precisam dele.",
            "Block the device code flow in Conditional Access. Allow it only for the groups that need it.",
            "Bloquee el flujo de código de dispositivo en el Acceso Condicional. Permítalo solo a los grupos que lo necesitan."),
    },
    Rule {
        id: "risk-sign-in", domain: "identity", severity: Medium, mitre: &["T1078.004"], kql: "risky", check: risk_sign_in,
        title: L("Resposta automática a entradas de risco", "Automatic response to risky sign-ins", "Respuesta automática a inicios de sesión de riesgo"),
        fail: L("Nenhuma política ativa reage ao risco da entrada para todos os usuários em todos os aplicativos. Uma política para um grupo piloto, ou que só vale quando o risco do usuário também está presente, não conta.",
            "No active policy reacts to sign-in risk for all users in all apps. A policy for a pilot group, or one that applies only when user risk is present too, does not count.",
            "Ninguna política activa reacciona al riesgo del inicio de sesión para todos los usuarios en todas las aplicaciones. Una política para un grupo piloto, o que solo se aplica cuando también hay riesgo del usuario, no cuenta."),
        attack: L("Entradas vindas de rede anônima ou de um lugar impossível seguem adiante como qualquer outra.",
            "Sign-ins from an anonymous network or an impossible place go through like any other.",
            "Los inicios de sesión desde una red anónima o un lugar imposible siguen adelante como cualquier otro."),
        detect: L("Revise as entradas marcadas com risco médio ou alto e o que o Acesso Condicional fez com cada uma.",
            "Review the sign-ins marked with medium or high risk and what Conditional Access did with each.",
            "Revise los inicios de sesión marcados con riesgo medio o alto y lo que el Acceso Condicional hizo con cada uno."),
        fix: L("Com Entra ID P2, exija MFA quando o risco da entrada for médio ou alto. Sem essa licença, exigir MFA e um dispositivo em conformidade em todos os acessos reduz a mesma exposição.",
            "With Entra ID P2, require MFA when the sign-in risk is medium or high. Without that license, requiring MFA and a compliant device on every access reduces the same exposure.",
            "Con Entra ID P2, exija MFA cuando el riesgo del inicio de sesión sea medio o alto. Sin esa licencia, exigir MFA y un dispositivo conforme en todos los accesos reduce la misma exposición."),
    },
    Rule {
        id: "risk-user", domain: "identity", severity: Medium, mitre: &["T1078.004", "T1110"], kql: "", check: risk_user,
        title: L("Resposta automática a usuários de risco", "Automatic response to risky users", "Respuesta automática a usuarios de riesgo"),
        fail: L("Nenhuma política ativa reage ao risco do usuário, como uma senha encontrada em vazamento, para todos os usuários em todos os aplicativos. Uma política para um grupo piloto, ou que só vale quando o risco da entrada também está presente, não conta.",
            "No active policy reacts to user risk, such as a password found in a leak, for all users in all apps. A policy for a pilot group, or one that applies only when sign-in risk is present too, does not count.",
            "Ninguna política activa reacciona al riesgo del usuario, como una contraseña encontrada en una filtración, para todos los usuarios en todas las aplicaciones. Una política para un grupo piloto, o que solo se aplica cuando también hay riesgo del inicio de sesión, no cuenta."),
        attack: L("Uma conta com senha vazada continua válida até alguém notar.",
            "An account with a leaked password stays valid until someone notices.",
            "Una cuenta con la contraseña filtrada sigue siendo válida hasta que alguien lo note."),
        detect: L("Acompanhe a lista de usuários em risco e o tempo que cada um fica sem tratamento.",
            "Follow the list of risky users and how long each stays untreated.",
            "Siga la lista de usuarios en riesgo y el tiempo que cada uno queda sin tratamiento."),
        fix: L("Com Entra ID P2, exija troca de senha segura quando o risco do usuário for alto. Sem essa licença, troque a senha e revogue as sessões de cada conta com suspeita de vazamento.",
            "With Entra ID P2, require a secure password change when the user risk is high. Without that license, change the password and revoke the sessions of each account suspected of a leak.",
            "Con Entra ID P2, exija el cambio seguro de contraseña cuando el riesgo del usuario sea alto. Sin esa licencia, cambie la contraseña y revoque las sesiones de cada cuenta con sospecha de filtración."),
    },
    Rule {
        id: "report-only", domain: "identity", severity: Low, mitre: &[], kql: "capolicy", check: report_only,
        title: L("Políticas de proteção fora do modo somente relatório", "Protection policies out of report-only mode", "Políticas de protección fuera del modo solo informe"),
        fail: L("{0} política(s) que exigem MFA ou bloqueiam acesso estão em somente relatório e não protegem.",
            "{0} policy(ies) that require MFA or block access are in report-only and do not protect.",
            "{0} política(s) que exigen MFA o bloquean el acceso están en solo informe y no protegen."),
        attack: L("Uma política em somente relatório registra o que faria e deixa passar.",
            "A report-only policy records what it would do and lets everything through.",
            "Una política en solo informe registra lo que haría y deja pasar."),
        detect: L("Acompanhe quem cria, altera e exclui políticas de Acesso Condicional.",
            "Follow who creates, changes and deletes Conditional Access policies.",
            "Siga quién crea, modifica y elimina políticas de Acceso Condicional."),
        fix: L("Revise o resultado simulado de cada política e ative as que não causam impacto indevido.",
            "Review the simulated result of each policy and turn on those with no undue impact.",
            "Revise el resultado simulado de cada política y active las que no causan un impacto indebido."),
    },
    Rule {
        id: "mfa-registration", domain: "identity", severity: High, mitre: &["T1078.004", "T1556.006"], kql: "mfareg", check: mfa_registration,
        title: L("Usuários com método de MFA registrado", "Users with an MFA method registered", "Usuarios con método de MFA registrado"),
        fail: L("{0} de {1} usuários não têm método de MFA utilizável. Cobertura: {2}%.",
            "{0} of {1} users have no usable MFA method. Coverage: {2}%.",
            "{0} de {1} usuarios no tienen un método de MFA utilizable. Cobertura: {2}%."),
        attack: L("Quem rouba a senha de uma conta sem MFA registra o próprio método e passa a ser o dono legítimo do segundo fator.",
            "Whoever steals the password of an account with no MFA registers their own method and becomes the legitimate owner of the second factor.",
            "Quien roba la contraseña de una cuenta sin MFA registra su propio método y pasa a ser el dueño legítimo del segundo factor."),
        detect: L("Alerte para registro de método de autenticação logo depois de uma entrada de risco ou de um endereço novo.",
            "Alert on an authentication method registered right after a risky sign-in or from a new address.",
            "Alerte sobre el registro de un método de autenticación justo después de un inicio de sesión de riesgo o desde una dirección nueva."),
        fix: L("Faça uma campanha de registro e exija o Passe de Acesso Temporário para o primeiro registro.",
            "Run a registration campaign and require a Temporary Access Pass for the first registration.",
            "Haga una campaña de registro y exija el Pase de Acceso Temporal para el primer registro."),
    },
    Rule {
        id: "admin-mfa-registration", domain: "identity", severity: Critical, mitre: &["T1078.004"], kql: "", check: admin_mfa_registration,
        title: L("Administradores com método de MFA registrado", "Administrators with an MFA method registered", "Administradores con método de MFA registrado"),
        fail: L("{0} de {1} contas com função administrativa privilegiada não têm método de MFA utilizável.",
            "{0} of {1} accounts with a privileged administrative role have no usable MFA method.",
            "{0} de {1} cuentas con rol administrativo privilegiado no tienen un método de MFA utilizable."),
        attack: L("Uma conta administrativa sem MFA registrado é a mais valiosa do tenant: quem chega primeiro registra o segundo fator.",
            "An administrative account with no MFA registered is the most valuable in the tenant: whoever arrives first registers the second factor.",
            "Una cuenta administrativa sin MFA registrado es la más valiosa del tenant: quien llega primero registra el segundo factor."),
        detect: L("Revise as contas administrativas sem método e as entradas recentes de cada uma.",
            "Review the administrative accounts with no method and the recent sign-ins of each.",
            "Revise las cuentas administrativas sin método y los inicios de sesión recientes de cada una."),
        fix: L("Registre um método forte em cada conta administrativa hoje. Remova a função das contas que não são usadas.",
            "Register a strong method on each administrative account today. Remove the role from accounts that are not used.",
            "Registre un método fuerte en cada cuenta administrativa hoy. Quite el rol a las cuentas que no se usan."),
    },
    Rule {
        id: "weak-methods", domain: "identity", severity: Low, mitre: &["T1111"], kql: "", check: weak_methods,
        title: L("SMS e chamada de voz desativados como MFA", "SMS and voice call turned off as MFA", "SMS y llamada de voz desactivados como MFA"),
        fail: L("SMS ou chamada de voz estão habilitados como método de autenticação.",
            "SMS or voice call are enabled as an authentication method.",
            "SMS o llamada de voz están habilitados como método de autenticación."),
        attack: L("O código por SMS ou voz pode ser desviado por troca de chip ou obtido por engenharia social com a operadora.",
            "A code sent by SMS or voice can be diverted by SIM swap or obtained by social engineering with the carrier.",
            "El código por SMS o voz puede desviarse con un cambio de SIM u obtenerse por ingeniería social con el operador."),
        detect: L("Meça quantos usuários ainda têm só telefone como segundo fator.",
            "Measure how many users still have only a phone as second factor.",
            "Mida cuántos usuarios aún tienen solo el teléfono como segundo factor."),
        fix: L("Migre os usuários para o Microsoft Authenticator ou passkeys e desative SMS e voz.",
            "Move users to Microsoft Authenticator or passkeys and turn off SMS and voice.",
            "Migre a los usuarios a Microsoft Authenticator o passkeys y desactive SMS y voz."),
    },
    Rule {
        id: "phishing-resistant-methods", domain: "identity", severity: Medium, mitre: &["T1557"], kql: "", check: no_phishing_resistant_method,
        title: L("Método resistente a phishing disponível", "A phishing-resistant method available", "Método resistente a phishing disponible"),
        fail: L("Nem passkeys (FIDO2) nem autenticação por certificado estão habilitadas no tenant.",
            "Neither passkeys (FIDO2) nor certificate-based authentication are enabled in the tenant.",
            "Ni las passkeys (FIDO2) ni la autenticación por certificado están habilitadas en el tenant."),
        attack: L("Sem um método preso ao site verdadeiro, todo segundo fator do tenant pode ser repassado por uma página falsa.",
            "With no method bound to the real site, every second factor in the tenant can be relayed by a fake page.",
            "Sin un método ligado al sitio real, todo segundo factor del tenant puede ser reenviado por una página falsa."),
        detect: L("Acompanhe quantas entradas usam métodos resistentes a phishing em relação ao total.",
            "Follow how many sign-ins use phishing-resistant methods out of the total.",
            "Siga cuántos inicios de sesión usan métodos resistentes a phishing respecto al total."),
        fix: L("Habilite passkeys (FIDO2) e comece pelos administradores e pelas áreas mais visadas.",
            "Enable passkeys (FIDO2) and start with administrators and the most targeted areas.",
            "Habilite las passkeys (FIDO2) y empiece por los administradores y las áreas más atacadas."),
    },
    Rule {
        id: "global-admins", domain: "identity", severity: Medium, mitre: &["T1078.004", "T1098.003"], kql: "roles", check: global_admins,
        title: L("Entre 2 e 5 Global Administrators", "Between 2 and 5 Global Administrators", "Entre 2 y 5 Global Administrators"),
        fail: L("{0} contas com a função Global Administrator, ativa ou elegível no PIM, contando quem a recebe por um grupo. O recomendado é entre 2 e 5.",
            "{0} accounts with the Global Administrator role, active or eligible in PIM, counting those who get it through a group. The recommendation is between 2 and 5.",
            "{0} cuentas con el rol Global Administrator, activo o elegible en PIM, contando a quienes lo reciben por un grupo. Lo recomendado es entre 2 y 5."),
        attack: L("Cada Global Administrator é uma porta para o controle total. Com uma só conta, perder o acesso a ela tranca o tenant.",
            "Each Global Administrator is a door to full control. With a single account, losing access to it locks the tenant.",
            "Cada Global Administrator es una puerta al control total. Con una sola cuenta, perder el acceso a ella bloquea el tenant."),
        detect: L("Alerte para toda inclusão de membro em função administrativa.",
            "Alert on every member added to an administrative role.",
            "Alerte sobre toda incorporación de un miembro a un rol administrativo."),
        fix: L("Troque Global Administrator por funções específicas e mantenha duas contas de emergência.",
            "Replace Global Administrator with specific roles and keep two emergency accounts.",
            "Sustituya Global Administrator por roles específicos y mantenga un par de cuentas de emergencia."),
    },
    Rule {
        id: "admins-synced", domain: "identity", severity: High, mitre: &["T1078.002", "T1078.004"], kql: "roles", check: admins_synced,
        title: L("Global Administrators somente na nuvem", "Cloud-only Global Administrators", "Global Administrators solo en la nube"),
        fail: L("{0} Global Administrator(s) são contas sincronizadas do Active Directory local.",
            "{0} Global Administrator(s) are accounts synchronized from the on-premises Active Directory.",
            "{0} Global Administrator(s) son cuentas sincronizadas desde el Active Directory local."),
        attack: L("Quem domina o Active Directory local troca a senha da conta sincronizada e entra na nuvem como Global Administrator.",
            "Whoever owns the on-premises Active Directory changes the password of the synchronized account and enters the cloud as Global Administrator.",
            "Quien domina el Active Directory local cambia la contraseña de la cuenta sincronizada y entra en la nube como Global Administrator."),
        detect: L("Correlacione troca de senha no AD local com entrada administrativa na nuvem logo em seguida.",
            "Correlate a password change in the on-premises AD with an administrative sign-in in the cloud right after.",
            "Correlacione el cambio de contraseña en el AD local con un inicio de sesión administrativo en la nube justo después."),
        fix: L("Use contas administrativas criadas na nuvem, separadas das contas do dia a dia e fora da sincronização.",
            "Use administrative accounts created in the cloud, separate from day-to-day accounts and out of synchronization.",
            "Use cuentas administrativas creadas en la nube, separadas de las cuentas del día a día y fuera de la sincronización."),
    },
    Rule {
        id: "privileged-service-principals", domain: "identity", severity: High, mitre: &["T1098.003"], kql: "spcreds", check: privileged_service_principals,
        title: L("Nenhum aplicativo com função administrativa privilegiada", "No application with a privileged administrative role", "Ninguna aplicación con rol administrativo privilegiado"),
        fail: L("{0} aplicativo(s) têm função administrativa privilegiada do diretório.",
            "{0} application(s) hold a privileged directory role.",
            "{0} aplicación(es) tienen un rol administrativo privilegiado del directorio."),
        attack: L("Um aplicativo não faz MFA. Quem obtém o segredo dele age com a função administrativa, a qualquer hora, de qualquer lugar.",
            "An application does not do MFA. Whoever gets its secret acts with the administrative role, at any time, from anywhere.",
            "Una aplicación no hace MFA. Quien obtiene su secreto actúa con el rol administrativo, a cualquier hora y desde cualquier lugar."),
        detect: L("Alerte para novo segredo ou certificado em aplicativo e para nova permissão concedida a aplicativo.",
            "Alert on a new secret or certificate on an application and on a new permission granted to an application.",
            "Alerte sobre un nuevo secreto o certificado en una aplicación y sobre un nuevo permiso concedido a una aplicación."),
        fix: L("Troque a função por permissões de aplicativo mínimas e restrinja de onde o aplicativo pode entrar.",
            "Replace the role with minimal application permissions and restrict where the application can sign in from.",
            "Sustituya el rol por permisos de aplicación mínimos y restrinja desde dónde puede iniciar sesión la aplicación."),
    },
    Rule {
        id: "standing-access", domain: "identity", severity: Medium, mitre: &["T1078.004"], kql: "roles", check: standing_access,
        title: L("Funções privilegiadas ativadas sob demanda (PIM)", "Privileged roles activated on demand (PIM)", "Roles privilegiados activados a demanda (PIM)"),
        fail: L("{0} atribuições privilegiadas ativas e {1} elegíveis no PIM: a maior parte do acesso administrativo fica ligada o tempo todo.",
            "{0} active privileged assignments and {1} eligible in PIM: most of the administrative access is on all the time.",
            "{0} asignaciones privilegiadas activas y {1} elegibles en PIM: la mayor parte del acceso administrativo está activa todo el tiempo."),
        attack: L("Um token roubado de administrador vale na hora, sem aprovação e sem justificativa.",
            "A stolen administrator token works at once, with no approval and no justification.",
            "Un token robado de administrador sirve al momento, sin aprobación y sin justificación."),
        detect: L("Com o PIM, toda ativação gera um registro com motivo. Sem ele, o uso do privilégio não deixa esse rastro.",
            "With PIM, every activation leaves a record with a reason. Without it, the use of privilege leaves no such trail.",
            "Con PIM, cada activación deja un registro con motivo. Sin él, el uso del privilegio no deja ese rastro."),
        fix: L("Com Entra ID P2, torne as funções elegíveis no PIM, com ativação por tempo limitado e MFA.",
            "With Entra ID P2, make the roles eligible in PIM, with time-limited activation and MFA.",
            "Con Entra ID P2, haga los roles elegibles en PIM, con activación por tiempo limitado y MFA."),
    },
    Rule {
        id: "risky-users", domain: "identity", severity: High, mitre: &["T1078.004"], kql: "risky", check: risky_users,
        title: L("Nenhum usuário em risco sem tratamento", "No risky user left untreated", "Ningún usuario en riesgo sin tratamiento"),
        fail: L("{0} usuário(s) em risco sem tratamento, {1} de nível alto. Comprometimentos confirmados: {2}.",
            "{0} risky user(s) untreated, {1} at high level. Confirmed compromises: {2}.",
            "{0} usuario(s) en riesgo sin tratamiento, {1} de nivel alto. Compromisos confirmados: {2}."),
        attack: L("Estas contas já mostram sinais de uso por terceiros. Cada dia sem ação é tempo para o atacante se fixar.",
            "These accounts already show signs of use by someone else. Each day without action is time for the attacker to settle in.",
            "Estas cuentas ya muestran señales de uso por terceros. Cada día sin acción es tiempo para que el atacante se asiente."),
        detect: L("Para cada conta, revise entradas, regras da caixa de correio, métodos de MFA e consentimentos recentes.",
            "For each account, review sign-ins, mailbox rules, MFA methods and recent consents.",
            "Para cada cuenta, revise inicios de sesión, reglas del buzón, métodos de MFA y consentimientos recientes."),
        fix: L("Revogue as sessões, troque a senha, confira os métodos de MFA e só então descarte o risco.",
            "Revoke the sessions, change the password, check the MFA methods and only then dismiss the risk.",
            "Revoque las sesiones, cambie la contraseña, compruebe los métodos de MFA y solo entonces descarte el riesgo."),
    },
    Rule {
        id: "guest-access", domain: "identity", severity: Medium, mitre: &["T1087.004"], kql: "guests", check: guest_access,
        title: L("Convidados com acesso limitado ao diretório", "Guests with limited access to the directory", "Invitados con acceso limitado al directorio"),
        fail: L("Convidados têm o mesmo acesso ao diretório que os membros.",
            "Guests have the same access to the directory as members.",
            "Los invitados tienen el mismo acceso al directorio que los miembros."),
        attack: L("Uma conta de convidado comprometida lista todos os usuários, grupos e administradores para preparar o próximo passo.",
            "A compromised guest account lists every user, group and administrator to prepare the next step.",
            "Una cuenta de invitado comprometida lista todos los usuarios, grupos y administradores para preparar el siguiente paso."),
        detect: L("Procure convidados que enumeram usuários ou grupos em volume.",
            "Look for guests that enumerate users or groups in volume.",
            "Busque invitados que enumeran usuarios o grupos en volumen."),
        fix: L("Defina o acesso de convidados como restrito nas configurações de colaboração externa.",
            "Set guest access to restricted in the external collaboration settings.",
            "Defina el acceso de invitados como restringido en la configuración de colaboración externa."),
    },
    Rule {
        id: "guest-invite", domain: "identity", severity: Low, mitre: &["T1136.003"], kql: "guests", check: guest_invite,
        title: L("Convites de convidados controlados", "Guest invitations under control", "Invitaciones de invitados controladas"),
        fail: L("Qualquer pessoa, inclusive convidados, pode convidar novos convidados.",
            "Anyone, guests included, can invite new guests.",
            "Cualquier persona, incluidos los invitados, puede invitar a nuevos invitados."),
        attack: L("Um convidado comprometido convida outras contas do atacante, que ficam no diretório depois da limpeza.",
            "A compromised guest invites other accounts of the attacker, which stay in the directory after the cleanup.",
            "Un invitado comprometido invita a otras cuentas del atacante, que permanecen en el directorio tras la limpieza."),
        detect: L("Acompanhe os convites por quem convidou e desconfie de convites feitos por convidados.",
            "Follow invitations by inviter and distrust invitations made by guests.",
            "Siga las invitaciones por quien invitó y desconfíe de las hechas por invitados."),
        fix: L("Restrinja os convites a membros com a função de convidador ou a administradores.",
            "Restrict invitations to members with the inviter role or to administrators.",
            "Restrinja las invitaciones a miembros con el rol de invitador o a administradores."),
    },
    Rule {
        id: "user-consent", domain: "identity", severity: High, mitre: &["T1566.002", "T1528"], kql: "consent", check: user_consent,
        title: L("Consentimento de usuários a aplicativos limitado", "User consent to applications limited", "Consentimiento de usuarios a aplicaciones limitado"),
        fail: L("Usuários podem consentir a qualquer aplicativo, para qualquer permissão que não exija administrador.",
            "Users can consent to any application, for any permission that does not need an administrator.",
            "Los usuarios pueden consentir a cualquier aplicación, para cualquier permiso que no exija administrador."),
        attack: L("Um link leva a vítima a aceitar um aplicativo do atacante. Ele passa a ler e-mail e arquivos sem senha e sem MFA.",
            "A link leads the victim to accept an application of the attacker. It then reads mail and files with no password and no MFA.",
            "Un enlace lleva a la víctima a aceptar una aplicación del atacante. Esta pasa a leer correo y archivos sin contraseña y sin MFA."),
        detect: L("Alerte para todo consentimento a aplicativo e revise o editor e as permissões de cada um.",
            "Alert on every consent to an application and review the publisher and the permissions of each.",
            "Alerte sobre todo consentimiento a una aplicación y revise el editor y los permisos de cada una."),
        fix: L("Permita consentimento só para aplicativos de editores verificados e permissões de baixo impacto.",
            "Allow consent only for applications from verified publishers and low-impact permissions.",
            "Permita el consentimiento solo para aplicaciones de editores verificados y permisos de bajo impacto."),
    },
    Rule {
        id: "consent-workflow", domain: "identity", severity: Low, mitre: &[], kql: "", check: consent_workflow,
        title: L("Fluxo de pedido de consentimento ao administrador ativo", "Admin consent request workflow turned on", "Flujo de solicitud de consentimiento al administrador activo"),
        fail: L("O consentimento de usuários está limitado, mas não há fluxo para pedir aprovação ao administrador.",
            "User consent is limited, but there is no workflow to ask the administrator for approval.",
            "El consentimiento de usuarios está limitado, pero no hay un flujo para pedir aprobación al administrador."),
        attack: L("Sem um caminho oficial, as pessoas contornam o bloqueio com contas pessoais ou com privilégio pedido por fora.",
            "With no official way, people work around the block with personal accounts or privilege asked for on the side.",
            "Sin un camino oficial, las personas esquivan el bloqueo con cuentas personales o con privilegios pedidos por fuera."),
        detect: L("Meça os pedidos de consentimento e o tempo de resposta.",
            "Measure the consent requests and the time to answer them.",
            "Mida las solicitudes de consentimiento y el tiempo de respuesta."),
        fix: L("Ative o fluxo de consentimento do administrador e defina os revisores.",
            "Turn on the admin consent workflow and name the reviewers.",
            "Active el flujo de consentimiento del administrador y defina los revisores."),
    },
    Rule {
        id: "app-registration", domain: "identity", severity: Low, mitre: &["T1098.001"], kql: "spcreds", check: app_registration,
        title: L("Registro de aplicativos restrito", "Application registration restricted", "Registro de aplicaciones restringido"),
        fail: L("Qualquer usuário pode registrar aplicativos no diretório.",
            "Any user can register applications in the directory.",
            "Cualquier usuario puede registrar aplicaciones en el directorio."),
        attack: L("Uma conta comum comprometida registra um aplicativo com segredo próprio, que continua valendo depois da troca de senha.",
            "A compromised ordinary account registers an application with its own secret, which keeps working after the password change.",
            "Una cuenta corriente de la organización, una vez comprometida, registra una aplicación con secreto propio, que sigue valiendo tras el cambio de contraseña."),
        detect: L("Alerte para aplicativos registrados por contas que não são da equipe de TI.",
            "Alert on applications registered by accounts that are not in the IT team.",
            "Alerte sobre aplicaciones registradas por cuentas que no son del equipo de TI."),
        fix: L("Desative o registro de aplicativos por usuários e dê a função Application Developer a quem precisa.",
            "Turn off application registration by users and give the Application Developer role to those who need it.",
            "Desactive el registro de aplicaciones por usuarios y dé el rol Application Developer a quien lo necesite."),
    },
    Rule {
        id: "federation", domain: "identity", severity: Medium, mitre: &["T1484.002"], kql: "federation", check: federation,
        title: L("Nenhum domínio federado", "No federated domain", "Ningún dominio federado"),
        fail: L("{0} domínio(s) federado(s): a entrada desses usuários é decidida por um servidor fora do Entra ID.",
            "{0} federated domain(s): the sign-in of those users is decided by a server outside Entra ID.",
            "{0} dominio(s) federado(s): el inicio de sesión de esos usuarios lo decide un servidor fuera de Entra ID."),
        attack: L("Quem rouba o certificado de assinatura da federação fabrica a entrada de qualquer usuário, inclusive com MFA \"feito\".",
            "Whoever steals the federation signing certificate forges the sign-in of any user, including with MFA \"done\".",
            "Quien roba el certificado de firma de la federación fabrica el inicio de sesión de cualquier usuario, incluso con MFA \"hecho\"."),
        detect: L("Alerte para qualquer mudança de autenticação de domínio e para domínio novo adicionado.",
            "Alert on any change of domain authentication and on a new domain added.",
            "Alerte sobre cualquier cambio de autenticación de dominio y sobre un dominio nuevo añadido."),
        fix: L("Migre para autenticação gerenciada. Enquanto a federação existir, proteja o servidor como ativo de nível 0.",
            "Move to managed authentication. While federation exists, protect the server as a tier 0 asset.",
            "Migre a la autenticación administrada. Mientras exista la federación, proteja el servidor como activo de nivel 0."),
    },
    Rule {
        id: "hash-sync", domain: "identity", severity: Medium, mitre: &["T1110.004"], kql: "", check: hash_sync,
        title: L("Sincronização de hash de senha ativa (ambiente híbrido)", "Password hash synchronization on (hybrid environment)", "Sincronización de hash de contraseña activa (entorno híbrido)"),
        fail: L("O ambiente é híbrido e a sincronização de hash de senha está desligada.",
            "The environment is hybrid and password hash synchronization is off.",
            "El entorno es híbrido y la sincronización de hash de contraseña está desactivada."),
        attack: L("Sem o hash na nuvem, a Microsoft não avisa quando a senha de um usuário aparece em um vazamento.",
            "Without the hash in the cloud, Microsoft does not warn when a user's password shows up in a leak.",
            "Sin el hash en la nube, Microsoft no avisa cuando la contraseña de un usuario aparece en una filtración."),
        detect: L("A detecção de credenciais vazadas do Entra ID depende desta sincronização.",
            "The leaked credentials detection of Entra ID depends on this synchronization.",
            "La detección de credenciales filtradas de Entra ID depende de esta sincronización."),
        fix: L("Ative a sincronização de hash de senha, mesmo que a entrada continue federada ou por autenticação de passagem.",
            "Turn on password hash synchronization, even if sign-in stays federated or pass-through.",
            "Active la sincronización de hash de contraseña, aunque el inicio de sesión siga federado o de paso a través."),
    },
    Rule {
        id: "hard-match", domain: "identity", severity: Medium, mitre: &["T1098"], kql: "", check: hard_match,
        title: L("Tomada de contas da nuvem pela sincronização bloqueada", "Takeover of cloud accounts through synchronization blocked", "Toma de cuentas de la nube por la sincronización bloqueada"),
        fail: L("O bloqueio de tomada de objetos da nuvem por correspondência exata está desligado.",
            "The block of cloud object takeover through hard match is off.",
            "El bloqueo de la toma de objetos de la nube por coincidencia exacta está desactivado."),
        attack: L("Quem controla o AD local cria um objeto com o mesmo identificador de uma conta da nuvem e assume essa conta na sincronização.",
            "Whoever controls the on-premises AD creates an object with the same identifier as a cloud account and takes that account over in synchronization.",
            "Quien controla el AD local crea un objeto con el mismo identificador que una cuenta de la nube y toma esa cuenta en la sincronización."),
        detect: L("Procure contas da nuvem que passaram a constar como sincronizadas.",
            "Look for cloud accounts that started to show as synchronized.",
            "Busque cuentas de la nube que pasaron a figurar como sincronizadas."),
        fix: L("Ative o bloqueio de tomada de objetos da nuvem por correspondência exata na sincronização do diretório.",
            "Turn on the block of cloud object takeover through hard match in directory synchronization.",
            "Active el bloqueo de la toma de objetos de la nube por coincidencia exacta en la sincronización del directorio."),
    },
    Rule {
        id: "app-tier0", domain: "apps", severity: Critical, mitre: &["T1098.003", "T1098.001"], kql: "spcreds", check: app_tier0,
        title: L("Nenhum aplicativo com permissão que leva a Global Administrator", "No application with a permission that leads to Global Administrator", "Ninguna aplicación con un permiso que lleve a Global Administrator"),
        fail: L("{0} aplicativo(s) podem se promover a Global Administrator pelas permissões que têm: {1}.",
            "{0} application(s) can promote themselves to Global Administrator through the permissions they hold: {1}.",
            "{0} aplicación(es) pueden promoverse a Global Administrator por los permisos que tienen: {1}."),
        attack: L("Com o segredo de um desses aplicativos, o atacante atribui a si mesmo qualquer função ou permissão do diretório.",
            "With the secret of one of these applications, the attacker assigns itself any role or permission of the directory.",
            "Con el secreto de una de estas aplicaciones, el atacante se asigna cualquier rol o permiso del directorio."),
        detect: L("Alerte para novo segredo nesses aplicativos e para função ou permissão atribuída por um aplicativo.",
            "Alert on a new secret on these applications and on a role or permission assigned by an application.",
            "Alerte sobre un nuevo secreto en estas aplicaciones y sobre un rol o permiso asignado por una aplicación."),
        fix: L("Remova de quem não precisa: RoleManagement.ReadWrite.Directory, AppRoleAssignment.ReadWrite.All, Application.ReadWrite.All, RoleAssignmentSchedule.ReadWrite.Directory, RoleEligibilitySchedule.ReadWrite.Directory e RoleManagementPolicy.ReadWrite.Directory.",
            "Remove from those that do not need them: RoleManagement.ReadWrite.Directory, AppRoleAssignment.ReadWrite.All, Application.ReadWrite.All, RoleAssignmentSchedule.ReadWrite.Directory, RoleEligibilitySchedule.ReadWrite.Directory and RoleManagementPolicy.ReadWrite.Directory.",
            "Quite a quien no los necesita: RoleManagement.ReadWrite.Directory, AppRoleAssignment.ReadWrite.All, Application.ReadWrite.All, RoleAssignmentSchedule.ReadWrite.Directory, RoleEligibilitySchedule.ReadWrite.Directory y RoleManagementPolicy.ReadWrite.Directory."),
    },
    Rule {
        id: "app-data", domain: "apps", severity: Medium, mitre: &["T1114.002", "T1530"], kql: "spcreds", check: app_data,
        title: L("Nenhum aplicativo de terceiros com leitura de todo o e-mail e arquivos", "No third-party application reading all mail and files", "Ninguna aplicación de terceros con lectura de todo el correo y archivos"),
        fail: L("{0} aplicativo(s) de terceiros leem e-mail ou arquivos de todo o tenant, sem usuário: {1}.",
            "{0} third-party application(s) read mail or files of the whole tenant, with no user: {1}.",
            "{0} aplicación(es) de terceros leen correo o archivos de todo el tenant, sin usuario: {1}."),
        attack: L("O fornecedor desses aplicativos vira parte do seu perímetro: se ele for invadido, seus dados saem junto.",
            "The vendor of these applications becomes part of your perimeter: if it is breached, your data leaves with it.",
            "El proveedor de estas aplicaciones pasa a ser parte de su perímetro: si lo vulneran, sus datos salen con él."),
        detect: L("Acompanhe o volume de leitura por aplicativo e os endereços de onde cada um entra.",
            "Follow the read volume by application and the addresses each signs in from.",
            "Siga el volumen de lectura por aplicación y las direcciones desde donde entra cada una."),
        fix: L("Limite o alcance com o RBAC para aplicativos no Exchange Online e com Sites.Selected no SharePoint.",
            "Limit the reach with RBAC for Applications in Exchange Online and with Sites.Selected in SharePoint.",
            "Limite el alcance con RBAC para aplicaciones en Exchange Online y con Sites.Selected en SharePoint."),
    },
    Rule {
        id: "risky-grants", domain: "apps", severity: High, mitre: &["T1528"], kql: "consent", check: risky_grants,
        title: L("Nenhum consentimento amplo de alto impacto a terceiros", "No broad high-impact consent to third parties", "Ningún consentimiento amplio de alto impacto a terceros"),
        fail: L("{0} aplicativo(s) de terceiros têm consentimento para todos os usuários com permissões de alto impacto.",
            "{0} third-party application(s) hold consent for all users with high-impact permissions.",
            "{0} aplicación(es) de terceros tienen consentimiento para todos los usuarios con permisos de alto impacto."),
        attack: L("O aplicativo age como qualquer usuário que entrar nele, com acesso a e-mail, arquivos ou diretório.",
            "The application acts as any user who signs in to it, with access to mail, files or the directory.",
            "La aplicación actúa como cualquier usuario que inicie sesión en ella, con acceso a correo, archivos o directorio."),
        detect: L("Revise quem concedeu cada consentimento e quando, e alerte para os novos.",
            "Review who granted each consent and when, and alert on new ones.",
            "Revise quién concedió cada consentimiento y cuándo, y alerte sobre los nuevos."),
        fix: L("Revogue os consentimentos que ninguém reconhece e reduza os demais ao necessário.",
            "Revoke the consents nobody recognizes and reduce the others to what is needed.",
            "Revoque los consentimientos que nadie reconoce y reduzca los demás a lo necesario."),
    },
    Rule {
        id: "compliant-device", domain: "devices", severity: Medium, mitre: &["T1550.001", "T1539"], kql: "unmanaged", check: compliant_device,
        title: L("Dispositivo em conformidade exigido no acesso", "Compliant device required for access", "Dispositivo conforme exigido en el acceso"),
        fail: L("Nenhuma política ativa exige dispositivo em conformidade ou ingressado no domínio de todos os usuários em todos os aplicativos. Políticas em que outro controle, como MFA, vale no lugar do dispositivo: {1}. Políticas que cobrem só uma parte: {0}.",
            "No active policy requires a compliant or domain-joined device from all users in all apps. Policies where another control, such as MFA, is accepted instead of the device: {1}. Policies that cover only a part: {0}.",
            "Ninguna política activa exige un dispositivo conforme o unido al dominio a todos los usuarios en todas las aplicaciones. Políticas en las que otro control, como MFA, vale en lugar del dispositivo: {1}. Políticas que cubren solo una parte: {0}."),
        attack: L("Um token roubado funciona no computador do atacante, porque nada confere de qual dispositivo ele vem.",
            "A stolen token works on the attacker's computer, because nothing checks which device it comes from.",
            "Un token robado funciona en el equipo del atacante, porque nada comprueba de qué dispositivo viene."),
        detect: L("Meça as entradas bem-sucedidas vindas de dispositivos não gerenciados.",
            "Measure the successful sign-ins that come from unmanaged devices.",
            "Mida los inicios de sesión correctos que vienen de dispositivos no administrados."),
        fix: L("Exija dispositivo em conformidade para os aplicativos do Microsoft 365, começando pelos administradores.",
            "Require a compliant device for the Microsoft 365 apps, starting with administrators.",
            "Exija un dispositivo conforme para las aplicaciones de Microsoft 365, empezando por los administradores."),
    },
    Rule {
        id: "personal-enrollment", domain: "devices", severity: Low, mitre: &["T1098.005"], kql: "", check: personal_enrollment,
        title: L("Registro de Windows pessoal bloqueado no Intune", "Enrollment of personal Windows blocked in Intune", "Inscripción de Windows personal bloqueada en Intune"),
        fail: L("A restrição padrão permite registrar computadores Windows pessoais.",
            "The default restriction allows the enrollment of personal Windows computers.",
            "La restricción predeterminada permite inscribir equipos Windows personales."),
        attack: L("Com uma conta comprometida, o atacante registra o próprio computador e passa a ter um dispositivo \"gerenciado\".",
            "With a compromised account, the attacker enrolls their own computer and gets a \"managed\" device.",
            "Con una cuenta comprometida, el atacante inscribe su propio equipo y pasa a tener un dispositivo \"administrado\"."),
        detect: L("Acompanhe os novos registros por usuário e tipo de propriedade.",
            "Follow new enrollments by user and ownership type.",
            "Siga las nuevas inscripciones por usuario y tipo de propiedad."),
        fix: L("Bloqueie o registro de Windows pessoal e use o Autopilot para os equipamentos da empresa.",
            "Block the enrollment of personal Windows and use Autopilot for company equipment.",
            "Bloquee la inscripción de Windows personal y use Autopilot para los equipos de la empresa."),
    },
    Rule {
        id: "laps", domain: "devices", severity: Medium, mitre: &["T1078.003", "T1021"], kql: "", check: laps,
        title: L("Senha do administrador local gerenciada (Windows LAPS)", "Local administrator password managed (Windows LAPS)", "Contraseña del administrador local administrada (Windows LAPS)"),
        fail: L("{0} de {1} dispositivos Windows têm a senha local guardada pelo Windows LAPS. Cobertura estimada: {2}%.",
            "{0} of {1} Windows devices have the local password kept by Windows LAPS. Estimated coverage: {2}%.",
            "{0} de {1} dispositivos Windows tienen la contraseña local guardada por Windows LAPS. Cobertura estimada: {2}%."),
        attack: L("A mesma senha de administrador local em vários computadores permite pular de um para os outros.",
            "The same local administrator password on several computers lets an attacker jump from one to the others.",
            "La misma contraseña de administrador local en varios equipos permite saltar de uno a los demás."),
        detect: L("Procure entradas da conta de administrador local em mais de um computador.",
            "Look for sign-ins of the local administrator account on more than one computer.",
            "Busque inicios de sesión de la cuenta de administrador local en más de un equipo."),
        fix: L("Ative o Windows LAPS pelo Intune, com a senha guardada no Entra ID e rotação automática.",
            "Turn on Windows LAPS through Intune, with the password kept in Entra ID and automatic rotation.",
            "Active Windows LAPS mediante Intune, con la contraseña guardada en Entra ID y rotación automática."),
    },
    Rule {
        id: "apple-tokens", domain: "devices", severity: Medium, mitre: &[], kql: "", check: apple_tokens,
        title: L("Certificado e tokens da Apple dentro da validade", "Apple certificate and tokens within validity", "Certificado y tokens de Apple dentro de la validez"),
        fail: L("Dias até o vencimento do certificado ou token da Apple mais próximo do fim: {0}. Um valor negativo indica que já venceu. Tokens de aplicativos que a Apple não aceita mais (vencidos, inválidos ou ligados a outro MDM): {1}.",
            "Days until the Apple certificate or token closest to its end expires: {0}. A negative value means it has expired. App tokens that Apple no longer accepts (expired, invalid or tied to another MDM): {1}.",
            "Días hasta el vencimiento del certificado o token de Apple más próximo a su fin: {0}. Un valor negativo indica que ya venció. Tokens de aplicaciones que Apple ya no acepta (vencidos, inválidos o vinculados a otro MDM): {1}."),
        attack: L("Quando o certificado vence, iPhones, iPads e Macs deixam de receber políticas e comandos de apagar.",
            "When the certificate expires, iPhones, iPads and Macs stop receiving policies and wipe commands.",
            "Cuando el certificado vence, los iPhone, iPad y Mac dejan de recibir directivas y órdenes de borrado."),
        detect: L("Acompanhe a data de validade do certificado APNs e dos tokens de registro e de aplicativos.",
            "Follow the expiry date of the APNs certificate and of the enrollment and app tokens.",
            "Siga la fecha de validez del certificado APNs y de los tokens de inscripción y de aplicaciones."),
        fix: L("Renove com o mesmo Apple ID usado na criação. Um certificado novo exige registrar todos os dispositivos de novo.",
            "Renew with the same Apple ID used at creation. A new certificate requires enrolling every device again.",
            "Renueve con el mismo Apple ID usado en la creación. Un certificado nuevo exige inscribir de nuevo todos los dispositivos."),
    },
    Rule {
        id: "anyone-links", domain: "data", severity: High, mitre: &["T1567.002", "T1530"], kql: "anonlinks", check: anyone_links,
        title: L("Links anônimos desativados no SharePoint e no OneDrive", "Anonymous links turned off in SharePoint and OneDrive", "Vínculos anónimos desactivados en SharePoint y OneDrive"),
        fail: L("O compartilhamento permite links \"Qualquer pessoa\", que abrem sem entrar com nenhuma conta.",
            "Sharing allows \"Anyone\" links, which open without signing in with any account.",
            "El uso compartido permite vínculos \"Cualquier persona\", que se abren sin iniciar sesión con ninguna cuenta."),
        attack: L("Um link anônimo é uma saída de dados sem autor: quem o recebe ou encontra baixa o conteúdo sem deixar identidade.",
            "An anonymous link is a data exit with no author: whoever receives or finds it downloads the content leaving no identity.",
            "Un vínculo anónimo es una salida de datos sin autor: quien lo recibe o lo encuentra descarga el contenido sin dejar identidad."),
        detect: L("Acompanhe a criação e o uso de links anônimos por usuário e por site.",
            "Follow the creation and use of anonymous links by user and by site.",
            "Siga la creación y el uso de vínculos anónimos por usuario y por sitio."),
        fix: L("Limite o compartilhamento a convidados novos e existentes e defina validade para os links.",
            "Limit sharing to new and existing guests and set an expiry for links.",
            "Limite el uso compartido a invitados nuevos y existentes y defina una validez para los vínculos."),
    },
    Rule {
        id: "sharepoint-legacy-auth", domain: "data", severity: Medium, mitre: &["T1078.004"], kql: "legacy", check: sharepoint_legacy_auth,
        title: L("Protocolos legados desativados no SharePoint", "Legacy protocols turned off in SharePoint", "Protocolos heredados desactivados en SharePoint"),
        fail: L("O SharePoint aceita aplicativos que não usam autenticação moderna.",
            "SharePoint accepts applications that do not use modern authentication.",
            "SharePoint acepta aplicaciones que no usan autenticación moderna."),
        attack: L("Esses aplicativos entram só com senha e escapam das condições de dispositivo e de MFA.",
            "Those applications sign in with a password only and escape the device and MFA conditions.",
            "Esas aplicaciones entran solo con contraseña y escapan a las condiciones de dispositivo y de MFA."),
        detect: L("Liste as entradas no SharePoint feitas por clientes legados.",
            "List the sign-ins to SharePoint made by legacy clients.",
            "Liste los inicios de sesión en SharePoint hechos por clientes heredados."),
        fix: L("Bloqueie o acesso de aplicativos sem autenticação moderna no centro de administração do SharePoint.",
            "Block access from applications without modern authentication in the SharePoint admin center.",
            "Bloquee el acceso de aplicaciones sin autenticación moderna en el centro de administración de SharePoint."),
    },
    Rule {
        id: "unmanaged-sync", domain: "data", severity: Low, mitre: &["T1530"], kql: "", check: unmanaged_sync,
        title: L("Sincronização do OneDrive restrita a computadores da empresa", "OneDrive sync restricted to company computers", "Sincronización de OneDrive restringida a equipos de la empresa"),
        fail: L("O aplicativo de sincronização funciona em qualquer computador, inclusive os que não são da empresa.",
            "The sync app works on any computer, including those that are not the company's.",
            "La aplicación de sincronización funciona en cualquier equipo, incluidos los que no son de la empresa."),
        attack: L("Com uma conta comprometida, basta ligar a sincronização para copiar bibliotecas inteiras em minutos.",
            "With a compromised account, turning sync on is enough to copy whole libraries in minutes.",
            "Con una cuenta comprometida, basta activar la sincronización para copiar bibliotecas enteras en minutos."),
        detect: L("Procure downloads em massa e sincronização iniciada em dispositivo novo.",
            "Look for mass downloads and sync started on a new device.",
            "Busque descargas masivas y sincronización iniciada en un dispositivo nuevo."),
        fix: L("Permita a sincronização apenas em computadores ingressados nos domínios da empresa.",
            "Allow sync only on computers joined to the company's domains.",
            "Permita la sincronización solo en equipos unidos a los dominios de la empresa."),
    },
    Rule {
        id: "idle-sign-out", domain: "data", severity: Low, mitre: &["T1539"], kql: "", check: idle_sign_out,
        title: L("Saída automática por inatividade no SharePoint", "Automatic sign-out on idle in SharePoint", "Cierre de sesión automático por inactividad en SharePoint"),
        fail: L("Sessões ociosas do SharePoint e do OneDrive não são encerradas.",
            "Idle SharePoint and OneDrive sessions are not ended.",
            "Las sesiones inactivas de SharePoint y OneDrive no se cierran."),
        attack: L("Uma sessão esquecida em computador compartilhado ou pessoal continua aberta para quem chegar depois.",
            "A session forgotten on a shared or personal computer stays open for whoever comes next.",
            "Una sesión olvidada en un equipo compartido o personal sigue abierta para quien llegue después."),
        detect: L("Procure sessões longas vindas de dispositivos não gerenciados.",
            "Look for long sessions that come from unmanaged devices.",
            "Busque sesiones largas que vienen de dispositivos no administrados."),
        fix: L("Ative a saída por inatividade para dispositivos não gerenciados.",
            "Turn on idle sign-out for unmanaged devices.",
            "Active el cierre de sesión por inactividad para los dispositivos no administrados."),
    },
    Rule {
        id: "resharing", domain: "data", severity: Low, mitre: &["T1567"], kql: "anonlinks", check: resharing,
        title: L("Convidados não podem compartilhar o que não é deles", "Guests cannot share what is not theirs", "Los invitados no pueden compartir lo que no es suyo"),
        fail: L("Convidados podem compartilhar de novo itens que receberam.",
            "Guests can share again the items they received.",
            "Los invitados pueden volver a compartir los elementos que recibieron."),
        attack: L("Um arquivo compartilhado com um parceiro segue para terceiros sem que o dono saiba.",
            "A file shared with a partner goes on to third parties without the owner knowing.",
            "Un archivo compartido con un socio sigue hacia terceros sin que el dueño lo sepa."),
        detect: L("Acompanhe compartilhamentos feitos por contas de convidado.",
            "Follow sharing done by guest accounts.",
            "Siga el uso compartido hecho por cuentas de invitado."),
        fix: L("Desative o recompartilhamento por convidados nas políticas de compartilhamento.",
            "Turn off resharing by guests in the sharing policies.",
            "Desactive el recompartir por invitados en las directivas de uso compartido."),
    },
    Rule {
        id: "incidents-high", domain: "detection", severity: High, mitre: &[], kql: "", check: incidents_high,
        title: L("Nenhum incidente de severidade alta em aberto", "No high-severity incident open", "Ningún incidente de severidad alta abierto"),
        fail: L("{0} incidente(s) de severidade alta estão em aberto no Microsoft Defender XDR.",
            "{0} high-severity incident(s) are open in Microsoft Defender XDR.",
            "{0} incidente(s) de severidad alta están abiertos en Microsoft Defender XDR."),
        attack: L("Um incidente alto em aberto pode ser um ataque em andamento.",
            "An open high incident may be an attack in progress.",
            "Un incidente alto abierto puede ser un ataque en curso."),
        detect: L("Abra cada incidente no portal do Defender e siga a história do ataque e os ativos afetados.",
            "Open each incident in the Defender portal and follow the attack story and the affected assets.",
            "Abra cada incidente en el portal de Defender y siga la historia del ataque y los activos afectados."),
        fix: L("Atribua um responsável, contenha os ativos afetados e classifique o incidente ao encerrar.",
            "Assign an owner, contain the affected assets and classify the incident when closing it.",
            "Asigne un responsable, contenga los activos afectados y clasifique el incidente al cerrarlo."),
    },
    Rule {
        id: "incidents-unassigned", domain: "detection", severity: Medium, mitre: &[], kql: "", check: incidents_unassigned,
        title: L("Todo incidente em aberto tem responsável", "Every open incident has an owner", "Todo incidente abierto tiene un responsable"),
        fail: L("{0} incidente(s) em aberto não têm responsável atribuído.",
            "{0} open incident(s) have no owner assigned.",
            "{0} incidente(s) abiertos no tienen un responsable asignado."),
        attack: L("Incidente sem dono é incidente que ninguém está olhando.",
            "An incident with no owner is an incident nobody is looking at.",
            "Un incidente sin dueño es un incidente que nadie está mirando."),
        detect: L("Meça o tempo entre a criação do incidente e a atribuição.",
            "Measure the time between the creation of the incident and its assignment.",
            "Mida el tiempo entre la creación del incidente y su asignación."),
        fix: L("Defina uma fila de triagem com responsável por turno.",
            "Set a triage queue with an owner per shift.",
            "Defina una cola de triaje con un responsable por turno."),
    },
    Rule {
        id: "incidents-stale", domain: "detection", severity: Medium, mitre: &[], kql: "", check: incidents_stale,
        title: L("Nenhum incidente em aberto há mais de 7 dias", "No incident open for more than 7 days", "Ningún incidente abierto desde hace más de 7 días"),
        fail: L("{0} incidente(s) estão em aberto há mais de 7 dias.",
            "{0} incident(s) have been open for more than 7 days.",
            "{0} incidente(s) están abiertos desde hace más de 7 días."),
        attack: L("Quanto mais tempo um incidente fica aberto, mais tempo o atacante tem para se fixar e apagar rastros.",
            "The longer an incident stays open, the longer the attacker has to settle in and erase traces.",
            "Cuanto más tiempo queda abierto un incidente, más tiempo tiene el atacante para asentarse y borrar rastros."),
        detect: L("Acompanhe a idade dos incidentes em aberto por severidade.",
            "Follow the age of open incidents by severity.",
            "Siga la antigüedad de los incidentes abiertos por severidad."),
        fix: L("Encerre com classificação o que já foi tratado e escale o que está parado.",
            "Close with a classification what has been handled and escalate what is stuck.",
            "Cierre con clasificación lo ya tratado y escale lo que está detenido."),
    },
    Rule {
        id: "secure-score", domain: "detection", severity: Medium, mitre: &[], kql: "", check: secure_score,
        title: L("Microsoft Secure Score acima de 70%", "Microsoft Secure Score above 70%", "Microsoft Secure Score por encima del 70%"),
        fail: L("O Microsoft Secure Score está em {0}%.",
            "Microsoft Secure Score is at {0}%.",
            "Microsoft Secure Score está en el {0}%."),
        attack: L("Uma pontuação baixa indica controles básicos ausentes, que são os primeiros que um atacante testa.",
            "A low score points to missing basic controls, which are the first an attacker tests.",
            "Una puntuación baja indica controles básicos ausentes, que son los primeros que un atacante prueba."),
        detect: L("Acompanhe a evolução da pontuação e as quedas, que mostram um controle desfeito.",
            "Follow the evolution of the score and its drops, which show a control undone.",
            "Siga la evolución de la puntuación y sus descensos, que muestran un control deshecho."),
        fix: L("Comece pelos controles com maior ganho no relatório Secure Score.",
            "Start with the controls with the largest gain in the Secure Score report.",
            "Empiece por los controles con mayor ganancia en el informe de Secure Score."),
    },
    Rule {
        id: "phishing-simulation", domain: "detection", severity: Low, mitre: &["T1566"], kql: "", check: phishing_simulation,
        title: L("Simulação de phishing nos últimos 90 dias", "Phishing simulation in the last 90 days", "Simulación de phishing en los últimos 90 días"),
        fail: L("Nenhuma simulação de ataque foi executada nos últimos 90 dias.",
            "No attack simulation was run in the last 90 days.",
            "No se ejecutó ninguna simulación de ataque en los últimos 90 días."),
        attack: L("O phishing continua sendo a porta de entrada mais comum. Sem treino, a taxa de clique não cai.",
            "Phishing remains the most common way in. Without practice, the click rate does not fall.",
            "El phishing sigue siendo la puerta de entrada más habitual. Sin práctica, la tasa de clics no baja."),
        detect: L("Meça a taxa de comprometimento por simulação e quem reincide.",
            "Measure the compromise rate per simulation and who repeats.",
            "Mida la tasa de compromiso por simulación y quién reincide."),
        fix: L("Agende simulações trimestrais no treinamento de simulação de ataque do Defender para Office 365.",
            "Schedule quarterly simulations in the attack simulation training of Defender for Office 365.",
            "Programe simulaciones trimestrales en el entrenamiento de simulación de ataques de Defender para Office 365."),
    },
    Rule {
        id: "password-spray", domain: "detection", severity: High, mitre: &["T1110.003"], kql: "spray", check: password_spray,
        title: L("Nenhum endereço com pulverização de senhas", "No address spraying passwords", "Ninguna dirección con difusión de contraseñas"),
        fail: L("{0} endereço(s) falharam a senha de 10 ou mais usuários diferentes em {3} dias. O maior atingiu {1} usuários. Senhas inválidas no período: {2}. Ficam de fora os endereços de locais confiáveis e aqueles por onde várias contas entram normalmente, como a saída de rede de um escritório.",
            "{0} address(es) failed the password of 10 or more different users in {3} days. The largest reached {1} users. Invalid passwords in the period: {2}. Addresses in trusted locations, and those through which several accounts sign in normally, such as the network exit of an office, are left out.",
            "{0} dirección(es) fallaron la contraseña de 10 o más usuarios distintos en {3} días. La mayor alcanzó {1} usuarios. Contraseñas inválidas en el periodo: {2}. Quedan fuera las direcciones de ubicaciones de confianza y aquellas por las que varias cuentas inician sesión con normalidad, como la salida de red de una oficina."),
        attack: L("O atacante testa poucas senhas comuns em muitas contas, devagar, para não acionar o bloqueio de nenhuma.",
            "The attacker tries a few common passwords on many accounts, slowly, so as not to trigger the lockout of any.",
            "El atacante prueba pocas contraseñas comunes en muchas cuentas, despacio, para no activar el bloqueo de ninguna."),
        detect: L("Confira se alguma das contas atingidas teve entrada bem-sucedida do mesmo endereço depois das falhas.",
            "Check whether any of the accounts hit had a successful sign-in from the same address after the failures.",
            "Compruebe si alguna de las cuentas atacadas tuvo un inicio de sesión correcto desde la misma dirección tras los fallos."),
        fix: L("Bloqueie os endereços, exija MFA de todos e ative a proteção de senha do Entra ID com lista de senhas proibidas.",
            "Block the addresses, require MFA from all and turn on Entra ID password protection with a banned password list.",
            "Bloquee las direcciones, exija MFA a todos y active la protección de contraseñas de Entra ID con lista de contraseñas prohibidas."),
    },
];
