use core::fmt;
use std::env;
use std::fs;
use std::io::{self, Write as _};
use std::process::{Command, Stdio};

const REGISTRY: &str = "src/features/mod.rs";
const FEATURES: &str = "src/features";
const EDITION: &str = "2024";

struct Failure(String);

impl fmt::Debug for Failure {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

fn failed(operation: &str, error: &io::Error) -> Failure {
    Failure(format!("{operation}: {error}"))
}

fn formatted(text: &str) -> Result<String, Failure> {
    let mut rustfmt = Command::new("rustfmt")
        .args(["--edition", EDITION, "--emit", "stdout"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| failed("rustfmt", &error))?;
    if let Some(mut stdin) = rustfmt.stdin.take() {
        stdin
            .write_all(text.as_bytes())
            .map_err(|error| failed("rustfmt stdin", &error))?;
    }
    let output = rustfmt
        .wait_with_output()
        .map_err(|error| failed("rustfmt", &error))?;
    if !output.status.success() {
        return Err(Failure(
            String::from_utf8_lossy(&output.stderr).into_owned(),
        ));
    }
    String::from_utf8(output.stdout).map_err(|error| Failure(error.to_string()))
}

fn main() -> Result<(), Failure> {
    let mut lines = Vec::new();
    for listed in fs::read_dir(FEATURES).map_err(|error| failed(FEATURES, &error))? {
        let entry = listed.map_err(|error| failed(FEATURES, &error))?;
        let kind = entry
            .file_type()
            .map_err(|error| failed(FEATURES, &error))?;
        if kind.is_dir() {
            lines.push(format!("pub(crate) mod {};\n", entry.file_name().display()));
        }
    }
    lines.sort();
    let expected = formatted(&lines.concat())?;
    if !env::args().any(|arg| arg == "--check") {
        return fs::write(REGISTRY, expected).map_err(|error| failed(REGISTRY, &error));
    }
    if fs::read_to_string(REGISTRY).ok() == Some(expected) {
        return Ok(());
    }
    Err(Failure(format!(
        "{REGISTRY} differs from the folders under {FEATURES}/. A feature is a folder {FEATURES}/<name>/ with its reserved file mod.rs. Add or remove the folder, then run cargo run --quiet --package xtask --bin registry. Never edit {REGISTRY} by hand."
    )))
}
