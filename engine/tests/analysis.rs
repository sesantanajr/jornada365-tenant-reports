use j365_engine::analyze;
use j365_engine::json::{parse, Value};

/// A tenant with every control in place.
const HARDENED: &str = r#"{
  "securityDefaults": false,
  "legacyBlock": "yes",
  "ca": [
    {"state":"enabled","allUsers":true,"allApps":true,"narrowed":false,"controls":["mfa"],"operator":"OR","extras":0,"strength":"","signInRisk":[],"userRisk":[],"clients":["all"],"flows":[],"roles":[],"guests":[],"excluded":{"users":2,"groups":0,"roles":0,"guests":[],"apps":0,"members":0}},
    {"state":"enabled","allUsers":false,"allApps":true,"narrowed":false,"controls":[],"strength":"phishing-resistant","signInRisk":[],"userRisk":[],"clients":["all"],"flows":[],"roles":["62e90394-69f5-4237-9190-012177145e10"]},
    {"state":"enabled","allUsers":true,"allApps":true,"narrowed":false,"controls":["block"],"strength":"","signInRisk":[],"userRisk":[],"clients":["exchangeActiveSync","other"],"flows":[],"roles":[]},
    {"state":"enabled","allUsers":true,"allApps":true,"narrowed":false,"controls":["block"],"strength":"","signInRisk":[],"userRisk":[],"clients":["all"],"flows":["deviceCodeFlow"],"roles":[]},
    {"state":"enabled","allUsers":true,"allApps":true,"narrowed":false,"controls":["mfa"],"strength":"","signInRisk":["high","medium"],"userRisk":[],"clients":["all"],"flows":[],"roles":[]},
    {"state":"enabled","allUsers":true,"allApps":true,"narrowed":false,"controls":["passwordChange","mfa"],"strength":"","signInRisk":[],"userRisk":["high"],"clients":["all"],"flows":[],"roles":[]},
    {"state":"enabled","allUsers":true,"allApps":true,"narrowed":true,"controls":["compliantDevice"],"strength":"","signInRisk":[],"userRisk":[],"clients":["all"],"flows":[],"roles":[]}
  ],
  "mfa": {"users": 200, "capable": 198, "admins": 6, "adminsCapable": 6},
  "authMethods": {"fido2":"enabled","microsoftauthenticator":"enabled","sms":"disabled","voice":"disabled"},
  "roles": {"globalAdmins": 3, "globalAdminsEligible": 1, "globalAdminsSynced": 0, "servicePrincipalsPrivileged": 0, "privilegedActive": 2, "privilegedEligible": 9},
  "riskyUsers": {"high": 0, "medium": 0, "low": 0, "compromised": 0},
  "authorization": {"guestRole":"restricted","invites":"adminsAndGuestInviters","userConsent":"low","createApps":false},
  "adminConsentWorkflow": true,
  "domains": {"federated": 0},
  "org": {"hybrid": true},
  "sync": {"passwordHashSync": true, "blockHardMatch": true},
  "apps": {"tier0": 0, "tier0Names": [], "dataAccess": 0, "dataNames": [], "riskyGrants": 0},
  "intune": {"personalWindowsBlocked": true, "apnsDays": 200, "depMinDays": 120, "vppMinDays": 90},
  "laps": {"devices": 80, "windows": 100},
  "sharepoint": {"sharing":"existingExternalUserSharingOnly","legacyAuth":false,"unmanagedSyncRestricted":true,"idleSignOut":true,"reshare":false},
  "defender": {"incidentsHigh": 0, "incidentsUnassigned": 0, "incidentsStale": 0},
  "secureScore": {"pct": 82},
  "simulations": {"last90": 2},
  "signIns": {"sprayIps": 0, "sprayTopUsers": 0, "invalidPassword": 41, "days": 7}
}"#;

/// A tenant as it comes out of the box, with a few bad decisions on top.
const EXPOSED: &str = r#"{
  "securityDefaults": false,
  "legacyBlock": "no",
  "ca": [
    {"state":"report","allUsers":true,"allApps":true,"narrowed":false,"controls":["mfa"],"strength":"","signInRisk":[],"userRisk":[],"clients":["all"],"flows":[],"roles":[]}
  ],
  "mfa": {"users": 200, "capable": 120, "admins": 6, "adminsCapable": 4},
  "authMethods": {"sms":"enabled","voice":"enabled","fido2":"disabled"},
  "roles": {"globalAdmins": 9, "globalAdminsSynced": 2, "servicePrincipalsPrivileged": 1, "privilegedActive": 14, "privilegedEligible": 0},
  "riskyUsers": {"high": 2, "medium": 3, "low": 1, "compromised": 1},
  "authorization": {"guestRole":"member","invites":"everyone","userConsent":"all","createApps":true},
  "adminConsentWorkflow": false,
  "domains": {"federated": 1},
  "org": {"hybrid": true},
  "sync": {"passwordHashSync": false, "blockHardMatch": false},
  "apps": {"tier0": 2, "tier0Names": ["Legacy Sync", "Backup \"Pro\""], "dataAccess": 1, "dataNames": ["Mail Archiver"], "riskyGrants": 3},
  "intune": {"personalWindowsBlocked": false, "apnsDays": 5},
  "laps": {"devices": 3, "windows": 100},
  "sharepoint": {"sharing":"externalUserAndGuestSharing","legacyAuth":true,"unmanagedSyncRestricted":false,"idleSignOut":false,"reshare":true},
  "defender": {"incidentsHigh": 2, "incidentsUnassigned": 4, "incidentsStale": 3},
  "secureScore": {"pct": 38},
  "simulations": {"last90": 0},
  "signIns": {"sprayIps": 2, "sprayTopUsers": 37, "invalidPassword": 912, "days": 7}
}"#;

fn run(facts: &str, lang: &str) -> Value {
    parse(&analyze(&format!(r#"{{"lang":"{lang}","facts":{facts}}}"#))).expect("the answer is JSON")
}

fn status<'a>(answer: &'a Value, id: &str) -> &'a str {
    answer.get("findings").items().iter().find(|f| f.get("id").as_str() == Some(id)).map(|f| f.get("status").as_str().unwrap()).unwrap_or("absent")
}

fn path<'a>(answer: &'a Value, id: &str) -> &'a str {
    answer.get("paths").items().iter().find(|p| p.get("id").as_str() == Some(id)).map(|p| p.get("status").as_str().unwrap()).unwrap_or("absent")
}

