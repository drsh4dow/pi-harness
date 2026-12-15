pub enum Shape {
    Empty,
    Named(String),
}

pub fn name_len(shape: &Shape) -> usize {
    if let Shape::Named(name) = shape {
        name.len()
    } else {
        0
    }
}
