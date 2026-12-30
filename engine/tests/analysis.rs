use j365_engine::analyze;
use j365_engine::json::{parse, Value};

/// A tenant with every control in place.
const HARDENED: &str = r#"{
  "securityDefaults": false,
  "ca": [
    {"state":"enabled","allUsers":true,"allApps":true,"narrowed":false,"controls":["mfa"],"strength":"","signInRisk":[],"userRisk":[],"clients":["all"],"flows":[],"roles":[]},
    {"state":"enabled","allUsers":false,"allApps":true,"narrowed":false,"controls":[],"strength":"phishing-resistant","signInRisk":[],"userRisk":[],"clients":["all"],"flows":[],"roles":["62e90394-69f5-4237-9190-012177145e10"]},
    {"state":"enabled","allUsers":true,"allApps":true,"narrowed":false,"controls":["block"],"strength":"","signInRisk":[],"userRisk":[],"clients":["exchangeActiveSync","other"],"flows":[],"roles":[]},
    {"state":"enabled","allUsers":true,"allApps":true,"narrowed":false,"controls":["block"],"strength":"","signInRisk":[],"userRisk":[],"clients":["all"],"flows":["deviceCodeFlow"],"roles":[]},
    {"state":"enabled","allUsers":true,"allApps":true,"narrowed":false,"controls":["mfa"],"strength":"","signInRisk":["high","medium"],"userRisk":[],"clients":["all"],"flows":[],"roles":[]},
    {"state":"enabled","allUsers":true,"allApps":true,"narrowed":false,"controls":["passwordChange","mfa"],"strength":"","signInRisk":[],"userRisk":["high"],"clients":["all"],"flows":[],"roles":[]},
    {"state":"enabled","allUsers":true,"allApps":true,"narrowed":true,"controls":["compliantDevice"],"strength":"","signInRisk":[],"userRisk":[],"clients":["all"],"flows":[],"roles":[]}
  ],
  "mfa": {"users": 200, "capable": 198, "admins": 6, "adminsCapable": 6},
  "authMethods": {"fido2":"enabled","microsoftauthenticator":"enabled","sms":"disabled","voice":"disabled"},
  "roles": {"globalAdmins": 3, "globalAdminsSynced": 0, "servicePrincipalsPrivileged": 0, "privilegedActive": 2, "privilegedEligible": 9},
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
    assert_eq!(severity(r#"{"roles":{"globalAdmins":1}}"#, "global-admins"), "medium");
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

#[test]
fn bad_input_is_answered_with_an_error() {
    assert!(parse(&analyze("{")).unwrap().get("error").as_str().is_some());
    assert!(parse(&analyze("")).unwrap().get("error").as_str().is_some());
    // Facts of the wrong kind are read as not collected, never as a crash.
    let answer = run(r#"{"ca":"x","mfa":[1,2],"roles":{"globalAdmins":"many"},"sharepoint":7,"apps":{"tier0":1,"tier0Names":"x"}}"#, "pt");
    assert_eq!(status(&answer, "global-admins"), "unknown");
    assert_eq!(status(&answer, "mfa-registration"), "unknown");
}
