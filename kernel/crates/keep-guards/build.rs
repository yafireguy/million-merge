//! Finds every guard, so that adding one means adding one file.
//!
//! Without this, each new guard would also need a line in a shared `mod.rs`, and two
//! people adding guards on the same day would conflict there every time.

use std::fmt::Write as _;
use std::path::Path;
use std::{env, fs};

fn main() {
    let root = env::var("CARGO_MANIFEST_DIR").expect("cargo sets CARGO_MANIFEST_DIR");
    let dir = Path::new(&root).join("src").join("guards");
    println!("cargo:rerun-if-changed={}", dir.display());
    println!("cargo:rerun-if-changed=build.rs");

    let mut names: Vec<String> = fs::read_dir(&dir)
        .expect("src/guards is there")
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
        .filter_map(|file| file.strip_suffix(".rs").map(str::to_string))
        .filter(|name| name.chars().all(|c| c.is_ascii_lowercase() || c == '_'))
        .collect();
    names.sort();

    let mut code = String::new();
    for name in &names {
        let file = dir.join(format!("{name}.rs"));
        writeln!(
            code,
            "#[path = {:?}]\nmod {name};",
            file.display().to_string()
        )
        .unwrap();
    }
    writeln!(
        code,
        "/// Every guard, by name.\npub(crate) const ALL: &[(&str, crate::Check)] = &["
    )
    .unwrap();
    for name in &names {
        writeln!(code, "    ({:?}, {name}::check),", name.replace('_', "-")).unwrap();
    }
    writeln!(code, "];").unwrap();
    let out = env::var("OUT_DIR").expect("cargo sets OUT_DIR");
    fs::write(Path::new(&out).join("guards.rs"), code).expect("OUT_DIR is writable");
}
