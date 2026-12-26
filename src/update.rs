//! Looks for a newer version on the project's page and puts it in place when the user asks for it.
//! The new version is downloaded beside this one, compared with the checksum that GitHub lists and
//! started once for its version number. Files are only exchanged after this program has ended, and
//! the replaced ones stay in `update/previous`. Meetings are never part of an exchange. The program
//! that is installed does the exchange, so a mistake in here cannot be corrected by the next version.
use super::*;
use sha2::{Digest, Sha256};
use std::{
    ffi::{OsStr, OsString},
    fs,
    io::{self, Read, Write},
    path::{Component, Path},
    sync::LazyLock,
};

const VERSION: &str = env!("CARGO_PKG_VERSION");
const HOME: &str = env!("CARGO_PKG_REPOSITORY");
const EXE: &str = "Meeting Room.exe";
// These belong to the user or to the exchange itself. A version that brings one of them is refused.
const KEPT: [&str; 3] = ["data", "voice-runtime", "update"];
const LARGEST: u64 = 200_000_000;

type Problem = &'static str;
#[derive(Clone, Debug, PartialEq)]
struct Release {
    number: String,
    notes: String,
    file: String,
    size: u64,
    sum: String,
}
#[derive(Default)]
struct State {
    release: Option<Release>,
    // "" before the first look, then current, found, downloading, testing or ready.
    stage: &'static str,
    done: u64,
    problem: Problem,
    cancelled: bool,
    restart: bool,
    // Held from the download to the end of the exchange. Another copy from this folder leaves it alone.
    lock: Option<fs::File>,
    // What the exchange before this start did. The page hears it once.
    result: V,
}
static STATE: LazyLock<Mutex<State>> = LazyLock::new(Default::default);
static QUIT: LazyLock<tokio::sync::Notify> = LazyLock::new(Default::default);

fn numbers(text: &str) -> Option<[u32; 3]> {
    let parts = text
        .split('.')
        .map(|p| {
            (p.len() < 7 && p.bytes().all(|b| b.is_ascii_digit()))
                .then(|| p.parse().ok())
                .flatten()
        })
        .collect::<Option<Vec<u32>>>()?;
    parts.try_into().ok()
}

struct Source {
    latest: String,
    files: String,
    page: String,
    practice: bool,
}
fn source(practice: Option<&str>, home: &str) -> Option<Source> {
    // Tests put their own releases on this computer. Any other address is ignored.
    if let Some(port) = practice.and_then(|t| t.strip_prefix("http://127.0.0.1:"))
        && port.parse::<u16>().is_ok()
    {
        let base = format!("http://127.0.0.1:{port}");
        return Some(Source {
            latest: format!("{base}/latest"),
            files: format!("{base}/download/"),
            page: base,
            practice: true,
        });
    }
    let repository = home.strip_prefix("https://github.com/")?;
    Some(Source {
        latest: format!("https://api.github.com/repos/{repository}/releases/latest"),
        files: format!("{home}/releases/download/"),
        page: format!("{home}/releases"),
        practice: false,
    })
}
fn here() -> Option<Source> {
    source(std::env::var("MEETING_RELEASES").ok().as_deref(), HOME)
}
fn agent(from: &Source) -> ureq::Agent {
    let agent = ureq::AgentBuilder::new()
        .https_only(!from.practice)
        .timeout_connect(Duration::from_secs(12))
        .timeout_read(Duration::from_secs(30))
        .user_agent(concat!("meeting-room/", env!("CARGO_PKG_VERSION")));
    // Windows judges the connection, as it does for a browser. It knows the certificates that an
    // antivirus or a company adds, which the built-in list does not.
    match native_tls::TlsConnector::new() {
        Ok(tls) => agent.tls_connector(Arc::new(tls)).build(),
        Err(_) => agent.build(),
    }
}

