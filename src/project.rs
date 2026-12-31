use super::*;
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Component, Path},
    sync::atomic::{AtomicU64, Ordering},
};
type R<T> = Result<T, String>;
const BLOCK: &str = "المسار خارج النطاق، محمي، أو رابط غير مسموح.";
const MISSING: &str = "الملف أو المجلد غير متاح.";
const CHANGED: &str = "تغيّر الملف منذ المعاينة. لم يُكتب شيء. اطلب معاينة جديدة.";
const LIMIT: u64 = 2_000_000;
static SEQ: AtomicU64 = AtomicU64::new(1);
static COMMIT: Mutex<()> = Mutex::new(());
pub struct Project {
    root: PathBuf,
    pub edit: bool,
}
pub struct Change {
    pub path: String,
    old: Option<String>,
    new: String,
    pub id: u64,
}
// What any participant has read since the program started. Every browser session learns it, so a quote
// in the discussion is refused there too, not only for the participant who read the file.
#[derive(Clone, Default)]
pub struct Reads(std::sync::Arc<std::sync::Mutex<(usize, std::collections::VecDeque<V>)>>);
impl Reads {
    const KEPT: usize = 300;
    pub fn add(&self, path: &str, data: &V) {
        let entry = json!({"path":path,"data":data});
        let mut shelf = self.0.lock().unwrap();
        if shelf.1.contains(&entry) {
            return;
        }
        shelf.1.push_back(entry);
        if shelf.1.len() > Self::KEPT {
            shelf.1.pop_front();
            shelf.0 += 1;
        }
    }
    // Everything after the first `seen` reads, and how many there have been.
    pub fn since(&self, seen: usize) -> (usize, Vec<V>) {
        let shelf = self.0.lock().unwrap();
        let fresh = shelf.1.iter().skip(seen.saturating_sub(shelf.0)).cloned();
        (shelf.0 + shelf.1.len(), fresh.collect())
    }
}
pub enum Action {
    Data(V),
    Edit(Change),
}
fn protected(n: &str) -> bool {
    let s = n.to_lowercase();
    let base = s.split('.').next().unwrap_or("").trim_end();
    s.is_empty()
        || s.starts_with('.')
        || s.ends_with(['.', ' '])
        || s.contains([':', '/', '\\', '*', '?', '|', '"', '<', '>', '~'])
        || s.chars()
            .any(|c| c.is_control() || matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'))
        || [
            "con",
            "prn",
            "aux",
            "nul",
            "conin$",
            "conout$",
            "node_modules",
            "credentials",
            "secrets",
            "id_rsa",
            "id_ed25519",
        ]
        .contains(&base)
        || ((base.starts_with("com") || base.starts_with("lpt"))
            && base.chars().count() == 4
            && base.chars().last().is_some_and(|c| c.is_numeric()))
        || [
            "pem", "pfx", "p12", "key", "jks", "keystore", "sqlite", "sqlite3", "db", "kdbx", "env",
        ]
        .contains(&s.rsplit('.').next().unwrap_or(""))
}
fn safe_meta(p: &Path) -> R<fs::Metadata> {
    let m = fs::symlink_metadata(p).map_err(|_| MISSING)?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if m.file_attributes() & 0x400 != 0 {
            return Err(BLOCK.into());
        }
    }
    if m.is_symlink() {
        return Err(BLOCK.into());
    }
    Ok(m)
}
fn display(p: &Path) -> String {
    p.to_string_lossy().trim_start_matches(r"\\?\").to_owned()
}
fn text(p: &Path) -> R<String> {
    let m = safe_meta(p)?;
    if !m.is_file() || m.len() > LIMIT {
        return Err("يلزم ملف نصي حتى ٢ ميجابايت".into());
    }
    let mut f = OpenOptions::new();
    f.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        f.custom_flags(0x00200000);
    }
    let mut v = String::new();
    f.open(p)
        .map_err(|_| MISSING)?
        .take(LIMIT + 1)
        .read_to_string(&mut v)
        .map_err(|_| "الملف ليس نص UTF-8")?;
    if v.len() as u64 > LIMIT || v.contains('\0') {
        return Err("ملف كبير أو غير نصي".into());
    }
    Ok(v)
}
impl Project {
    pub fn new(path: &str, edit: bool) -> R<Self> {
        let input = path.trim().trim_matches('"');
        #[cfg(windows)]
        if !input
            .as_bytes()
            .first()
            .is_some_and(|c| c.is_ascii_alphabetic())
            || input.as_bytes().get(1) != Some(&b':')
            || input[2..].contains(':')
        {
            return Err("اكتب مسارًا محليًا كاملًا مثل C:\\Projects\\MyGame".into());
        }
        let p = Path::new(input);
        if !p.is_absolute() {
            return Err(BLOCK.into());
        }
        let root = fs::canonicalize(p).map_err(|_| MISSING)?;
        if !safe_meta(&root)?.is_dir() || root.parent().is_none() {
            return Err("اختر مجلد مشروع محددًا".into());
        }
        #[cfg(windows)]
        if root.to_string_lossy().starts_with(r"\\?\UNC\") {
            return Err(BLOCK.into());
        }
        // Windows itself, or a folder that holds the whole user profile, is never a project.
        let place = |name| std::env::var_os(name).and_then(|p| fs::canonicalize(p).ok());
        if place("SystemRoot").is_some_and(|system| root.starts_with(system))
            || place("USERPROFILE").is_some_and(|home| home.starts_with(&root))
        {
            return Err("اختر مجلد مشروع محددًا".into());
        }
        Ok(Self { root, edit })
    }
    fn resolve(&self, rel: &str, create: bool) -> R<(PathBuf, Vec<File>)> {
        let mut path = self.root.clone();
        let mut locks = Vec::new();
        let normalized = rel.replace('\\', "/");
        if normalized.starts_with('/') || normalized.split('/').any(|s| s == "..") {
            return Err(BLOCK.into());
        }
        let parts: Vec<_> = Path::new(&normalized)
            .components()
            .filter(|c| *c != Component::CurDir)
            .collect();
        for i in 0..=parts.len() {
            if i > 0 {
                let Component::Normal(s) = parts[i - 1] else {
                    return Err(BLOCK.into());
                };
                if protected(&s.to_string_lossy()) {
                    return Err(BLOCK.into());
                }
                path.push(s);
            }
            if create
                && i == parts.len()
                && matches!(fs::symlink_metadata(&path),Err(e) if e.kind()==std::io::ErrorKind::NotFound)
            {
                break;
            }
            let m = safe_meta(&path)?;
            if m.is_dir() {
                #[cfg(windows)]
                {
                    use std::os::windows::fs::OpenOptionsExt;
                    let dir = OpenOptions::new()
                        .read(true)
                        .access_mode(0x80)
                        .share_mode(3)
                        .custom_flags(0x02200000)
                        .open(&path)
                        .map_err(|_| MISSING)?;
                    locks.push(dir);
                }
            }
            if !fs::canonicalize(&path)
                .map_err(|_| MISSING)?
                .starts_with(&self.root)
            {
                return Err(BLOCK.into());
            }
        }
        Ok((path, locks))
    }
    pub fn run(&self, req: &V) -> R<Action> {
        let op = req["mr"].as_str().unwrap_or("");
        let rel = req["path"].as_str().unwrap_or(".");
        let (path, _locks) = self.resolve(rel, op == "create")?;
        let offset = req["offset"].as_u64().unwrap_or(0) as usize;
        match op {
            "list" => {
                let mut items = vec![];
                for e in fs::read_dir(path).map_err(|_| MISSING)?.flatten() {
                    let name = e.file_name().to_string_lossy().to_string();
                    if protected(&name) {
                        continue;
                    }
                    if let Ok(m) = safe_meta(&e.path()) {
                        items.push(if m.is_dir() { format!("{name}/") } else { name })
                    }
                }
                items.sort();
                let count = items.len();
                Ok(Action::Data(
                    json!({"entries":items.into_iter().skip(offset).take(120).collect::<Vec<_>>(),"total":count}),
                ))
            }
            "read" => {
                let mut open = OpenOptions::new();
                open.read(true);
                #[cfg(windows)]
                {
                    use std::os::windows::fs::OpenOptionsExt;
                    open.custom_flags(0x00200000);
                }
                let file = open.open(&path).map_err(|_| MISSING)?;
                Ok(Action::Data(documents::read(
                    file,
                    rel,
                    offset as u64,
                    12000,
                    req["raw"] == true,
                )?))
            }
            "search" => {
                let q = req["query"]
                    .as_str()
                    .filter(|s| s.len() >= 2 && s.len() < 300)
                    .ok_or("اكتب عبارة بحث")?
                    .to_lowercase();
                let mut todo = vec![rel.to_owned()];
                let mut hits = vec![];
                let mut scanned = 0;
                let mut bytes = 0;
                let mut truncated = false;
                'dirs: while let Some(dir) = todo.pop() {
                    let Ok((d, _guard)) = self.resolve(&dir, false) else {
                        continue;
                    };
                    let Ok(entries) = fs::read_dir(&d) else {
                        continue;
                    };
                    for e in entries.flatten() {
                        scanned += 1;
                        if scanned > 3000 || bytes > 20_000_000 || hits.len() >= 24 {
                            truncated = true;
                            break 'dirs;
                        }
                        let name = e.file_name().to_string_lossy().to_string();
                        if protected(&name)
                            || matches!(name.as_str(), "target" | "dist" | "build" | "Library")
                        {
                            continue;
                        }
                        let sub = format!("{dir}/{name}");
                        let Ok(m) = safe_meta(&e.path()) else {
                            continue;
                        };
                        if m.is_dir() {
                            todo.push(sub);
                            continue;
                        }
                        if m.len() > LIMIT {
                            continue;
                        }
                        bytes += m.len();
                        if let Ok(s) = text(&e.path()) {
                            for (n, line) in s.lines().enumerate() {
                                if line.to_lowercase().contains(&q) {
                                    hits.push(json!({"path":sub,"line":n+1,"sample":line.chars().take(240).collect::<String>()}));
                                    if hits.len() >= 24 {
                                        truncated = true;
                                        break 'dirs;
                                    }
                                }
                            }
                        }
                    }
                }
                Ok(Action::Data(json!({"hits":hits,"partial":truncated})))
            }
            "replace" | "create" => {
                if !self.edit {
                    return Err("قراءة فقط. لا تعدّل الملف.".into());
                }
                let content = req["new"]
                    .as_str()
                    .filter(|s| !s.contains('\0') && s.len() <= 100000)
                    .ok_or("نص جديد غير صالح")?;
                let (old, new) = if op == "create" {
                    if fs::symlink_metadata(&path).is_ok() {
                        return Err("الملف موجود بالفعل".into());
                    }
                    (None, content.to_owned())
                } else {
                    let prev = text(&path)?;
                    let from = req["old"]
                        .as_str()
                        .filter(|s| !s.is_empty())
                        .ok_or("حدد النص القديم")?;
                    let convert = |s: &str| {
                        if prev.contains("\r\n") {
                            s.replace("\r\n", "\n").replace('\n', "\r\n")
                        } else {
                            s.to_owned()
                        }
                    };
                    let from = convert(from);
                    if prev.matches(&from).count() != 1 {
                        return Err("يلزم مقطع مطابق وفريد. اقرأ الملف مجددًا.".into());
                    }
                    let updated = prev.replacen(&from, &convert(content), 1);
                    if updated == prev || updated.len() as u64 > LIMIT {
                        return Err("لم يتغير النص أو تجاوز الحد".into());
                    }
                    (Some(prev), updated)
                };
                Ok(Action::Edit(Change {
                    path: rel.to_owned(),
                    old,
                    new,
                    id: SEQ.fetch_add(1, Ordering::Relaxed),
                }))
            }
            _ => Err("عملية غير مدعومة".into()),
        }
    }
    pub fn commit(&self, c: Change, decision: &V) -> R<()> {
        if !self.edit || decision["approve"] != true || decision["id"] != c.id {
            return Err("رُفض التعديل، لا تعد المحاولة.".into());
        }
        let _lock = COMMIT.lock().map_err(|_| CHANGED)?;
        let replacing = c.old.is_some();
        let (path, _guards) = self.resolve(&c.path, c.old.is_none())?;
        let tmp = path.with_file_name(format!(".mr-{}-{}.tmp", std::process::id(), c.id));
        let mut f = File::create_new(&tmp).map_err(|_| "تعذّر إنشاء ملف مؤقت")?;
        let result = (|| -> R<()> {
            f.write_all(c.new.as_bytes())
                .and_then(|_| f.sync_all())
                .map_err(|_| "تعذّر حفظ النص")?;
            drop(f);
            if let Some(old) = &c.old {
                if &text(&path)? != old {
                    return Err(CHANGED.into());
                }
                #[cfg(windows)]
                {
                    use std::os::windows::ffi::OsStrExt;
                    #[link(name = "kernel32")]
                    unsafe extern "system" {
                        fn ReplaceFileW(
                            dest: *const u16,
                            src: *const u16,
                            backup: *const u16,
                            flags: u32,
                            exclude: *mut u8,
                            reserved: *mut u8,
                        ) -> i32;
                    }
                    let wide = |p: &Path| {
                        p.as_os_str()
                            .encode_wide()
                            .chain(Some(0))
                            .collect::<Vec<u16>>()
                    };
                    let (dest, src) = (wide(&path), wide(&tmp));
                    // Both NUL-terminated buffers outlive the call. Preserve destination ACLs.
                    if unsafe {
                        ReplaceFileW(
                            dest.as_ptr(),
                            src.as_ptr(),
                            std::ptr::null(),
                            0,
                            std::ptr::null_mut(),
                            std::ptr::null_mut(),
                        )
                    } == 0
                    {
                        return Err("تعذّر استبدال الملف".into());
                    }
                }
                #[cfg(not(windows))]
                fs::rename(&tmp, &path).map_err(|_| CHANGED)?;
            } else {
                #[cfg(windows)]
                {
                    use std::os::windows::ffi::OsStrExt;
                    #[link(name = "kernel32")]
                    unsafe extern "system" {
                        fn MoveFileW(src: *const u16, dest: *const u16) -> i32;
                    }
                    let wide = |p: &Path| {
                        p.as_os_str()
                            .encode_wide()
                            .chain(Some(0))
                            .collect::<Vec<u16>>()
                    };
                    let (src, dest) = (wide(&tmp), wide(&path));
                    // Both strings are terminated. MoveFileW will not overwrite a concurrent creation.
                    if unsafe { MoveFileW(src.as_ptr(), dest.as_ptr()) } == 0 {
                        return Err(CHANGED.into());
                    }
                }
                #[cfg(not(windows))]
                fs::hard_link(&tmp, &path).map_err(|_| CHANGED)?;
            }
            Ok(())
        })();
        // Windows can fail halfway and leave only the new text, under its temporary name. Keep it then.
        if result.is_ok() || !replacing || path.exists() {
            let _ = fs::remove_file(tmp);
        }
        result
    }
}
impl Change {
    pub fn preview(&self, p: &Project) -> V {
        let old = self.old.as_deref().unwrap_or("");
        let a: Vec<_> = old.split_inclusive('\n').collect();
        let b: Vec<_> = self.new.split_inclusive('\n').collect();
        let start = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
        let tail = a[start..]
            .iter()
            .rev()
            .zip(b[start..].iter().rev())
            .take_while(|(x, y)| x == y)
            .count();
        json!({"id":self.id,"root":display(&p.root),"path":self.path,"create":self.old.is_none(),"line":start+1,"before":a[start..a.len()-tail].concat(),"after":b[start..b.len()-tail].concat()})
    }
}
pub async fn select(v: &V) -> R<V> {
    let input = if v["op"] == "pick" {
        #[cfg(windows)]
        {
            match crate::picker::pick(v["lang"].as_str().unwrap_or("ar")).await? {
                Some(path) => path,
                None => return Ok(json!({"cancel":true})),
            }
        }
        #[cfg(not(windows))]
        {
            return Err("الصق المسار الكامل.".into());
        }
    } else {
        v["path"].as_str().unwrap_or("").to_owned()
    };
    let p = Project::new(&input, false)?;
    Ok(json!({"path":display(&p.root)}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_session_learns_what_others_read() {
        let reads = Reads::default();
        let page = |n: usize| json!({"text":format!("page {n}")});
        reads.add("a.md", &page(0));
        reads.add("a.md", &page(0));
        let (seen, first) = reads.since(0);
        assert_eq!((seen, first.len()), (1, 1));
        reads.add("b.md", &page(1));
        assert_eq!(reads.since(seen).1, [json!({"path":"b.md","data":page(1)})]);
        assert!(reads.since(2).1.is_empty());
        for n in 2..Reads::KEPT + 50 {
            reads.add("c.md", &page(n));
        }
        // The oldest are forgotten. A late session still gets all that is kept, a current one only news.
        let (all, kept) = reads.since(0);
        assert_eq!((all, kept.len()), (Reads::KEPT + 50, Reads::KEPT));
        reads.add("d.md", &page(9999));
        assert_eq!(reads.since(all).1.len(), 1);
    }
    #[test]
    fn local_permissions() {
        let root = std::env::current_dir().unwrap().join(format!(
            "test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_millis()
        ));
        fs::create_dir(&root).unwrap();
        let f = root.join("sample.txt");
        fs::write(&f, "first\r\nsecond\r\n").unwrap();
        let read = Project::new(root.to_str().unwrap(), false).unwrap();
        let rw = Project::new(root.to_str().unwrap(), true).unwrap();
        let repl = json!({"mr":"replace","path":"sample.txt","old":"second","new":"changed"});
        assert!(read.run(&repl).is_err());
        for path in [
            "../denied",
            "C:\\test",
            "/tmp",
            "dir/../../out",
            "x:stream",
            "id_rsa",
            ".env",
            ".git/config",
            "CON.txt",
            "key.pem",
        ] {
            assert!(
                rw.run(&json!({"mr":"create","path":path,"new":"x"}))
                    .is_err(),
                "{path}"
            );
        }
        let Action::Data(q) = read
            .run(&json!({"mr":"search","path":".","query":"second"}))
            .unwrap()
        else {
            panic!()
        };
        assert_eq!(q["hits"][0]["line"], 2);
        let Action::Edit(c) = rw.run(&repl).unwrap() else {
            panic!()
        };
        assert_eq!(c.preview(&rw)["line"], 2);
        let id = c.id;
        assert!(rw.commit(c, &json!({"id":id,"approve":false})).is_err());
        assert_eq!(text(&f).unwrap(), "first\r\nsecond\r\n");
        let Action::Edit(c) = rw.run(&repl).unwrap() else {
            panic!()
        };
        let id = c.id;
        fs::write(&f, "other second").unwrap();
        assert!(rw.commit(c, &json!({"id":id,"approve":true})).is_err());
        assert_eq!(text(&f).unwrap(), "other second");
        let Action::Edit(c) = rw.run(&repl).unwrap() else {
            panic!()
        };
        let id = c.id;
        rw.commit(c, &json!({"id":id,"approve":true})).unwrap();
        assert_eq!(text(&f).unwrap(), "other changed");
        let Action::Edit(c) = rw
            .run(&json!({"mr":"create","path":"fresh.md","new":"new"}))
            .unwrap()
        else {
            panic!()
        };
        let id = c.id;
        rw.commit(c, &json!({"id":id,"approve":true})).unwrap();
        assert_eq!(text(&root.join("fresh.md")).unwrap(), "new");
        fs::remove_file(f).unwrap();
        fs::remove_file(root.join("fresh.md")).unwrap();
        fs::remove_dir(root).unwrap()
    }
}
