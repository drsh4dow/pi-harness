#![doc = "an inner doc attribute"]
#![cfg_attr(all(), doc = "an inner doc attribute through cfg_attr")]
//! an inner doc comment
/*! an inner block doc comment */

/// a doc comment
/** a block doc comment */
#[doc = "a doc attribute"]
#[cfg_attr(all(), doc = "a doc attribute through cfg_attr")]
fn commented() {
    // a line comment
    /* a block comment */
}