// Only a finished release with the expected file, its size and its checksum counts.
fn release(v: &V, from: &Source) -> Option<Release> {
    let number = v["tag_name"].as_str()?.trim_start_matches('v').to_owned();
    numbers(&number)?;
    if v["draft"] == true || v["prerelease"] == true {
        return None;
    }
    let name = format!("Meeting-Room-{number}.zip");
    let asset = v["assets"]
        .as_array()?
        .iter()
        .find(|a| a["name"] == name.as_str())?;
    let file = asset["browser_download_url"].as_str()?;
    let sum = asset["digest"].as_str()?.strip_prefix("sha256:")?;
    let size = asset["size"].as_u64()?;
    let safe = file.starts_with(&from.files)
        && !file.contains("..")
        && sum.len() == 64
        && sum.bytes().all(|b| b.is_ascii_hexdigit())
        && (1..=LARGEST).contains(&size);
    safe.then(|| Release {
        notes: v["body"]
            .as_str()
            .unwrap_or("")
            .chars()
            .take(8000)
            .collect(),
        file: file.to_owned(),
        sum: sum.to_ascii_lowercase(),
        size,
        number,
    })
}

fn look() -> Result<Option<Release>, Problem> {
    let from = here().ok_or("source")?;
    let answer = agent(&from)
        .get(&from.latest)
        .set("Accept", "application/vnd.github+json")
        .call()
        .map_err(|e| match e {
            ureq::Error::Status(404, _) => "none",
            ureq::Error::Status(403 | 429, _) => "limit",
            _ => "offline",
        })?;
    let mut raw = String::new();
    answer
        .into_reader()
        .take(2_000_000)
        .read_to_string(&mut raw)
        .map_err(|_| "offline")?;
    let v = serde_json::from_str::<V>(&raw).map_err(|_| "format")?;
    let found = release(&v, &from).ok_or("format")?;
    Ok((numbers(&found.number) > numbers(VERSION)).then_some(found))
}

fn folder() -> Result<PathBuf, Problem> {
    let dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_owned))
        .ok_or("disk")?;
    // Beside its own source the exchange would overwrite files that someone is working on.
    if dir.join("Cargo.toml").exists() || dir.join("deps").is_dir() {
        return Err("source");
    }
    Ok(dir)
}
fn cancelled() -> Result<(), Problem> {
    if STATE.lock().unwrap().cancelled {
        return Err("cancelled");
    }
    Ok(())
}
fn download(r: &Release, to: &Path) -> Result<(), Problem> {
    let from = here().ok_or("source")?;
    let mut body = agent(&from)
        .get(&r.file)
        .call()
        .map_err(|_| "offline")?
        .into_reader();
    let mut file = fs::File::create(to).map_err(|_| "disk")?;
    let (mut sum, mut total, mut part) = (Sha256::new(), 0u64, vec![0u8; 65536]);
    loop {
        cancelled()?;
        let n = body.read(&mut part).map_err(|_| "offline")?;
        if n == 0 {
            break;
        }
        total += n as u64;
        if total > r.size {
            return Err("damaged");
        }
        sum.update(&part[..n]);
        file.write_all(&part[..n]).map_err(|_| "disk")?;
        STATE.lock().unwrap().done = total * 100 / r.size;
    }
    file.sync_all().map_err(|_| "disk")?;
    let got: String = sum.finalize().iter().map(|b| format!("{b:02x}")).collect();
    // A connection that ends early is not a damaged release.
    if total < r.size {
        return Err("offline");
    }
    if got == r.sum { Ok(()) } else { Err("damaged") }
}

