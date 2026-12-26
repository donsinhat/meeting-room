//! Tells every open page that the saved meetings changed or that a round started or ended elsewhere,
//! so the computer and the phone never overwrite each other after simply switching between them.
use super::*;
use tokio::{sync::watch, time::interval};

pub type Feed = Arc<watch::Sender<u64>>;
pub fn changed(feed: &Feed) {
    feed.send_modify(|n| *n = n.wrapping_add(1));
}

fn snapshot(a: &App, writer: &str) -> Option<V> {
    let owner = a.round.lock().unwrap();
    let busy = owner.as_ref().is_some_and(|id| id.as_str() != writer);
    let rev: i64 =
        a.db.lock()
            .unwrap()
            .query_row("SELECT rev FROM state WHERE id=1", [], |r| r.get(0))
            .ok()?;
    Some(json!({"rev":rev,"busy":busy}))
}

pub async fn serve(mut ws: WebSocket, a: &App, v: &V) {
    let writer = v["writer"].as_str().unwrap_or("").to_owned();
    let mut news = a.feed.subscribe();
    // A sleeping phone goes silent without closing anything. The missing answers to these pings
    // are what frees its round for the computer.
    let mut beat = interval(Duration::from_secs(10));
    let mut last = V::Null;
    loop {
        news.borrow_and_update();
        let Some(state) = snapshot(a, &writer) else {
            return;
        };
        if state != last {
            if ws
                .send(Message::Text(state.to_string().into()))
                .await
                .is_err()
            {
                return;
            }
            last = state;
        }
        tokio::select! {
            change = news.changed() => if change.is_err() { return },
            _ = beat.tick() => if ws.send(Message::Ping(Default::default())).await.is_err() { return },
            got = ws.recv() => match got {
                Some(Ok(Message::Close(_)) | Err(_)) | None => return,
                Some(Ok(_)) => if let Some(phone) = &a.phone { phone.alive() },
            },
        }
    }
}
