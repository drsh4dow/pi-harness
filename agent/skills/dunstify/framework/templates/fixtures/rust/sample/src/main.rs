mod client;
mod features;
mod primitives;

use core::fmt;
use std::env;
use std::io::{self, Write as _};
use std::path::Path;

use features::notes;

enum Failure {
    File(String, io::Error),
    Output(io::Error),
    Usage,
}

impl fmt::Debug for Failure {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Usage => f.write_str("usage: notes <file> add <words>... | notes <file> list"),
            Self::File(path, error) => write!(f, "{path}: {error}"),
            Self::Output(error) => fmt::Display::fmt(error, f),
        }
    }
}

fn main() -> Result<(), Failure> {
    let mut args = env::args().skip(1);
    let (Some(file), Some(verb)) = (args.next(), args.next()) else {
        return Err(Failure::Usage);
    };
    let path = Path::new(&file);
    let lines = match verb.as_str() {
        "add" => notes::add(path, &args.collect::<Vec<_>>().join(" ")).map(|()| Vec::new()),
        "list" => notes::list(path),
        _ => return Err(Failure::Usage),
    }
    .map_err(|error| Failure::File(file, error))?;
    let mut stdout = io::stdout().lock();
    for line in lines {
        writeln!(stdout, "{line}").map_err(Failure::Output)?;
    }
    Ok(())
}