fn unpack(file: &Path, to: &Path, number: &str) -> Result<(), Problem> {
    let archive = fs::File::open(file).map_err(|_| "disk")?;
    let mut archive = zip::ZipArchive::new(archive).map_err(|_| "damaged")?;
    let root = format!("Meeting Room {number}");
    let mut left = 3 * LARGEST;
    if archive.len() > 5000 {
        return Err("damaged");
    }
    for i in 0..archive.len() {
        cancelled()?;
        let mut entry = archive.by_index(i).map_err(|_| "damaged")?;
        let path = entry.enclosed_name().ok_or("damaged")?;
        let path = path.strip_prefix(&root).map_err(|_| "damaged")?.to_owned();
        let Some(top) = path.components().next() else {
            continue;
        };
        let top = top.as_os_str().to_string_lossy().to_lowercase();
        let plain = path.components().all(
            |c| matches!(c, Component::Normal(s) if !s.to_string_lossy().contains([':', '\\'])),
        );
        if !plain || entry.is_symlink() || KEPT.contains(&top.as_str()) {
            return Err("damaged");
        }
        let target = to.join(&path);
        if entry.is_dir() {
            fs::create_dir_all(target).map_err(|_| "disk")?;
            continue;
        }
        fs::create_dir_all(target.parent().unwrap()).map_err(|_| "disk")?;
        let mut out = fs::File::create(target).map_err(|_| "disk")?;
        let n = io::copy(&mut (&mut entry).take(left + 1), &mut out).map_err(|_| "damaged")?;
        left = left.checked_sub(n).ok_or("damaged")?;
    }
    let complete = [
        EXE,
        "browser/server.cjs",
        "browser/node_modules/playwright-core/package.json",
    ];
    if complete.iter().all(|f| to.join(f).is_file()) {
        Ok(())
    } else {
        Err("damaged")
    }
}

