use super::*;
use crate::app_tests::instance;
use futures_util::{SinkExt, StreamExt};
use tokio::{io::AsyncWriteExt, net::TcpStream};
use tokio_tungstenite::{
    MaybeTlsStream, WebSocketStream, connect_async,
    tungstenite::{Message as Packet, client::IntoClientRequest},
};
const ORIGIN: &str = "https://computer.example.ts.net";
type Wire = WebSocketStream<MaybeTlsStream<TcpStream>>;

async fn host() -> (App, std::net::SocketAddr) {
    let a = instance("http://127.0.0.1:18795".into());
    a.gate.set(Link {
        state: "on",
        origin: ORIGIN.into(),
        ..Default::default()
    });
    let l = bind_local(0, false).await.unwrap();
    let at = l.local_addr().unwrap();
    let served = a.clone();
    tokio::spawn(async move { axum::serve(l, routes_for_phones(served)).await.unwrap() });
    (a, at)
}
async fn http(at: std::net::SocketAddr, head: &str, body: &str) -> String {
    let mut s = TcpStream::connect(at).await.unwrap();
    let raw = format!(
        "{head}\r\nhost: computer.example.ts.net\r\nuser-agent: Mozilla/5.0 (Linux; Android 16) Chrome/140 Mobile\r\nconnection: close\r\ncontent-length: {}\r\n\r\n{body}",
        body.len()
    );
    s.write_all(raw.as_bytes()).await.unwrap();
    let mut out = vec![];
    s.read_to_end(&mut out).await.unwrap();
    String::from_utf8_lossy(&out).into_owned()
}
fn code(a: &App) -> String {
    let v = a.gate.invite().unwrap();
    v["url"]
        .as_str()
        .unwrap()
        .split_once("/#pair=")
        .unwrap()
        .1
        .to_owned()
}
async fn try_pair(at: std::net::SocketAddr, origin: &str, code: &str, cookie: &str) -> String {
    http(
        at,
        &format!("POST /pair HTTP/1.1\r\norigin: {origin}\r\ncookie: {cookie}"),
        &json!({"code":code}).to_string(),
    )
    .await
}
async fn paired(a: &App, at: std::net::SocketAddr) -> String {
    let answer = try_pair(at, ORIGIN, &code(a), "").await;
    assert!(answer.starts_with("HTTP/1.1 204"), "{answer}");
    let line = answer
        .lines()
        .find(|l| l.to_lowercase().starts_with("set-cookie:"))
        .unwrap();
    for part in ["Secure", "HttpOnly", "SameSite=Lax", "Path=/", COOKIE] {
        assert!(line.contains(part), "{line}");
    }
    line.split_once(": ")
        .unwrap()
        .1
        .split(';')
        .next()
        .unwrap()
        .to_owned()
}
async fn open(
    at: std::net::SocketAddr,
    origin: &str,
    cookie: &str,
    page: &str,
) -> Result<Wire, u16> {
    let mut req = format!("ws://{at}/ws?page={page}")
        .into_client_request()
        .unwrap();
    req.headers_mut().insert("origin", origin.parse().unwrap());
    req.headers_mut().insert("cookie", cookie.parse().unwrap());
    match connect_async(req).await {
        Ok((ws, _)) => Ok(ws),
        Err(tokio_tungstenite::tungstenite::Error::Http(r)) => Err(r.status().as_u16()),
        Err(e) => panic!("{e}"),
    }
}
async fn next(ws: &mut Wire) -> Option<V> {
    loop {
        match timeout(Duration::from_secs(4), ws.next())
            .await
            .expect("no answer")
        {
            Some(Ok(Packet::Text(s))) => return serde_json::from_str(&s).ok(),
            Some(Ok(Packet::Ping(_) | Packet::Pong(_))) => {}
            _ => return None,
        }
    }
}
async fn ask(at: std::net::SocketAddr, cookie: &str, v: V) -> V {
    let mut ws = open(at, ORIGIN, cookie, "page-0001").await.unwrap();
    ws.send(Packet::text(v.to_string())).await.unwrap();
    next(&mut ws).await.unwrap_or(V::Null)
}

