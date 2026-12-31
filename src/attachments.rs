//! The meeting stores names and random handles. Original bytes never pass
//! through the JSON history, CLI arguments or model context.
use super::*;
use std::{collections::HashSet, fs, path::Path};
use tokio::io::AsyncReadExt;

fn valid(id: &str) -> bool {
    id.len() == 48
        && id
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}
fn root(a: &App) -> PathBuf {
    a.base.with_file_name("attachments")
}
fn entries(rooms: &V) -> impl Iterator<Item = &V> {
    rooms
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|room| room["log"].as_array().into_iter().flatten())
        .flat_map(|item| item["uploads"].as_array().into_iter().flatten())
}
fn stored_rooms(db: &Connection) -> Option<V> {
    let data: String = db
        .query_row("SELECT data FROM state WHERE id=1", [], |r| r.get(0))
        .ok()?;
    serde_json::from_str(&data).ok()
}
pub fn prune(a: &App, before: &str, after: &V) {
    if !before.contains("\"uploads\"") {
        return;
    }
    let Ok(old) = serde_json::from_str::<V>(before) else {
        return;
    };
    let keep: HashSet<_> = entries(after).filter_map(|v| v["id"].as_str()).collect();
    for id in entries(&old).filter_map(|v| v["id"].as_str()) {
        if valid(id) && !keep.contains(id) {
            let _ = fs::remove_file(root(a).join(id));
        }
    }
}
pub fn sweep(a: &App) {
    let Ok(list) = fs::read_dir(root(a)) else {
        return;
    };
    let Some(rooms) = stored_rooms(&a.db.lock().unwrap()) else {
        return;
    };
    let keep: HashSet<_> = entries(&rooms).filter_map(|v| v["id"].as_str()).collect();
    for f in list.flatten() {
        let name = f.file_name();
        let id = name.to_string_lossy();
        if valid(id.strip_suffix(".part").unwrap_or(&id))
            && !keep.contains(id.as_ref())
            && f.metadata().is_ok_and(|m| {
                m.modified()
                    .and_then(|t| t.elapsed().map_err(std::io::Error::other))
                    .is_ok_and(|d| d.as_secs() > 86400)
            })
        {
            let _ = fs::remove_file(f.path());
        }
    }
}
struct Pending(PathBuf);
impl Drop for Pending {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}
async fn receive(ws: &mut WebSocket, a: &App, v: &V) -> Option<String> {
    let owner = a.round.lock().unwrap().clone()?;
    if v["writer"] != owner.as_str() {
        return None;
    }
    let size = v["size"].as_u64()?;
    let mut random = [0u8; 24];
    getrandom::fill(&mut random).ok()?;
    let id = random
        .iter()
        .map(|x| format!("{x:02x}"))
        .collect::<String>();
    let dir = root(a);
    tokio::fs::create_dir_all(&dir).await.ok()?;
    let path = dir.join(&id);
    let temp = Pending(path.with_extension("part"));
    let mut file = tokio::fs::File::create_new(&temp.0).await.ok()?;
    let mut done = 0;
    while done < size {
        ws.send(Message::Text(json!({"received":done}).to_string().into()))
            .await
            .ok()?;
        let Message::Binary(bytes) = timeout(Duration::from_secs(90), ws.recv())
            .await
            .ok()??
            .ok()?
        else {
            return None;
        };
        if bytes.is_empty() || bytes.len() as u64 > size - done {
            return None;
        }
        file.write_all(&bytes).await.ok()?;
        done += bytes.len() as u64;
    }
    file.flush().await.ok()?;
    file.sync_all().await.ok()?;
    drop(file);
    if !a
        .round
        .lock()
        .unwrap()
        .as_ref()
        .is_some_and(|x| Arc::ptr_eq(x, &owner))
    {
        return None;
    }
    tokio::fs::rename(&temp.0, &path).await.ok()?;
    Some(id)
}
pub async fn upload(mut ws: WebSocket, a: &App, v: &V) {
    let result = match receive(&mut ws, a, v).await {
        Some(id) => json!({"id":id}),
        None => json!({"error":"upload"}),
    };
    let _ = ws.send(Message::Text(result.to_string().into())).await;
}
fn listed(a: &App, id: &str) -> Option<PathBuf> {
    if !valid(id) {
        return None;
    }
    let rooms = stored_rooms(&a.db.lock().unwrap())?;
    entries(&rooms)
        .any(|e| e["id"] == id)
        .then(|| root(a).join(id))
}
pub async fn download(
    State(a): State<App>,
    axum::extract::Path(id): axum::extract::Path<String>,
    h: HeaderMap,
) -> axum::response::Response {
    if h.get("sec-fetch-site").and_then(|s| s.to_str().ok()) != Some("same-origin") {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Some(path) = listed(&a, &id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(file) = tokio::fs::File::open(path).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let stream = futures_util::stream::try_unfold(file, |mut file| async move {
        let mut buf = vec![0; 256 * 1024];
        let n = file.read(&mut buf).await?;
        buf.truncate(n);
        Ok::<_, std::io::Error>((n > 0).then_some((buf, file)))
    });
    (
        [
            ("content-type", "application/octet-stream"),
            ("content-disposition", "attachment"),
            ("x-content-type-options", "nosniff"),
            ("cache-control", "no-store"),
        ],
        axum::body::Body::from_stream(stream),
    )
        .into_response()
}
pub fn export_path(data: &Path, id: &str) -> Option<PathBuf> {
    valid(id)
        .then(|| data.join("attachments").join(id))
        .filter(|p| p.is_file())
}

pub struct Reference {
    pub name: String,
    pub path: PathBuf,
    pub fresh: bool,
}
impl Reference {
    pub fn read(&self, offset: u64, length: usize, raw: bool) -> ResultV {
        let file = fs::File::open(&self.path).map_err(|_| "المرفق غير متاح.")?;
        documents::read(file, &self.name, offset, length, raw)
    }
}
pub fn for_turn(a: &App, v: &V) -> Vec<Reference> {
    let Some(room_id) = v["attachmentRoom"].as_str() else {
        return vec![];
    };
    if v.get("visit").is_some() || v.get("browser").is_some() {
        return vec![];
    }
    let Some(rooms) = stored_rooms(&a.db.lock().unwrap()) else {
        return vec![];
    };
    let Some(room) = rooms
        .as_array()
        .and_then(|list| list.iter().find(|r| r["id"] == room_id))
    else {
        return vec![];
    };
    let from = v["attachmentFrom"].as_u64().unwrap_or(0) as usize;
    let end = v["attachmentEnd"].as_u64().unwrap_or(u64::MAX) as usize;
    let mut files = vec![];
    for (i, item) in room["log"]
        .as_array()
        .into_iter()
        .flatten()
        .take(end)
        .enumerate()
    {
        for f in item["uploads"].as_array().into_iter().flatten() {
            if let (Some(id), Some(name)) =
                (f["id"].as_str().filter(|id| valid(id)), f["name"].as_str())
            {
                files.push(Reference {
                    name: name.to_string(),
                    path: root(a).join(id),
                    fresh: i >= from,
                });
            }
        }
    }
    files
}
