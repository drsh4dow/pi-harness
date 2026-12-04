pub fn next(count: u32) -> u32 {
    loop {
        break count.saturating_add(1);
    }
}
