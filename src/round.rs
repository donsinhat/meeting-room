//! A busy room is not an interrupted room. Keep the round alive only for the
//! lifetime of the initiating socket. Dropping the connection on a genuine
//! page close or restart releases it without storing a stale "busy" flag.
use super::*;

pub type Active = Arc<Mutex<Option<Arc<String>>>>;
pub const CONFLICT: &str = "السجل تغيّر في نافذة ثانية. انسخ مسودتك وأعد تحميل الصفحة.";

struct Guard {
    active: Active,
    feed: feed::Feed,
    writer: Arc<String>,
}

impl Drop for Guard {
    fn drop(&mut self) {
        let mut owner = self.active.lock().unwrap();
        if owner
            .as_ref()
            .is_some_and(|id| Arc::ptr_eq(id, &self.writer))
        {
            *owner = None;
            drop(owner);
            feed::changed(&self.feed);
        }
    }
}

fn acquire(app: &App, request: &V) -> Result<Guard, String> {
    let writer = request["writer"]
        .as_str()
        .filter(|s| !s.is_empty() && s.len() <= 80)
        .ok_or("طلب غير صالح")?;
    let mut owner = app.round.lock().unwrap();
    if owner.as_ref().is_some_and(|id| id.as_str() != writer) {
        return Err(CONFLICT.into());
    }
    let rev: i64 = app
        .db
        .lock()
        .unwrap()
        .query_row("SELECT rev FROM state WHERE id=1", [], |row| row.get(0))
        .map_err(|_| "تعذرت قراءة السجل")?;
    if request["rev"] != rev {
        return Err(CONFLICT.into());
    }
    let guard = Guard {
        active: app.round.clone(),
        feed: app.feed.clone(),
        writer: Arc::new(writer.to_owned()),
    };
    *owner = Some(guard.writer.clone());
    drop(owner);
    feed::changed(&app.feed);
    Ok(guard)
}

pub async fn serve(mut ws: WebSocket, app: &App, request: &V) {
    let _guard = match acquire(app, request) {
        Ok(guard) => guard,
        Err(e) => {
            let _ = ws
                .send(Message::Text(failure::report(e).to_string().into()))
                .await;
            return;
        }
    };
    if ws
        .send(Message::Text(json!({"granted":true}).to_string().into()))
        .await
        .is_err()
    {
        return;
    }
    while let Some(Ok(Message::Ping(_) | Message::Pong(_))) = ws.recv().await {}
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn old_socket_cannot_unlock_a_newer_round() {
        let app = crate::app_tests::instance("offline".into());
        let first = json!({"writer":"test-a","rev":0});
        let next = json!({"writer":"test-b","rev":0});
        let old = acquire(&app, &first).unwrap();
        let newer = acquire(&app, &first).unwrap();
        drop(old);
        assert!(acquire(&app, &next).is_err());
        assert_eq!(
            stored(&app, &json!({"op":"load"})).unwrap(),
            json!({"busy":true})
        );
        assert!(stored(&app, &json!({"op":"save","rooms":[],"rev":0})).is_err());
        let save = json!({"op":"save","writer":"test-a","rooms":[{"name":"Vote","log":[{"votes":[{"pending":true}]}],"members":[]}],"rev":0});
        assert_eq!(stored(&app, &save).unwrap()["rev"], 1);
        assert!(
            stored(&app, &json!({"op":"load"}))
                .unwrap()
                .get("rooms")
                .is_none()
        );
        drop(newer);
        assert!(acquire(&app, &next).is_err());
        let reopened = stored(&app, &json!({"op":"load"})).unwrap();
        assert_eq!(reopened["rooms"], save["rooms"]);
        assert!(acquire(&app, &json!({"writer":"test-b","rev":1})).is_ok());
    }
}
