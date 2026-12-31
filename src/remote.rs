//! Opening the meetings from the user's phone, over their own Tailscale network.
//!
//! Off until it is turned on in Settings. Tailscale forwards only to a second loopback port that exists
//! while access is on. Everything arriving there counts as remote and needs a paired device's cookie, so
//! no header has to be trusted. The address lives as long as this program does.
use super::*;
use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, Query},
    http::header,
    response::Response,
    routing::post,
};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    path::Path,
    time::{Instant, SystemTime, UNIX_EPOCH},
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, BufReader},
    sync::watch,
    task::JoinHandle,
    time::sleep,
};

pub const COMPUTER_ONLY: &str = "هذه الخطوة متاحة من الكمبيوتر فقط.";
const COOKIE: &str = "__Host-meeting";
const CODE_LIFE: Duration = Duration::from_secs(300);
const QUIET: Duration = Duration::from_secs(40);
const LOCK: &str = include_str!("../web/lock.html");

#[derive(Clone)]
pub struct Gate(Arc<Inner>);
struct Inner {
    file: Option<PathBuf>,
    store: Mutex<V>,
    link: Mutex<Link>,
    code: Mutex<Option<Code>>,
    pages: Mutex<HashMap<String, Page>>,
    task: Mutex<Option<JoinHandle<()>>>,
}
#[derive(Clone, Default)]
struct Link {
    state: &'static str,
    origin: String,
    problem: &'static str,
    help: String,
}
struct Code {
    hash: String,
    until: Instant,
    misses: u8,
}
// All sockets of one open page end together. Dropping `stop` closes them.
struct Page {
    device: String,
    seen: Instant,
    stop: watch::Sender<()>,
}
#[derive(Clone)]
pub struct Phone {
    gate: Gate,
    device: String,
    page: String,
}
impl Phone {
    pub fn alive(&self) {
        if let Some(page) = self.gate.0.pages.lock().unwrap().get_mut(&self.page) {
            page.seen = Instant::now();
        }
    }
}

