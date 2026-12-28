use super::*;
use std::collections::HashSet;

// Participant numbers are also stored in messages, quotes and effort preferences.
// These original slots are reserved. Never sort, compact or reuse persisted slots.
pub fn load(db: &Connection) -> V {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS model_inventory(id INTEGER PRIMARY KEY,data TEXT NOT NULL)",
    )
    .unwrap();
    if let Ok(data) = db.query_row("SELECT data FROM model_inventory WHERE id=1", [], |row| {
        row.get::<_, String>(0)
    }) {
        if let Ok(V::Array(mut list)) = serde_json::from_str::<V>(&data) {
            for m in &mut list {
                if m["provider"] == "Codex"
                    && m["reservedFor"] == "Muse"
                    && m["active"] == false
                    && let Some(id) = m["id"]
                        .as_str()
                        .and_then(|s| s.strip_prefix("meeting-room:reserved:"))
                {
                    m["id"] = json!(id);
                    m["provider"] = json!("Muse");
                    m.as_object_mut().unwrap().remove("reservedFor");
                }
                if m["provider"] == "Muse" {
                    m["active"] = json!(false);
                }
            }
            if valid_inventory(&list) {
                return V::Array(list);
            }
        }
        // Keep the database untouched until an explicit refresh. Don't assign historical IDs to a different model.
        return V::Null;
    }
    json!([
        {"provider":"Claude","id":"fable","name":"Fable","levels":[]},
        {"provider":"Claude","id":"opus","name":"Opus","levels":[]},
        {"provider":"Codex","id":"gpt-6.3-astra","name":"GPT-6.3-Astra","levels":[]},
        {"provider":"Claude","id":"sonnet","name":"Sonnet","levels":[]},
        {"provider":"Gemini","id":"gemini-4-neon","name":"Gemini Neon","levels":[]}
    ])
}

// 1.0 rejects a catalog containing ANY unfamiliar provider, even when unused.
// Keep an inactive, namespaced slot in the legacy format so a rollback still
// opens every meeting. No old CLI can be started for an inactive slot.
fn for_storage(next: &V) -> String {
    let mut stored = next.clone();
    for m in stored
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .filter(|m| m["provider"] == "Muse")
    {
        m["provider"] = json!("Codex");
        m["reservedFor"] = json!("Muse");
        m["id"] = json!(format!(
            "meeting-room:reserved:{}",
            m["id"].as_str().unwrap()
        ));
        m["active"] = json!(false);
    }
    stored.to_string()
}

