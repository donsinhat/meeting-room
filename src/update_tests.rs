use super::*;
use zip::write::SimpleFileOptions;

const PAGE: &str = "https://github.com/someone/meeting-room";
fn place(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("meeting-update-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}
fn write(file: PathBuf, text: &str) {
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(file, text).unwrap();
}
fn read(file: PathBuf) -> String {
    fs::read_to_string(file).unwrap()
}
fn sample() -> V {
    json!({"tag_name":"v2.1.0","draft":false,"prerelease":false,"body":"وش الجديد","assets":[
        {"name":"Source.zip","size":5,"digest":null,"browser_download_url":"https://example.com/x"},
        {"name":"Meeting-Room-2.1.0.zip","size":9000,"digest":format!("sha256:{}","A1".repeat(32)),
         "browser_download_url":format!("{PAGE}/releases/download/v2.1.0/Meeting-Room-2.1.0.zip")}]})
}

#[test]
fn versions_are_compared_as_numbers() {
    assert!(numbers("1.10.0") > numbers("1.9.9"));
    assert!(numbers("2.0.0") > numbers("1.99.99"));
    for odd in [
        "",
        "1",
        "1.2",
        "1.2.3.4",
        "1.2.x",
        "1.2.-3",
        "1..3",
        "1.2.99999999",
    ] {
        assert_eq!(numbers(odd), None, "{odd}");
    }
    assert!(numbers(VERSION).is_some());
}

#[test]
fn only_the_project_page_or_this_computer_is_asked() {
    let real = source(None, PAGE).unwrap();
    assert_eq!(
        real.latest,
        "https://api.github.com/repos/someone/meeting-room/releases/latest"
    );
    assert!(!real.practice);
    assert!(
        source(Some("http://127.0.0.1:8080"), PAGE)
            .unwrap()
            .practice
    );
    for other in [
        "http://example.com:80",
        "http://127.0.0.1:80@example.com",
        "http://127.0.0.1:80/x",
        "https://127.0.0.1:80",
        "http://127.0.0.1.example.com:80",
        "",
    ] {
        assert!(!source(Some(other), PAGE).unwrap().practice, "{other}");
    }
    assert!(source(None, "").is_none());
    assert!(
        source(None, HOME).is_some(),
        "Cargo.toml names the project page"
    );
}

#[test]
fn a_release_counts_only_with_its_own_file_size_and_checksum() {
    let from = source(None, PAGE).unwrap();
    let good = release(&sample(), &from).unwrap();
    assert_eq!(
        (good.number.as_str(), good.size, good.notes.as_str()),
        ("2.1.0", 9000, "وش الجديد")
    );
    assert_eq!(good.sum, "a1".repeat(32));
    let broken: [(&str, V); 10] = [
        ("/draft", json!(true)),
        ("/prerelease", json!(true)),
        ("/tag_name", json!("nightly")),
        ("/tag_name", json!("v2.2.0")),
        ("/assets", json!([])),
        ("/assets/1/size", json!(0)),
        ("/assets/1/size", json!(LARGEST + 1)),
        ("/assets/1/digest", V::Null),
        ("/assets/1/digest", json!("sha256:abc")),
        (
            "/assets/1/browser_download_url",
            json!(
                "https://github.com/other/meeting-room/releases/download/v2.1.0/Meeting-Room-2.1.0.zip"
            ),
        ),
    ];
    for (at, value) in broken {
        let mut v = sample();
        *v.pointer_mut(at).unwrap() = value.clone();
        assert_eq!(release(&v, &from), None, "{at} {value}");
    }
}

fn archive(dir: &Path, names: &[&str]) -> PathBuf {
    let file = dir.join("test.zip");
    let mut zip = zip::ZipWriter::new(fs::File::create(&file).unwrap());
    let plain = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    for name in names {
        zip.start_file(*name, plain).unwrap();
        zip.write_all(name.as_bytes()).unwrap();
    }
    zip.finish().unwrap();
    file
}
const WHOLE: [&str; 4] = [
    "Meeting Room 2.1.0/Meeting Room.exe",
    "Meeting Room 2.1.0/ابدأ هنا.html",
    "Meeting Room 2.1.0/browser/server.cjs",
    "Meeting Room 2.1.0/browser/node_modules/playwright-core/package.json",
];
#[test]
fn an_archive_is_unpacked_only_when_it_is_a_whole_version_and_nothing_else() {
    let dir = place("unpack");
    let to = dir.join("new");
    fs::create_dir(&to).unwrap();
    assert_eq!(unpack(&archive(&dir, &WHOLE), &to, "2.1.0"), Ok(()));
    assert!(to.join("ابدأ هنا.html").is_file());
    assert_eq!(
        unpack(&archive(&dir, &WHOLE), &to, "2.2.0"),
        Err("damaged"),
        "another number"
    );
    for extra in [
        "Meeting Room 2.1.0/data/meetings.sqlite",
        "Meeting Room 2.1.0/DATA/x",
        "Meeting Room 2.1.0/update/x",
        "Meeting Room 2.1.0/voice-runtime/x",
        "Meeting Room 2.1.0/../../outside.txt",
        "../outside.txt",
        "C:/outside.txt",
        "Meeting Room 2.1.0/a.txt:stream",
        "elsewhere/x",
    ] {
        let names = [&WHOLE[..], &[extra]].concat();
        assert_eq!(
            unpack(&archive(&dir, &names), &to, "2.1.0"),
            Err("damaged"),
            "{extra}"
        );
    }
    assert!(!dir.join("outside.txt").exists());
    fs::remove_dir_all(&to).unwrap();
    fs::create_dir(&to).unwrap();
    assert_eq!(
        unpack(&archive(&dir, &WHOLE[..3]), &to, "2.1.0"),
        Err("damaged"),
        "a missing helper"
    );
    write(dir.join("text.zip"), "not an archive");
    assert_eq!(unpack(&dir.join("text.zip"), &to, "2.1.0"), Err("damaged"));
    fs::remove_dir_all(dir).unwrap();
}

fn installed(name: &str) -> PathBuf {
    let dir = place(name);
    for (file, text) in [
        ("My Room.exe", "old"),
        ("browser/server.cjs", "old"),
        ("browser/gone.cjs", "old"),
        ("README.md", "mine"),
        ("data/meetings.sqlite", "meetings"),
        ("voice-runtime/x", "voice"),
        ("update/previous/Meeting Room.exe", "older"),
        ("update/new/Meeting Room.exe", "new"),
        ("update/new/browser/server.cjs", "new"),
        ("update/new/LICENSE", "new"),
    ] {
        write(dir.join(file), text);
    }
    dir
}
#[test]
fn an_exchange_replaces_the_version_and_keeps_the_meetings_and_the_old_files() {
    let dir = installed("exchange");
    exchange(&dir, OsStr::new("My Room.exe"), "2.1.0").unwrap();
    for (file, text) in [
        ("My Room.exe", "new"),
        ("browser/server.cjs", "new"),
        ("LICENSE", "new"),
        ("README.md", "mine"),
        ("data/meetings.sqlite", "meetings"),
        ("voice-runtime/x", "voice"),
        ("update/previous/My Room.exe", "old"),
        ("update/previous/browser/gone.cjs", "old"),
    ] {
        assert_eq!(read(dir.join(file)), text, "{file}");
    }
    assert!(!dir.join("browser/gone.cjs").exists());
    assert!(!dir.join("Meeting Room.exe").exists());
    assert!(!dir.join("update/new").exists());
    assert!(!dir.join("update/previous/Meeting Room.exe").exists());
    fs::remove_dir_all(dir).unwrap();
}
#[test]
fn a_failed_exchange_puts_everything_back() {
    use std::os::windows::fs::OpenOptionsExt;
    let dir = installed("rollback");
    // Open without sharing, as a program that holds the file would.
    let held = fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(dir.join("My Room.exe"))
        .unwrap();
    assert!(exchange(&dir, OsStr::new("My Room.exe"), "2.1.0").unwrap_err());
    drop(held);
    for (file, text) in [
        ("My Room.exe", "old"),
        ("browser/server.cjs", "old"),
        ("browser/gone.cjs", "old"),
        ("data/meetings.sqlite", "meetings"),
    ] {
        assert_eq!(read(dir.join(file)), text, "{file}");
    }
    assert!(!dir.join("LICENSE").exists());
    fs::remove_dir_all(dir).unwrap();
}

fn untouched(dir: &Path) {
    for (file, text) in [
        ("My Room.exe", "old"),
        ("browser/server.cjs", "old"),
        ("browser/gone.cjs", "old"),
        ("README.md", "mine"),
        ("data/meetings.sqlite", "meetings"),
        ("voice-runtime/x", "voice"),
    ] {
        assert_eq!(read(dir.join(file)), text, "{file}");
    }
    let odd = |e: io::Result<fs::DirEntry>| {
        let name = e.unwrap().file_name().into_string().unwrap();
        name.ends_with(".new").then_some(name)
    };
    assert_eq!(fs::read_dir(dir).unwrap().find_map(odd), None);
}
#[test]
fn a_new_version_without_its_program_is_no_success() {
    let dir = installed("incomplete");
    fs::remove_file(dir.join("update/new/Meeting Room.exe")).unwrap();
    assert!(exchange(&dir, OsStr::new("My Room.exe"), "2.1.0").unwrap_err());
    untouched(&dir);
    fs::remove_dir_all(dir).unwrap();
}
#[test]
fn an_exchange_can_be_taken_back_when_the_new_program_does_not_start() {
    let dir = installed("undo");
    let moves = exchange(&dir, OsStr::new("My Room.exe"), "2.1.0").unwrap();
    assert_eq!(read(dir.join("My Room.exe")), "new");
    fs::create_dir_all(dir.join("update/new")).unwrap();
    assert!(undo(&moves));
    untouched(&dir);
    fs::remove_dir_all(dir).unwrap();
}
#[test]
fn a_power_cut_in_the_middle_is_repaired_by_the_next_start() {
    let dir = installed("journal");
    let work = dir.join("update");
    assert!(!repair(&dir, "2.0.0"), "nothing happened");
    // The helpers are already new and the program is about to follow.
    let journal = json!({"number":"2.1.0","names":["LICENSE","browser","My Room.exe"]});
    write(work.join("journal.json"), &journal.to_string());
    fs::remove_dir_all(work.join("previous")).unwrap();
    fs::create_dir(work.join("previous")).unwrap();
    fs::rename(dir.join("browser"), work.join("previous/browser")).unwrap();
    fs::rename(work.join("new/browser"), dir.join("browser")).unwrap();
    fs::rename(
        work.join("new/Meeting Room.exe"),
        dir.join("My Room.exe.new"),
    )
    .unwrap();
    assert!(repair(&dir, "2.0.0"));
    untouched(&dir);
    assert!(!work.join("journal.json").exists());
    // The cut came after the last file. The new version runs and stays.
    write(work.join("journal.json"), &journal.to_string());
    write(work.join("previous/browser/server.cjs"), "older");
    assert!(!repair(&dir, "2.1.0"));
    untouched(&dir);
    fs::remove_dir_all(dir).unwrap();
}
#[test]
fn meetings_made_in_the_previous_version_are_never_deleted() {
    let dir = installed("previous");
    write(dir.join("update/previous/data/meetings.sqlite"), "there");
    write(
        dir.join("update/previous-1/data/meetings.sqlite"),
        "earlier",
    );
    exchange(&dir, OsStr::new("My Room.exe"), "2.1.0").unwrap();
    for (file, text) in [
        ("update/previous-1/data/meetings.sqlite", "earlier"),
        ("update/previous-2/data/meetings.sqlite", "there"),
        ("update/previous/My Room.exe", "old"),
        ("data/meetings.sqlite", "meetings"),
    ] {
        assert_eq!(read(dir.join(file)), text, "{file}");
    }
    fs::remove_dir_all(dir).unwrap();
}
#[test]
fn only_one_copy_at_a_time_works_in_the_update_folder() {
    let dir = place("lock");
    let first = claim(&dir).unwrap();
    assert_eq!(claim(&dir).unwrap_err(), "busy");
    drop(first);
    assert!(claim(&dir).is_ok());
    fs::remove_dir_all(dir).unwrap();
}

#[tokio::test]
async fn phones_and_visiting_participants_cannot_touch_updates() {
    let mut app = crate::app_tests::instance("offline".into());
    for action in ["status", "check", "install", "cancel", "restart"] {
        let ask = json!({"op":"update","action":action,"visit":"unknown"});
        assert!(browser::route(&mut app, &ask).unwrap().is_err());
    }
    // Nothing was found, so there is nothing to install or to restart for.
    let ask = |action: &str| json!({"op":"update","action":action});
    assert_eq!(control(&app, &ask("install")).await.unwrap()["stage"], "");
    assert!(control(&app, &ask("restart")).await.is_err());
    assert!(control(&app, &ask("other")).await.is_err());
}
