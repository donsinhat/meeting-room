//! Muse Code's stdio protocol. Only the CLI handles login. A standalone model
//! completion has no agent session, workspace tools, hooks or file mentions.
use super::*;

pub(crate) const SUBSCRIPTION: &str = "تعذّر تأكيد اشتراك Muse Code. سجّل الدخول بأمر muse login وتحقق من الاشتراك بأمر muse usage ثم حدّث النماذج.";
pub(crate) const UPDATE: &str = "حدّث أداة Muse Code ثم أعد تحديث قائمة النماذج.";
pub(crate) const NO_BROWSER: &str = "مشاركة Muse نصية. اختر مشاركًا آخر لفتح الرابط في المتصفح.";

fn command(a: &App) -> R<Command> {
    // Never resolve an unqualified executable relative to the session folder.
    if tools::find("muse").is_none() {
        return Err(failure::INSTALL.into());
    }
    let mut c = cmd("muse", a);
    c.env_remove("META_API_KEY")
        .env_remove("META_BASE_URL")
        .env_remove("MUSE_BASE_URL")
        .env("MUSE_LOGIN", "0")
        .env("MUSE_NO_AUTO_UPDATE", "1");
    Ok(c)
}

fn subscription(data: &str) -> R<()> {
    // 'usage --json' also succeeds for a developer key, with allowance:null.
    // Never send a prompt on an unknown result or expose the usage details to clients.
    let value: V = serde_json::from_str(data).map_err(|_| UPDATE)?;
    if value["schemaVersion"] != 1 {
        return Err(UPDATE.into());
    }
    if !value["reason"].is_null()
        || !value["allowance"]
            .as_object()
            .is_some_and(|a| !a.is_empty())
    {
        return Err(SUBSCRIPTION.into());
    }
    Ok(())
}

async fn host(a: &App, model_id: Option<&str>) -> R<Session> {
    let mut check = command(a)?;
    check.args(["usage", "--json"]);
    let result = run(check, "").await.map_err(|e| match failure::code(&e) {
        "auth" => SUBSCRIPTION.into(),
        "unknown" => UPDATE.into(),
        _ => e,
    })?;
    subscription(&result)?;

    let mut c = command(a)?;
    c.args([
        "serve",
        "--provider",
        "meta",
        "--no-session-log",
        "--disable-write",
        "--disable-shell",
        "--disable-request-user-input",
        "--contributor-mode",
        "off",
    ]);
    if let Some(id) = model_id {
        if !chat_id(id) {
            return Err(UPDATE.into());
        }
        c.args(["--model", id]);
    }
    let mut s = Session::spawn(c, "Muse", String::new()).await?;
    let init = s
        .rpc(
            "initialize",
            json!({"clientInfo":{
                "name":"meeting_room","title":"Meeting Room","version":env!("CARGO_PKG_VERSION")
            }}),
        )
        .await?;
    if init["schema"]["version"] != 1 || init["sessionDurability"] != "ephemeral" {
        return Err(UPDATE.into());
    }
    s.write(json!({"method":"initialized"})).await?;
    Ok(s)
}

fn chat_id(id: &str) -> bool {
    ["muse-spark-", "muse-wonder-", "muse-ember-"]
        .iter()
        .any(|family| id.starts_with(family))
        && !id.contains("contributor")
        && id.len() <= 100
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".-".contains(&b))
}

fn catalog_rows(v: &V) -> Vec<V> {
    if v["providerId"] != "meta" || v["source"] == "fakeCatalog" {
        return Vec::new();
    }
    v["models"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|m| {
            let id = m["modelId"].as_str()?;
            if m["providerId"] != "meta" || !chat_id(id) {
                return None;
            }
            // model/complete uses the host's reasoning defaults. Never offer
            // session/setReasoningEffort choices we can't apply to a completion.
            catalog::model("Muse", id, m["displayLabel"].as_str().unwrap_or(id), vec![])
        })
        .collect()
}

pub(crate) async fn models(a: &App) -> R<Vec<V>> {
    let mut s = host(a, None).await?;
    Ok(catalog_rows(&s.rpc("model/list", json!({})).await?))
}

pub(super) async fn start(a: &App, id: &str) -> R<Session> {
    let mut s = host(a, Some(id)).await?;
    s.thread = id.to_owned();
    Ok(s)
}

// MSP requires an RFC 9562 UUIDv7 for each unique command.
fn command_id() -> R<String> {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).map_err(|_| failure::START)?;
    let ms = std::time::UNIX_EPOCH
        .elapsed()
        .map_err(|_| failure::START)?
        .as_millis() as u64;
    b[..6].copy_from_slice(&ms.to_be_bytes()[2..]);
    b[6] = (b[6] & 0x0f) | 0x70;
    b[8] = (b[8] & 0x3f) | 0x80;
    let hex = format!("{:032x}", u128::from_be_bytes(b));
    Ok(format!(
        "{}-{}-{}-{}-{}",
        &hex[..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..]
    ))
}