fn valid_inventory(list: &[V]) -> bool {
    let slots = [
        ("Claude", "fable"),
        ("Claude", "opus"),
        ("Codex", "gpt-6.3-astra"),
        ("Claude", "sonnet"),
        ("Gemini", "gemini-4-neon"),
    ];
    let mut keys = HashSet::new();
    if list.len() < slots.len() {
        return false;
    }
    for (n, m) in list.iter().enumerate() {
        let (Some(provider), Some(id), Some(levels)) = (
            m["provider"].as_str(),
            m["id"].as_str(),
            m["levels"].as_array(),
        ) else {
            return false;
        };
        if !matches!(provider, "Claude" | "Codex" | "Gemini" | "Muse")
            || !valid(id)
            || !keys.insert((provider, id))
            || !m["name"].is_string()
            || !levels.iter().all(|level| level.as_str().is_some_and(valid))
            || slots
                .get(n)
                .is_some_and(|expected| *expected != (provider, id))
        {
            return false;
        }
    }
    true
}
fn valid(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 180
        && !s.starts_with('-')
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._:/+-[]".contains(&b))
}
pub(crate) fn model(provider: &str, id: &str, name: &str, levels: Vec<&str>) -> Option<V> {
    if !valid(id) {
        return None;
    }
    let name = if name.trim().is_empty() {
        id
    } else {
        name.trim()
    };
    let mut efforts = Vec::new();
    for level in levels {
        if valid(level) && !efforts.contains(&level) {
            efforts.push(level)
        }
    }
    Some(json!({"provider":provider,"id":id,"name":name,"levels":efforts}))
}
fn claude(text: &str) -> Vec<V> {
    for line in text.lines() {
        let Ok(v) = serde_json::from_str::<V>(line) else {
            continue;
        };
        if let Some(items) = v.pointer("/response/response/models").and_then(V::as_array) {
            return items
                .iter()
                .filter_map(|m| {
                    let levels = m["supportedEffortLevels"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(V::as_str)
                        .collect();
                    model(
                        "Claude",
                        m["value"].as_str()?,
                        m["displayName"].as_str().unwrap_or(""),
                        levels,
                    )
                })
                .collect();
        }
    }
    vec![]
}
fn codex(items: &[V]) -> Vec<V> {
    items
        .iter()
        .filter(|m| m["hidden"] != true)
        .filter_map(|m| {
            let levels = m["supportedReasoningEfforts"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|e| e["reasoningEffort"].as_str())
                .collect();
            model(
                "Codex",
                m["model"].as_str().or_else(|| m["id"].as_str())?,
                m["displayName"].as_str().unwrap_or(""),
                levels,
            )
        })
        .collect()
}
// Antigravity writes "Gemini Neon" for the model it calls gemini-4-neon. The number is its own.
fn numbered(id: &str, label: &str) -> String {
    let version = id
        .strip_prefix("gemini-")
        .and_then(|rest| rest.split('-').next())
        .filter(|v| v.starts_with(|c: char| c.is_ascii_digit()));
    match (version, label.strip_prefix("Gemini ")) {
        (Some(v), Some(name)) if !label.contains(|c: char| c.is_ascii_digit()) => {
            format!("Gemini {v} {name}")
        }
        _ => label.to_owned(),
    }
}
fn agy(text: &str) -> Vec<V> {
    let mut out: Vec<V> = vec![];
    for line in text.lines() {
        let Some((id, label)) = line.trim().split_once(char::is_whitespace) else {
            continue;
        };
        let label = &numbered(id, label.trim());
        // Group effort variants only if both their CLI suffix and label identify the level.
        if let Some((base, level)) = id.rsplit_once('-')
            && let Some((name, tag)) = label.rsplit_once(" (")
            && tag
                .strip_suffix(')')
                .is_some_and(|s| s.eq_ignore_ascii_case(level))
            && [
                "none",
                "minimal",
                "low",
                "medium",
                "high",
                "xhigh",
                "max",
                "ultra",
                "persistent",
            ]
            .contains(&level)
            && valid(base)
        {
            if let Some(m) = out
                .iter_mut()
                .find(|m| m["id"] == base && m["name"] == name)
            {
                let levels = m["levels"].as_array_mut().unwrap();
                if !levels.contains(&json!(level)) {
                    levels.push(json!(level))
                }
            } else if let Some(m) = model("Gemini", base, name, vec![level]) {
                out.push(m)
            }
        } else if line.contains('\t')
            && let Some(m) = model("Gemini", id, label, vec![])
        {
            out.push(m)
        }
    }
    let order = [
        "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra",
    ];
    for m in &mut out {
        m["levels"]
            .as_array_mut()
            .unwrap()
            .sort_by_key(|l| order.iter().position(|key| l == key).unwrap_or(order.len()));
    }
    out
}
fn merge(list: &mut Vec<V>, provider: &str, items: Vec<V>) -> bool {
    if items.is_empty() {
        return false;
    }
    for m in list.iter_mut().filter(|m| m["provider"] == provider) {
        m["active"] = json!(false)
    }
    let mut seen = HashSet::new();
    for mut m in items {
        if !seen.insert(m["id"].clone()) {
            continue;
        }
        m["active"] = json!(true);
        if let Some(old) = list
            .iter_mut()
            .find(|old| old["provider"] == provider && old["id"] == m["id"])
        {
            *old = m;
        } else {
            list.push(m)
        }
    }
    true
}
pub async fn refresh(a: &App) -> ResultV {
    // Concurrent tabs receive the same diagnostics as the first refresh, including partial failures.
    let mut guard = match a.scanning.try_lock() {
        Ok(g) => g,
        Err(_) => {
            let guard = a.scanning.lock().await;
            if let Some(result) = &*guard {
                return result.clone();
            }
            guard
        }
    };
    *guard = None;
    let result = scan(a).await;
    *guard = Some(result.clone());
    result
}

async fn scan(a: &App) -> ResultV {
    let mut c = cmd("claude", a);
    c.args([
        "-p",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        "--no-session-persistence",
        "--strict-mcp-config",
        "--tools",
        "",
    ]);
    live::quiet_claude(&mut c);
    let mut g = cmd("agy", a);
    g.arg("models");
    let wait = Duration::from_secs(30);
    let (cr, gr, or, mr) = tokio::join!(
        timeout(
            wait,
            run(
                c,
                "{\"type\":\"control_request\",\"request_id\":\"inventory\",\"request\":{\"subtype\":\"initialize\"}}\n"
            )
        ),
        timeout(wait, run(g, "")),
        timeout(wait, live::codex_models(a)),
        timeout(wait, live::muse::models(a))
    );
    let mut next = a.catalog.lock().unwrap().clone();
    let list = next
        .as_array_mut()
        .ok_or("تعذّر قراءة فهرس النماذج. لم يُعدّل السجل.")?;
    let mut confirmed = json!({});
    let mut errors = json!({});
    fn diagnostic<T>(v: &Result<Result<T, String>, tokio::time::error::Elapsed>) -> V {
        match v {
            Err(_) => failure::report(failure::TIME.into()),
            Ok(Err(e)) => failure::report(e.clone()),
            Ok(Ok(_)) => failure::report("لم تعلن الأداة عن نماذج صالحة.".into()),
        }
    }
    for (provider, error) in [
        ("Claude", diagnostic(&cr)),
        ("Codex", diagnostic(&or)),
        ("Gemini", diagnostic(&gr)),
        ("Muse", diagnostic(&mr)),
    ] {
        errors[provider] = error;
    }
    // Never enable a previous account's list after sign-out. Keep authors' slots.
    for m in list.iter_mut().filter(|m| m["provider"] == "Muse") {
        m["active"] = json!(false);
    }
    for (p, items) in [
        ("Muse", mr.ok().and_then(Result::ok).unwrap_or_default()),
        (
            "Claude",
            claude(&cr.ok().and_then(Result::ok).unwrap_or_default()),
        ),
        (
            "Codex",
            codex(&or.ok().and_then(Result::ok).unwrap_or_default()),
        ),
        (
            "Gemini",
            agy(&gr.ok().and_then(Result::ok).unwrap_or_default()),
        ),
    ] {
        confirmed[p] = json!(merge(list, p, items));
        if confirmed[p] == true {
            errors.as_object_mut().unwrap().remove(p);
        }
    }
    let db = a.db.lock().unwrap();
    db.execute(
        "INSERT OR REPLACE INTO model_inventory(id,data) VALUES(1,?1)",
        [for_storage(&next)],
    )
    .map_err(|_| "تعذّر حفظ قائمة النماذج")?;
    *a.catalog.lock().unwrap() = next.clone();
    Ok(json!({"models":next,"confirmed":confirmed,"errors":errors}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stable_slots() {
        let db = Connection::open_in_memory().unwrap();
        let mut table = load(&db);
        let list = table.as_array_mut().unwrap();
        let opus = model("Claude", "opus", "Opus new", vec!["high"]).unwrap();
        let other = model("Claude", "new-id", "New", vec![]).unwrap();
        merge(
            list,
            "Claude",
            vec![other.clone(), opus.clone(), other.clone()],
        );
        assert_eq!(list.len(), 6);
        assert_eq!(list[1]["name"], "Opus new");
        assert_eq!(list[5]["id"], "new-id");
        merge(list, "Claude", vec![opus]);
        assert_eq!(list[5]["active"], false);
        assert!(!merge(list, "Claude", vec![]));
        assert_eq!(list[1]["active"], true);
        merge(list, "Claude", vec![other]);
        assert_eq!(list[5]["active"], true);
        assert_eq!(list.len(), 6);
    }
    #[test]
    fn refresh_across_restarts_retains_discovered_model_ids() {
        let db = Connection::open_in_memory().unwrap();
        let x = model("Codex", "model-x", "X", vec![]).unwrap();
        let y = model("Codex", "model-y", "Y", vec![]).unwrap();
        let z = model("Codex", "model-z", "Z", vec![]).unwrap();
        for (items, x_active) in [
            (vec![x.clone(), y.clone()], true),
            (vec![y.clone(), x.clone()], true),
            (vec![z.clone(), y.clone()], false),
            (vec![z, y, x], true),
        ] {
            let mut models = load(&db);
            assert!(merge(models.as_array_mut().unwrap(), "Codex", items));
            db.execute(
                "INSERT OR REPLACE INTO model_inventory(id,data) VALUES(1,?1)",
                [models.to_string()],
            )
            .unwrap();
            let restored = load(&db);
            assert_eq!(restored[5]["id"], "model-x");
            assert_eq!(restored[5]["active"], x_active);
            assert_eq!(restored[6]["id"], "model-y");
            assert_eq!(restored[6]["active"], true);
        }
        assert_eq!(load(&db)[7]["id"], "model-z");
    }
    #[test]
    fn muse_slots_survive_refresh_signout_and_legacy_readers() {
        let db = Connection::open_in_memory().unwrap();
        let mut current = load(&db);
        let muse = model("Muse", "muse-spark-1.3", "Muse Spark 1.3", vec![]).unwrap();
        merge(current.as_array_mut().unwrap(), "Muse", vec![muse.clone()]);
        let raw = for_storage(&current);
        let legacy: V = serde_json::from_str(&raw).unwrap();
        assert!(valid_inventory(legacy.as_array().unwrap()));
        assert_eq!(legacy[5]["active"], false);
        assert_eq!(current[5]["active"], true);
        db.execute("INSERT INTO model_inventory VALUES (1, ?1)", [raw])
            .unwrap();
        let mut reopened = load(&db);
        assert_eq!(reopened[5]["provider"], "Muse");
        assert_eq!(reopened[5]["active"], false);
        merge(reopened.as_array_mut().unwrap(), "Muse", vec![muse]);
        assert_eq!(reopened, current);
    }
    #[test]
    fn corrupted_inventory_cannot_reassign_old_slots() {
        let db = Connection::open_in_memory().unwrap();
        let models = load(&db);
        let mut list = models.as_array().unwrap().clone();
        assert!(valid_inventory(&list));
        list.swap(1, 2);
        assert!(!valid_inventory(&list));
        let value = V::Array(list).to_string();
        db.execute("INSERT INTO model_inventory VALUES(1,?1)", [&value])
            .unwrap();
        assert!(load(&db).is_null());
        assert_eq!(
            db.query_row("SELECT data FROM model_inventory WHERE id=1", [], |r| {
                r.get::<_, String>(0)
            })
            .unwrap(),
            value
        );
    }
    #[test]
    fn discovery() {
        let g = agy(
            "gemini-4.5-neon-low\tGemini Neon (Low)\ngemini-3-pro\tGemini 3 Pro\ngemini-new-high\tGemini New (High)\ngemini-new-low\tGemini New (Low)\ngemini-pro-orchestrator-neon\tOrchestrator (Neon)\ngemini-pro-orchestrator\tOrchestrator (Carbon)",
        );
        assert_eq!(g.len(), 5);
        assert_eq!(g[0]["name"], "Gemini 4.5 Neon");
        assert_eq!(g[1]["name"], "Gemini 3 Pro");
        assert_eq!(g[2]["name"], "Gemini New");
        assert_eq!(g[2]["levels"], json!(["low", "high"]));
        assert_eq!(g[3]["id"], "gemini-pro-orchestrator-neon");
        let c = claude(
            r#"{"response":{"response":{"models":[{"value":"haiku","displayName":"Haiku"},{"value":"sonnet","displayName":"Sonnet new","supportedEffortLevels":["ultra"]}]}}}"#,
        );
        assert_eq!(c[0]["levels"], json!([]));
        assert_eq!(c[1]["levels"], json!(["ultra"]));
        assert_eq!(
            codex(&[json!({"model":"x","hidden":true}), json!({"id":"future"})]).len(),
            1
        );
    }
}
