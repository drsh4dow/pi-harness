use std::env;
use std::fs::{self, File, OpenOptions};
use std::process::Command;
use std::thread;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

thread_local! {
    static PLAIN: u8 = 0;
}

std::thread_local! {
    static QUALIFIED: u8 = 0;
}

fn main() {
    let _ = env::var("HOME");
    let _ = std::env::var_os("HOME");
    let _ = env::vars();
    let _ = env::vars_os();
    let read_env = env::var;
    let _ = read_env("HOME");

    let _ = fs::read("notes.txt");
    let _ = fs::read_to_string("notes.txt");
    let _ = std::fs::write("notes.txt", "");
    let _: Option<File> = None;
    let _ = std::fs::File::open("notes.txt");
    let _ = OpenOptions::new();

    let _ = Command::new("git");
    let _ = std::process::Command::new("git");

    thread::sleep(Instant::now().elapsed());
    #[expect(deprecated)]
    thread::sleep_ms(0);

    let _ = SystemTime::now();
    let _ = UNIX_EPOCH.elapsed();
}