fn answer(p: &V, id: &str) -> R<String> {
    match p["outcome"].as_str() {
        Some("timedOut") => Err(failure::TIME.into()),
        Some("completed") if p["modelId"] != id => {
            Err(failure::event(&json!("model not available")))
        }
        Some("completed") if p["stopReason"] == "maxTokens" => {
            Err(failure::event(&json!("max_tokens")))
        }
        Some("completed") if p["stopReason"] == "end" => p["text"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .ok_or_else(|| failure::EMPTY.into()),
        Some("cancelled") => Err(failure::event(&json!("cancelled"))),
        _ => Err(failure::event(p)),
    }
}

pub(super) async fn complete(s: &mut Session, prompt: &str) -> R<String> {
    let command = command_id()?;
    s.seq += 1;
    s.muse_messages.push(json!({"role":"user","text":prompt}));
    s.write(json!({"id":s.seq,"method":"model/complete","params":{
        "commandId":command,"maxTokens":1024,"messages":s.muse_messages,
        "system":"You are a text participant in Meeting Room. Keep your answer within 1024 tokens. You have no browser, shell or native tools. Never claim to have used them. Only use host project JSON if explicitly enabled by Meeting Room."
    }})).await?;
    // Acceptance and completion are separate frames. Never match another call.
    let mut accepted = false;
    let mut done = None;
    loop {
        let mut v = s.read().await?;
        if v["id"] == s.seq && v["method"].is_null() {
            if !v["error"].is_null() {
                return Err(if v["error"]["code"] == -32601 {
                    UPDATE.into()
                } else {
                    failure::event(&v["error"])
                });
            }
            if v["result"]["status"] != "accepted" || v["result"]["commandId"] != command {
                return Err(UPDATE.into());
            }
            accepted = true;
        } else if v["method"] == "model/completed" && v["params"]["commandId"] == command {
            done = Some(v["params"].take());
        } else {
            s.deny(&v).await?;
        }
        if accepted && let Some(p) = &done {
            let text = answer(p, &s.thread)?;
            s.muse_messages
                .push(json!({"role":"assistant","text":text}));
            return Ok(text);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_subscription_usage_unlocks_catalog() {
        for value in [
            json!(null),
            json!({}),
            json!({"schemaVersion":1,"allowance":null,"reason":"api_key","hint":null}),
            json!({"schemaVersion":1,"allowance":{} }),
            json!({"schemaVersion":2,"allowance":{"tier":"pro"}}),
            json!({"schemaVersion":1,"allowance":{"tier":"pro"},"reason":"api_key"}),
        ] {
            assert!(subscription(&value.to_string()).is_err());
        }
        assert!(
            subscription(r#"{"schemaVersion":1,"allowance":{"tier":"pro"},"reason":null}"#).is_ok()
        );
    }

    #[test]
    fn only_muse_chat_models_are_selectable() {
        let items = catalog_rows(
            &json!({"providerId":"meta","source":"providerCatalog","models":[
                {"modelId":"muse-spark-1.3","providerId":"meta","displayLabel":"Muse Spark 1.3","variants":["high"]},
                {"modelId":"muse-spark-1.3-contributor","providerId":"meta"},
                {"modelId":"muse-wonder-full-1.0","providerId":"meta"},
                {"modelId":"muse-ember-1.1","providerId":"other"},
                {"modelId":"muse-voice-1.0","providerId":"meta"},
                {"modelId":"muse-ember-1.1&echo","providerId":"meta"}
            ]}),
        );
        assert_eq!(items.len(), 2);
        assert_eq!(
            items[0],
            json!({"provider":"Muse","id":"muse-spark-1.3","name":"Muse Spark 1.3","levels":[]})
        );
    }

    #[test]
    fn completion_is_bound_to_requested_model_and_diagnostics_are_private() {
        let request_id = command_id().unwrap();
        assert_eq!(request_id.len(), 36);
        assert_eq!(&request_id[14..15], "7");
        assert_ne!(request_id, command_id().unwrap());
        let id = "muse-spark-1.3";
        let good = json!({"outcome":"completed","modelId":id,"stopReason":"end","text":" QA "});
        assert_eq!(answer(&good, id).unwrap(), "QA");
        assert!(answer(&good, "muse-ember-1.1").is_err());
        for (event, code) in [
            (
                json!({"outcome":"failed","message":"quota exceeded private"}),
                "quota",
            ),
            (json!({"outcome":"timedOut"}), "timeout"),
            (
                json!({"outcome":"completed","modelId":id,"stopReason":"maxTokens","text":"private"}),
                "truncated",
            ),
            (
                json!({"outcome":"completed","modelId":id,"stopReason":"end","text":" "}),
                "empty",
            ),
        ] {
            let err = answer(&event, id).unwrap_err();
            assert_eq!(failure::code(&err), code);
            assert!(!err.contains("private"));
        }
    }
}