#[test]
fn a_hardened_tenant_has_nothing_exposed() {
    let answer = run(HARDENED, "pt-BR");
    let failed: Vec<_> = answer.get("findings").items().iter().filter(|f| f.get("status").as_str() == Some("fail")).map(|f| f.get("id").as_str().unwrap()).collect();
    assert!(failed.is_empty(), "exposed: {failed:?}");
    assert_eq!(answer.get("score").as_f64(), Some(100.0));
    assert_eq!(answer.get("level").as_str(), Some("strong"));
    assert_eq!(answer.at("counts.unknown").as_f64(), Some(0.0));
    assert!(answer.get("paths").items().iter().all(|p| p.get("status").as_str() == Some("blocked")));
}

#[test]
fn an_exposed_tenant_fails_every_rule_and_opens_every_path() {
    let answer = run(EXPOSED, "pt-BR");
    let passed: Vec<_> = answer.get("findings").items().iter().filter(|f| f.get("status").as_str() != Some("fail")).map(|f| f.get("id").as_str().unwrap()).collect();
    assert!(passed.is_empty(), "not exposed: {passed:?}");
    // The workflow rule gives way to the rule about user consent, which is the real problem here.
    assert_eq!(status(&answer, "consent-workflow"), "absent");
    assert!(answer.get("score").as_f64().unwrap() < 20.0);
    assert_eq!(answer.get("level").as_str(), Some("critical"));
    for id in ["spray", "aitm", "device-code", "consent", "app-admin", "on-premises", "guest", "lateral"] {
        assert_eq!(path(&answer, id), "open", "{id}");
    }
    // The worst comes first.
    assert_eq!(answer.get("findings").items()[0].get("severity").as_str(), Some("critical"));
}

#[test]
fn the_evidence_carries_the_numbers_of_the_tenant() {
    let answer = run(EXPOSED, "pt-BR");
    let evidence = |id: &str| answer.get("findings").items().iter().find(|f| f.get("id").as_str() == Some(id)).unwrap().get("evidence").as_str().unwrap().to_string();
    assert_eq!(evidence("mfa-registration"), "80 de 200 usuários não têm método de MFA utilizável. Cobertura: 60%.");
    assert_eq!(evidence("admin-mfa-registration"), "2 de 6 contas com função administrativa privilegiada não têm método de MFA utilizável.");
    assert!(evidence("app-tier0").ends_with("Legacy Sync, Backup \"Pro\"."));
    assert!(evidence("password-spray").starts_with("2 endereço(s) falharam a senha de 10 ou mais usuários diferentes em 7 dias. O maior atingiu 37 usuários."));
    assert!(evidence("mfa-all").contains("somente relatório: 1."));
    assert!(!answer.to_json().contains("{0}"), "a template was left unfilled");
}

#[test]
fn nothing_collected_means_nothing_claimed() {
    let answer = run("{}", "en");
    assert!(answer.get("score").is_null());
    assert_eq!(answer.get("level").as_str(), Some("unknown"));
    assert_eq!(answer.at("counts.fail").as_f64(), Some(0.0));
    assert_eq!(answer.at("counts.pass").as_f64(), Some(0.0));
    assert_eq!(answer.at("coverage.evaluated").as_f64(), Some(0.0));
    assert!(answer.at("coverage.missing").items().len() >= 15);
    assert!(answer.get("paths").items().iter().all(|p| p.get("status").as_str() == Some("possible")));
    let source = answer.at("coverage.missing").items()[0].get("name").as_str().unwrap();
    assert_eq!(source, "Conditional Access policies");
}

