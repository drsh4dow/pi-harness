use core::num::{ParseIntError, NonZeroU16};

pub(crate) fn quantities(input: &str) -> Result<Vec<NonZeroU16>, ParseIntError> {
    input.lines().filter_map(nonblank).map(quantity).collect()
}

fn nonblank(line: &str) -> Option<&str> {
    let text = line.trim();
    (!text.is_empty()).then_some(text)
}

fn quantity(text: &str) -> Result<NonZeroU16, ParseIntError> {
    text.parse()
}
