use super::*;
use tokio::io::{AsyncBufReadExt, BufReader};

fn app(url: String) -> App {
    let db = Connection::open_in_memory().unwrap();
    db.execute_batch("CREATE TABLE state(id INTEGER PRIMARY KEY,rev INTEGER,data TEXT); INSERT INTO state VALUES(1,0,'[{\"name\":\"private-host-data\"}]');").unwrap();
    App {
        catalog: Arc::new(Mutex::new(catalog::load(&db))),
        db: Arc::new(Mutex::new(db)),
        origin: url,
        base: std::env::temp_dir(),
        scanning: Default::default(),
        visits: Default::default(),
        round: Default::default(),
        feed: Default::default(),
        reads: Default::default(),
        gate: remote::Gate::offline(),
        phone: None,
    }
}
#[test]
fn browser_storage_and_permissions_are_session_scoped() {
    let a = app("http://127.0.0.1:1".into());
    let visit = Visit::new(&a, &json!({"members":[2,3]})).unwrap();
    let other = Visit::new(&a, &json!({"members":[1]})).unwrap();
    let call = |mut v: V| {
        let mut s = a.clone();
        if v.get("visit").is_none() {
            v["visit"] = json!(visit.token)
        }
        route(&mut s, &v).unwrap_or_else(|| stored(&s, &v))
    };
    let state = call(json!({"op":"load"})).unwrap();
    assert_eq!(state["rooms"][0]["members"], json!([2, 3]));
    assert!(!state.to_string().contains("private-host-data"));
    call(json!({"op":"save","rev":0,"rooms":[]})).unwrap();
    assert_eq!(call(json!({"op":"load"})).unwrap()["rooms"], json!([]));
    assert_eq!(
        call(json!({"op":"load","visit":other.token})).unwrap()["rooms"][0]["members"],
        json!([1])
    );
    assert_eq!(
        stored(&a, &json!({"op":"load"})).unwrap()["rooms"][0]["name"],
        "private-host-data"
    );
    for op in ["pick", "project", "dictate", "voiceKey", "live"] {
        assert!(call(json!({"op":op,"project":{"path":"."}})).is_err());
    }
    assert!(call(json!({"op":"live","browser":{"members":[1]}})).is_err());
    let expired = other.token.clone();
    drop(other);
    assert!(call(json!({"op":"load","visit":expired})).is_err());
}

#[test]
fn a_visit_opens_only_this_app() {
    let a = app("http://127.0.0.1:18795".into());
    let ask = |target: &str| Access::open(&a, &json!({"target":target,"members":[1]}));
    assert!(ask("http://127.0.0.1:9999").is_err() && ask("https://example.com").is_err());
    drop(ask("http://127.0.0.1:18795").unwrap());
    assert!(a.visits.lock().unwrap().is_empty());
}

// Exercise the adapter on an ephemeral loopback port without opening any personal meeting.
#[tokio::test]
#[ignore = "uses an isolated local listener and headless Chromium"]
async fn temporary_link_browser() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let target = app(origin.clone());
    stored(
        &target,
        &json!({"op":"save","rev":0,"rooms":[{"name":"Temporary meeting", "members":[1,2,4]}]}),
    )
    .unwrap();
    let router = routes(target.clone());
    let server = tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });
    let visit = Access::open(
        &target,
        &json!({"target":origin,"name":"Temporary meeting","members":[1,2,4]}),
    )
    .unwrap();
    exercise_link(&target, visit, &origin).await;
    server.abort();
}

async fn exercise_link(source: &App, mut visit: Access, target: &str) {
    let mut child = cmd("node", source)
        .args(
            visit
                .args()
                .as_array()
                .unwrap()
                .iter()
                .map(|v| v.as_str().unwrap()),
        )
        .spawn()
        .unwrap();
    let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
    let mut input = child.stdin.take().unwrap();
    let mut settings = None;
    for i in 0..2 {
        let params = if i == 0 {
            json!({"name":"browser_open","arguments":{"url":format!("{target}/")}})
        } else {
            json!({"name":"browser_click","arguments":{"ref":settings.unwrap()}})
        };
        let request = json!({"jsonrpc":"2.0","id":i,"method":"tools/call","params":params});
        input
            .write_all((request.to_string() + "\n").as_bytes())
            .await
            .unwrap();
        let line = timeout(Duration::from_secs(20), lines.next_line())
            .await
            .unwrap()
            .unwrap()
            .unwrap();
        let value: V = serde_json::from_str(&line).unwrap();
        let result = &value["result"];
        assert_ne!(result["isError"], true);
        let view: V = serde_json::from_str(result["content"][0]["text"].as_str().unwrap()).unwrap();
        assert_eq!(view["url"], format!("{target}/"));
        if i == 0 {
            settings = view["controls"]
                .as_array()
                .unwrap()
                .iter()
                .find(|o| o["label"] == "الإعدادات")
                .unwrap()["ref"]
                .as_u64();
        } else {
            assert!(line.contains("المظهر"));
        }
    }
    drop(input);
    assert_eq!(visit.actions().await.unwrap(), json!(["open", "click"]));
    child.wait().await.unwrap();
}

#[tokio::test]
#[ignore = "requires Chrome or Edge, Node.js and browser dependencies"]
async fn chromium_on_real_app() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let a = app(url.clone());
    let visit = Visit::new(&a, &json!({"members":[2,3]})).unwrap();
    let router = routes(a.clone());
    let server = tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });
    let mut child = cmd("node", &a)
        .args(
            visit
                .args
                .as_array()
                .unwrap()
                .iter()
                .map(|v| v.as_str().unwrap()),
        )
        .spawn()
        .unwrap();
    let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
    let mut input = child.stdin.take().unwrap();
    let mut reference = 0;
    for (i, (name, mut args)) in [
        ("open", json!({"url":"http://example.invalid/"})),
        ("open", json!({"url":url})),
        ("click", json!({})),
        ("key", json!({"key":"Escape"})),
        ("resize", json!({"width":390,"height":840})),
        ("screenshot", json!({})),
    ]
    .into_iter()
    .enumerate()
    {
        if name == "click" {
            args["ref"] = json!(reference);
        }
        let request = json!({"jsonrpc":"2.0","id":i,"method":"tools/call","params":{"name":format!("browser_{name}"),"arguments":args}});
        input
            .write_all((request.to_string() + "\n").as_bytes())
            .await
            .unwrap();
        let line = timeout(Duration::from_secs(30), lines.next_line())
            .await
            .unwrap()
            .unwrap()
            .unwrap();
        let value: V = serde_json::from_str(&line).unwrap();
        let result = &value["result"];
        if i == 0 {
            assert_eq!(result["isError"], true);
            continue;
        }
        assert_ne!(result["isError"], true, "{name} {result}");
        assert!(!line.contains("private-host-data"));
        if name == "open" {
            let view: V =
                serde_json::from_str(result["content"][0]["text"].as_str().unwrap()).unwrap();
            reference = view["controls"]
                .as_array()
                .unwrap()
                .iter()
                .find(|o| o["label"] == "الإعدادات")
                .unwrap()["ref"]
                .as_u64()
                .unwrap();
        }
        if name == "click" {
            assert!(line.contains("المظهر"));
        }
        if name == "screenshot" {
            assert_eq!(result["content"][0]["type"], "image");
        }
    }
    drop(input);
    assert_eq!(
        visit.actions(),
        ["open", "click", "key", "resize", "screenshot"]
    );
    child.wait().await.unwrap();
    server.abort();
}
