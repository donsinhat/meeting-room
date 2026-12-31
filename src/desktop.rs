//! One native Windows window and an embedded WebView2. The loopback server belongs to this process.
use std::{
    fs::TryLockError,
    fs::{File, OpenOptions},
    hash::{DefaultHasher, Hash, Hasher},
    path::{Path, PathBuf},
    time::Duration,
};
use tao::platform::{
    run_return::EventLoopExtRunReturn,
    windows::{IconExtWindows, WindowBuilderExtWindows, WindowExtWindows},
};
use tao::window::Icon;
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    window::WindowBuilder,
};
use windows::{
    Win32::UI::Shell::ShellExecuteW,
    Win32::UI::WindowsAndMessaging::{
        FindWindowW, IsIconic, MB_ICONERROR, MB_OK, MessageBoxW, SW_RESTORE, SW_SHOWNORMAL,
        SetForegroundWindow, ShowWindow,
    },
    core::HSTRING,
};
use wry::{NewWindowResponse, WebContext, WebViewBuilder};

// The profile lock is taken before SQLite or the loopback socket is opened. Windows releases the
// kernel lock even on a crash. A process owning a TCP port is never treated as the app.
pub struct Instance {
    _file: File,
    class: String,
}
pub fn claim(root: &Path) -> std::io::Result<Option<Instance>> {
    let mut hash = DefaultHasher::new();
    root.canonicalize()?
        .to_string_lossy()
        .to_lowercase()
        .hash(&mut hash);
    let class = format!("MeetingRoom_{:016x}", hash.finish());
    let file = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(root.join("desktop.lock"))?;
    for _ in 0..100 {
        match file.try_lock() {
            Ok(()) => return Ok(Some(Instance { _file: file, class })),
            Err(TryLockError::Error(e)) => return Err(e),
            Err(TryLockError::WouldBlock) => {}
        }
        // SAFETY: the class is an owned null-terminated string. No pointers are shared
        // with the previous process. The APIs fail harmlessly if the window has closed.
        unsafe {
            if let Ok(hwnd) = FindWindowW(&HSTRING::from(&class), None) {
                if IsIconic(hwnd).as_bool() {
                    let _ = ShowWindow(hwnd, SW_RESTORE);
                }
                let _ = SetForegroundWindow(hwnd);
                return Ok(None);
            }
        }
        std::thread::sleep(Duration::from_millis(40));
    }
    // The first launch still owns this exact profile and will show its own window.
    Ok(None)
}
pub fn report(reason: &str) {
    // Shown before any language preference is known.
    let (ar, en) = if reason.contains("WebView") || reason.contains("webview") {
        (
            "تأكد من تثبيت Microsoft Edge WebView2 على جهازك.",
            "Check that Microsoft Edge WebView2 is installed.",
        )
    } else if reason == "update" {
        (
            "ما اشتغلت النسخة الجديدة ولا رجعت السابقة. اجتماعاتك سليمة في مجلد data. انسخ محتويات update\\previous إلى مجلد البرنامج وافتحه من جديد.",
            "The new version did not start and the previous one did not come back. Your meetings are safe in the data folder. Copy what is in update\\previous into the app folder and open it again.",
        )
    } else if reason.contains("10048") {
        (
            "المنفذ المطلوب مشغول. أغلق النسخة السابقة وأعد المحاولة.",
            "The port is in use. Close the other copy and try again.",
        )
    } else if ["not a database", "malformed"]
        .iter()
        .any(|s| reason.contains(s))
    {
        (
            "ملف الاجتماعات تالف. لا تحذفه. انقل meetings.sqlite من مجلد data إلى مكان آخر وافتح البرنامج من جديد.",
            "The meetings file is damaged. Do not delete it. Move meetings.sqlite out of the data folder and open the app again.",
        )
    } else {
        (
            "تأكد من إمكانية الكتابة في مجلد التطبيق وأعد المحاولة.",
            "Check that the app folder can be written and try again.",
        )
    };
    let msg = HSTRING::from(format!(
        "تعذّر فتح الاجتماع. {ar}\n\nMeeting Room could not open. {en}"
    ));
    // SAFETY: Both strings are alive throughout the synchronous error dialog.
    unsafe {
        let _ = MessageBoxW(
            None,
            &msg,
            &HSTRING::from("Meeting Room"),
            MB_OK | MB_ICONERROR,
        );
    }
}
// WebView2 storage belongs to a specific origin. Keep a profile-scoped copy of appearance,
// preferences and splitter sizes so moving to a fallback port never resets them.
fn preferences_from(raw: &str) -> Option<serde_json::Value> {
    if raw.len() > 32768 {
        return None;
    }
    let doc: serde_json::Value = serde_json::from_str(raw).ok()?;
    if !doc["ui"].is_object() || !doc["rails"].is_object() {
        return None;
    }
    Some(serde_json::json!({"ui":doc["ui"],"rails":doc["rails"]}))
}
fn store_preferences(file: &Path, raw: &str) -> std::io::Result<()> {
    let prefs = preferences_from(raw).ok_or(std::io::ErrorKind::InvalidData)?;
    let staging = file.with_extension("json.tmp");
    std::fs::write(&staging, prefs.to_string())?;
    std::fs::rename(staging, file)
}
fn restore_preferences(file: &Path, origin: &str) -> String {
    let snapshot = std::fs::read_to_string(file)
        .ok()
        .and_then(|txt| preferences_from(&txt));
    // Data is JSON-encoded as a string, never interpolated into executable statements.
    let encoded = serde_json::Value::String(serde_json::Value::from(snapshot).to_string());
    format!(
        r#"if (window === window.top && location.origin === "{origin}") {{
        window.meetingDesktop = true;
        try {{
            if (!sessionStorage.getItem("meeting-room-hydrated")) {{
                const snapshot = JSON.parse({encoded});
                if (snapshot) {{
                    localStorage.setItem("meeting-room-ui-v3", JSON.stringify(snapshot.ui));
                    localStorage.setItem("meeting-room-rails", JSON.stringify(snapshot.rails));
                }}
                sessionStorage.setItem("meeting-room-hydrated","1");
            }}
        }} catch {{}}
    }}"#
    )
}

