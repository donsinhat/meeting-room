//! Finds the helper programs. A program opened before a tool was installed still carries the old PATH,
//! and npm installs a command script instead of an executable.
use std::{
    ffi::OsString,
    path::{Path, PathBuf},
};

// Where the official Windows installers put them.
const PLACES: [(&str, &str); 7] = [
    ("USERPROFILE", ".local/bin"),
    ("LOCALAPPDATA", "Programs/OpenAI/Codex/bin"),
    ("LOCALAPPDATA", "agy/bin"),
    ("LOCALAPPDATA", "Programs/muse"),
    ("LOCALAPPDATA", "Microsoft/WinGet/Links"),
    ("ProgramFiles", "nodejs"),
    ("APPDATA", "npm"),
];
fn folders() -> Vec<PathBuf> {
    let mut all: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    for (root, rest) in PLACES {
        if let Some(root) = std::env::var_os(root) {
            let place = Path::new(&root).join(rest);
            if !all.contains(&place) && place.is_dir() {
                all.push(place);
            }
        }
    }
    all
}
/// The same list for the tools themselves, since some of them start Node.js on their own.
pub fn path() -> OsString {
    std::env::join_paths(folders()).unwrap_or_else(|_| std::env::var_os("PATH").unwrap_or_default())
}
fn find_in(folders: &[PathBuf], name: &str) -> Option<PathBuf> {
    ["exe", "cmd"].iter().find_map(|kind| {
        folders
            .iter()
            .filter(|d| d.is_absolute())
            .map(|d| d.join(name).with_extension(kind))
            .find(|p| p.is_file())
    })
}
pub fn find(name: &str) -> Option<PathBuf> {
    if cfg!(not(windows)) {
        return None;
    }
    find_in(&folders(), name)
}

#[cfg(windows)]
pub fn is_script(program: &std::ffi::OsStr) -> bool {
    Path::new(program)
        .extension()
        .is_some_and(|kind| kind.eq_ignore_ascii_case("cmd"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn executables_come_before_scripts_and_relative_folders_are_ignored() {
        let root = std::env::temp_dir().join(format!("meeting-tools-{}", std::process::id()));
        let (first, second) = (root.join("npm"), root.join("bin"));
        for d in [&first, &second] {
            std::fs::create_dir_all(d).unwrap();
        }
        std::fs::write(first.join("codex.cmd"), "").unwrap();
        let list = [PathBuf::from("."), first.clone(), second.clone()];
        assert_eq!(find_in(&list, "codex"), Some(first.join("codex.cmd")));
        std::fs::write(second.join("codex.exe"), "").unwrap();
        assert_eq!(find_in(&list, "codex"), Some(second.join("codex.exe")));
        assert_eq!(find_in(&list, "claude"), None);
        #[cfg(windows)]
        assert!(is_script(first.join("codex.cmd").as_os_str()) && !is_script("codex.exe".as_ref()));
        std::fs::remove_dir_all(root).unwrap();
    }
}
