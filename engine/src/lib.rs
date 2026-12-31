//! Microsoft 365 tenant analysis and local processing of report tables.
//!
//! The portal collects facts from Microsoft Graph and hands them over as JSON. The engine answers
//! with the findings, a score for each domain, the attack paths those findings form together and
//! the coverage by MITRE ATT&CK tactic. Nothing here talks to the network or keeps state.

pub mod catalog;
mod facets;
pub mod json;
mod ranks;
pub mod rules;
mod table;

use catalog::{DOMAINS, PATHS, SOURCES, TACTICS, TECHNIQUES};
use json::{obj, Value};
use rules::{Lang, Outcome, Rule, Severity, L, RULES};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Status {
    Pass,
    Fail,
    Unknown,
    Skip,
}

impl Status {
    fn id(self) -> &'static str {
        match self {
            Status::Pass => "pass",
            Status::Fail => "fail",
            Status::Unknown => "unknown",
            Status::Skip => "skip",
        }
    }
}

struct Checked {
    rule: &'static Rule,
    status: Status,
    severity: Severity,
    evidence: Vec<String>,
    source: &'static str,
}

fn check(rule: &'static Rule, facts: &Value) -> Checked {
    let (status, severity, evidence, source) = match (rule.check)(facts) {
        Outcome::Pass => (Status::Pass, rule.severity, vec![], ""),
        Outcome::Fail(evidence) => (Status::Fail, rule.severity, evidence, ""),
        Outcome::FailAs(severity, evidence) => (Status::Fail, severity, evidence, ""),
        Outcome::Unknown(source) => (Status::Unknown, rule.severity, vec![], source),
        Outcome::Skip => (Status::Skip, rule.severity, vec![], ""),
    };
    Checked { rule, status, severity, evidence, source }
}

fn fill(template: &str, values: &[String]) -> String {
    let mut text = template.to_string();
    for (index, value) in values.iter().enumerate() {
        text = text.replace(&format!("{{{}}}", index), value);
    }
    text
}

fn label(table: &'static [(&'static str, L)], id: &str, lang: Lang) -> &'static str {
    table.iter().find(|(key, _)| *key == id).map(|(_, text)| text.get(lang)).unwrap_or("")
}

/// A rule is worth the weight of its severity. An exposed rule loses the weight of the severity
/// it was found with, so a rule that is nearly met keeps part of its value.
fn score<'a>(checks: impl Iterator<Item = &'a Checked>) -> Option<f64> {
    let (mut earned, mut possible) = (0.0, 0.0);
    for c in checks {
        let worth = c.rule.severity.weight();
        match c.status {
            Status::Pass => {
                earned += worth;
                possible += worth;
            }
            Status::Fail => {
                earned += worth - c.severity.weight().min(worth);
                possible += worth;
            }
            _ => {}
        }
    }
    if possible > 0.0 {
        Some((100.0 * earned / possible).round())
    } else {
        None
    }
}

fn level(score: Option<f64>) -> &'static str {
    match score {
        None => "unknown",
        Some(s) if s >= 85.0 => "strong",
        Some(s) if s >= 70.0 => "good",
        Some(s) if s >= 50.0 => "exposed",
        Some(_) => "critical",
    }
}

fn techniques(ids: &[&str], lang: Lang) -> Value {
    Value::Arr(
        ids.iter()
            .filter_map(|id| TECHNIQUES.iter().find(|t| t.id == *id))
            .map(|t| obj(vec![("id", t.id.into()), ("name", t.name.into()), ("tactic", t.tactic.into()), ("tacticName", label(TACTICS, t.tactic, lang).into())]))
            .collect(),
    )
}

fn finding(c: &Checked, lang: Lang) -> Value {
    let evidence = match c.status {
        Status::Fail => fill(c.rule.fail.get(lang), &c.evidence),
        _ => String::new(),
    };
    obj(vec![
        ("id", c.rule.id.into()),
        ("domain", c.rule.domain.into()),
        ("domainName", label(DOMAINS, c.rule.domain, lang).into()),
        ("severity", c.severity.id().into()),
        ("status", c.status.id().into()),
        ("title", c.rule.title.get(lang).into()),
        ("evidence", evidence.into()),
        ("attack", c.rule.attack.get(lang).into()),
        ("detect", c.rule.detect.get(lang).into()),
        ("fix", c.rule.fix.get(lang).into()),
        ("kql", catalog::kql(c.rule.kql).into()),
        ("mitre", techniques(c.rule.mitre, lang)),
        ("source", c.source.into()),
        ("sourceName", label(SOURCES, c.source, lang).into()),
    ])
}

