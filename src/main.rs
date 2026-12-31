#![cfg_attr(all(windows, not(test)), windows_subsystem = "windows")]
#[cfg(windows)]
mod desktop;
use axum::{
    Router,
    extract::{
        State,
        ws::{Message, WebSocket, WebSocketUpgrade},
    },
    http::{HeaderMap, StatusCode},
    response::{Html, IntoResponse},
    routing::get,
};
use rusqlite::Connection;
use serde_json::{Value as V, json};
use std::{
    path::PathBuf,
    process::Stdio,
    sync::{Arc, Mutex},
};
use tokio::{
    io::AsyncWriteExt,
    process::Command,
    time::{Duration, timeout},
};

#[derive(Clone)]
struct App {
    db: Arc<Mutex<Connection>>,
    base: PathBuf,
    catalog: Arc<Mutex<V>>,
    scanning: Arc<tokio::sync::Mutex<Option<ResultV>>>,
    origin: String,
    visits: browser::Registry,
    round: round::Active,
    feed: feed::Feed,
    reads: project::Reads,
    gate: remote::Gate,
    // Set only for a paired phone. The computer's own window has none.
    phone: Option<remote::Phone>,
}
type ResultV = Result<V, String>;
#[cfg(test)]
mod app_tests;
mod attachments;
mod browser;
mod catalog;
mod documents;
mod failure;
mod feed;
#[cfg(windows)]
mod job;
mod remote;
mod round;
mod tab;
mod tools;
mod update;
fn cmd(name: &str, a: &App) -> Command {
    let program = tools::find(name).unwrap_or_else(|| name.into());
    let mut c = Command::new(program);
    c.current_dir(&a.base)
        .env("PATH", tools::path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    for k in [
        "OPENAI_API_KEY",
        "ANTHROPIC_API_KEY",
        "ANTHROPIC_AUTH_TOKEN",
        "GEMINI_API_KEY",
        "GOOGLE_API_KEY",
        "META_API_KEY",
        "CLAUDECODE",
    ] {
        c.env_remove(k);
    }
    #[cfg(windows)]
    c.creation_flags(0x08000000);
    c
}
async fn run(mut c: Command, input: &str) -> Result<String, String> {
    #[cfg(windows)]
    let script = tools::is_script(c.as_std().get_program());
    let mut child = c.spawn().map_err(|e| failure::unstarted(&e).to_owned())?;
    // A list that hangs is given up. The tool behind a script has to end with it.
    #[cfg(windows)]
    let _held = script.then(|| job::Job::hold(&child)).flatten();
    let mut stdin = child.stdin.take().unwrap();
    let data = input.as_bytes().to_vec();
    tokio::spawn(async move {
        let _ = stdin.write_all(&data).await;
    });
    let out = child
        .wait_with_output()
        .await
        .map_err(|_| "تعذّر قراءة الرد.")?;
    let s = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    if !out.status.success() {
        let err = format!("{} {}", String::from_utf8_lossy(&out.stderr), s);
        return Err(failure::classify(&err).unwrap_or(failure::UNKNOWN).into());
    }
    Ok(s)
}
mod dictation;
mod live;
mod project;
mod voice;
fn stored(a: &App, v: &V) -> ResultV {
    // Use the same lock order as the round claim. The revision check and
    // the read/write must not straddle the start of someone else's round.
    let owner = a.round.lock().unwrap();
    if owner
        .as_ref()
        .is_some_and(|id| v["writer"].as_str() != Some(id.as_str()))
    {
        if v["op"] == "load" {
            return Ok(json!({"busy":true}));
        }
        return Err(round::CONFLICT.into());
    }
    let db = a.db.lock().unwrap();
    let (rev, mut data): (i64, String) = db
        .query_row("SELECT rev,data FROM state WHERE id=1", [], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .map_err(|_| "تعذرت قراءة السجل")?;
    if v["op"] == "save" {
        if v["rev"] != rev {
            return Err("السجل تغيّر في نافذة ثانية. انسخ مسودتك وأعد تحميل الصفحة.".into());
        }
        if !v["rooms"].as_array().is_some_and(|rooms| {
            rooms.iter().all(|room| {
                room["name"].is_string()
                    && room["members"].is_array()
                    && (room["log"].is_null() || room["log"].is_array())
            })
        }) {
            return Err("سجل غير صالح".into());
        }
        if a.phone.is_some() && !remote::keeps_projects(&data, &v["rooms"]) {
            return Err(remote::COMPUTER_ONLY.into());
        }
        let before = data;
        data = v["rooms"].to_string();
        if data.len() > 7_000_000 {
            return Err("تجاوز سجل الغرف حد النسخة المحلية".into());
        }
        let changed = db
            .execute(
                "UPDATE state SET rev=rev+1,data=?1 WHERE id=1 AND rev=?2",
                rusqlite::params![data, rev],
            )
            .map_err(|_| "تعذّر حفظ الاجتماع")?;
        if changed != 1 {
            return Err("السجل تغيّر في نافذة ثانية. انسخ مسودتك وأعد تحميل الصفحة.".into());
        }
        if v.get("visit").is_none() {
            attachments::prune(a, &before, &v["rooms"]);
        }
        feed::changed(&a.feed);
        return Ok(json!({"rev":rev+1}));
    }
    Ok(
        json!({"rev":rev,"rooms":serde_json::from_str::<V>(&data).map_err(|_|"سجل غير صالح")?,"models":a.catalog.lock().unwrap().clone()}),
    )
}
// A deleted meeting must not stay readable in unused parts of the file. Older versions left such
// remains, so they are cleared once. The meetings do not depend on it, so a failure is no obstacle.
fn tidy(db: &Connection) {
    let _ = db.pragma_update(None, "secure_delete", true);
    let done = |v: i64| v > 0;
    if !db
        .pragma_query_value(None, "user_version", |r| r.get(0))
        .is_ok_and(done)
        && db.execute_batch("VACUUM").is_ok()
    {
        let _ = db.pragma_update(None, "user_version", 1);
    }
}
// What this computer has, so the page can say what is missing before something fails.
fn host() -> V {
    json!({"node":tools::find("node").is_some(),"dictation":dictation::ready()})
}
async fn handle(a: App, v: V) -> ResultV {
    match v["op"].as_str() {
        Some("load" | "save") => {
            let mut response = stored(&a, &v)?;
            if v["op"] == "load" {
                response["isolated"] = json!(v.get("visit").is_some());
                response["version"] = json!(env!("CARGO_PKG_VERSION"));
                response["host"] = host();
                if a.phone.is_some() {
                    response["phone"] = a.gate.welcome(&a.origin);
                }
            }
            Ok(response)
        }
        Some("voiceKey") => voice::settings(&v),
        Some("refresh") => {
            let mut found = catalog::refresh(&a).await?;
            found["host"] = host();
            Ok(found)
        }
        Some("project" | "pick") => project::select(&v).await,
        Some("remote") => remote::control(&a, &v),
        Some("update") => update::control(&a, &v).await,

        _ => Err("طلب غير معروف".into()),
    }
}
async fn socket(mut ws: WebSocket, mut a: App) {
    let Some(Ok(Message::Text(raw))) = ws.recv().await else {
        return;
    };
    let Ok(v) = serde_json::from_str::<V>(&raw) else {
        return;
    };
    if let Err(reason) = remote::allow(&a, &v) {
        let _ = ws
            .send(Message::Text(failure::report(reason).to_string().into()))
            .await;
        return;
    }
    if let Some(response) = browser::route(&mut a, &v) {
        let value = response.unwrap_or_else(failure::report);
        let _ = ws.send(Message::Text(value.to_string().into())).await;
        return;
    }
    if v["op"] == "upload" {
        return attachments::upload(ws, &a, &v).await;
    }
    if v["op"] == "watch" {
        return feed::serve(ws, &a, &v).await;
    }
    if v["op"] == "round" {
        return round::serve(ws, &a, &v).await;
    }
    if v["op"] == "dictate" {
        if v.get("provider").is_some() && v["provider"] != "local" {
            return voice::serve(ws, v).await;
        }
        return dictation::serve(ws).await;
    }
    if v["op"] == "live" {
        return live::connect(ws, a, v).await;
    }
    let response = tokio::select! {
    _=ws.recv()=>return,
    r=timeout(Duration::from_secs(210),handle(a,v))=>r.unwrap_or_else(|_|Err("انتهت مهلة الرد".into()))};
    let _ = ws
        .send(Message::Text(
            response.unwrap_or_else(failure::report).to_string().into(),
        ))
        .await;
}
async fn upgrade(ws: WebSocketUpgrade, State(a): State<App>, h: HeaderMap) -> impl IntoResponse {
    if h.get("origin").and_then(|v| v.to_str().ok()) != Some(a.origin.as_str()) {
        return StatusCode::FORBIDDEN.into_response();
    }
    ws.max_message_size(8_000_000)
        .on_upgrade(move |s| socket(s, a))
}
fn main() {
    // An update asks a new version for its number before it is trusted to start.
    if std::env::args().any(|arg| arg == "--version") {
        println!("{}", env!("CARGO_PKG_VERSION"));
        return;
    }
    let tasks = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()
        .expect("runtime");
    let ended = tasks.block_on(run_app());
    tasks.shutdown_timeout(Duration::from_secs(5));
    let claimed = match ended {
        Ok(claimed) => claimed,
        Err(e) => {
            if !server_only() {
                desktop::report(&e.to_string());
                return;
            }
            eprintln!("Meeting Room: {e}");
            std::process::exit(1)
        }
    };
    update::finish(claimed);
}
fn server_only() -> bool {
    std::env::args().any(|arg| arg == "--server")
}
// The claim on the meetings comes back when the window has closed, because an update still needs it.
async fn run_app() -> Result<Option<desktop::Instance>, Box<dyn std::error::Error>> {
    let port = std::env::var("MEETING_PORT")
        .ok()
        .and_then(|v| v.parse::<u16>().ok())
        .unwrap_or(18795);
    let root = std::env::var_os("MEETING_DATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            std::env::current_exe()
                .unwrap()
                .parent()
                .unwrap()
                .join("data")
        });
    let base = root.join("session");
    std::fs::create_dir_all(&base)?;
    let instance = if server_only() {
        None
    } else {
        let Some(lock) = desktop::claim(&root)? else {
            return Ok(None);
        };
        Some(lock)
    };
    update::started();
    let desktop_mode = instance.is_some();
    let listener = bind_local(port, desktop_mode).await?;
    let port = listener.local_addr()?.port();
    let db = Connection::open(root.join("meetings.sqlite"))?;
    db.busy_timeout(Duration::from_secs(3))?;
    db.execute_batch("CREATE TABLE IF NOT EXISTS state(id INTEGER PRIMARY KEY,rev INTEGER,data TEXT);INSERT OR IGNORE INTO state VALUES(1,0,'[]');")?;
    tidy(&db);
    let origin = format!("http://127.0.0.1:{port}");
    let inventory = catalog::load(&db);
    let a = App {
        db: Arc::new(Mutex::new(db)),
        base,
        catalog: Arc::new(Mutex::new(inventory)),
        scanning: Default::default(),
        origin: origin.clone(),
        visits: Default::default(),
        round: Default::default(),
        feed: Default::default(),
        reads: Default::default(),
        gate: remote::Gate::open(&root),
        phone: None,
    };
    attachments::sweep(&a);
    remote::resume(&a);
    let app = routes(a);
    if let Some(instance) = instance {
        let server = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        return desktop::show(origin, root, server, instance).map(Some);
    }
    println!("Meeting Room  {origin}  |  Ctrl+C to stop");
    tokio::select! {
        ended = axum::serve(listener, app) => ended?,
        _ = update::quit() => {}
    }
    Ok(None)
}
#[cfg(windows)]
mod picker;

const PAGE: &str = include_str!("../web/room.html");
const PAGE_HEADERS: [(&str, &str); 4] = [
    ("cache-control", "no-store"),
    ("x-frame-options", "DENY"),
    ("referrer-policy", "no-referrer"),
    (
        "content-security-policy",
        "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src data:; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; worker-src 'self'",
    ),
];
async fn capture() -> impl IntoResponse {
    (
        [
            ("content-type", "application/javascript"),
            ("cache-control", "no-store"),
        ],
        include_str!("../web/capture.js"),
    )
}
fn routes(a: App) -> Router {
    Router::new()
        .route("/attachments/{id}", get(attachments::download))
        .route("/capture.js", get(capture))
        .route("/favicon.ico", get(|| async { StatusCode::NO_CONTENT }))
        .route("/", get(|| async { (PAGE_HEADERS, Html(PAGE)) }))
        .route("/ws", get(upgrade))
        .with_state(a)
}

async fn bind_local(port: u16, desktop: bool) -> std::io::Result<tokio::net::TcpListener> {
    use tokio::net::TcpListener;
    match TcpListener::bind(("127.0.0.1", port)).await {
        Err(e)
            if desktop
                && matches!(
                    e.kind(),
                    std::io::ErrorKind::AddrInUse | std::io::ErrorKind::PermissionDenied
                ) =>
        {
            TcpListener::bind(("127.0.0.1", 0)).await
        }
        other => other,
    }
}
#[cfg(test)]
mod startup_tests {
    use super::*;
    #[tokio::test]
    async fn desktop_moves_off_a_busy_port_without_using_the_existing_service() {
        let existing = bind_local(0, false).await.unwrap();
        let port = existing.local_addr().unwrap().port();
        let replacement = bind_local(port, true).await.unwrap().local_addr().unwrap();
        assert_ne!(replacement.port(), port);
        assert!(replacement.ip().is_loopback());
        assert!(bind_local(port, false).await.is_err());
    }
}
