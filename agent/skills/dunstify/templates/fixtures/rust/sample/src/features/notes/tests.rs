use std::{env, fs, process};

use super::{add, list};

#[test]
fn notes_come_back_numbered_on_one_line_each_in_the_order_added() {
    let path = env::temp_dir().join(format!("notes-{}.txt", process::id()));
    let added = add(&path, "buy\n  milk").and_then(|()| add(&path, "call the bank"));
    let listed = list(&path);
    let removed = fs::remove_file(&path);
    assert_eq!(
        (added.ok(), listed.ok(), removed.ok()),
        (
            Some(()),
            Some(vec![
                "1. buy milk".to_owned(),
                "2. call the bank".to_owned()
            ]),
            Some(())
        ),
        "two added notes list in order, each on one line"
    );
}
