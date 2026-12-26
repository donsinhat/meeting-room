use super::*;
use futures_util::{SinkExt, StreamExt};
use tokio_tungstenite::{
    connect_async,
    tungstenite::{Message as Packet, client::IntoClientRequest},
};

pub(super) fn instance(origin: String) -> App {
    let db = Connection::open_in_memory().unwrap();
    db.execute_batch("CREATE TABLE state(id INTEGER PRIMARY KEY,rev INTEGER,data TEXT);INSERT INTO state VALUES(1,0,'[]')").unwrap();
    App {
        catalog: Arc::new(Mutex::new(catalog::load(&db))),
        db: Arc::new(Mutex::new(db)),
        base: std::env::temp_dir(),
        scanning: Default::default(),
        origin,
        visits: Default::default(),
        round: Default::default(),
        feed: Default::default(),
        reads: Default::default(),
        gate: remote::Gate::offline(),
        phone: None,
    }
}
#[test]
fn state_rejects_malformed_overlong_and_stale_saves() {
    let app = instance("offline".into());
    let save = json!({"op":"save","rev":0,"rooms":[{"name":"تجربة","members":[2],"log":[{"user":"جواب"}]}]});
    assert_eq!(stored(&app, &save).unwrap()["rev"], 1);
    assert_eq!(failure::code(&stored(&app, &save).unwrap_err()), "conflict");
    for rooms in [
        json!("wrong"),
        json!([null]),
        json!([{"log":"wrong","members":[],"name":"room"}]),
        json!([{"name":"big","members":[],"context":"A".repeat(7000001)}]),
    ] {
        assert!(stored(&app, &json!({"op":"save","rev":1,"rooms":rooms})).is_err());
    }
    let state = stored(&app, &json!({"op":"load"})).unwrap();
    assert_eq!(state["rev"], 1);
    assert_eq!(state["rooms"], save["rooms"]);
}

#[test]
fn both_changelogs_start_with_the_package_version() {
    for text in [
        include_str!("../CHANGELOG.md"),
        include_str!("../CHANGELOG.ar.md"),
    ] {
        let newest = text
            .lines()
            .find_map(|line| line.strip_prefix("## "))
            .and_then(|title| title.split_whitespace().next());
        assert_eq!(newest, Some(env!("CARGO_PKG_VERSION")));
    }
}

#[test]
fn two_writers_cannot_clobber_the_same_revision() {
    let app = instance("offline".into());
    let jobs: Vec<_> = (0..6)
        .map(|n| {
            let instance = app.clone();
            std::thread::spawn(move || {
                stored(
                    &instance,
                    &json!({"op":"save","rev":0,"rooms":[{"name":n.to_string(),"members":[]}]}),
                )
            })
        })
        .collect();
    let results: Vec<_> = jobs.into_iter().map(|job| job.join().unwrap()).collect();
    assert_eq!(results.iter().filter(|x| x.is_ok()).count(), 1);
    assert!(
        results
            .iter()
            .filter_map(|x| x.as_ref().err())
            .all(|s| failure::code(s) == "conflict")
    );
}

#[tokio::test]
async fn local_websocket_contract_and_independent_errors() {
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
        .await
        .unwrap();
    let addr = listener.local_addr().unwrap();
    let origin = format!("http://{addr}");
    let app = instance(origin.clone());
    let runner = tokio::spawn(async move { axum::serve(listener, routes(app)).await.unwrap() });
    let url = format!("ws://{addr}/ws");
    assert!(connect_async(&url).await.is_err());
    async fn send(url: &str, origin: &str, body: V) -> V {
        let mut req = url.into_client_request().unwrap();
        req.headers_mut().insert("origin", origin.parse().unwrap());
        let (mut client, _) = connect_async(req).await.unwrap();
        client.send(Packet::text(body.to_string())).await.unwrap();
        let output = timeout(Duration::from_secs(3), client.next())
            .await
            .unwrap()
            .unwrap()
            .unwrap();
        serde_json::from_str(output.to_text().unwrap()).unwrap()
    }
    let data = send(&url, &origin, json!({"op":"load"})).await;
    assert_eq!(data["isolated"], false);
    assert_eq!(data["version"], env!("CARGO_PKG_VERSION"));
    assert_eq!(data["rooms"], json!([]));
    let save = json!({"op":"save","rev":0,"rooms":[{"name":"اسم","members":[2],"log":[{"user":"عربي English"}]}]});
    assert_eq!(send(&url, &origin, save.clone()).await["rev"], 1);
    assert_eq!(send(&url, &origin, save.clone()).await["code"], "conflict");
    assert_eq!(
        send(&url, &origin, json!({"op":"live","i":2})).await["code"],
        "model"
    );
    assert!(send(&url, &origin, json!({"op":"load","visit":"expired"})).await["error"].is_string());
    assert_eq!(
        send(&url, &origin, json!({"op":"load"})).await["rooms"],
        save["rooms"]
    );
    runner.abort();
}

#[tokio::test]
async fn concurrent_tabs_preserve_catalog_diagnostics() {
    let app = instance("offline".into());
    let mut guard = app.scanning.lock().await;
    let other = catalog::refresh(&app);
    tokio::pin!(other);
    tokio::select! {
        biased;
        ready=&mut other=>panic!("refresh bypassed lock: {ready:?}"),
        _=std::future::ready(())=>{}
    }
    let result = json!({"models":[],"confirmed":{"Gemini":false},"errors":{"Gemini":{"code":"start","error":"diagnostic"}}});
    *guard = Some(Ok(result.clone()));
    drop(guard);
    assert_eq!(other.await.unwrap(), result);
}

#[test]
fn deleted_text_leaves_the_database_file() {
    let file = std::env::temp_dir().join(format!("meeting-tidy-{}.sqlite", std::process::id()));
    let holds = |mark: &str| {
        let raw = std::fs::read(&file).unwrap();
        raw.windows(mark.len()).any(|part| part == mark.as_bytes())
    };
    let save = |db: &Connection, text: &str| {
        db.execute("UPDATE state SET data=?1 WHERE id=1", [text])
            .unwrap();
    };
    let db = Connection::open(&file).unwrap();
    db.execute_batch("PRAGMA secure_delete=OFF;CREATE TABLE state(id INTEGER PRIMARY KEY,data TEXT);INSERT INTO state VALUES(1,'')").unwrap();
    save(&db, &"OLD-VERSION-TEXT ".repeat(4000));
    save(&db, "kept");
    assert!(holds("OLD-VERSION-TEXT"));
    tidy(&db);
    assert!(!holds("OLD-VERSION-TEXT") && holds("kept"));
    save(&db, &"NEW-VERSION-TEXT ".repeat(4000));
    save(&db, "kept");
    assert!(!holds("NEW-VERSION-TEXT"));
    let version: i64 = db
        .pragma_query_value(None, "user_version", |r| r.get(0))
        .unwrap();
    assert_eq!(version, 1);
    drop(db);
    std::fs::remove_file(file).unwrap();
}
