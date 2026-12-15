extern crate alloc;

use alloc::collections::{BTreeMap, BTreeSet};
use core::cmp::Ordering;
use core::fmt;
use std::env;
use std::fs;
use std::io;
use std::path::Path;
use std::process::{Command, Output};

use serde_json::Value;

const BUDGET: &str = "budget.txt";
const LIMITS: &str = "size-limits.txt";
const JUSTFILE: &str = "justfile";
const XTASK_MANIFEST: &str = "xtask/Cargo.toml";
const SCRIPT: &str = "xtask/src/bin/budget.rs";
const PINS: &str = "pins";
const DEPENDENCY: &str = "serde_json = ";
const RULES: [&str; 2] = ["boundaries.yml", "no-comments.yml"];
const SCANNED: [&str; 2] = ["src", "xtask"];
const SOURCE_ROOTS: [&str; 2] = ["src", "xtask/src"];
const RAW_STEPS: &str = "    ast-grep scan --rule boundaries.yml src xtask\n    ast-grep scan --rule no-comments.yml src xtask\n    cargo clippy --workspace --all-targets -- -D warnings\n";
const BUDGET_STEP: &str = "    cargo run --quiet --package xtask --bin budget\n";
const RECORD: &str = "cargo run --quiet --package xtask --bin budget -- record";
const FOLDER_CAP: usize = 20;
const FILE_CAP: usize = 5000;
const FOUND_EXIT: i32 = 1;

type Counts = BTreeMap<String, usize>;

struct Failure(String);

