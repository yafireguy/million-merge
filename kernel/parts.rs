//! Finds the parts of a crate, so that adding one means adding one file.
//!
//! Every file in `src/` next to `lib.rs` becomes a public module with the file's name. No
//! list has to be changed, so two people adding parts on the same day never conflict.
//! The crates that work this way name this file as their build script.

use std::fmt::Write as _;
use std::path::Path;
use std::{env, fs};

fn main() {
    let root = env::var("CARGO_MANIFEST_DIR").expect("cargo sets CARGO_MANIFEST_DIR");
    let dir = Path::new(&root).join("src");
    println!("cargo:rerun-if-changed={}", dir.display());

    let mut names: Vec<String> = fs::read_dir(&dir)
        .expect("src is there")
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
        .filter_map(|file| file.strip_suffix(".rs").map(str::to_string))
        .filter(|name| name != "lib")
        .filter(|name| name.chars().all(|c| c.is_ascii_lowercase() || c == '_'))
        .collect();
    names.sort();

    let mut code = String::new();
    for name in &names {
        let file = dir.join(format!("{name}.rs")).display().to_string();
        writeln!(code, "#[path = {file:?}]\npub mod {name};").unwrap();
    }
    let out = env::var("OUT_DIR").expect("cargo sets OUT_DIR");
    fs::write(Path::new(&out).join("parts.rs"), code).expect("OUT_DIR is writable");
}