#[tokio::test]
async fn an_unpaired_visitor_sees_only_the_lock() {
    let (a, at) = host().await;
    let page = http(at, "GET / HTTP/1.1", "").await;
    assert!(page.starts_with("HTTP/1.1 401") && page.contains("frame-ancestors 'none'"));
    assert!(page.contains("/pair") && !page.contains("windowWriter"));
    let forged = format!("{COOKIE}={}", "a".repeat(64));
    for cookie in ["", "x=1", &forged] {
        assert_eq!(open(at, ORIGIN, cookie, "page-0001").await.err(), Some(401));
    }
    // The computer's own address opens nothing here, whatever a visitor claims.
    let good = paired(&a, at).await;
    for origin in ["http://127.0.0.1:18795", "https://evil.example", "null"] {
        assert_eq!(open(at, origin, &good, "page-0001").await.err(), Some(403));
    }
    for page in ["", "short", "bad/../page", &"x".repeat(65)] {
        assert_eq!(open(at, ORIGIN, &good, page).await.err(), Some(400));
    }
    assert!(open(at, ORIGIN, &good, "page-0001").await.is_ok());
}

#[tokio::test]
async fn a_code_works_once_from_the_right_page_and_expires() {
    let (a, at) = host().await;
    let first = code(&a);
    assert!(
        try_pair(at, "https://evil.example", &first, "")
            .await
            .starts_with("HTTP/1.1 403")
    );
    assert!(
        try_pair(at, ORIGIN, "", "")
            .await
            .starts_with("HTTP/1.1 410")
    );
    let answer = try_pair(at, ORIGIN, &first, "").await;
    assert!(answer.starts_with("HTTP/1.1 204"));
    assert!(
        try_pair(at, ORIGIN, &first, "")
            .await
            .starts_with("HTTP/1.1 410")
    );
    assert_eq!(a.gate.status()["devices"].as_array().unwrap().len(), 1);
    assert_eq!(a.gate.status()["devices"][0]["name"], "Android · Chrome");
    // A newer code replaces the previous one.
    let (old, new) = (code(&a), code(&a));
    assert!(!a.gate.redeem(&old) && a.gate.redeem(&new));
    // Guessing ends the code, and so does time.
    let guessed = code(&a);
    for _ in 0..5 {
        assert!(!a.gate.redeem("wrong"));
    }
    assert!(!a.gate.redeem(&guessed));
    let late = code(&a);
    a.gate.0.code.lock().unwrap().as_mut().unwrap().until = Instant::now();
    assert!(!a.gate.redeem(&late));
    // Access that is off hands out nothing.
    a.gate.close();
    assert!(a.gate.invite().is_err());
}

#[tokio::test]
async fn scanning_again_replaces_the_same_phone_and_its_page_is_served() {
    let (a, at) = host().await;
    let cookie = paired(&a, at).await;
    let page = http(
        at,
        &format!("GET / HTTP/1.1\r\ncookie: other=1; {cookie}"),
        "",
    )
    .await;
    assert!(page.starts_with("HTTP/1.1 200") && page.contains("manifest.webmanifest"));
    assert!(page.contains(&cookie), "the visit renews the cookie");
    let again = try_pair(at, ORIGIN, &code(&a), &cookie).await;
    assert!(again.starts_with("HTTP/1.1 204"));
    assert_eq!(a.gate.status()["devices"].as_array().unwrap().len(), 1);
    assert_eq!(
        open(at, ORIGIN, &cookie, "page-0001").await.err(),
        Some(401)
    );
}