impl fmt::Debug for Failure {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

struct Measure {
    cap: usize,
    count: usize,
    line: String,
    over: bool,
    path: String,
}

struct Audit {
    counts: Counts,
    falls: Vec<String>,
    measures: Vec<Measure>,
    rises: Vec<String>,
}

fn failed(operation: &str, error: &io::Error) -> Failure {
    Failure(format!("{operation}: {error}"))
}

fn run(program: &str, args: &[&str]) -> Result<Output, Failure> {
    Command::new(program)
        .args(args)
        .output()
        .map_err(|error| failed(program, &error))
}

fn found(program: &str, args: &[&str]) -> Result<String, Failure> {
    let output = run(program, args)?;
    if output.status.code().is_none_or(|code| code > FOUND_EXIT) {
        return Err(Failure(
            String::from_utf8_lossy(&output.stderr).into_owned(),
        ));
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

fn text_of(path: &str) -> Result<String, Failure> {
    match fs::read_to_string(path) {
        Ok(text) => Ok(text),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(String::new()),
        Err(error) => Err(failed(path, &error)),
    }
}

fn write_lines(path: &str, lines: &[String]) -> Result<(), Failure> {
    let mut text = lines.join("\n");
    if !text.is_empty() {
        text.push('\n');
    }
    fs::write(path, text).map_err(|error| failed(path, &error))
}

fn report(problems: &[String], hint: &str) -> String {
    format!("{}\n{hint}", problems.join("\n"))
}

fn text_at<'value>(value: &'value Value, pointer: &str) -> &'value str {
    value
        .pointer(pointer)
        .and_then(Value::as_str)
        .unwrap_or_default()
}

fn clippy_findings() -> Result<Vec<String>, Failure> {
    let output = run(
        "cargo",
        &[
            "clippy",
            "--workspace",
            "--all-targets",
            "--message-format=json",
        ],
    )?;
    let mut errors = Vec::new();
    let mut seen = BTreeSet::new();
    let mut findings = Vec::new();
    for line in String::from_utf8_lossy(&output.stdout).lines() {
        let Ok(value) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        if text_at(&value, "/reason") != "compiler-message" {
            continue;
        }
        if text_at(&value, "/message/level") == "error" {
            errors.push(text_at(&value, "/message/rendered").to_owned());
            continue;
        }
        let spans = value
            .pointer("/message/spans")
            .and_then(Value::as_array)
            .map_or(&[][..], Vec::as_slice);
        let Some(span) = spans
            .iter()
            .find(|span| span.get("is_primary") == Some(&Value::Bool(true)))
        else {
            continue;
        };
        let code = match text_at(&value, "/message/code/code") {
            "" => "warning",
            named => named,
        };
        let file = text_at(span, "/file_name");
        let place = (
            code.to_owned(),
            file.to_owned(),
            span.get("line_start").and_then(Value::as_u64),
            span.get("column_start").and_then(Value::as_u64),
        );
        if seen.insert(place) {
            findings.push(format!("{file} {code}"));
        }
    }
    if !errors.is_empty() {
        return Err(Failure(report(
            &errors,
            "Fix each error above. The baseline counts warnings only.",
        )));
    }
    if !output.status.success() {
        return Err(Failure(
            String::from_utf8_lossy(&output.stderr).into_owned(),
        ));
    }
    Ok(findings)
}

fn scan_findings() -> Result<Vec<String>, Failure> {
    let mut findings = Vec::new();
    for rule in RULES {
        let matches = found(
            "ast-grep",
            &[&["scan", "--rule", rule, "--json=stream"], &SCANNED[..]].concat(),
        )?;
        for line in matches.lines() {
            let value = serde_json::from_str::<Value>(line)
                .map_err(|error| Failure(format!("ast-grep: {error}")))?;
            findings.push(format!(
                "{} {}",
                text_at(&value, "/file"),
                text_at(&value, "/ruleId")
            ));
        }
    }
    Ok(findings)
}

fn measured(args: &[&str], marker: &str, cap: usize) -> Result<Vec<Measure>, Failure> {
    let mut measures = Vec::new();
    for line in found("sh", args)?.lines() {
        let Some((path, rest)) = line.split_once(marker) else {
            continue;
        };
        let digits: String = rest.chars().take_while(char::is_ascii_digit).collect();
        let Ok(count) = digits.parse() else {
            continue;
        };
        measures.push(Measure {
            cap,
            count,
            line: line.to_owned(),
            over: rest.contains(", over"),
            path: path.to_owned(),
        });
    }
    Ok(measures)
}

fn committed() -> Result<Counts, Failure> {
    let mut counts = Counts::new();
    for line in text_of(BUDGET)?.lines() {
        let Some((key, written)) = line.rsplit_once(' ') else {
            continue;
        };
        let count = written
            .parse()
            .map_err(|_error| Failure(format!("{BUDGET}: {line} ends in no count")))?;
        let _: Option<usize> = counts.insert(key.to_owned(), count);
    }
    Ok(counts)
}

fn audit() -> Result<Audit, Failure> {
    let mut counts = Counts::new();
    for finding in [clippy_findings()?, scan_findings()?].concat() {
        let slot = counts.entry(finding).or_insert(0);
        *slot = slot.saturating_add(1);
    }
    let budget = committed()?;
    let mut rises = Vec::new();
    let mut falls = Vec::new();
    let keys: BTreeSet<&String> = counts.keys().chain(budget.keys()).collect();
    for key in keys {
        let found = counts.get(key).copied().unwrap_or(0);
        let allowed = budget.get(key).copied().unwrap_or(0);
        let line = format!("{key}: {found} found, {BUDGET} allows {allowed}.");
        match found.cmp(&allowed) {
            Ordering::Greater => rises.push(line),
            Ordering::Less => falls.push(line),
            Ordering::Equal => {}
        }
    }
    let width_args = [&["tools/width.sh", LIMITS], &SOURCE_ROOTS[..]].concat();
    let mut measures = measured(&width_args, " holds ", FOLDER_CAP)?;
    measures.extend(measured(&["tools/file-size.sh", LIMITS], " is ", FILE_CAP)?);
    for measure in &measures {
        if measure.over {
            rises.push(measure.line.clone());
        } else {
            falls.push(measure.line.clone());
        }
    }
    Ok(Audit {
        counts,
        falls,
        measures,
        rises,
    })
}

fn checked_justfile(expected: &str) -> Result<String, Failure> {
    let justfile = text_of(JUSTFILE)?;
    if !justfile.contains(&format!("\n{expected}")) {
        return Err(Failure(format!(
            "Restore the gate block in {JUSTFILE}:\n{expected}"
        )));
    }
    Ok(justfile)
}

fn switch_gates(from: &str, to: &str) -> Result<(), Failure> {
    let justfile = checked_justfile(from)?;
    fs::write(
        JUSTFILE,
        justfile.replace(&format!("\n{from}"), &format!("\n{to}")),
    )
    .map_err(|error| failed(JUSTFILE, &error))
}

fn check(audit: &Audit) -> Result<(), Failure> {
    let mut problems = Vec::new();
    if !audit.rises.is_empty() {
        problems.push(report(&audit.rises, "Fix each new violation above."));
    }
    if !audit.falls.is_empty() {
        problems.push(report(
            &audit.falls,
            &format!("Counts fell below the baseline. Run {RECORD} and commit the lower baseline."),
        ));
    }
    if problems.is_empty() {
        return Ok(());
    }
    Err(Failure(problems.join("\n")))
}

fn record(audit: &Audit) -> Result<(), Failure> {
    let has_baseline = Path::new(BUDGET).exists();
    let expected = if has_baseline { BUDGET_STEP } else { RAW_STEPS };
    drop(checked_justfile(expected)?);
    if has_baseline && !audit.rises.is_empty() {
        return Err(Failure(report(
            &audit.rises,
            &format!(
                "{RECORD} only lowers the baseline, so it wrote nothing. Fix each violation above, then run it again."
            ),
        )));
    }
    let budget: Vec<String> = audit
        .counts
        .iter()
        .map(|(key, count)| format!("{key} {count}"))
        .collect();
    write_lines(BUDGET, &budget)?;
    let reported: BTreeSet<&str> = audit
        .measures
        .iter()
        .map(|measure| measure.path.as_str())
        .collect();
    let limits: Vec<String> = text_of(LIMITS)?
        .lines()
        .filter(|line| !reported.contains(line.split(' ').next().unwrap_or_default()))
        .map(str::to_owned)
        .chain(
            audit
                .measures
                .iter()
                .filter(|measure| measure.count > measure.cap)
                .map(|measure| format!("{} {} baseline", measure.path, measure.count)),
        )
        .collect();
    write_lines(LIMITS, &limits)?;
    if !has_baseline {
        switch_gates(RAW_STEPS, BUDGET_STEP)?;
    }
    Ok(())
}

fn remove(path: &str) -> Result<(), Failure> {
    let removed = if Path::new(path).is_dir() {
        fs::remove_dir_all(path)
    } else {
        fs::remove_file(path)
    };
    match removed {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(failed(path, &error)),
        Ok(()) | Err(_) => Ok(()),
    }
}

fn finish(audit: &Audit) -> Result<(), Failure> {
    let limits = text_of(LIMITS)?;
    let left: Vec<String> = audit
        .rises
        .iter()
        .chain(&audit.falls)
        .cloned()
        .chain(
            audit
                .counts
                .iter()
                .map(|(key, count)| format!("{key}: {count} left.")),
        )
        .chain(
            limits
                .lines()
                .filter(|line| line.ends_with(" baseline"))
                .map(str::to_owned),
        )
        .collect();
    if !left.is_empty() {
        return Err(Failure(report(
            &left,
            &format!(
                "finish needs every count at zero. Fix what is left, run {RECORD}, then finish again."
            ),
        )));
    }
    switch_gates(BUDGET_STEP, RAW_STEPS)?;
    let manifest: Vec<String> = text_of(XTASK_MANIFEST)?
        .lines()
        .filter(|line| !line.starts_with(DEPENDENCY))
        .map(str::to_owned)
        .collect();
    write_lines(XTASK_MANIFEST, &manifest)?;
    for path in [BUDGET, PINS, SCRIPT] {
        remove(path)?;
    }
    Ok(())
}

fn main() -> Result<(), Failure> {
    match env::args().nth(1).as_deref() {
        None => check(&audit()?),
        Some("record") => record(&audit()?),
        Some("finish") => finish(&audit()?),
        Some(_) => Err(Failure(
            "usage: cargo run --quiet --package xtask --bin budget [-- record | -- finish]"
                .to_owned(),
        )),
    }
}