#[test]
fn security_defaults_stand_in_for_the_basic_policies() {
    let answer = run(r#"{"securityDefaults": true, "ca": []}"#, "pt");
    for id in ["mfa-all", "mfa-admins", "legacy-auth"] {
        assert_eq!(status(&answer, id), "pass", "{id}");
    }
    assert_eq!(status(&answer, "phishing-resistant-admins"), "fail");
    assert_eq!(status(&answer, "device-code"), "fail");
}

#[test]
fn a_policy_that_is_narrowed_does_not_count_as_mfa_for_all() {
    let narrowed = r#"{"ca":[{"state":"enabled","allUsers":true,"allApps":true,"narrowed":true,"controls":["mfa"],"strength":"","signInRisk":[],"userRisk":[],"clients":["all"],"flows":[],"roles":[]}]}"#;
    assert_eq!(status(&run(narrowed, "pt"), "mfa-all"), "fail");
    let risk_only = r#"{"ca":[{"state":"enabled","allUsers":true,"allApps":true,"narrowed":false,"controls":["mfa"],"strength":"","signInRisk":["high"],"userRisk":[],"clients":["all"],"flows":[],"roles":[]}]}"#;
    let answer = run(risk_only, "pt");
    assert_eq!(status(&answer, "mfa-all"), "fail");
    assert_eq!(status(&answer, "risk-sign-in"), "pass");
}

#[test]
fn a_device_policy_for_one_application_leaves_the_rest_open() {
    let one_app = EXPOSED.replacen(r#""ca": ["#, r#""ca": [
    {"state":"enabled","allUsers":true,"allApps":false,"narrowed":true,"controls":["compliantDevice","domainJoinedDevice"],"strength":"","signInRisk":[],"userRisk":[],"clients":["all"],"flows":[],"roles":[]},"#, 1);
    let answer = run(&one_app, "en");
    assert_eq!(status(&answer, "compliant-device"), "fail");
    assert_eq!(path(&answer, "spray"), "open", "a password is still enough everywhere else");
    let finding = answer.get("findings").items().iter().find(|f| f.get("id").as_str() == Some("compliant-device")).unwrap();
    assert!(finding.get("evidence").as_str().unwrap().ends_with("only a part: 1."));
    // one policy per platform, for everybody and everything, is the usual way to require it
    assert_eq!(status(&run(HARDENED, "en"), "compliant-device"), "pass");
}

#[test]
fn a_cloud_only_tenant_is_not_judged_on_synchronization() {
    let answer = run(r#"{"org":{"hybrid":false},"roles":{"globalAdmins":3,"globalAdminsSynced":0,"servicePrincipalsPrivileged":0,"privilegedActive":1,"privilegedEligible":4},"domains":{"federated":0}}"#, "pt");
    assert_eq!(status(&answer, "hash-sync"), "absent");
    assert_eq!(status(&answer, "hard-match"), "absent");
    assert_eq!(path(&answer, "on-premises"), "blocked");
}

#[test]
fn severity_follows_how_far_the_tenant_is() {
    let severity = |facts: &str, id: &str| {
        let answer = run(facts, "pt");
        answer.get("findings").items().iter().find(|f| f.get("id").as_str() == Some(id)).unwrap().get("severity").as_str().unwrap().to_string()
    };
    assert_eq!(severity(r#"{"mfa":{"users":100,"capable":90}}"#, "mfa-registration"), "medium");
    assert_eq!(severity(r#"{"mfa":{"users":100,"capable":50}}"#, "mfa-registration"), "high");
    assert_eq!(severity(r#"{"roles":{"globalAdmins":1,"globalAdminsEligible":0}}"#, "global-admins"), "medium");
    assert_eq!(severity(r#"{"roles":{"globalAdmins":12}}"#, "global-admins"), "high");
    assert_eq!(severity(r#"{"intune":{"apnsDays":-3}}"#, "apple-tokens"), "high");
    // A rule nearly met keeps part of its value in the score.
    let near = run(r#"{"mfa":{"users":100,"capable":90}}"#, "pt").get("score").as_f64().unwrap();
    let far = run(r#"{"mfa":{"users":100,"capable":50}}"#, "pt").get("score").as_f64().unwrap();
    assert!(near > far, "{near} > {far}");
}

#[test]
fn every_text_exists_in_three_languages() {
    for lang in ["pt-BR", "en", "es"] {
        let answer = run(EXPOSED, lang);
        for finding in answer.get("findings").items() {
            for field in ["title", "evidence", "attack", "detect", "fix", "domainName"] {
                assert!(!finding.get(field).as_str().unwrap_or("").is_empty(), "{lang} {} {field}", finding.get("id").as_str().unwrap());
            }
        }
        for p in answer.get("paths").items() {
            for field in ["title", "outcome", "cut"] {
                assert!(!p.get(field).as_str().unwrap_or("").is_empty());
            }
        }
    }
    let (pt, en, es) = (run(EXPOSED, "pt"), run(EXPOSED, "en"), run(EXPOSED, "es"));
    let title = |answer: &Value| answer.get("findings").items()[0].get("title").as_str().unwrap().to_string();
    assert!(title(&pt) != title(&en) && title(&en) != title(&es));
    // An unknown language falls back to Portuguese, the language of the portal.
    assert_eq!(title(&run(EXPOSED, "fr")), title(&pt));
}

/// The screens are checked for Portuguese left in the other two languages (tests/js/views.test.js),
/// with these same words: a Spanish "dos cuentas" reads as Portuguese there, so the texts say "2 cuentas".
#[test]
fn the_other_languages_carry_no_portuguese() {
    let words = |lang: &str| -> (&'static str, Vec<&'static str>) {
        if lang == "en" {
            ("ãõçáéíóúâêô", vec!["de", "da", "dos", "das", "com", "sem", "para", "uma", "pelo", "pela", "nunca", "conta", "contas", "dias", "todos", "todas", "usuário", "falha", "nenhum", "nenhuma"])
        } else {
            ("ãõç", vec!["não", "sem", "com", "uma", "dos", "das", "pelo", "pela", "você", "são", "conta", "contas", "falha", "nenhum", "nenhuma", "usuário", "usuários", "licença", "último", "também"])
        }
    };
    fn texts(value: &Value, out: &mut Vec<String>) {
        for field in ["title", "evidence", "attack", "detect", "fix", "domainName", "sourceName", "name", "outcome", "cut", "text", "tacticName"] {
            if let Some(text) = value.get(field).as_str() {
                out.push(text.to_string());
            }
        }
        for list in ["findings", "paths", "steps", "rules", "domains", "tactics", "techniques", "mitre", "missing"] {
            for item in value.get(list).items() {
                texts(item, out);
            }
        }
        texts_of(value.get("coverage"), out);
    }
    fn texts_of(value: &Value, out: &mut Vec<String>) {
        if !value.is_null() {
            texts(value, out);
        }
    }
    for lang in ["en", "es"] {
        let (letters, list) = words(lang);
        let mut all = Vec::new();
        // Every rule failing shows every text of a failure; nothing collected shows every source.
        for facts in [EXPOSED, HARDENED, "{}"] {
            texts(&run(facts, lang), &mut all);
        }
        assert!(all.len() > 300, "{} texts", all.len());
        // A word ends where the test of the screens ends it: at anything that is not an unaccented
        // letter, a digit or an underscore. So "común" holds the word "com", and "leídos" the word "dos".
        let letter = |c: Option<char>| c.is_some_and(|c| c.is_ascii_alphanumeric() || c == '_');
        for text in &all {
            let lower = text.to_lowercase();
            assert!(!lower.chars().any(|c| letters.contains(c)), "{lang}: {text}");
            for word in &list {
                for (at, found) in lower.match_indices(word) {
                    let before = letter(lower[..at].chars().next_back()) != letter(found.chars().next());
                    let after = letter(found.chars().next_back()) != letter(lower[at + found.len()..].chars().next());
                    assert!(!(before && after), "{lang}: \"{word}\" in: {text}");
                }
            }
        }
    }
}

#[test]
fn the_catalog_is_consistent() {
    use j365_engine::catalog::{kql, DOMAINS, PATHS, SOURCES, TECHNIQUES};
    use j365_engine::rules::RULES;
    let mut ids: Vec<_> = RULES.iter().map(|r| r.id).collect();
    ids.sort();
    ids.dedup();
    assert_eq!(ids.len(), RULES.len(), "two rules share an id");
    for rule in RULES {
        assert!(DOMAINS.iter().any(|(id, _)| *id == rule.domain), "{}", rule.id);
        for technique in rule.mitre {
            assert!(TECHNIQUES.iter().any(|t| t.id == *technique), "{} cites {technique}", rule.id);
        }
        assert!(rule.kql.is_empty() || !kql(rule.kql).is_empty(), "{} cites the query {}", rule.id, rule.kql);
    }
    for path in PATHS {
        for step in path.steps {
            for rule in step.rules {
                assert!(RULES.iter().any(|r| r.id == *rule), "{} cites {rule}", path.id);
            }
        }
    }
    // Every source a rule can ask for has a name.
    let answer = run("{}", "pt");
    for finding in answer.get("findings").items() {
        let source = finding.get("source").as_str().unwrap();
        assert!(SOURCES.iter().any(|(id, _)| *id == source), "{source}");
    }
    assert!(SOURCES.iter().any(|(id, _)| *id == "directory"));
    assert_eq!(RULES.len(), 43);
}

#[test]
fn the_tactics_show_where_the_tenant_is_exposed() {
    let answer = run(EXPOSED, "en");
    let tactic = |id: &str| answer.get("tactics").items().iter().find(|t| t.get("id").as_str() == Some(id)).unwrap().clone();
    assert_eq!(tactic("credential-access").get("name").as_str(), Some("Credential Access"));
    assert!(tactic("initial-access").get("exposed").as_f64().unwrap() >= 5.0);
    assert!(tactic("exfiltration").get("techniques").items().iter().any(|t| t.get("id").as_str() == Some("T1567.002") && t.get("exposed").as_bool() == Some(true)));
    let safe = run(HARDENED, "en");
    assert!(safe.get("tactics").items().iter().all(|t| t.get("exposed").as_f64() == Some(0.0)));
}

/// The state of each technique of the matrix, by id.
fn techniques(answer: &Value) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for tactic in answer.get("tactics").items() {
        for technique in tactic.get("techniques").items() {
            out.push((technique.get("id").as_str().unwrap().to_string(), technique.get("status").as_str().unwrap().to_string()));
        }
    }
    out
}

#[test]
fn a_technique_nobody_evaluated_is_not_drawn_as_covered() {
    // Nothing was read: no technique is exposed, and none is covered either.
    let nothing = techniques(&run("{}", "pt"));
    assert!(!nothing.is_empty());
    assert!(nothing.iter().all(|(_, status)| status == "unknown"), "{nothing:?}");
    let exposed = techniques(&run(EXPOSED, "pt"));
    assert!(exposed.iter().any(|(id, status)| id == "T1567.002" && status == "exposed"));
    let safe = techniques(&run(HARDENED, "pt"));
    assert!(safe.iter().all(|(_, status)| status == "covered"), "{safe:?}");
    // One rule read and in place, the others of the tactic unread: only its technique is covered.
    let partly = techniques(&run(r#"{"simulations":{"last90":2}}"#, "pt"));
    assert_eq!(partly.iter().filter(|(_, status)| status == "covered").count(), 1, "{partly:?}");
    assert!(partly.iter().all(|(_, status)| status != "exposed"));
}

/// One Conditional Access policy the way the portal describes it: active, for everybody and
/// everything, asking for nothing, unless `members` say otherwise (they come first, so they win).
fn policy(members: &str) -> String {
    format!(r#"{{{members},"state":"enabled","allUsers":true,"allApps":true,"narrowed":false,"controls":[],"strength":"","signInRisk":[],"userRisk":[],"clients":["all"],"flows":[],"roles":[]}}"#)
}

/// The facts of a tenant that has these policies and `rest` (other members, starting with a comma).
fn tenant(policies: &[String], rest: &str) -> String {
    format!(r#"{{"ca":[{}]{rest}}}"#, policies.join(","))
}

fn finding<'a>(answer: &'a Value, id: &str) -> &'a Value {
    answer.get("findings").items().iter().find(|f| f.get("id").as_str() == Some(id)).unwrap()
}

/// The answer of one rule for a tenant with these policies.
fn judged(policies: &[String], rest: &str, id: &str) -> String {
    status(&run(&tenant(policies, rest), "pt"), id).to_string()
}

#[test]
fn a_device_or_mfa_grant_does_not_require_the_device() {
    let grant = |members: &str| judged(&[policy(members)], "", "compliant-device");
    // "Compliant device OR hybrid joined OR MFA": an MFA relayed by a page in the middle satisfies it.
    assert_eq!(grant(r#""controls":["compliantDevice","domainJoinedDevice","mfa"],"operator":"OR""#), "fail");
    assert_eq!(grant(r#""controls":["compliantDevice","domainJoinedDevice","mfa"],"operator":"AND""#), "pass");
    // Every way to satisfy the OR is a device.
    assert_eq!(grant(r#""controls":["compliantDevice","domainJoinedDevice"],"operator":"OR""#), "pass");
    assert_eq!(grant(r#""controls":["compliantDevice"]"#), "pass");
    // An authentication strength, terms of use or a custom control in the OR stand in for the device too.
    assert_eq!(grant(r#""controls":["compliantDevice"],"strength":"mfa","operator":"OR""#), "fail");
    assert_eq!(grant(r#""controls":["compliantDevice"],"extras":1,"operator":"OR""#), "fail");
    assert_eq!(grant(r#""controls":["compliantDevice"],"extras":1,"operator":"AND""#), "pass");
    // A fact that does not say how the controls combine is read the strict way.
    assert_eq!(grant(r#""controls":["compliantDevice","mfa"]"#), "fail");

    // The adversary-in-the-middle path stays open, and the evidence says why.
    let weak = EXPOSED.replacen(r#""ca": ["#, &format!(r#""ca": [{},"#, policy(r#""controls":["compliantDevice","domainJoinedDevice","mfa"],"operator":"OR""#)), 1);
    let answer = run(&weak, "en");
    assert_eq!(status(&answer, "compliant-device"), "fail");
    assert_eq!(path(&answer, "aitm"), "open");
    let evidence = finding(&answer, "compliant-device").get("evidence").as_str().unwrap();
    assert!(evidence.contains("accepted instead of the device: 1."), "{evidence}");
    assert!(evidence.ends_with("only a part: 0."), "{evidence}");
    let strict = EXPOSED.replacen(r#""ca": ["#, &format!(r#""ca": [{},"#, policy(r#""controls":["compliantDevice","domainJoinedDevice","mfa"],"operator":"AND""#)), 1);
    assert_eq!(path(&run(&strict, "en"), "aitm"), "blocked");
}

#[test]
fn the_four_kinds_of_client_listed_one_by_one_are_all_of_them() {
    let four = policy(r#""controls":["mfa"],"clients":["browser","mobileAppsAndDesktopClients","exchangeActiveSync","other"]"#);
    assert_eq!(judged(std::slice::from_ref(&four), "", "mfa-all"), "pass");
    assert_eq!(judged(&[four], "", "mfa-admins"), "pass");
    // Browsers and modern clients are every client only when the legacy ones cannot sign in at all.
    let modern = policy(r#""controls":["mfa"],"clients":["browser","mobileAppsAndDesktopClients"]"#);
    assert_eq!(judged(std::slice::from_ref(&modern), "", "mfa-all"), "fail");
    assert_eq!(judged(std::slice::from_ref(&modern), r#","legacyBlock":"no""#, "mfa-all"), "fail");
    assert_eq!(judged(std::slice::from_ref(&modern), r#","legacyBlock":"exceptions""#, "mfa-all"), "fail");
    assert_eq!(judged(std::slice::from_ref(&modern), r#","legacyBlock":"yes""#, "mfa-all"), "pass");
    assert_eq!(judged(&[modern], r#","legacyBlock":"yes""#, "mfa-admins"), "pass");
    assert_eq!(judged(&[policy(r#""controls":["mfa"],"clients":["browser"]"#)], r#","legacyBlock":"yes""#, "mfa-all"), "fail");
}

#[test]
fn a_policy_for_everybody_that_excludes_many_is_not_for_everybody() {
    let excluding = |excluded: &str| policy(&format!(r#""controls":["mfa"],"excluded":{excluded}"#));
    let mfa = |excluded: &str, id: &str| judged(&[excluding(excluded)], "", id);
    // The two emergency access accounts, named or inside a group, are what Microsoft tells to exclude.
    assert_eq!(mfa(r#"{"users":2,"groups":0,"roles":0,"guests":[],"apps":0,"members":0}"#, "mfa-all"), "pass");
    assert_eq!(mfa(r#"{"users":0,"groups":1,"roles":0,"guests":[],"apps":0,"members":2}"#, "mfa-all"), "pass");
    assert_eq!(mfa(r#"{"users":0,"groups":1,"roles":0,"guests":[],"apps":0,"members":2}"#, "mfa-admins"), "pass");
    // More than that, and the policy has a hole.
    for id in ["mfa-all", "mfa-admins"] {
        assert_eq!(mfa(r#"{"users":0,"groups":1,"roles":0,"guests":[],"apps":0,"members":300}"#, id), "fail", "{id}");
        assert_eq!(mfa(r#"{"users":3,"groups":0,"roles":0,"guests":[],"apps":0,"members":0}"#, id), "fail", "{id}");
        assert_eq!(mfa(r#"{"users":1,"groups":1,"roles":0,"guests":[],"apps":0,"members":2}"#, id), "fail", "{id}");
        assert_eq!(mfa(r#"{"users":0,"groups":0,"roles":1,"guests":[],"apps":0,"members":0}"#, id), "fail", "{id}");
        assert_eq!(mfa(r#"{"users":0,"groups":0,"roles":0,"guests":[],"apps":1,"members":0}"#, id), "fail", "{id}");
    }
    let answer = run(&tenant(&[excluding(r#"{"users":0,"groups":1,"roles":0,"guests":[],"apps":0,"members":300}"#)], ""), "pt");
    let evidence = finding(&answer, "mfa-all").get("evidence").as_str().unwrap();
    assert!(evidence.contains("somente relatório: 0."), "{evidence}");
    assert!(evidence.ends_with("que os cubra): 1."), "{evidence}");

    // A group nobody could count: the control is not answered, and it says which read is missing.
    let unsure = run(&tenant(&[excluding(r#"{"users":0,"groups":1,"roles":0,"guests":[],"apps":0,"members":null}"#)], ""), "en");
    for id in ["mfa-all", "mfa-admins"] {
        assert_eq!(status(&unsure, id), "unknown", "{id}");
        assert_eq!(finding(&unsure, id).get("source").as_str(), Some("directory"));
        assert_eq!(finding(&unsure, id).get("sourceName").as_str(), Some("Accounts behind the groups and the roles"));
    }
    assert!(unsure.at("coverage.missing").items().iter().any(|m| m.get("source").as_str() == Some("directory")));
    // Another policy that is whole answers the control whatever the first one hides.
    let both = [excluding(r#"{"users":0,"groups":1,"roles":0,"guests":[],"apps":0,"members":null}"#), policy(r#""controls":["mfa"]"#)];
    assert_eq!(judged(&both, "", "mfa-all"), "pass");

    // Guests left out count against the policy, unless another one asks the same kinds of guest for MFA.
    let no_guests = excluding(r#"{"users":0,"groups":0,"roles":0,"guests":["b2bCollaborationGuest","internalGuest"],"apps":0,"members":0}"#);
    assert_eq!(judged(std::slice::from_ref(&no_guests), "", "mfa-all"), "fail");
    assert_eq!(judged(std::slice::from_ref(&no_guests), "", "mfa-admins"), "fail");
    let for_guests = policy(r#""controls":["mfa"],"allUsers":false,"guests":["internalGuest","b2bCollaborationGuest","b2bCollaborationMember"]"#);
    assert_eq!(judged(&[no_guests.clone(), for_guests], "", "mfa-all"), "pass");
    let some_guests = policy(r#""controls":["mfa"],"allUsers":false,"guests":["b2bCollaborationGuest"]"#);
    assert_eq!(judged(&[no_guests.clone(), some_guests], "", "mfa-all"), "fail");
    let guests_one_app = policy(r#""controls":["mfa"],"allUsers":false,"allApps":false,"guests":["internalGuest","b2bCollaborationGuest"]"#);
    assert_eq!(judged(&[no_guests.clone(), guests_one_app], "", "mfa-all"), "fail");
    let guests_report_only = policy(r#""state":"report","controls":["mfa"],"allUsers":false,"guests":["internalGuest","b2bCollaborationGuest"]"#);
    assert_eq!(judged(&[no_guests, guests_report_only], "", "mfa-all"), "fail");
}

#[test]
fn exclusions_count_for_the_administrators_and_for_the_devices_too() {
    let admins = |members: &str| judged(&[policy(&format!(r#""strength":"phishing-resistant",{members}"#))], "", "phishing-resistant-admins");
    assert_eq!(admins(r#""excluded":{"users":2,"groups":0,"roles":0,"guests":[],"apps":0,"members":0}"#), "pass");
    assert_eq!(admins(r#""excluded":{"users":3,"groups":0,"roles":0,"guests":[],"apps":0,"members":0}"#), "fail");
    assert_eq!(admins(r#""excluded":{"users":0,"groups":2,"roles":0,"guests":[],"apps":0,"members":40}"#), "fail");
    assert_eq!(admins(r#""excluded":{"users":0,"groups":0,"roles":0,"guests":["b2bCollaborationGuest"],"apps":0,"members":0}"#), "fail");
    assert_eq!(admins(r#""excluded":{"users":0,"groups":0,"roles":0,"guests":[],"apps":1,"members":0}"#), "fail");
    assert_eq!(admins(r#""excluded":{"users":0,"groups":1,"roles":0,"guests":[],"apps":0}"#), "unknown");
    // Plain MFA accepted in place of the phishing-resistant strength is not phishing-resistant.
    assert_eq!(admins(r#""controls":["mfa"],"operator":"OR""#), "fail");
    assert_eq!(admins(r#""extras":1,"operator":"OR""#), "fail");
    assert_eq!(admins(r#""operator":"OR""#), "pass");

    let device = |excluded: &str| judged(&[policy(&format!(r#""controls":["compliantDevice"],"excluded":{excluded}"#))], "", "compliant-device");
    assert_eq!(device(r#"{"users":0,"groups":1,"roles":0,"guests":[],"apps":0,"members":300}"#), "fail");
    assert_eq!(device(r#"{"users":0,"groups":1,"roles":0,"guests":[],"apps":0,"members":1}"#), "pass");
    assert_eq!(device(r#"{"users":0,"groups":0,"roles":0,"guests":[],"apps":2,"members":0}"#), "fail");
    assert_eq!(device(r#"{"users":0,"groups":1,"roles":0,"guests":[],"apps":0}"#), "unknown");
    // The computers of the guests are not this tenant's to manage.
    assert_eq!(device(r#"{"users":0,"groups":0,"roles":0,"guests":["b2bCollaborationGuest"],"apps":0,"members":0}"#), "pass");
}

#[test]
fn terms_of_use_accepted_instead_of_mfa_are_not_mfa() {
    let mfa = |members: &str| judged(&[policy(members)], "", "mfa-all");
    assert_eq!(mfa(r#""controls":["mfa"],"operator":"OR","extras":1"#), "fail");
    assert_eq!(mfa(r#""controls":["mfa"],"operator":"AND","extras":1"#), "pass");
    assert_eq!(mfa(r#""controls":["mfa"],"operator":"OR","extras":0"#), "pass");
}

#[test]
fn legacy_authentication_is_judged_once_by_the_portal() {
    let legacy = |rest: &str| judged(&[], rest, "legacy-auth");
    assert_eq!(legacy(r#","legacyBlock":"yes""#), "pass");
    // The same reading as the Conditional Access report: blocked for everybody, emergency accounts aside.
    assert_eq!(legacy(r#","legacyBlock":"exceptions""#), "pass");
    assert_eq!(legacy(r#","legacyBlock":"partial""#), "fail");
    assert_eq!(legacy(r#","legacyBlock":"no""#), "fail");
    assert_eq!(legacy(r#","legacyBlock":"no","securityDefaults":true"#), "pass");
    // The policies came, the verdict did not: the engine does not guess it from the policies.
    let block = policy(r#""controls":["block"],"clients":["exchangeActiveSync","other"]"#);
    let answer = run(&tenant(std::slice::from_ref(&block), ""), "en");
    assert_eq!(status(&answer, "legacy-auth"), "unknown");
    assert_eq!(finding(&answer, "legacy-auth").get("source").as_str(), Some("ca"));
    // What the policies do block shows in the evidence.
    let partial = run(&tenant(&[policy(r#""controls":["block"],"clients":["exchangeActiveSync"],"allUsers":false"#), block], r#","legacyBlock":"partial""#), "en");
    assert!(finding(&partial, "legacy-auth").get("evidence").as_str().unwrap().ends_with("block only a part: 2."));
    // With the legacy clients open, the spray path is not closed by this step.
    let open = EXPOSED.replacen(r#""legacyBlock": "no""#, r#""legacyBlock": "partial""#, 1);
    assert_eq!(path(&run(&open, "pt"), "spray"), "open");
}

#[test]
fn a_risk_policy_for_a_pilot_group_reacts_to_nobody_else() {
    let sign_in = |members: &str| judged(&[policy(&format!(r#""signInRisk":["high"],"controls":["mfa"],{members}"#))], "", "risk-sign-in");
    assert_eq!(sign_in(r#""narrowed":false"#), "pass");
    assert_eq!(sign_in(r#""allUsers":false"#), "fail");
    assert_eq!(sign_in(r#""allApps":false"#), "fail");
    assert_eq!(sign_in(r#""narrowed":true"#), "fail");
    assert_eq!(sign_in(r#""clients":["browser"]"#), "fail");
    assert_eq!(sign_in(r#""excluded":{"users":0,"groups":1,"roles":0,"guests":[],"apps":0,"members":300}"#), "fail");
    assert_eq!(sign_in(r#""excluded":{"users":0,"groups":1,"roles":0,"guests":[],"apps":0,"members":2}"#), "pass");
    assert_eq!(sign_in(r#""excluded":{"users":0,"groups":0,"roles":0,"guests":["b2bCollaborationGuest"],"apps":0,"members":0}"#), "pass");
    assert_eq!(sign_in(r#""excluded":{"users":0,"groups":1,"roles":0,"guests":[],"apps":0}"#), "unknown");
    // Both risk conditions in one policy: it applies only when both are met.
    assert_eq!(sign_in(r#""userRisk":["high"]"#), "fail");

    let user = |members: &str| judged(&[policy(&format!(r#""userRisk":["high"],{members}"#))], "", "risk-user");
    assert_eq!(user(r#""controls":["mfa","passwordChange"],"operator":"AND""#), "pass");
    assert_eq!(user(r#""controls":["block"]"#), "pass");
    // The risk remediation control, by its name and by the name it has for callers that do not ask for new members.
    assert_eq!(user(r#""controls":["riskRemediation"],"strength":"mfa","operator":"AND""#), "pass");
    assert_eq!(user(r#""controls":["unknownFutureValue"],"strength":"mfa","operator":"AND""#), "pass");
    assert_eq!(user(r#""controls":["mfa"]"#), "fail");
    assert_eq!(user(r#""controls":["block"],"allUsers":false"#), "fail");
    assert_eq!(user(r#""controls":["block"],"signInRisk":["high"]"#), "fail");

    // A pilot policy does not close the device code path.
    let pilot = EXPOSED.replacen(r#""ca": ["#, &format!(r#""ca": [{},"#, policy(r#""signInRisk":["high"],"controls":["mfa"],"allUsers":false"#)), 1);
    assert_eq!(path(&run(&pilot, "pt"), "device-code"), "open");
    let whole = EXPOSED.replacen(r#""ca": ["#, &format!(r#""ca": [{},"#, policy(r#""signInRisk":["high"],"controls":["mfa"]"#)), 1);
    assert_eq!(path(&run(&whole, "pt"), "device-code"), "blocked");
}

#[test]
fn the_device_code_block_has_to_be_for_every_application() {
    let block = |members: &str| judged(&[policy(&format!(r#""controls":["block"],"flows":["deviceCodeFlow"],{members}"#))], "", "device-code");
    assert_eq!(block(r#""narrowed":false"#), "pass");
    assert_eq!(block(r#""allApps":false"#), "fail");
    assert_eq!(block(r#""allUsers":false"#), "fail");
    assert_eq!(block(r#""narrowed":true"#), "fail");
    assert_eq!(block(r#""excluded":{"users":0,"groups":0,"roles":0,"guests":[],"apps":1,"members":0}"#), "fail");
    // The rooms and kiosks that need the flow are excluded by design.
    assert_eq!(block(r#""excluded":{"users":0,"groups":1,"roles":0,"guests":[],"apps":0,"members":40}"#), "pass");
}

#[test]
fn global_administrators_count_who_can_activate_the_role() {
    let admins = |roles: &str| run(&format!(r#"{{"roles":{roles}}}"#), "pt");
    assert_eq!(status(&admins(r#"{"globalAdmins":3,"globalAdminsEligible":1}"#), "global-admins"), "pass");
    // Who is only eligible was not read: three may be thirty.
    let unread = admins(r#"{"globalAdmins":3}"#);
    assert_eq!(status(&unread, "global-admins"), "unknown");
    assert_eq!(finding(&unread, "global-admins").get("source").as_str(), Some("pim"));
    // Too many is too many, whatever else there is.
    assert_eq!(status(&admins(r#"{"globalAdmins":6}"#), "global-admins"), "fail");
    assert_eq!(status(&admins(r#"{"globalAdmins":1,"globalAdminsEligible":0}"#), "global-admins"), "fail");
    let many = admins(r#"{"globalAdmins":9,"globalAdminsEligible":6}"#);
    assert!(finding(&many, "global-admins").get("evidence").as_str().unwrap().starts_with("9 contas com a função Global Administrator, ativa ou elegível no PIM"));
    // The roles were read and the accounts behind them were not: that is the read to name.
    let behind = admins(r#"{"privilegedActive":4,"servicePrincipalsPrivileged":0}"#);
    for id in ["global-admins", "admins-synced"] {
        assert_eq!(status(&behind, id), "unknown", "{id}");
        assert_eq!(finding(&behind, id).get("source").as_str(), Some("directory"), "{id}");
    }
    assert_eq!(finding(&run("{}", "pt"), "global-admins").get("source").as_str(), Some("roles"));
    // Standing access names the read that is missing.
    assert_eq!(finding(&admins(r#"{"privilegedActive":4}"#), "standing-access").get("source").as_str(), Some("pim"));
    assert_eq!(finding(&admins(r#"{"privilegedEligible":4}"#), "standing-access").get("source").as_str(), Some("roles"));
}

#[test]
fn one_eligible_role_does_not_stand_for_forty_that_are_always_on() {
    let access = |active: u32, eligible: u32| run(&format!(r#"{{"roles":{{"privilegedActive":{active},"privilegedEligible":{eligible}}}}}"#), "pt");
    let mostly_on = access(40, 1);
    assert_eq!(status(&mostly_on, "standing-access"), "fail");
    assert!(finding(&mostly_on, "standing-access").get("evidence").as_str().unwrap().starts_with("40 atribuições privilegiadas ativas e 1 elegíveis no PIM"));
    assert_eq!(status(&access(14, 0), "standing-access"), "fail");
    // The two emergency accounts keep the role on, and an activation in use shows as active for some hours.
    assert_eq!(status(&access(2, 0), "standing-access"), "pass");
    assert_eq!(status(&access(5, 9), "standing-access"), "pass");
}

#[test]
fn a_sample_that_was_cut_short_does_not_clear_the_tenant() {
    let spray = |sign_ins: &str| status(&run(&format!(r#"{{"signIns":{sign_ins}}}"#), "pt"), "password-spray").to_string();
    assert_eq!(spray(r#"{"sprayIps":0,"sprayTopUsers":0,"invalidPassword":40,"days":7,"capped":false}"#), "pass");
    assert_eq!(spray(r#"{"sprayIps":0,"sprayTopUsers":0,"invalidPassword":5000,"days":7,"capped":true}"#), "unknown");
    assert_eq!(spray(r#"{"sprayIps":1,"sprayTopUsers":30,"invalidPassword":5000,"days":7,"capped":true}"#), "fail");

    let simulation = |simulations: &str| status(&run(&format!(r#"{{"simulations":{simulations}}}"#), "pt"), "phishing-simulation").to_string();
    assert_eq!(simulation(r#"{"last90":0}"#), "fail");
    assert_eq!(simulation(r#"{"last90":0,"capped":true}"#), "unknown");
    assert_eq!(simulation(r#"{"last90":1,"capped":true}"#), "pass");

    let queue = run(r#"{"defender":{"incidentsHigh":0,"incidentsUnassigned":2,"incidentsStale":0,"capped":true}}"#, "pt");
    assert_eq!(status(&queue, "incidents-high"), "unknown");
    assert_eq!(status(&queue, "incidents-unassigned"), "fail");
    assert_eq!(status(&queue, "incidents-stale"), "unknown");
    assert_eq!(finding(&queue, "incidents-high").get("source").as_str(), Some("defender"));

    // Applications that were flagged and could not be identified.
    let apps = run(r#"{"apps":{"tier0":0,"tier0Names":[],"dataAccess":1,"dataNames":["Backup"],"riskyGrants":0,"unidentified":3}}"#, "pt");
    assert_eq!(status(&apps, "app-tier0"), "unknown");
    assert_eq!(status(&apps, "app-data"), "fail");
    assert_eq!(status(&apps, "risky-grants"), "unknown");
    let named = run(r#"{"apps":{"tier0":0,"tier0Names":[],"dataAccess":0,"dataNames":[],"riskyGrants":0,"unidentified":0}}"#, "pt");
    assert_eq!(status(&named, "app-tier0"), "pass");
}

#[test]
fn an_apple_token_that_apple_refuses_fails_whatever_its_date() {
    let tokens = |intune: &str| run(&format!(r#"{{"intune":{intune}}}"#), "pt");
    assert_eq!(status(&tokens(r#"{"apnsDays":200,"vppMinDays":300,"vppInvalid":0}"#), "apple-tokens"), "pass");
    let refused = tokens(r#"{"apnsDays":200,"vppMinDays":300,"vppInvalid":1}"#);
    assert_eq!(status(&refused, "apple-tokens"), "fail");
    assert_eq!(finding(&refused, "apple-tokens").get("severity").as_str(), Some("high"));
    assert!(finding(&refused, "apple-tokens").get("evidence").as_str().unwrap().ends_with("outro MDM): 1."));
    // A refused token with no date at all still fails, and no template is left unfilled.
    let undated = tokens(r#"{"vppInvalid":2}"#);
    assert_eq!(status(&undated, "apple-tokens"), "fail");
    assert!(!undated.to_json().contains("{0}") && !undated.to_json().contains("{1}"));
    // Intune was read and there is no Apple token: the control does not apply.
    assert_eq!(status(&tokens(r#"{"personalWindowsBlocked":true}"#), "apple-tokens"), "absent");
    // One of the lists of tokens could not be read: a bad token still fails, a good one clears nothing.
    assert_eq!(status(&tokens(r#"{"apnsDays":200,"tokensUnread":true}"#), "apple-tokens"), "unknown");
    assert_eq!(status(&tokens(r#"{"appleTokens":0,"tokensUnread":true}"#), "apple-tokens"), "unknown");
    assert_eq!(status(&tokens(r#"{"apnsDays":3,"tokensUnread":true}"#), "apple-tokens"), "fail");
    assert_eq!(status(&tokens(r#"{"apnsDays":20,"tokensUnread":true}"#), "apple-tokens"), "fail");
    assert_eq!(status(&run("{}", "pt"), "apple-tokens"), "unknown");
}

#[test]
fn a_tenant_of_unknown_kind_is_not_waved_through_on_synchronization() {
    // Whether the tenant synchronizes was not read: the two controls are not collected, not skipped.
    let unread = run(r#"{"sync":{"passwordHashSync":false,"blockHardMatch":false}}"#, "en");
    for id in ["hash-sync", "hard-match"] {
        assert_eq!(status(&unread, id), "unknown", "{id}");
        assert_eq!(finding(&unread, id).get("source").as_str(), Some("sync"));
    }
    let hybrid = run(r#"{"org":{"hybrid":true},"sync":{"passwordHashSync":false,"blockHardMatch":true}}"#, "en");
    assert_eq!(status(&hybrid, "hash-sync"), "fail");
    assert_eq!(status(&hybrid, "hard-match"), "pass");
}

#[test]
fn the_techniques_cited_say_what_the_control_is_about() {
    let answer = run(r#"{"org":{"hybrid":true},"sync":{"passwordHashSync":false},"intune":{"personalWindowsBlocked":false}}"#, "en");
    let cited = |id: &str| finding(&answer, id).get("mitre").items().iter().map(|t| format!("{} {} [{}]", t.get("id").as_str().unwrap(), t.get("name").as_str().unwrap(), t.get("tactic").as_str().unwrap())).collect::<Vec<_>>();
    // Registering a device of one's own is a way to stay, not a stolen account.
    assert_eq!(cited("personal-enrollment"), ["T1098.005 Account Manipulation: Device Registration [persistence]"]);
    // Without hash synchronization nobody notices a password of the tenant in a leak, which is what credential stuffing uses.
    assert_eq!(cited("hash-sync"), ["T1110.004 Brute Force: Credential Stuffing [credential-access]"]);
}

#[test]
fn bad_input_is_answered_with_an_error() {
    assert!(parse(&analyze("{")).unwrap().get("error").as_str().is_some());
    assert!(parse(&analyze("")).unwrap().get("error").as_str().is_some());
    // Facts of the wrong kind are read as not collected, never as a crash.
    let answer = run(r#"{"ca":"x","mfa":[1,2],"roles":{"globalAdmins":"many"},"sharepoint":7,"apps":{"tier0":1,"tier0Names":"x"}}"#, "pt");
    assert_eq!(status(&answer, "global-admins"), "unknown");
    assert_eq!(status(&answer, "mfa-registration"), "unknown");
}

#[test]
fn a_strength_that_one_factor_satisfies_is_not_mfa() {
    let mfa = |members: &str| judged(&[policy(members)], "", "mfa-all");
    assert_eq!(mfa(r#""strength":"mfa""#), "pass");
    assert_eq!(mfa(r#""strength":"passwordless""#), "pass");
    // The tenant made a strength that a password satisfies, or nobody could read what it asks for.
    assert_eq!(mfa(r#""strength":"none""#), "fail");
    assert_eq!(mfa(r#""strength":"unknown""#), "fail");
    // In an OR it is a way around the MFA of the same policy; in an AND the MFA is still required.
    assert_eq!(mfa(r#""controls":["mfa"],"strength":"none","operator":"OR""#), "fail");
    assert_eq!(mfa(r#""controls":["mfa"],"strength":"none","operator":"AND""#), "pass");
    // And a way around the device.
    assert_eq!(judged(&[policy(r#""controls":["compliantDevice"],"strength":"none","operator":"OR""#)], "", "compliant-device"), "fail");
}
