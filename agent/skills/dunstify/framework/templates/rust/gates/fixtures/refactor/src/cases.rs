use core::num::{IntErrorKind, NonZeroU16, ParseIntError};

use crate::features::reports::quantities;

#[test]
fn quantities_preserve_order_and_reject_zero() {
    let values = quantities(" 7 \n\n2")
        .map(|items| items.into_iter().map(NonZeroU16::get).collect::<Vec<_>>());
    assert_eq!(values.ok(), Some(vec![7, 2]), "skip blank lines");
    let error = quantities("7\n0").err();
    assert_eq!(
        error.as_ref().map(ParseIntError::kind),
        Some(&IntErrorKind::Zero),
        "reject the whole order"
    );
}
