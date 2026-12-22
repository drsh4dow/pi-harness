use std::env;
use std::fs::{self, OpenOptions};
use std::io::{self, Write as _};
use std::path::{Path, PathBuf};
use std::process::{self, Command};

const REPO: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/..");
const FIXTURE_TARGET: &str = concat!(env!("CARGO_TARGET_TMPDIR"), "/gates");
const REGISTRY: &str = env!("CARGO_BIN_EXE_registry");
const SUCCESS: i32 = 0;

struct Run {
    code: Option<i32>,
    output: String,
}

fn run(dir: &Path, command: &[&str]) -> Run {
    let Some((program, args)) = command.split_first() else {
        return Run {
            code: None,
            output: "no command".to_owned(),
        };
    };
    match Command::new(program)
        .args(args)
        .current_dir(dir)
        .env("CARGO_TARGET_DIR", FIXTURE_TARGET)
        .output()
    {
        Ok(done) => Run {
            code: done.status.code(),
            output: format!(
                "{}{}",
                String::from_utf8_lossy(&done.stdout),
                String::from_utf8_lossy(&done.stderr)
            ),
        },
        Err(error) => Run {
            code: None,
            output: format!("{program}: {error}"),
        },
    }
}

fn expect_failure(gate: &Run, command: &[&str], messages: &[(&str, usize)]) {
    let shown = command.join(" ");
    assert!(
        gate.code.is_some_and(|code| code != SUCCESS),
        "{shown} did not fail:\n{}",
        gate.output
    );
    for &(message, expected) in messages {
        let found = gate
            .output
            .lines()
            .filter(|line| line.contains(message))
            .count();
        assert_eq!(
            found, expected,
            "{shown} printed {message} on {found} lines, not {expected}:\n{}",
            gate.output
        );
    }
}

fn fails_in_repo(command: &[&str], messages: &[(&str, usize)]) {
    expect_failure(&run(Path::new(REPO), command), command, messages);
}

fn append(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)?
        .write_all(bytes)
}

fn copy_of_repo(name: &str, files: &[(String, String)]) -> io::Result<PathBuf> {
    let copy = env::temp_dir().join(format!("gates-{name}-{}", process::id()));
    match fs::remove_dir_all(&copy) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
        Ok(()) | Err(_) => {}
    }
    let listed = run(
        Path::new(REPO),
        &["git", "ls-files", "-z", "-co", "--exclude-standard"],
    );
    for file in listed.output.split('\0').filter(|file| !file.is_empty()) {
        let source = Path::new(REPO).join(file);
        if source.is_file() {
            append(&copy.join(file), &fs::read(source)?)?;
        }
    }
    for (file, text) in files {
        append(&copy.join(file), text.as_bytes())?;
    }
    Ok(copy)
}

fn fails_in_copy(
    name: &str,
    files: &[(String, String)],
    command: &[&str],
    messages: &[(&str, usize)],
) {
    let gate = match copy_of_repo(name, files) {
        Ok(copy) => {
            let initialized = run(&copy, &["git", "init", "-q"]);
            let gate = if initialized.code == Some(SUCCESS) {
                run(&copy, command)
            } else {
                initialized
            };
            let removed = fs::remove_dir_all(&copy);
            assert_eq!(removed.ok(), Some(()), "{} stays behind", copy.display());
            gate
        }
        Err(error) => Run {
            code: None,
            output: format!("copying the repo: {error}"),
        },
    };
    expect_failure(&gate, command, messages);
}

fn file(path: &str, text: &str) -> (String, String) {
    (path.to_owned(), text.to_owned())
}

#[test]
fn format_rejects_unformatted_code() {
    fails_in_repo(
        &[
            "cargo",
            "fmt",
            "--check",
            "--manifest-path",
            "gates/fixtures/format/Cargo.toml",
        ],
        &[("Diff in", 1)],
    );
}

