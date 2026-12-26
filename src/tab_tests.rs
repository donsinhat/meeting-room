use super::*;

// Only initialize provider transports. No inference request or chat message.
async fn check(index: usize) {
    // Keep test slots in sync with the server. Never require a user's exported model inventory.
    let db = Connection::open_in_memory().unwrap();
    let mut catalog = catalog::load(&db);
    catalog[index]["active"] = json!(true);
    catalog[index]["levels"] = json!(["medium"]);
    let model = catalog[index].clone();
    let mut app = App {
        base: std::env::temp_dir(),
        catalog: Arc::new(Mutex::new(catalog)),
        origin: String::new(),
        db: Arc::new(Mutex::new(db)),
        visits: Default::default(),
        round: Default::default(),
        feed: Default::default(),
        reads: Default::default(),
        gate: remote::Gate::offline(),
        phone: None,
        scanning: Default::default(),
    };
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    app.origin = format!("http://{}", listener.local_addr().unwrap());
    app.base = std::env::current_dir()
        .unwrap()
        .join("target")
        .join(format!("session-{}-{index}", std::process::id()));
    std::fs::create_dir_all(&app.base).unwrap();
    let router = routes(app.clone());
    let server = tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });
    let target = app.origin.clone();
    let request = json!({"i":index,"modelId":model["id"],"provider":model["provider"],"effort":"medium","browser":{"target":target,"members":[index]}});
    let mut session = timeout(Duration::from_secs(55), Session::start(&app, &request))
        .await
        .unwrap()
        .unwrap();
    let tab = session.tab.as_mut().unwrap();
    let observation: V = serde_json::from_str(&tab.observation).unwrap();
    let view = &observation["browser_tab"];
    assert_eq!(view["url"], format!("{target}/"));
    let settings = view["controls"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["label"] == "الإعدادات")
        .unwrap()["ref"]
        .clone();
    let args = json!({"ref":settings});
    if index == 2 {
        assert_eq!(session.provider, "Codex");
        let r = tab
            .dynamic(&json!({"tool":"browser_click","arguments":args}))
            .await
            .unwrap();
        assert_eq!(r["success"], true);
    } else {
        assert_eq!(session.provider, "GeminiACP");
        let mut c = cmd("node", &app);
        for arg in session.browser.as_ref().unwrap().args().as_array().unwrap() {
            c.arg(arg.as_str().unwrap());
        }
        let mut relay = c.arg("--relay").spawn().unwrap();
        let mut lines = BufReader::new(relay.stdout.take().unwrap()).lines();
        let msg = json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"browser_click","arguments":args}});
        relay
            .stdin
            .as_mut()
            .unwrap()
            .write_all((msg.to_string() + "\n").as_bytes())
            .await
            .unwrap();
        let response = timeout(Duration::from_secs(12), lines.next_line())
            .await
            .unwrap()
            .unwrap()
            .unwrap();
        assert!(response.contains("المظهر"));
    }
    let r = tab
        .dynamic(&json!({"tool":"browser_inspect","arguments":{}}))
        .await
        .unwrap();
    assert!(r.to_string().contains("المظهر"));
    assert_eq!(
        session.browser.as_mut().unwrap().actions().await.unwrap(),
        json!(["click", "inspect"])
    );
    drop(session);
    server.abort();
}

#[tokio::test]
#[ignore = "uses Codex CLI, local loopback, and headless Chromium without inference"]
async fn temporary_astra_transport() {
    check(2).await;
}
#[tokio::test]
#[ignore = "uses Antigravity CLI, local loopback, and headless Chromium without inference"]
async fn temporary_neon_transport() {
    check(4).await;
}

#[test]
fn structured_acp_permission_is_bound_to_the_meeting_browser() {
    let args =
        json!({"ServerName":"meeting_browser","ToolName":"browser_click","Arguments":{"ref":3}});
    let call = json!({"name":"call_mcp_tool","title":"MCP Tool browser_click","args":args,"rawInput":args});
    assert!(browser_permission(&call));
    assert!(!browser_permission(
        &json!({"title":"meeting_browser.browser_click"})
    ));
    for (field, bad) in [("ServerName", "other"), ("ToolName", "browser_shell")] {
        let mut changed = call.clone();
        changed["rawInput"][field] = json!(bad);
        assert!(!browser_permission(&changed));
        changed["args"][field] = json!(bad);
        assert!(!browser_permission(&changed));
    }
}
#[test]
fn project_requests_are_explicit_and_unambiguous() {
    let req = r#"{"mr":"read","path":"notes.md"}"#;
    for text in [
        req.to_string(),
        format!("\u{60}\u{60}\u{60} JSON\r\n{req}\r\n\u{60}\u{60}\u{60}"),
        format!("\u{60}\u{60}\u{60}json\n{req}\n\u{60}\u{60}\u{60}"),
    ] {
        assert_eq!(project_request(&text).unwrap().unwrap()["path"], "notes.md");
    }
    for text in [
        format!("example: {req}"),
        format!("{req}\n{req}"),
        r#"{"mr":"unknown"}"#.into(),
    ] {
        assert!(project_request(&text).is_err());
    }
    assert!(
        project_request("a normal answer with {curly brackets}")
            .unwrap()
            .is_none()
    );
}

