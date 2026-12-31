//! Windows Explorer's folder picker and save window, each running on its own STA thread.
use std::path::{Path, PathBuf};
use windows::{
    Win32::{
        Foundation::{ERROR_CANCELLED, HWND},
        System::Com::{
            CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
            CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize,
        },
        UI::{
            HiDpi::{DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetThreadDpiAwarenessContext},
            Shell::{
                Common::COMDLG_FILTERSPEC, FOLDERID_Downloads, FOS_DONTADDTORECENT,
                FOS_FORCEFILESYSTEM, FOS_NOCHANGEDIR, FOS_NOREADONLYRETURN, FOS_OVERWRITEPROMPT,
                FOS_PATHMUSTEXIST, FOS_PICKFOLDERS, FileOpenDialog, FileSaveDialog,
                IFileOpenDialog, IFileSaveDialog, IShellItem, KF_FLAG_DEFAULT,
                SHGetKnownFolderItem, SIGDN_FILESYSPATH,
            },
            WindowsAndMessaging::{GetClassNameW, GetForegroundWindow, GetWindowTextW, IsWindow},
        },
    },
    core::{GUID, HRESULT, HSTRING, PCWSTR, Result, w},
};
struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        // Created only after a successful CoInitializeEx on this thread.
        unsafe { CoUninitialize() }
    }
}

fn browser_owner() -> Option<HWND> {
    // Only parent the picker to the foreground browser, never an unrelated app.
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return None;
        }
        let mut buf = [0u16; 512];
        let n = GetWindowTextW(hwnd, &mut buf) as usize;
        let title = String::from_utf16_lossy(&buf[..n]);
        let n = GetClassNameW(hwnd, &mut buf) as usize;
        let class = String::from_utf16_lossy(&buf[..n]);
        (title.contains("Meeting Room")
            || class.starts_with("Chrome_WidgetWin_")
            || class == "MozillaWindowClass")
            .then_some(hwnd)
    }
}

fn choose(
    title: &HSTRING,
    ok_label: &HSTRING,
    owner: Option<HWND>,
    #[cfg(test)] initial: Option<&HSTRING>,
) -> Result<Option<String>> {
    // All COM interfaces are released before the STA guard, on the creating thread.
    unsafe {
        let _ = SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE).ok()?;
        let _sta = Apartment;
        let dialog: IFileOpenDialog =
            CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
        dialog.SetOptions(
            dialog.GetOptions()?
                | FOS_PICKFOLDERS
                | FOS_FORCEFILESYSTEM
                | FOS_PATHMUSTEXIST
                | FOS_NOCHANGEDIR
                | FOS_DONTADDTORECENT,
        )?;
        dialog.SetTitle(title)?;
        dialog.SetOkButtonLabel(ok_label)?;
        #[cfg(test)]
        if let Some(folder) = initial {
            use windows::Win32::UI::Shell::{IShellItem, SHCreateItemFromParsingName};
            let item: IShellItem = SHCreateItemFromParsingName(folder, None)?;
            dialog.SetFolder(&item)?;
        }
        let owner = owner.filter(|h| IsWindow(Some(*h)).as_bool() && *h == GetForegroundWindow());
        if let Err(e) = dialog.Show(owner) {
            if e.code() == HRESULT::from_win32(ERROR_CANCELLED.0) {
                return Ok(None);
            }
            return Err(e);
        }
        let path = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
        let value = path.to_string();
        CoTaskMemFree(Some(path.0.cast()));
        Ok(Some(value?))
    }
}

