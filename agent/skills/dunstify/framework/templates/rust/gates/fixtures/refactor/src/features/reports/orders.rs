use core::num::{NonZeroU16, ParseIntError};

pub(crate) fn quantities(input: &str) -> Result<Vec<NonZeroU16>, ParseIntError> {
    let mut values = Vec::new();
    for line in input.lines() {
        let text = line.trim();
        if !text.is_empty() {
            values.push(parse_quantity(text)?);
        }
    }
    Ok(values)
}

fn parse_quantity(text: &str) -> Result<NonZeroU16, ParseIntError> {
    text.parse()
}