fn paths(checks: &[Checked], lang: Lang) -> Value {
    let find = |id: &str| checks.iter().find(|c| c.rule.id == id);
    let mut out: Vec<(u8, Severity, Value)> = Vec::new();
    'paths: for path in PATHS {
        let mut steps = Vec::new();
        let (mut closed, mut unknown) = (false, false);
        for step in path.steps {
            let related: Vec<&Checked> = step.rules.iter().filter_map(|id| find(id)).filter(|c| c.status != Status::Skip).collect();
            let status = if step.rules.is_empty() {
                "premise"
            } else if related.is_empty() {
                continue 'paths; // nothing in this step applies to the tenant
            } else if related.iter().any(|c| c.status == Status::Fail) {
                "open"
            } else if related.iter().any(|c| c.status == Status::Unknown) {
                unknown = true;
                "unknown"
            } else {
                closed = true;
                "closed"
            };
            let rules: Vec<Value> = related.iter().map(|c| obj(vec![("id", c.rule.id.into()), ("title", c.rule.title.get(lang).into()), ("status", c.status.id().into())])).collect();
            steps.push(obj(vec![("text", step.text.get(lang).into()), ("status", status.into()), ("rules", Value::Arr(rules))]));
        }
        let (order, status) = if closed {
            (2, "blocked")
        } else if unknown {
            (1, "possible")
        } else {
            (0, "open")
        };
        out.push((
            order,
            path.severity,
            obj(vec![
                ("id", path.id.into()),
                ("status", status.into()),
                ("severity", path.severity.id().into()),
                ("title", path.title.get(lang).into()),
                ("outcome", path.outcome.get(lang).into()),
                ("cut", path.cut.get(lang).into()),
                ("steps", Value::Arr(steps)),
            ]),
        ));
    }
    out.sort_by(|a, b| a.0.cmp(&b.0).then(b.1.cmp(&a.1)));
    Value::Arr(out.into_iter().map(|(_, _, value)| value).collect())
}

fn tactics(checks: &[Checked], lang: Lang) -> Value {
    Value::Arr(
        TACTICS
            .iter()
            .map(|(tactic, name)| {
                let (mut exposed, mut covered, mut unknown) = (0usize, 0usize, 0usize);
                // For each technique: whether a rule that cites it is exposed, and whether one is in place.
                let mut list: Vec<(&str, &str, bool, bool)> = Vec::new();
                for c in checks {
                    let here: Vec<_> = c.rule.mitre.iter().filter_map(|id| TECHNIQUES.iter().find(|t| t.id == *id && t.tactic == *tactic)).collect();
                    if here.is_empty() {
                        continue;
                    }
                    match c.status {
                        Status::Fail => exposed += 1,
                        Status::Pass => covered += 1,
                        Status::Unknown => unknown += 1,
                        Status::Skip => continue,
                    }
                    for t in here {
                        let (open, held) = (c.status == Status::Fail, c.status == Status::Pass);
                        match list.iter_mut().find(|(id, _, _, _)| *id == t.id) {
                            Some(entry) => {
                                entry.2 |= open;
                                entry.3 |= held;
                            }
                            None => list.push((t.id, t.name, open, held)),
                        }
                    }
                }
                // A technique whose rules were all left unanswered is neither exposed nor covered:
                // it was not evaluated, and the page must not draw it as safe.
                let list: Vec<Value> = list
                    .into_iter()
                    .map(|(id, name, open, held)| {
                        let status = if open { "exposed" } else if held { "covered" } else { "unknown" };
                        obj(vec![("id", id.into()), ("name", name.into()), ("exposed", open.into()), ("status", status.into())])
                    })
                    .collect();
                obj(vec![
                    ("id", (*tactic).into()),
                    ("name", name.get(lang).into()),
                    ("exposed", exposed.into()),
                    ("covered", covered.into()),
                    ("unknown", unknown.into()),
                    ("techniques", Value::Arr(list)),
                ])
            })
            .collect(),
    )
}