// Opens an address in the user's browser after the page has shown it. Nothing but a web address may
// reach the shell, which would start programs as well.
fn web_address(text: &str) -> Option<&str> {
    let rest = text
        .strip_prefix("https://")
        .or_else(|| text.strip_prefix("http://"))?;
    let plain = text.len() <= 4000 && text.bytes().all(|b| b.is_ascii_graphic() && b != b'"');
    (plain && rest.starts_with(|c: char| c.is_ascii_alphanumeric() || c == '[')).then_some(text)
}
fn open_link(text: &str) {
    let Some(address) = web_address(text) else {
        return;
    };
    let address = HSTRING::from(address);
    // SAFETY: the string outlives the call.
    unsafe {
        ShellExecuteW(
            None,
            windows::core::w!("open"),
            &address,
            None,
            None,
            SW_SHOWNORMAL,
        );
    }
}
// Opens the folder with the exported file selected. The path is the one chosen in the save window, never
// one from the page, and Windows file names cannot hold a quotation mark.
fn show_in_folder(path: &Path) {
    use std::os::windows::process::CommandExt;
    let root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
    let _ = std::process::Command::new(Path::new(&root).join("explorer.exe"))
        .raw_arg(format!("/select,\"{}\"", path.display()))
        .spawn();
}
#[cfg(test)]
#[test]
fn only_plain_web_addresses_reach_the_shell() {
    for good in [
        "https://example.com/a?b=c#d",
        "http://[::1]:8080/",
        "https://xn--mgbh0fb.example/",
    ] {
        assert_eq!(web_address(good), Some(good));
    }
    for bad in [
        "file:///C:/Windows/System32/calc.exe",
        "C:\\Windows\\System32\\calc.exe",
        "https://",
        "https:///etc",
        "https://a b",
        "https://example.com/\" & calc",
        "https://example.com/\r\nx",
        "javascript:alert(1)",
        "ms-settings:",
        "",
    ] {
        assert_eq!(web_address(bad), None, "{bad}");
    }
    assert_eq!(
        web_address(&format!("https://e.com/{}", "a".repeat(5000))),
        None
    );
}
#[derive(Debug)]
enum Ui {
    PreferencesError,
    Ready,
    Close,
    KeepOpen,
    Asked,
    Saved(Option<PathBuf>),
    Reveal,
}
pub fn show(
    origin: String,
    root: PathBuf,
    server: tokio::task::JoinHandle<()>,
    instance: Instance,
) -> Result<Instance, Box<dyn std::error::Error>> {
    let mut events = EventLoopBuilder::<Ui>::with_user_event().build();
    let proxy = events.create_proxy();
    let reveal = proxy.clone();
    let mut profile = WebContext::new(Some(root.join("webview")));
    let mut size = LogicalSize::<f64>::new(1320.0, 846.0);
    if let Some(m) = events.primary_monitor() {
        let bounds = m.size().to_logical::<f64>(m.scale_factor());
        size.width = size.width.min((bounds.width - 46.0).max(360.0));
        size.height = size.height.min((bounds.height - 104.0).max(480.0));
    }
    let window = WindowBuilder::new()
        .with_window_icon(Icon::from_resource(1, Some(tao::dpi::PhysicalSize::new(32, 32))).ok())
        .with_taskbar_icon(Icon::from_resource(1, Some(tao::dpi::PhysicalSize::new(48, 48))).ok())
        .with_window_classname(instance.class.clone())
        .with_title("Meeting Room")
        .with_visible(false)
        .with_resizable(true)
        .with_inner_size(size)
        .with_min_inner_size(LogicalSize::new(360.0, 480.0))
        .build(&events)?;
    let owner = window.hwnd();
    let home = format!("{origin}/");
    let config = root.join("preferences.json");
    let attachment_root = root.clone();
    let webview = WebViewBuilder::new_with_web_context(&mut profile)
        .with_initialization_script(restore_preferences(&config, &origin))
        .with_url(&home)
        .with_background_color((21, 22, 25, 255))
        .with_devtools(false)
        .with_navigation_handler(move |url| url == home)
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_on_page_load_handler(move |event, _| {
            if matches!(event, wry::PageLoadEvent::Finished) {
                let _ = reveal.send_event(Ui::Ready);
            }
        })
        .with_ipc_handler(move |req| match req.body().as_str() {
            "close" => {
                let _ = proxy.send_event(Ui::Close);
            }
            "stay" => {
                let _ = proxy.send_event(Ui::KeepOpen);
            }
            "asked" => {
                let _ = proxy.send_event(Ui::Asked);
            }
            s if s.starts_with("save:") => {
                let saved = proxy.clone();
                crate::picker::export(&s[5..], &attachment_root, owner, move |path| {
                    let _ = saved.send_event(Ui::Saved(path));
                });
            }
            "reveal" => {
                let _ = proxy.send_event(Ui::Reveal);
            }
            s if s.starts_with("open:") => open_link(&s[5..]),
            s if s
                .strip_prefix("preferences:")
                .is_some_and(|raw| store_preferences(&config, raw).is_err()) =>
            {
                let _ = proxy.send_event(Ui::PreferencesError);
            }
            _ => {}
        })
        .build(&window)?;
    // When X was pressed, and whether the page answered. A page that hangs must not hold the window.
    let mut closing: Option<std::time::Instant> = None;
    let mut asked = false;
    let mut shown = false;
    let mut last_saved: Option<PathBuf> = None;
    // Return through the tokio runtime so dropping a room also closes pending CLI pipes.
    const CLOSE_SCRIPT: &str = "if(typeof confirmDesktopClose==='function') confirmDesktopClose(); else window.ipc.postMessage('close')";
    events.run_return(|event, _, control| {
        *control = ControlFlow::Wait;
        match event {
            Event::UserEvent(Ui::Ready) if !shown => {
                shown = true;
                window.set_visible(true);
                let _ = webview.focus();
            }
            Event::UserEvent(Ui::PreferencesError) => {
                let _=webview.evaluate_script("if (typeof toast==='function') toast(T('تعذّر حفظ تفضيلات التطبيق. تحقق من صلاحية الكتابة.', 'Could not save app preferences. Check write access.'))");
            }
            Event::UserEvent(Ui::KeepOpen) => closing = None,
            Event::UserEvent(Ui::Asked) => asked = true,
            Event::UserEvent(Ui::Saved(path)) => {
                let name = path
                    .as_ref()
                    .and_then(|p| p.file_name())
                    .map(|n| n.to_string_lossy().into_owned());
                let _ = webview.evaluate_script(&format!(
                    "if (typeof downloaded==='function') downloaded({})",
                    serde_json::json!(name)
                ));
                last_saved = path;
            }
            Event::UserEvent(Ui::Reveal) => {
                if let Some(path) = &last_saved {
                    show_in_folder(path);
                }
            }
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => match closing {
                None => {
                    closing = Some(std::time::Instant::now());
                    asked = false;
                    if webview.evaluate_script(CLOSE_SCRIPT).is_err() {
                        *control = ControlFlow::Exit;
                    }
                }
                Some(since) if !asked && since.elapsed().as_secs() >= 4 => {
                    *control = ControlFlow::Exit;
                }
                Some(_) => {}
            },
            Event::UserEvent(Ui::Close)
            | Event::WindowEvent {
                event: WindowEvent::Destroyed,
                ..
            } => *control = ControlFlow::Exit,
            _ => {}
        }
    });
    server.abort();
    drop(webview);
    drop(window);
    Ok(instance)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preferences_are_profile_scoped_and_replaced_as_one_document() {
        let root = std::env::temp_dir().join(format!("meeting-test-{}-عرض", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let file = root.join("preferences.json");
        let raw=serde_json::json!({"ui":{"lang":1,"name":"سؤال \"A-12\"","instructions":"line one\nline two"},"rails":{"left":234,"right":317},"unexpected":"ignored"}).to_string();
        store_preferences(&file, &raw).unwrap();
        let active = restore_preferences(&file, "http://127.0.0.1:12345");
        assert!(active.contains("12345") && active.contains("317") && !active.contains("ignored"));
        let previous = std::fs::read_to_string(&file).unwrap();
        assert!(store_preferences(&file, "{").is_err());
        assert!(store_preferences(&file, "{}").is_err());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), previous);
        store_preferences(&file, r#"{"ui":{"lang":0},"rails":{}}"#).unwrap();
        let restored = restore_preferences(&file, "http://127.0.0.1:23456");
        assert!(restored.contains("23456") && !restored.contains("317"));
        std::fs::remove_file(file).unwrap();
        std::fs::remove_dir(root).unwrap();
    }
}
