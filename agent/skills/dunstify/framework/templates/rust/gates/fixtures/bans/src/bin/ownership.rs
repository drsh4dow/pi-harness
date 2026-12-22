use std::fs::{self, write as save};
use std::io;
use std::path::Path;

pub(crate) use std::fs::OpenOptions as Writer;

pub(crate) fn raw_handle(path: &Path) -> io::Result<fs::File> {
    #[expect(clippy::disallowed_types, reason = "the owner may open a file")]
    let file = fs::File::open(path)?;
    Ok(file)
}

fn main() -> io::Result<()> {
    let path = Path::new("notes.txt");
    let _ = raw_handle(path)?;
    let _ = Writer::new().append(true).open(path)?;
    save(path, "second writer")
}
