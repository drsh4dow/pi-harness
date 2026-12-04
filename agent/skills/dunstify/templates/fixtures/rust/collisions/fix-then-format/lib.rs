use std::collections::HashMap;
use std::fmt::Write;

pub enum Shape {
    Circle(f64),
    Square(f64),
    Named(String),
}

pub fn area(shape: &Shape) -> f64 {
    match shape {
        Shape::Circle(r) => return 3.14 * r * r,
        Shape::Square(s) => s * s,
        Shape::Named(_) => 0.0,
    }
}

pub fn render(items: &Vec<String>) -> String {
    let mut out = String::new();
    for i in 0..items.len() {
        let item = &items[i];
        if item.len() == 0 {
            continue;
        }
        out.push_str(&format!("{}: {}\n", i, item));
    }
    let _ = write!(out, "{}", items.len());
    return out;
}

pub fn count(words: &[&str]) -> HashMap<String, u32> {
    let mut map: HashMap<String, u32> = HashMap::new();
    for w in words.iter() {
        *map.entry(w.to_string()).or_insert(0) += 1u32;
    }
    {
        map.insert("total".to_string(), words.len() as u32)
    };
    map
}

pub fn first(values: Vec<u32>) -> Option<u32> {
    if values.len() > 0 { Some(values[0].clone()) } else { None }
}

pub fn parse(text: &str) -> Result<u32, std::num::ParseIntError> {
    let value = text.trim().parse::<u32>()?;
    Ok(value.clone())
}

pub fn names(shapes: &[Shape]) -> Vec<String> {
    shapes.iter().filter_map(|s| match s { Shape::Named(n) => Some(n.clone()), _ => None }).collect::<Vec<_>>()
}

pub fn flags(a: bool, b: bool) -> bool {
    if a == true { !!b } else { b == false }
}

pub fn sum(values: &[u64]) -> u64 {
    values.iter().map(|v| *v).fold(0, |acc, v| acc + v)
}

pub fn label(n: i32) -> &'static str {
    let s: &'static str = if n < 0 { "neg" } else if n == 0 { "zero" } else { "pos" };
    return s;
}