/// Reads `{"lang": "pt-BR", "facts": {...}}` and answers with the analysis, as JSON.
pub fn analyze(input: &str) -> String {
    let input = match json::parse(input) {
        Ok(value) => value,
        Err(error) => return obj(vec![("error", error.into())]).to_json(),
    };
    let lang = Lang::parse(input.get("lang").as_str().unwrap_or("pt"));
    let facts = input.get("facts");
    let mut checks: Vec<Checked> = RULES.iter().map(|rule| check(rule, facts)).collect();
    checks.retain(|c| c.status != Status::Skip);

    let count = |status: Status| checks.iter().filter(|c| c.status == status).count();
    let by_severity = |severity: Severity| checks.iter().filter(|c| c.status == Status::Fail && c.severity == severity).count();
    let total = score(checks.iter());

    let domains: Vec<Value> = DOMAINS
        .iter()
        .map(|(id, name)| {
            let own = || checks.iter().filter(|c| c.rule.domain == *id);
            let value = score(own());
            obj(vec![
                ("id", (*id).into()),
                ("name", name.get(lang).into()),
                ("score", value.into()),
                ("level", level(value).into()),
                ("pass", own().filter(|c| c.status == Status::Pass).count().into()),
                ("fail", own().filter(|c| c.status == Status::Fail).count().into()),
                ("unknown", own().filter(|c| c.status == Status::Unknown).count().into()),
            ])
        })
        .collect();

    let missing: Vec<Value> = SOURCES
        .iter()
        .filter_map(|(source, name)| {
            let rules = checks.iter().filter(|c| c.status == Status::Unknown && c.source == *source).count();
            (rules > 0).then(|| obj(vec![("source", (*source).into()), ("name", name.get(lang).into()), ("rules", rules.into())]))
        })
        .collect();

    let mut ordered: Vec<&Checked> = checks.iter().collect();
    ordered.sort_by_key(|c| {
        let group = match c.status {
            Status::Fail => 0,
            Status::Unknown => 1,
            _ => 2,
        };
        (group, std::cmp::Reverse(c.severity))
    });

    obj(vec![
        ("engine", VERSION.into()),
        ("lang", match lang { Lang::Pt => "pt", Lang::En => "en", Lang::Es => "es" }.into()),
        ("score", total.into()),
        ("level", level(total).into()),
        ("counts", obj(vec![
            ("critical", by_severity(Severity::Critical).into()),
            ("high", by_severity(Severity::High).into()),
            ("medium", by_severity(Severity::Medium).into()),
            ("low", by_severity(Severity::Low).into()),
            ("fail", count(Status::Fail).into()),
            ("pass", count(Status::Pass).into()),
            ("unknown", count(Status::Unknown).into()),
        ])),
        ("coverage", obj(vec![
            ("rules", checks.len().into()),
            ("evaluated", (count(Status::Pass) + count(Status::Fail)).into()),
            ("missing", Value::Arr(missing)),
        ])),
        ("domains", Value::Arr(domains)),
        ("findings", Value::Arr(ordered.into_iter().map(|c| finding(c, lang)).collect())),
        ("paths", paths(&checks, lang)),
        ("tactics", tactics(&checks, lang)),
    ])
    .to_json()
}

/* ------------------------------------------------------------------ WebAssembly boundary */

/// Reserves `len` bytes for the caller to write the input. Release with `j365_free`.
#[no_mangle]
pub extern "C" fn j365_alloc(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()) as *mut u8
}

/// # Safety
/// `ptr` and `len` must come from `j365_alloc`, or from `j365_analyze` with `len` = 4 + the
/// length written in the first four bytes.
#[no_mangle]
pub unsafe extern "C" fn j365_free(ptr: *mut u8, len: usize) {
    if !ptr.is_null() {
        drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)));
    }
}

/// Analyzes the UTF-8 JSON at `ptr`. The answer starts with its length in four little-endian
/// bytes, followed by the JSON.
///
/// # Safety
/// `ptr` must point to `len` readable bytes.
#[no_mangle]
pub unsafe extern "C" fn j365_analyze(ptr: *const u8, len: usize) -> *mut u8 {
    let bytes = std::slice::from_raw_parts(ptr, len);
    let answer = match std::str::from_utf8(bytes) {
        Ok(text) => analyze(text),
        Err(_) => obj(vec![("error", "the input is not UTF-8".into())]).to_json(),
    };
    let mut out = Vec::with_capacity(4 + answer.len());
    out.extend_from_slice(&(answer.len() as u32).to_le_bytes());
    out.extend_from_slice(answer.as_bytes());
    Box::into_raw(out.into_boxed_slice()) as *mut u8
}
