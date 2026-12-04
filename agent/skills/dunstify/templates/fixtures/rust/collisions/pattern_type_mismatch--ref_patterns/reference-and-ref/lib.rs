pub enum Shape {
    Empty,
    Named(String),
}

pub fn name_len(shape: &Shape) -> usize {
    match shape {
        &Shape::Empty => 0,
        &Shape::Named(ref name) => name.len(),
    }
}