// Only the two kinds of file the app exports, and only a name. The folder is the person's choice.
fn export_name(name: &str) -> Option<(&str, &'static str)> {
    let kind = ["md", "json"]
        .into_iter()
        .find(|kind| Path::new(name).extension().is_some_and(|e| e == *kind))?;
    let plain = !name.contains(['\\', '/', ':', '"', '<', '>', '|', '?', '*'])
        && !name.chars().any(char::is_control);
    plain.then_some((name, kind))
}
fn ask_where(name: &str, kind: &str, lang: &str, owner: isize) -> Result<Option<PathBuf>> {
    let (title, confirm) = match lang {
        "en" => ("Meeting Room — Save file", "Save"),
        _ => ("Meeting Room — حفظ الملف", "حفظ"),
    };
    let (label, pattern) = match kind {
        "json" => (w!("JSON"), w!("*.json")),
        "" => (w!("All files"), w!("*.*")),
        _ => (w!("Markdown"), w!("*.md")),
    };
    // All COM interfaces are released before the STA guard, on the creating thread.
    unsafe {
        let _ = SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE).ok()?;
        let _sta = Apartment;
        let dialog: IFileSaveDialog =
            CoCreateInstance(&FileSaveDialog, None, CLSCTX_INPROC_SERVER)?;
        // Windows remembers the last folder for this window apart from the project picker.
        dialog.SetClientGuid(&GUID::from_u128(0x86a236e8_efb4_449b_93d9_a95e37c1a1e3))?;
        dialog.SetOptions(
            dialog.GetOptions()?
                | FOS_OVERWRITEPROMPT
                | FOS_NOREADONLYRETURN
                | FOS_FORCEFILESYSTEM
                | FOS_PATHMUSTEXIST
                | FOS_NOCHANGEDIR,
        )?;
        dialog.SetTitle(&HSTRING::from(title))?;
        dialog.SetOkButtonLabel(&HSTRING::from(confirm))?;
        dialog.SetFileTypes(&[COMDLG_FILTERSPEC {
            pszName: label,
            pszSpec: pattern,
        }])?;
        let extension = HSTRING::from(kind);
        if !kind.is_empty() {
            dialog.SetDefaultExtension(PCWSTR(extension.as_ptr()))?;
        }
        dialog.SetFileName(&HSTRING::from(name))?;
        if let Ok(folder) =
            SHGetKnownFolderItem::<IShellItem>(&FOLDERID_Downloads, KF_FLAG_DEFAULT, None)
        {
            let _ = dialog.SetDefaultFolder(&folder);
        }
        let owner = HWND(owner as *mut _);
        if let Err(e) = dialog.Show(IsWindow(Some(owner)).as_bool().then_some(owner)) {
            if e.code() == HRESULT::from_win32(ERROR_CANCELLED.0) {
                return Ok(None);
            }
            return Err(e);
        }
        let path = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
        let value = path.to_string();
        CoTaskMemFree(Some(path.0.cast()));
        Ok(Some(value?.into()))
    }
}
// Written beside the target first, so a full disk cannot damage a file that is being replaced.
fn write_export(path: &Path, text: &str) -> std::io::Result<()> {
    let staging = path.with_file_name(format!(".meeting-room-{}.tmp", std::process::id()));
    std::fs::write(&staging, text)
        .and_then(|()| std::fs::rename(&staging, path))
        .inspect_err(|_| {
            let _ = std::fs::remove_file(&staging);
        })
}
/// Asks where to save and writes the file. `done` gets the path, or None if it could not be saved, and
/// is not called when the person cancels. A second request while the window is open is ignored.
static SAVING: std::sync::Mutex<()> = std::sync::Mutex::new(());
// A save window is open or its file is being written.
pub fn saving() -> bool {
    SAVING.try_lock().is_err()
}
pub fn export(
    request: &str,
    root: &Path,
    owner: isize,
    done: impl FnOnce(Option<PathBuf>) + Send + 'static,
) {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(request) else {
        return done(None);
    };
    let source = v["attachment"]
        .as_str()
        .and_then(|id| crate::attachments::export_path(root, id));
    std::thread::spawn(move || {
        let Ok(_guard) = SAVING.try_lock() else {
            return;
        };
        if let Some(file) = source {
            let Some(name) = v["name"].as_str().filter(|n| {
                !n.contains(['/', '\\', ':', '"', '<', '>', '|', '?', '*'])
                    && !n.chars().any(char::is_control)
            }) else {
                return done(None);
            };
            match ask_where(name, "", v["lang"].as_str().unwrap_or("ar"), owner) {
                Ok(None) => {}
                Ok(Some(path)) => {
                    let tmp =
                        path.with_file_name(format!(".meeting-room-{}.part", std::process::id()));
                    let saved = std::fs::File::open(file).and_then(|mut reader| {
                        let mut writer = std::fs::File::create_new(&tmp)?;
                        let result =
                            std::io::copy(&mut reader, &mut writer).and_then(|_| writer.sync_all());
                        drop(writer);
                        result
                            .and_then(|_| std::fs::rename(&tmp, &path))
                            .inspect_err(|_| {
                                let _ = std::fs::remove_file(&tmp);
                            })
                    });
                    done(saved.is_ok().then_some(path))
                }
                Err(_) => done(None),
            }
            return;
        }
        let (Some((name, kind)), Some(text)) =
            (v["name"].as_str().and_then(export_name), v["text"].as_str())
        else {
            return done(None);
        };
        match ask_where(name, kind, v["lang"].as_str().unwrap_or("ar"), owner) {
            Ok(None) => {}
            Ok(Some(path)) => done(write_export(&path, text).is_ok().then_some(path)),
            Err(_) => done(None),
        }
    });
}