// Windows may refuse the new program, for example because it is not signed. Better to know now.
fn answers(exe: &Path, number: &str) -> Result<(), Problem> {
    let mut c = std::process::Command::new(exe);
    c.arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let mut child = c.spawn().map_err(|_| "blocked")?;
    for _ in 0..300 {
        if child.try_wait().map_err(|_| "blocked")?.is_some() {
            let mut said = String::new();
            if let Some(mut out) = child.stdout.take() {
                let _ = out.read_to_string(&mut said);
            }
            return if said.trim() == number {
                Ok(())
            } else {
                Err("blocked")
            };
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let _ = child.kill();
    let _ = child.wait();
    Err("blocked")
}

fn prepare(r: &Release) -> Result<(), Problem> {
    let work = folder()?.join("update");
    let (zip, fresh) = (work.join("download.zip"), work.join("new"));
    fs::create_dir_all(&work).map_err(|_| "disk")?;
    let lock = claim(&work)?;
    clear(&work);
    fs::create_dir_all(&fresh).map_err(|_| "disk")?;
    let done = download(r, &zip).and_then(|()| {
        STATE.lock().unwrap().stage = "testing";
        unpack(&zip, &fresh, &r.number)?;
        answers(&fresh.join(EXE), &r.number)?;
        // Cancel and ready exclude each other.
        let mut s = STATE.lock().unwrap();
        if s.cancelled {
            return Err("cancelled");
        }
        s.lock = Some(lock);
        s.stage = "ready";
        Ok(())
    });
    let _ = fs::remove_file(&zip);
    if done.is_err() {
        clear(&work);
    }
    done
}
fn claim(work: &Path) -> Result<fs::File, Problem> {
    let file = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(work.join("lock"))
        .map_err(|_| "disk")?;
    file.try_lock().map_err(|_| "busy")?;
    Ok(file)
}
// Leftovers of an update that did not get to its end. The replaced version stays.
fn clear(work: &Path) {
    let _ = fs::remove_file(work.join("download.zip"));
    let _ = fs::remove_dir_all(work.join("new"));
}

// Defender or a helper that is just ending can hold a file for a moment.
fn patiently(from: &Path, to: &Path) -> io::Result<()> {
    let mut tries = 0;
    loop {
        match fs::rename(from, to) {
            Err(e) if tries < 40 && e.kind() == io::ErrorKind::PermissionDenied => tries += 1,
            Err(e) if tries < 40 && e.raw_os_error() == Some(32) => tries += 1,
            other => return other,
        }
        std::thread::sleep(Duration::from_millis(200));
    }
}
type Moves = Vec<(PathBuf, PathBuf)>;
fn undo(moves: &Moves) -> bool {
    let mut whole = true;
    for (from, to) in moves.iter().rev() {
        whole &= patiently(to, from).is_ok();
    }
    whole
}
fn waiting(place: &OsStr) -> OsString {
    let mut name = place.to_owned();
    name.push(".new");
    name
}
// Meetings can be in there if someone opened the previous version where it lies.
fn make_room(old: &Path) -> io::Result<()> {
    if KEPT.iter().any(|name| old.join(name).exists()) {
        let free = (1..)
            .map(|n| old.with_file_name(format!("previous-{n}")))
            .find(|p| !p.exists())
            .unwrap();
        fs::rename(old, free)?;
    } else if old.exists() {
        fs::remove_dir_all(old)?;
    }
    fs::create_dir(old)
}
// Puts every file and folder of the new version in the place of the old one, or changes nothing. The
// error says whether everything is back. A journal lets the next start repair what a power cut left.
fn exchange(dir: &Path, exe: &OsStr, number: &str) -> Result<Moves, bool> {
    let work = dir.join("update");
    let (fresh, old, journal) = (
        work.join("new"),
        work.join("previous"),
        work.join("journal.json"),
    );
    let mut moved: Moves = vec![];
    let mut all = || -> io::Result<()> {
        make_room(&old)?;
        let mut names = fs::read_dir(&fresh)?
            .map(|e| e.map(|e| e.file_name()))
            .collect::<io::Result<Vec<OsString>>>()?;
        // The program goes last. Until then the old one still starts and can repair the rest.
        names.sort_by_key(|n| n == EXE);
        if names.last().is_none_or(|n| n != EXE) {
            return Err(io::ErrorKind::NotFound.into());
        }
        // Someone may have renamed the program. Shortcuts point to that name.
        let place = |name: &OsString| {
            if name == EXE {
                exe.to_owned()
            } else {
                name.clone()
            }
        };
        let places: Vec<OsString> = names.iter().map(place).collect();
        let listed: Vec<_> = places.iter().map(|p| p.to_string_lossy()).collect();
        fs::write(
            &journal,
            json!({"number":number,"names":listed}).to_string(),
        )?;
        for (name, place) in names.iter().zip(&places) {
            // Whatever holds the new file is waited for while the old one is still in its place.
            let (next, here) = (dir.join(waiting(place)), dir.join(place));
            let mut step = |from: PathBuf, to: PathBuf| -> io::Result<()> {
                patiently(&from, &to)?;
                moved.push((from, to));
                Ok(())
            };
            step(fresh.join(name), next.clone())?;
            if here.exists() {
                step(here.clone(), old.join(place))?;
            }
            step(next, here)?;
        }
        Ok(())
    };
    let result = match all() {
        Ok(()) => Ok(moved),
        Err(_) => Err(undo(&moved)),
    };
    if !matches!(result, Err(false)) {
        let _ = fs::remove_file(&journal);
    }
    let _ = fs::remove_dir_all(&fresh);
    result
}
// The program ended in the middle of an exchange. This is the old version, so its other files return.
fn repair(dir: &Path, version: &str) -> bool {
    let work = dir.join("update");
    let journal = work.join("journal.json");
    let Some(v) = fs::read_to_string(&journal)
        .ok()
        .and_then(|raw| serde_json::from_str::<V>(&raw).ok())
    else {
        return false;
    };
    let names = v["names"].as_array().cloned().unwrap_or_default();
    let mut whole = true;
    for name in names.iter().filter_map(V::as_str) {
        let (old, here) = (work.join("previous").join(name), dir.join(name));
        let spare = dir.join(waiting(OsStr::new(name)));
        // The program itself goes last, so its new version in place means that all of it is.
        if v["number"] != version && old.exists() {
            let gone = !here.exists() || patiently(&here, &spare).is_ok();
            whole &= gone && patiently(&old, &here).is_ok();
        }
        let _ = fs::remove_file(&spare);
        let _ = fs::remove_dir_all(&spare);
    }
    if whole {
        let _ = fs::remove_file(journal);
    }
    v["number"] != version
}

pub async fn control(a: &App, v: &V) -> ResultV {
    match v["action"].as_str() {
        Some("status") => {}
        Some("check") => {
            let busy = |s: &State| matches!(s.stage, "downloading" | "testing" | "ready");
            if !busy(&STATE.lock().unwrap()) {
                let found = tokio::task::spawn_blocking(look)
                    .await
                    .unwrap_or(Err("offline"));
                let mut s = STATE.lock().unwrap();
                if !busy(&s) {
                    s.problem = found.as_ref().err().copied().unwrap_or("");
                    if let Ok(found) = found {
                        s.stage = if found.is_some() { "found" } else { "current" };
                        s.release = found;
                    }
                }
            }
        }
        Some("install") => {
            let mut s = STATE.lock().unwrap();
            if s.stage == "found"
                && let Some(r) = s.release.clone()
            {
                (s.stage, s.done, s.problem, s.cancelled) = ("downloading", 0, "", false);
                std::thread::spawn(move || {
                    let done = prepare(&r);
                    if let Err(problem) = done {
                        let mut s = STATE.lock().unwrap();
                        s.stage = "found";
                        s.problem = if problem == "cancelled" { "" } else { problem };
                    }
                });
            }
        }
        Some("cancel") => {
            let mut s = STATE.lock().unwrap();
            s.cancelled = matches!(s.stage, "downloading" | "testing");
        }
        Some("restart") => {
            // Another window or the phone may be in the middle of a round.
            if a.round.lock().unwrap().is_some() {
                return Ok(json!({"held":"round"}));
            }
            if picker::saving() {
                return Ok(json!({"held":"saving"}));
            }
            let mut s = STATE.lock().unwrap();
            if s.stage != "ready" {
                return Err("طلب غير معروف".into());
            }
            s.restart = true;
            QUIT.notify_one();
        }
        _ => return Err("طلب غير معروف".into()),
    }
    let mut s = STATE.lock().unwrap();
    let result = s.result.take();
    let r = s.release.as_ref();
    Ok(json!({
        "stage":s.stage,"done":s.done,"problem":s.problem,"result":result,
        "latest":r.map(|r| &r.number),"notes":r.map(|r| &r.notes),"page":here().map(|h| h.page),
    }))
}
// Without a window there is nothing to close, so the page asks the program itself to end.
pub async fn quit() {
    QUIT.notified().await
}

pub fn started() {
    let Ok(dir) = folder() else { return };
    let work = dir.join("update");
    // Without the lock another copy from this folder is busy with an update.
    if !work.is_dir() || claim(&work).is_err() {
        return;
    }
    let interrupted = repair(&dir, VERSION);
    clear(&work);
    let note = work.join("result.json");
    let told = fs::read_to_string(&note)
        .ok()
        .and_then(|raw| serde_json::from_str::<V>(&raw).ok())
        // A success is only true for the version that it names.
        .filter(|v| v["ok"] != true || v["to"] == VERSION);
    let _ = fs::remove_file(note);
    STATE.lock().unwrap().result = match told {
        Some(v) => v,
        None if interrupted => json!({"ok":false,"whole":!work.join("journal.json").exists()}),
        None => V::Null,
    };
}
// Runs when meetings, helpers and the local address are closed. Until the files are exchanged the
// caller's claim on the meetings is kept, so that a second click on the icon cannot come in between.
pub fn finish<T>(claimed: T) {
    let mut s = STATE.lock().unwrap();
    let (Some(r), "ready") = (s.release.clone(), s.stage) else {
        return;
    };
    let (Ok(dir), Ok(exe)) = (folder(), std::env::current_exe()) else {
        return;
    };
    let Some(name) = exe.file_name() else { return };
    let start = || {
        std::process::Command::new(dir.join(name))
            .args(std::env::args_os().skip(1))
            .current_dir(&dir)
            .spawn()
    };
    let tell = |v: V| {
        let _ = fs::write(dir.join("update/result.json"), v.to_string());
    };
    let done = exchange(&dir, name, &r.number);
    match &done {
        Ok(_) => tell(json!({"ok":true,"to":r.number})),
        Err(whole) => tell(json!({"ok":false,"whole":whole})),
    }
    drop(claimed);
    s.lock = None;
    if !s.restart || start().is_ok() {
        return;
    }
    // Something stopped the new program after all, so the one that worked comes back.
    if let Ok(moves) = done {
        tell(json!({"ok":false,"whole":undo(&moves)}));
    }
    if start().is_err() {
        desktop::report("update");
    }
}

#[cfg(test)]
#[path = "update_tests.rs"]
mod tests;