#[test]
fn the_ceiling_rejects_a_restriction_lint() {
    fails_in_copy(
        "ceiling",
        &[
            file("src/features/mod.rs", "pub(crate) mod gate_fixture;\n"),
            file(
                "src/features/gate_fixture/mod.rs",
                "pub(crate) fn probe() {\n    dbg!(1_u8);\n}\n",
            ),
        ],
        &[
            "cargo",
            "clippy",
            "--workspace",
            "--all-targets",
            "--",
            "-D",
            "warnings",
        ],
        &[("the `dbg!` macro is intended as a debugging tool", 1)],
    );
}

#[test]
fn types_reject_a_mismatched_type() {
    fails_in_repo(
        &[
            "cargo",
            "clippy",
            "--manifest-path",
            "gates/fixtures/types/Cargo.toml",
        ],
        &[("error[E0308]: mismatched types", 1)],
    );
}

fn check_refactor(copy: &Path) -> io::Result<()> {
    for command in [
        &[
            "ast-grep",
            "scan",
            "--rule",
            "boundaries.yml",
            "gates/fixtures/refactor/src",
        ][..],
        &[
            "cargo", "clippy", "--test", "refactor", "--", "-D", "warnings",
        ],
    ] {
        let gate = run(copy, command);
        if gate.code != Some(SUCCESS) {
            return Err(io::Error::other(gate.output));
        }
    }
    let tests = run(copy, &["cargo", "test", "--test", "refactor"]);
    if tests.code != Some(SUCCESS)
        || !tests
            .output
            .contains("test cases::quantities_preserve_order_and_reject_zero ... ok")
    {
        return Err(io::Error::other(tests.output));
    }
    Ok(())
}

#[test]
fn refactoring_preserves_the_feature_contract() -> io::Result<()> {
    let copy = copy_of_repo(
        "refactor",
        &[file(
            "Cargo.toml",
            "\n[[test]]\nname = \"refactor\"\npath = \"gates/fixtures/refactor/src/main.rs\"\n",
        )],
    )?;
    let fixture = copy.join("gates/fixtures/refactor");
    let result = check_refactor(&copy).and_then(|()| {
        fs::write(
            fixture.join("src/features/reports/orders.rs"),
            fs::read(fixture.join("alternate.rs"))?,
        )?;
        check_refactor(&copy)
    });
    fs::remove_dir_all(copy)?;
    result
}

#[test]
fn visibility_rejects_a_path_past_an_edge_file() {
    fails_in_repo(
        &[
            "cargo",
            "clippy",
            "--manifest-path",
            "gates/fixtures/boundaries/Cargo.toml",
        ],
        &[("error[E0603]: module `summary` is private", 1)],
    );
}

#[test]
fn boundaries_reject_each_import_the_map_forbids() {
    fails_in_repo(
        &[
            "ast-grep",
            "scan",
            "--rule",
            "boundaries.yml",
            "gates/fixtures/boundaries",
        ],
        &[
            ("primitives/ knows no feature and no client.", 2),
            ("client/ never calls a feature.", 2),
            ("Declare an inner module with plain `mod`", 1),
            ("Set lint levels in [workspace.lints] of Cargo.toml.", 1),
        ],
    );
}

#[test]
fn bans_reject_every_spelling_of_each_api() {
    fails_in_repo(
        &[
            "cargo",
            "clippy",
            "--manifest-path",
            "gates/fixtures/bans/Cargo.toml",
            "--bin",
            "gate-fixture-bans",
        ],
        &[
            ("Call client::config::get.", 5),
            ("or give this file a client of its own.", 8),
            ("Call a function in client/.", 2),
            ("Call client::scheduler::wait.", 2),
            ("Call client::clock::now.", 2),
            ("Keep durable state in client/.", 2),
        ],
    );
}

