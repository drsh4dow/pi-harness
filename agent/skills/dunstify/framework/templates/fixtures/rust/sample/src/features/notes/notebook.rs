use std::io;
use std::path::Path;

use crate::client::notes_file;
use crate::primitives::text;

pub(crate) fn add(path: &Path, words: &str) -> io::Result<()> {
    notes_file::append(path, &text::one_line(words))
}

pub(crate) fn list(path: &Path) -> io::Result<Vec<String>> {
    let notes = notes_file::read_all(path)?;
    Ok((1..=usize::MAX).zip(notes).map(numbered).collect())
}

fn numbered((number, note): (usize, String)) -> String {
    format!("{number}. {note}")
}