fn secret() -> Result<String, String> {
    let mut raw = [0u8; 32];
    getrandom::fill(&mut raw).map_err(|_| "تعذّر إنشاء رمز آمن")?;
    Ok(raw.iter().map(|b| format!("{b:02x}")).collect())
}
fn hash(s: &str) -> String {
    Sha256::digest(s.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}
// Only a readable label for the list of devices. Nothing depends on it.
fn label(h: &HeaderMap) -> String {
    let agent = h
        .get(header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let find = |names: &[(&str, &'static str)], other| {
        names
            .iter()
            .find(|(key, _)| agent.contains(key))
            .map_or(other, |(_, name)| *name)
    };
    let system = find(
        &[
            ("iPhone", "iPhone"),
            ("iPad", "iPad"),
            ("Android", "Android"),
            ("Windows", "Windows"),
            ("Macintosh", "Mac"),
        ],
        "Device",
    );
    let browser = find(
        &[
            ("SamsungBrowser", "Samsung Internet"),
            ("EdgA", "Edge"),
            ("Edg/", "Edge"),
            ("Firefox", "Firefox"),
            ("FxiOS", "Firefox"),
            ("CriOS", "Chrome"),
            ("Chrome", "Chrome"),
            ("Safari", "Safari"),
        ],
        "",
    );
    if browser.is_empty() {
        system.into()
    } else {
        format!("{system} · {browser}")
    }
}

impl Gate {
    pub fn open(root: &Path) -> Self {
        let file = root.join("remote.json");
        let store = std::fs::read_to_string(&file)
            .ok()
            .and_then(|s| serde_json::from_str::<V>(&s).ok())
            .filter(|v| v["devices"].is_array())
            .unwrap_or_else(|| json!({"on":false,"devices":[]}));
        Self::with(Some(file), store)
    }
    #[cfg(test)]
    pub fn offline() -> Self {
        Self::with(None, json!({"on":false,"devices":[]}))
    }
    fn with(file: Option<PathBuf>, store: V) -> Self {
        Self(Arc::new(Inner {
            file,
            store: Mutex::new(store),
            link: Mutex::new(Link {
                state: "off",
                ..Default::default()
            }),
            code: Default::default(),
            pages: Default::default(),
            task: Default::default(),
        }))
    }
    fn change<T>(&self, edit: impl FnOnce(&mut V) -> T) -> Result<T, String> {
        let mut store = self.0.store.lock().unwrap();
        let mut next = store.clone();
        let out = edit(&mut next);
        if let Some(file) = &self.0.file {
            let staging = file.with_extension("json.tmp");
            std::fs::write(&staging, next.to_string())
                .and_then(|_| std::fs::rename(&staging, file))
                .map_err(|_| "تعذّر حفظ إعداد الجوال")?;
        }
        *store = next;
        Ok(out)
    }
    fn set(&self, link: Link) {
        *self.0.link.lock().unwrap() = link;
    }
    fn origin(&self) -> String {
        self.0.link.lock().unwrap().origin.clone()
    }
    fn token(h: &HeaderMap) -> Option<&str> {
        h.get_all(header::COOKIE)
            .iter()
            .filter_map(|v| v.to_str().ok())
            .flat_map(|v| v.split(';'))
            .filter_map(|v| v.trim().split_once('='))
            .find(|(name, _)| *name == COOKIE)
            .map(|(_, value)| value)
    }
    fn device(&self, h: &HeaderMap) -> Option<String> {
        let key = hash(Self::token(h)?);
        let (id, seen) = {
            let store = self.0.store.lock().unwrap();
            let found = store["devices"]
                .as_array()?
                .iter()
                .find(|d| d["key"] == key.as_str())?;
            (
                found["id"].as_str()?.to_owned(),
                found["seen"].as_u64().unwrap_or(0),
            )
        };
        if now().saturating_sub(seen) > 60 {
            let _ = self.change(|s| {
                for d in s["devices"].as_array_mut().into_iter().flatten() {
                    if d["id"] == id.as_str() {
                        d["seen"] = json!(now());
                    }
                }
            });
        }
        Some(id)
    }
    fn trusted(&self, h: &HeaderMap) -> bool {
        let origin = self.origin();
        !origin.is_empty()
            && h.get(header::ORIGIN).and_then(|v| v.to_str().ok()) == Some(origin.as_str())
    }
    fn enter(&self, device: &str, page: &str) -> Option<watch::Receiver<()>> {
        let mut pages = self.0.pages.lock().unwrap();
        // Checked under the page lock, so nobody slips in while access is being turned off or a
        // device removed. Both change their state first and clear the pages after.
        if self.origin().is_empty() {
            return None;
        }
        let known = self.0.store.lock().unwrap()["devices"]
            .as_array()
            .is_some_and(|l| l.iter().any(|d| d["id"] == device));
        if !known {
            return None;
        }
        // Per device, and pages without an open socket make room first.
        let mine = |p: &Page| p.device == device;
        if !pages.contains_key(page) && pages.values().filter(|p| mine(p)).count() >= 24 {
            pages.retain(|_, p| !mine(p) || p.stop.receiver_count() > 0);
            if pages.values().filter(|p| mine(p)).count() >= 24 {
                return None;
            }
        }
        let entry = pages.entry(page.to_owned()).or_insert_with(|| Page {
            device: device.to_owned(),
            seen: Instant::now(),
            stop: watch::channel(()).0,
        });
        if entry.device != device {
            return None;
        }
        // Reaching us is a sign of life, even before this page follows the feed.
        entry.seen = Instant::now();
        Some(entry.stop.subscribe())
    }
    fn sweep(&self) {
        self.0
            .pages
            .lock()
            .unwrap()
            .retain(|_, page| page.seen.elapsed() < QUIET);
    }
    fn remove(&self, id: &str) -> Result<(), String> {
        self.change(|s| {
            if let Some(list) = s["devices"].as_array_mut() {
                list.retain(|d| d["id"] != id);
            }
        })?;
        self.0
            .pages
            .lock()
            .unwrap()
            .retain(|_, page| page.device != id);
        Ok(())
    }
    fn close(&self) {
        if let Some(task) = self.0.task.lock().unwrap().take() {
            task.abort();
        }
        self.set(Link {
            state: "off",
            ..Default::default()
        });
        *self.0.code.lock().unwrap() = None;
        self.0.pages.lock().unwrap().clear();
    }
    // The address became ready. If access was turned off meanwhile, it stays off.
    fn ready(&self, origin: String) {
        let mut link = self.0.link.lock().unwrap();
        if self.0.store.lock().unwrap()["on"] == true {
            *link = Link {
                state: "on",
                origin,
                ..Default::default()
            };
        }
    }
    fn invite(&self) -> ResultV {
        let origin = self.origin();
        if origin.is_empty() {
            return Err("الدخول من الجوال غير جاهز الآن.".into());
        }
        let code = secret()?;
        *self.0.code.lock().unwrap() = Some(Code {
            hash: hash(&code),
            until: Instant::now() + CODE_LIFE,
            misses: 0,
        });
        // The part after # is never sent over the network or written to a log.
        let url = format!("{origin}/#pair={code}");
        let qr = qrcodegen::QrCode::encode_text(&url, qrcodegen::QrCodeEcc::Medium)
            .map_err(|_| "تعذّر رسم الباركود")?;
        let mut path = String::new();
        for y in 0..qr.size() {
            for x in 0..qr.size() {
                if qr.get_module(x, y) {
                    path.push_str(&format!("M{x} {y}h1v1h-1z"));
                }
            }
        }
        Ok(json!({"url":url,"size":qr.size(),"path":path,"seconds":CODE_LIFE.as_secs()}))
    }
    // One use, five minutes, and gone after a few wrong tries.
    fn redeem(&self, given: &str) -> bool {
        let mut slot = self.0.code.lock().unwrap();
        let Some(code) = slot.as_mut() else {
            return false;
        };
        let good = code.until > Instant::now() && code.hash == hash(given);
        code.misses += 1;
        if good || code.misses >= 5 || code.until <= Instant::now() {
            *slot = None;
        }
        good
    }
    fn status(&self) -> V {
        let link = self.0.link.lock().unwrap().clone();
        let pages = self.0.pages.lock().unwrap();
        let store = self.0.store.lock().unwrap();
        let devices: Vec<V> = store["devices"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|d| json!({"id":d["id"],"name":d["name"],"seen":d["seen"],"online":pages.values().any(|p| d["id"] == p.device.as_str() && p.stop.receiver_count() > 0)}))
            .collect();
        json!({"on":store["on"],"state":link.state,"url":link.origin,"problem":link.problem,"help":link.help,"devices":devices})
    }
    /// What a phone needs once: the address of the computer's own page and the owner's preferences.
    pub fn welcome(&self, home: &str) -> V {
        let ui = self
            .0
            .file
            .as_ref()
            .and_then(|f| std::fs::read_to_string(f.with_file_name("preferences.json")).ok())
            .filter(|s| s.len() < 32768)
            .and_then(|s| serde_json::from_str::<V>(&s).ok())
            .map(|v| v["ui"].clone())
            .unwrap_or(V::Null);
        json!({"home":home,"preferences":ui})
    }
}

fn projects(rooms: &V) -> Vec<(&V, bool)> {
    rooms
        .as_array()
        .into_iter()
        .flatten()
        .filter(|r| !r["project"].is_null())
        .map(|r| (&r["project"]["path"], r["project"]["edit"] == true))
        .collect()
}
// A phone may use, narrow or unlink what the computer linked. It can never point at a new folder
// or turn reading into editing.
fn covered(known: &[(&V, bool)], (path, edit): (&V, bool)) -> bool {
    known.iter().any(|(p, e)| *p == path && (*e || !edit))
}
pub fn keeps_projects(stored: &str, rooms: &V) -> bool {
    let Ok(stored) = serde_json::from_str::<V>(stored) else {
        return false;
    };
    // Each meeting keeps its own permission. Meetings saved before they had ids match by folder.
    rooms.as_array().is_some_and(|rooms| {
        rooms.iter().all(|room| {
            let id = room["id"].as_str().unwrap_or("");
            let same: Vec<V> = stored
                .as_array()
                .into_iter()
                .flatten()
                .filter(|old| old["id"].as_str().is_none_or(|known| known == id))
                .cloned()
                .collect();
            let known = V::Array(same);
            room["project"].is_null()
                || (exact(&room["project"])
                    && covered(
                        &projects(&known),
                        (&room["project"]["path"], room["project"]["edit"] == true),
                    ))
        })
    })
}
// Anything but a plain path and a plain yes or no could be read differently on the computer.
fn exact(project: &V) -> bool {
    project["path"].is_string() && project["edit"].is_boolean()
}
pub fn allow(a: &App, v: &V) -> Result<(), String> {
    if a.phone.is_none() {
        return Ok(());
    }
    let fine = v.get("visit").is_none()
        && match v["op"].as_str() {
            Some("load" | "save" | "round" | "watch" | "refresh" | "dictate" | "upload") => true,
            Some("voiceKey") => v["action"] == "status",
            Some("remote") => v["action"] == "leave",
            Some("live") if v["project"].is_null() => true,
            Some("live") => {
                let db = a.db.lock().unwrap();
                let stored: String = db
                    .query_row("SELECT data FROM state WHERE id=1", [], |r| r.get(0))
                    .unwrap_or_default();
                let stored = serde_json::from_str::<V>(&stored).unwrap_or_default();
                let p = (&v["project"]["path"], v["project"]["edit"] == true);
                exact(&v["project"]) && covered(&projects(&stored), p)
            }
            _ => false,
        };
    fine.then_some(()).ok_or_else(|| COMPUTER_ONLY.into())
}

pub fn control(a: &App, v: &V) -> ResultV {
    if let Some(phone) = &a.phone {
        a.gate.remove(&phone.device)?;
        return Ok(json!({"left":true}));
    }
    match v["action"].as_str() {
        Some("status") => {}
        Some("on") => {
            a.gate.change(|s| s["on"] = json!(true))?;
            resume(a);
        }
        Some("off") => {
            a.gate.change(|s| s["on"] = json!(false))?;
            a.gate.close();
        }
        Some("pair") => return a.gate.invite(),
        Some("cancel") => *a.gate.0.code.lock().unwrap() = None,
        Some("remove") => a.gate.remove(v["id"].as_str().unwrap_or(""))?,
        _ => return Err("طلب غير معروف".into()),
    }
    Ok(a.gate.status())
}
pub fn resume(a: &App) {
    if a.gate.0.store.lock().unwrap()["on"] != true {
        return;
    }
    let mut task = a.gate.0.task.lock().unwrap();
    if task.as_ref().is_some_and(|t| !t.is_finished()) {
        return;
    }
    a.gate.set(Link {
        state: "starting",
        ..Default::default()
    });
    *task = Some(tokio::spawn(run(a.clone())));
}

async fn run(a: App) {
    let gate = a.gate.clone();
    let Ok(listener) = bind_local(0, false).await else {
        return gate.set(Link {
            state: "error",
            problem: "port",
            ..Default::default()
        });
    };
    let Ok(port) = listener.local_addr().map(|l| l.port()) else {
        return;
    };
    let sweeper = gate.clone();
    tokio::select! {
        _ = async { let _ = axum::serve(listener, routes_for_phones(a)).await; } => {},
        _ = async { loop { sleep(Duration::from_secs(5)).await; sweeper.sweep(); } } => {},
        _ = async {
            // Tailscale restarts, updates and signs out. Keep trying while access stays on.
            loop {
                let (problem, help) = publish(&gate, port).await;
                gate.set(Link { state: "error", problem, help, ..Default::default() });
                gate.0.pages.lock().unwrap().clear();
                sleep(Duration::from_secs(12)).await;
            }
        } => {},
    }
}

fn tailscale() -> Command {
    let installed = std::env::var_os("ProgramFiles")
        .map(|p| PathBuf::from(p).join("Tailscale/tailscale.exe"))
        .filter(|p| p.is_file());
    let mut c = Command::new(
        std::env::var_os("MEETING_TAILSCALE")
            .map(PathBuf::from)
            .or(installed)
            .unwrap_or_else(|| "tailscale".into()),
    );
    c.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    c.creation_flags(0x08000000);
    c
}
// Runs until the address stops working, then says why.
async fn publish(gate: &Gate, port: u16) -> (&'static str, String) {
    let none = String::new();
    let Ok(Ok(out)) = timeout(
        Duration::from_secs(15),
        tailscale().args(["status", "--json"]).output(),
    )
    .await
    else {
        return ("missing", none);
    };
    let status: V = serde_json::from_slice(&out.stdout).unwrap_or_default();
    if status["BackendState"] != "Running" {
        return ("stopped", none);
    }
    let name = status["Self"]["DNSName"]
        .as_str()
        .unwrap_or("")
        .trim_end_matches('.')
        .to_owned();
    if name.is_empty()
        || !status["CertDomains"]
            .as_array()
            .is_some_and(|l| !l.is_empty())
    {
        return ("https", none);
    }
    let mut last = ("port", none);
    // 443 gives the shortest address. The others are used when something else already has it.
    for (outer, origin) in [
        (443, format!("https://{name}")),
        (8443, format!("https://{name}:8443")),
        (10443, format!("https://{name}:10443")),
    ] {
        // Without --bg the address disappears together with this process.
        let Ok(mut child) = tailscale()
            .args([
                "serve",
                &format!("--https={outer}"),
                &format!("http://127.0.0.1:{port}"),
            ])
            .spawn()
        else {
            return ("missing", String::new());
        };
        #[cfg(windows)]
        // If this program is killed, Windows ends the Tailscale helper with it and the address goes away.
        let _tether = job::Job::hold(&child);
        let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
        let mut errors = child.stderr.take().unwrap();
        let mut noise = [0u8; 2048];
        let mut problem = String::new();
        let ready = timeout(Duration::from_secs(25), async {
            loop {
                tokio::select! {
                    line = lines.next_line() => match line {
                        Ok(Some(line)) if line.trim_end_matches('/').ends_with(&origin) => return true,
                        Ok(Some(line)) => problem.push_str(&line),
                        _ => return false,
                    },
                    n = errors.read(&mut noise) => match n {
                        Ok(n) if n > 0 && problem.len() < 8192 => problem.push_str(&String::from_utf8_lossy(&noise[..n])),
                        _ => { sleep(Duration::from_millis(50)).await; }
                    },
                }
            }
        })
        .await
        .unwrap_or(false);
        if ready {
            gate.ready(origin);
            loop {
                tokio::select! {
                    _ = child.wait() => return ("lost", String::new()),
                    line = lines.next_line() => if !matches!(line, Ok(Some(_))) { let _ = child.wait().await; return ("lost", String::new()) },
                }
            }
        }
        // The network's owner has to allow this once, on Tailscale's own page.
        if let Some(at) = problem.find("https://login.tailscale.com/") {
            let link: String = problem[at..]
                .chars()
                .take_while(|c| !c.is_whitespace())
                .collect();
            return ("consent", link);
        }
        last = ("port", String::new());
    }
    last
}

fn routes_for_phones(a: App) -> Router {
    Router::new()
        .route("/", get(page))
        .route("/pair", post(pair))
        .route("/ws", get(upgrade))
        .route("/attachments/{id}", get(download))
        .route("/capture.js", get(capture))
        .route(
            "/icon.svg",
            get(|| async {
                (
                    [("content-type", "image/svg+xml")],
                    include_str!("../web/icon.svg"),
                )
            }),
        )
        .route(
            "/manifest.webmanifest",
            get(|| async {
                (
                    [("content-type", "application/manifest+json")],
                    include_str!("../web/manifest.webmanifest"),
                )
            }),
        )
        .layer(DefaultBodyLimit::max(2048))
        .with_state(a)
}
fn cookie(token: &str) -> String {
    // 400 days is the longest a browser accepts. Every visit renews it.
    format!("{COOKIE}={token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=34560000")
}
async fn download(State(a): State<App>, id: axum::extract::Path<String>, h: HeaderMap) -> Response {
    if a.gate.device(&h).is_none() {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    attachments::download(State(a), id, h).await
}
async fn page(State(a): State<App>, h: HeaderMap) -> Response {
    if a.gate.device(&h).is_none() {
        return (StatusCode::UNAUTHORIZED, PAGE_HEADERS, Html(LOCK)).into_response();
    }
    let html = PAGE.replacen(
        "<title>",
        "<link rel=\"manifest\" href=\"/manifest.webmanifest\"><link rel=\"icon\" href=\"/icon.svg\"><title>",
        1,
    );
    let token = Gate::token(&h).unwrap_or("");
    (
        PAGE_HEADERS,
        [(header::SET_COOKIE, cookie(token))],
        Html(html),
    )
        .into_response()
}
async fn pair(State(a): State<App>, h: HeaderMap, body: Bytes) -> Response {
    if !a.gate.trusted(&h) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let given: V = serde_json::from_slice(&body).unwrap_or_default();
    if !a.gate.redeem(given["code"].as_str().unwrap_or("")) {
        return StatusCode::GONE.into_response();
    }
    // Scanning again from the same browser replaces its old entry.
    let old = a.gate.device(&h);
    let (Ok(token), Ok(id)) = (secret(), secret()) else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    let entry = json!({"id":&id[..16],"name":label(&h),"key":hash(&token),"seen":now()});
    let saved = a
        .gate
        .change(|s| s["devices"].as_array_mut().unwrap().push(entry));
    if saved.is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    if let Some(old) = old {
        let _ = a.gate.remove(&old);
    }
    (
        StatusCode::NO_CONTENT,
        [(header::SET_COOKIE, cookie(&token))],
    )
        .into_response()
}
async fn upgrade(
    ws: WebSocketUpgrade,
    State(mut a): State<App>,
    Query(q): Query<HashMap<String, String>>,
    h: HeaderMap,
) -> Response {
    if !a.gate.trusted(&h) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Some(device) = a.gate.device(&h) else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    let Some(page) = q
        .get("page")
        .filter(|s| {
            (8..=64).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
        .cloned()
    else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let Some(mut stop) = a.gate.enter(&device, &page) else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    a.phone = Some(Phone {
        gate: a.gate.clone(),
        device,
        page,
    });
    ws.max_message_size(8_000_000)
        .on_upgrade(move |s| async move {
            tokio::select! {
                _ = async { while stop.changed().await.is_ok() {} } => {},
                _ = socket(s, a) => {},
            }
        })
}

#[cfg(test)]
#[path = "remote_tests.rs"]
mod tests;
