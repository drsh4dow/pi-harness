mod client;
mod features;
mod primitives;

use core::fmt;
use std::env;
use std::io::{self, Write as _};
use std::path::PathBuf;

use features::notes;

struct Failure(String);

impl fmt::Debug for Failure {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

fn main() -> Result<(), Failure> {
    let usage = || Failure("usage: notes <file> add <words>... | notes <file> list".to_owned());
    let mut args = env::args().skip(1);
    let (Some(file), Some(verb)) = (args.next(), args.next()) else {
        return Err(usage());
    };
    let path = PathBuf::from(&file);
    let lines = match verb.as_str() {
        "add" => notes::add(&path, &args.collect::<Vec<_>>().join(" ")).map(|()| Vec::new()),
        "list" => notes::list(&path),
        _ => return Err(usage()),
    }
    .map_err(|error| Failure(format!("{file}: {error}")))?;
    let mut stdout = io::stdout().lock();
    for line in lines {
        writeln!(stdout, "{line}").map_err(|error| Failure(error.to_string()))?;
    }
    Ok(())
}