// Tools that Codex would offer the model from MCP servers in the user's own settings.
async fn addon_tools(session: &mut Session) -> usize {
    let query = json!({"threadId":session.thread,"detail":"toolsAndAuthOnly"});
    let r = session.rpc("mcpServerStatus/list", query).await.unwrap();
    let servers = r["data"].as_array().unwrap();
    servers
        .iter()
        .filter_map(|server| server["tools"].as_object())
        .map(|tools| tools.len())
        .sum()
}
#[test]
fn every_addon_from_the_users_settings_is_switched_off() {
    let own = json!({"model":"x","mcp_servers":{"files":{"command":"a","enabled":true},"with.dot":{"url":"b"}}});
    assert_eq!(
        without_addons(&own),
        json!({"mcp_servers":{"files":{"enabled":false},"with.dot":{"enabled":false}}})
    );
    for none in [json!({}), V::Null, json!({"mcp_servers":null})] {
        assert_eq!(without_addons(&none), json!({"mcp_servers":{}}));
    }
}

// Start the provider transports, without sending a user prompt or spending model quota.
#[tokio::test]
#[ignore = "requires installed provider tools, Node and web access"]
async fn temporary_web_transports() {
    for index in [1, 2, 4] {
        let db = Connection::open_in_memory().unwrap();
        let mut catalog = catalog::load(&db);
        catalog[index]["active"] = json!(true);
        catalog[index]["levels"] = json!(["medium"]);
        let model = catalog[index].clone();
        let app = App {
            base: std::env::current_dir().unwrap().join("target"),
            catalog: Arc::new(Mutex::new(catalog)),
            origin: "http://127.0.0.1:18795".into(),
            db: Arc::new(Mutex::new(db)),
            visits: Default::default(),
            round: Default::default(),
            feed: Default::default(),
            reads: Default::default(),
            gate: remote::Gate::offline(),
            phone: None,
            scanning: Default::default(),
        };
        let req = json!({"i":index,"provider":model["provider"],"modelId":model["id"],"mode":"direct","web":true,"effort":"medium"});
        let mut session = timeout(Duration::from_secs(60), Session::start(&app, &req))
            .await
            .unwrap()
            .unwrap();
        assert!(session.web());
        let tab = session.tab.as_mut().unwrap();
        assert!(
            tab.tools
                .as_array()
                .unwrap()
                .iter()
                .any(|t| t["name"] == "browser_search")
        );
        assert_eq!(tab.call("preview", V::Null).await.unwrap()["state"], "idle");
        if index == 2 {
            assert_eq!(addon_tools(&mut session).await, 0);
            // Read by another participant, then quoted in the discussion.
            let quote = "the lantern keeper hides the brass key under the third step of the tower";
            app.reads.add("notes.md", &json!({"text":quote}));
            session.learn(&app).await.unwrap();
            let search = json!({"tool":"browser_search","arguments":{"query":quote}});
            let refused = session
                .tab
                .as_mut()
                .unwrap()
                .dynamic(&search)
                .await
                .unwrap();
            assert_eq!(refused["success"], false, "{refused}");
            assert!(refused.to_string().contains("project material"));
            let tab = session.tab.as_mut().unwrap();
            let result = tab
                .dynamic(&json!({"tool":"browser_open","arguments":{"url":"https://example.com/"}}))
                .await
                .unwrap();
            assert_eq!(result["success"], true, "{result}");
            let frame = tab.call("preview", V::Null).await.unwrap();
            assert_eq!(frame["url"], "https://example.com/");
            assert!(frame["jpeg"].as_str().unwrap().starts_with("/9j/"));
            assert_eq!(
                tab.call("actions", V::Null).await.unwrap(),
                json!(["web", "open"])
            );
        }
        assert!(session.child.try_wait().unwrap().is_none());
        println!("{} ready", session.provider);
    }
}
