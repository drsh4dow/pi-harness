use std::fs;
use std::io::{self, BufRead as _, BufReader, Write as _};
use std::path::Path;

pub(crate) fn append(path: &Path, line: &str) -> io::Result<()> {
    #[expect(clippy::disallowed_types, reason = "notes_file owns the append handle")]
    let mut file = fs::File::options().create(true).append(true).open(path)?;
    writeln!(file, "{line}")
}

pub(crate) fn read_all(path: &Path) -> io::Result<Vec<String>> {
    #[expect(clippy::disallowed_types, reason = "notes_file owns the read handle")]
    match fs::File::open(path) {
        Ok(file) => BufReader::new(file).lines().collect(),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(error) => Err(error),
    }
}