#[tokio::test]
async fn a_phone_uses_the_meetings_but_never_widens_what_it_may_touch() {
    let (a, at) = host().await;
    let cookie = paired(&a, at).await;
    let room =
        |project: V| json!([{"id":"a","name":"اجتماع","members":[1],"log":[],"project":project}]);
    let edit = json!({"path":"C:\\Work\\Game","edit":true});
    let read = json!({"path":"C:\\Work\\Other","edit":false});
    let both = json!([{"id":"a","name":"a","members":[1],"project":edit},{"id":"b","name":"b","members":[1],"project":read}]);
    stored(&a, &json!({"op":"save","rev":0,"rooms":both})).unwrap();
    let loaded = ask(at, &cookie, json!({"op":"load"})).await;
    assert_eq!(loaded["rooms"], both);
    assert_eq!(loaded["phone"]["home"], "http://127.0.0.1:18795");
    assert!(
        handle(a.clone(), json!({"op":"load"})).await.unwrap()["phone"].is_null(),
        "the computer's own page is not a phone"
    );
    let mut rev = 1;
    for (project, fine) in [
        (V::Null, true),
        (edit.clone(), false), // unlinked just now, and a phone cannot link it back
    ] {
        let v = ask(
            at,
            &cookie,
            json!({"op":"save","rev":rev,"rooms":room(project)}),
        )
        .await;
        assert_eq!(v["rev"].is_i64(), fine, "{v}");
        rev += i64::from(fine);
    }
    stored(&a, &json!({"op":"save","rev":rev,"rooms":both})).unwrap();
    rev += 1;
    for project in [
        json!({"path":"C:\\Work\\Other","edit":true}),
        json!({"path":"C:\\Users","edit":false}),
        json!({"path":["C:\\Work\\Game"],"edit":false}),
        json!("C:\\Work\\Game"),
        json!({}),
        json!({"path":"C:\\Work\\Game"}),
        json!({"path":"C:\\Work\\Game","edit":1}),
        json!({"path":"C:\\Work\\Game","edit":"true"}),
    ] {
        let v = ask(
            at,
            &cookie,
            json!({"op":"save","rev":rev,"rooms":room(project.clone())}),
        )
        .await;
        assert_eq!(v["code"], "computer", "{project}");
        let live = json!({"op":"live","i":1,"body":"x","mode":"direct","project":project});
        assert_eq!(ask(at, &cookie, live).await["code"], "computer");
    }
    for v in [
        json!({"op":"pick"}),
        json!({"op":"project","path":"C:\\Users"}),
        json!({"op":"voiceKey","action":"save","provider":"openai","key":"abcdefghijklmnop"}),
        json!({"op":"voiceKey","action":"delete","provider":"openai"}),
        json!({"op":"browserVisit"}),
        json!({"op":"update","action":"status"}),
        json!({"op":"update","action":"install"}),
        json!({"op":"load","visit":"0".repeat(32)}),
        json!({"op":"remote","action":"status"}),
        json!({"op":"remote","action":"pair"}),
        json!({"op":"remote","action":"on"}),
        json!({"op":["load"]}),
        json!({}),
    ] {
        assert_eq!(ask(at, &cookie, v.clone()).await["code"], "computer", "{v}");
    }
    // Permission belongs to one meeting. Another meeting's folder cannot be borrowed.
    for id in ["b", "new"] {
        let v = json!([{"id":id,"name":"x","members":[1],"project":edit}]);
        let v = ask(at, &cookie, json!({"op":"save","rev":rev,"rooms":v})).await;
        assert_eq!(v["code"], "computer");
    }
    // A check made once is not enough. Unlinking on the computer applies to the next step.
    let live = json!({"op":"live","project":edit});
    let mut phone = a.clone();
    phone.phone = Some(Phone {
        gate: a.gate.clone(),
        device: "d".into(),
        page: "page-0001".into(),
    });
    assert!(allow(&phone, &live).is_ok());
    let plain = json!([{"id":"a","name":"a","members":[1]}]);
    stored(&a, &json!({"op":"save","rev":rev,"rooms":plain})).unwrap();
    assert!(allow(&phone, &live).is_err() && allow(&a, &live).is_ok());
    stored(&a, &json!({"op":"save","rev":rev+1,"rooms":both})).unwrap();
    rev += 2;
    // The same rules let a phone narrow editing to reading.
    let narrow = room(json!({"path":"C:\\Work\\Game","edit":false}));
    let v = ask(at, &cookie, json!({"op":"save","rev":rev,"rooms":narrow})).await;
    assert_eq!(v["rev"], rev + 1);
}