fn labels(lang: &str) -> (&'static str, &'static str) {
    match lang {
        "en" => ("Meeting Room — Select project folder", "Select folder"),
        _ => ("Meeting Room — اختيار مجلد المشروع", "اختيار المجلد"),
    }
}

pub async fn pick(lang: &str) -> std::result::Result<Option<String>, String> {
    let (title, confirm) = labels(lang);
    static OPEN: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let (tx, rx) = tokio::sync::oneshot::channel();
    std::thread::Builder::new()
        .name("folder-picker".into())
        .spawn(move || {
            let result = match OPEN.try_lock() {
                Ok(_guard) => choose(
                    &HSTRING::from(title),
                    &HSTRING::from(confirm),
                    browser_owner(),
                    #[cfg(test)]
                    None,
                )
                .map_err(|_| "تعذّر فتح مستكشف ويندوز. الصق مسار المجلد.".to_string()),
                Err(_) => Err("نافذة اختيار المجلد مفتوحة بالفعل.".into()),
            };
            let _ = tx.send(result);
        })
        .map_err(|_| "تعذّر تشغيل منتقي المجلدات")?;
    rx.await
        .map_err(|_| "تعذّر الاتصال بمنتقي المجلدات".to_owned())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exports_are_named_files_and_replace_whole() {
        for good in [
            "محضر - خطة - 2026-12-25.md",
            "meetings-local.json",
            "a.b.md",
        ] {
            assert!(export_name(good).is_some(), "{good}");
        }
        for bad in [
            "a.exe", "a", "..\\a.md", "C:\\a.md", "a/b.md", "a\n.md", "a.md.lnk", "",
        ] {
            assert!(export_name(bad).is_none(), "{bad}");
        }
        let dir = std::env::temp_dir().join(format!("meeting-export-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("محضر.md");
        write_export(&file, "أول نص طويل").unwrap();
        write_export(&file, "ثاني").unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "ثاني");
        assert!(write_export(&dir.join("missing").join("a.md"), "x").is_err());
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        std::fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn localized_folder_dialog() {
        let en = labels("en");
        assert_eq!(
            en,
            ("Meeting Room — Select project folder", "Select folder")
        );
        assert_eq!(
            labels("ar"),
            ("Meeting Room — اختيار مجلد المشروع", "اختيار المجلد")
        );
        assert_eq!(labels(""), labels("ar"));
    }
    use windows::Win32::{
        Foundation::{LPARAM, WPARAM},
        UI::WindowsAndMessaging::{
            FindWindowW, GetWindowThreadProcessId, IDCANCEL, IDOK, PostMessageW, WM_CLOSE,
            WM_COMMAND,
        },
    };
    #[test]
    #[ignore = "opens the Windows Explorer picker on the interactive desktop"]
    fn select_then_cancel() {
        let dir = std::env::current_dir().unwrap().join("web");
        for action in [IDOK, IDCANCEL] {
            let title = HSTRING::from(format!(
                "Meeting Room — picker test {} {}",
                std::process::id(),
                action.0
            ));
            let name = title.clone();
            let runner = std::thread::spawn(move || {
                for _ in 0..100 {
                    std::thread::sleep(std::time::Duration::from_millis(100));
                    unsafe {
                        if let Ok(hwnd) = FindWindowW(w!("#32770"), &name) {
                            let mut pid = 0;
                            GetWindowThreadProcessId(hwnd, Some(&mut pid));
                            if pid != std::process::id() {
                                continue;
                            }
                            std::thread::sleep(std::time::Duration::from_millis(950));
                            PostMessageW(
                                Some(hwnd),
                                WM_COMMAND,
                                WPARAM(action.0 as usize),
                                LPARAM(0),
                            )
                            .unwrap();
                            std::thread::sleep(std::time::Duration::from_millis(800));
                            if FindWindowW(w!("#32770"), &name) == Ok(hwnd) {
                                let _ = PostMessageW(Some(hwnd), WM_CLOSE, WPARAM(0), LPARAM(0));
                            }
                            return;
                        }
                    }
                }
                panic!("picker window not found")
            });
            let out = choose(
                &title,
                &HSTRING::from(labels(if action == IDOK { "en" } else { "ar" }).1),
                None,
                Some(&HSTRING::from(dir.as_path())),
            )
            .unwrap();
            runner.join().unwrap();
            if action == IDOK {
                assert_eq!(std::path::PathBuf::from(out.unwrap()), dir)
            } else {
                assert!(out.is_none())
            }
        }
    }
}