#[test]
fn ownership_rejects_raw_handles_and_aliased_writers() {
    fails_in_repo(
        &[
            "cargo",
            "clippy",
            "--manifest-path",
            "gates/fixtures/bans/Cargo.toml",
            "--bin",
            "ownership",
        ],
        &[
            ("use of a disallowed type `std::fs::File`", 1),
            ("use of a disallowed type `std::fs::OpenOptions`", 2),
            ("use of a disallowed method `std::fs::write`", 1),
        ],
    );
}

#[test]
fn ownership_keeps_the_client_signature_checked() {
    fails_in_copy(
        "owner",
        &[file(
            "src/client/<fill-store-owner>/<fill-store-module>.rs",
            "\n#[expect(clippy::disallowed_types)]\npub(crate) fn leak() -> Option<std::fs::File> { None }\n",
        )],
        &["ast-grep", "scan", "--rule", "boundaries.yml", "src/client"],
        &[("Keep client signatures and re-exports checked.", 1)],
    );
}

#[test]
fn the_comment_check_rejects_every_comment_but_a_license_header() {
    fails_in_repo(
        &[
            "ast-grep",
            "scan",
            "--rule",
            "no-comments.yml",
            "gates/fixtures/comments",
        ],
        &[("Delete this comment.", 11)],
    );
}

#[test]
fn file_size_rejects_a_file_over_5000_tokens() {
    fails_in_copy(
        "file-size",
        &[file("src/gate_fixture.rs", &"x".repeat(20_001))],
        &["sh", "tools/file-size.sh", "size-limits.txt"],
        &[(
            "src/gate_fixture.rs is 5001 tokens, over the cap of 5000. Apply the folder rule",
            1,
        )],
    );
}

#[test]
fn width_rejects_a_folder_over_20_entries() {
    let entries: Vec<(String, String)> = (u8::MIN..21)
        .map(|entry| file(&format!("src/gate_fixture/entry_{entry}.rs"), ""))
        .collect();
    fails_in_copy(
        "width",
        &entries,
        &[
            "sh",
            "tools/width.sh",
            "size-limits.txt",
            "src",
            "xtask/src",
        ],
        &[(
            "src/gate_fixture holds 21 entries, over 20. Folder rule:",
            1,
        )],
    );
}

#[test]
fn the_registry_rejects_a_feature_it_does_not_list() {
    fails_in_copy(
        "registry",
        &[file("src/features/gate_fixture/mod.rs", "")],
        &[REGISTRY, "--check"],
        &[(
            "src/features/mod.rs differs from the folders under src/features/.",
            1,
        )],
    );
}

#[test]
fn expiry_rejects_an_exception_past_its_date() {
    fails_in_repo(
        &["sh", "tools/expiry.sh", "gates/fixtures/expiry/expired.txt"],
        &[("expired on 2020-01-01", 1)],
    );
}

#[test]
fn expiry_rejects_an_exception_more_than_90_days_out() {
    fails_in_repo(
        &["sh", "tools/expiry.sh", "gates/fixtures/expiry/far.txt"],
        &[("An exception lasts at most 90 days", 1)],
    );
}

#[test]
fn markdown_rejects_a_stray_markdown_file() {
    fails_in_copy(
        "markdown",
        &[file("src/gate_fixture.md", "# stray\n")],
        &["sh", "tools/markdown.sh", "markdown-paths.txt"],
        &[(
            "src/gate_fixture.md is markdown outside markdown-paths.txt",
            1,
        )],
    );
}

#[test]
fn tests_reject_a_failing_test() {
    fails_in_repo(
        &[
            "cargo",
            "test",
            "--manifest-path",
            "gates/fixtures/tests/Cargo.toml",
        ],
        &[("a failing test fails the check", 1)],
    );
}

#[test]
fn every_placeholder_from_the_kit_is_filled() {
    let found = run(
        Path::new(REPO),
        &[
            "git",
            "grep",
            "--untracked",
            "-n",
            "-o",
            "-E",
            "<fill-[a-z-]+>",
        ],
    );
    assert_eq!(
        found.output, "",
        "replace each placeholder with the repo's own value from the layout map"
    );
}