#[tokio::test]
async fn both_devices_hear_about_saves_and_rounds() {
    let (a, at) = host().await;
    let cookie = paired(&a, at).await;
    let mut feed = open(at, ORIGIN, &cookie, "page-0001").await.unwrap();
    feed.send(Packet::text(r#"{"op":"watch","writer":"phone"}"#))
        .await
        .unwrap();
    assert_eq!(next(&mut feed).await, Some(json!({"rev":0,"busy":false})));
    let rooms = json!([{"name":"A","members":[1]}]);
    stored(&a, &json!({"op":"save","rev":0,"rooms":rooms})).unwrap();
    assert_eq!(next(&mut feed).await, Some(json!({"rev":1,"busy":false})));
    // A round on the phone is not news to the phone itself. Someone else's round is.
    for (writer, page, seen) in [
        ("computer", "page-0002", true),
        ("phone", "page-0001", false),
    ] {
        let mut round = open(at, ORIGIN, &cookie, page).await.unwrap();
        round
            .send(Packet::text(
                json!({"op":"round","writer":writer,"rev":1}).to_string(),
            ))
            .await
            .unwrap();
        assert_eq!(next(&mut round).await, Some(json!({"granted":true})));
        if seen {
            assert_eq!(next(&mut feed).await, Some(json!({"rev":1,"busy":true})));
        }
        drop(round);
        if seen {
            assert_eq!(next(&mut feed).await, Some(json!({"rev":1,"busy":false})));
        }
    }
}

#[tokio::test]
async fn a_silent_or_removed_phone_lets_go_of_everything() {
    let (a, at) = host().await;
    let free = |a: &App| a.round.lock().unwrap().is_none();
    for remove in [false, true] {
        let cookie = paired(&a, at).await;
        let mut round = open(at, ORIGIN, &cookie, "page-0001").await.unwrap();
        round
            .send(Packet::text(r#"{"op":"round","writer":"phone","rev":0}"#))
            .await
            .unwrap();
        assert_eq!(next(&mut round).await, Some(json!({"granted":true})));
        a.gate.sweep();
        assert!(!free(&a), "a fresh page is kept");
        if remove {
            let id = a.gate.status()["devices"][0]["id"].clone();
            control(&a, &json!({"action":"remove","id":id})).unwrap();
        } else {
            let long_ago = Instant::now().checked_sub(QUIET).unwrap();
            for page in a.gate.0.pages.lock().unwrap().values_mut() {
                page.seen = long_ago;
            }
            a.gate.sweep();
        }
        assert_eq!(next(&mut round).await, None, "the socket is closed");
        for _ in 0..50 {
            if free(&a) {
                break;
            }
            sleep(Duration::from_millis(10)).await;
        }
        assert!(free(&a), "the computer can start a round again");
        let after = open(at, ORIGIN, &cookie, "page-0001").await;
        assert_eq!(after.err(), remove.then_some(401));
        control(&a, &json!({"action":"off"})).unwrap();
        a.gate.set(Link {
            state: "on",
            origin: ORIGIN.into(),
            ..Default::default()
        });
        for d in a.gate.status()["devices"].as_array().unwrap() {
            a.gate.remove(d["id"].as_str().unwrap()).unwrap();
        }
    }
}

#[tokio::test]
async fn a_phone_can_leave_and_nothing_secret_is_written_down() {
    let root = std::env::temp_dir().join(format!("meeting-remote-{}", std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(
        root.join("preferences.json"),
        r#"{"ui":{"name":"سعد","lang":0},"rails":{}}"#,
    )
    .unwrap();
    let (mut a, _) = host().await;
    a.gate = Gate::open(&root);
    a.gate.set(Link {
        state: "on",
        origin: ORIGIN.into(),
        ..Default::default()
    });
    let l = bind_local(0, false).await.unwrap();
    let at = l.local_addr().unwrap();
    let served = a.clone();
    tokio::spawn(async move { axum::serve(l, routes_for_phones(served)).await.unwrap() });
    let cookie = paired(&a, at).await;
    let file = root.join("remote.json");
    let saved = std::fs::read_to_string(&file).unwrap();
    assert!(!saved.contains(cookie.split_once('=').unwrap().1));
    assert_eq!(a.gate.welcome("home")["preferences"]["name"], "سعد");
    // Still paired after a restart.
    let reopened = Gate::open(&root);
    let mut headers = HeaderMap::new();
    headers.insert(header::COOKIE, cookie.parse().unwrap());
    assert!(reopened.device(&headers).is_some());
    ask(at, &cookie, json!({"op":"remote","action":"leave"})).await;
    assert!(a.gate.device(&headers).is_none());
    assert!(Gate::open(&root).device(&headers).is_none());
    std::fs::remove_dir_all(root).unwrap();
}
