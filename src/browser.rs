use super::*;
use std::collections::HashMap;

pub enum Access {
    Web(V),
    Local(Visit),
}
impl Access {
    pub fn web() -> Option<Self> {
        let script = script_path().ok()?.with_file_name("web.cjs");
        if !script.is_file() || !script.with_file_name("public.cjs").is_file() {
            return None;
        }
        let mut key = [0u8; 16];
        getrandom::fill(&mut key).ok()?;
        Some(Self::Web(json!([
            script,
            "web",
            format!("{:032x}", u128::from_le_bytes(key))
        ])))
    }
    pub fn open(a: &App, req: &V) -> Result<Self, String> {
        if req["target"].as_str().is_some_and(|t| t != a.origin) {
            return Err("الرابط خارج التطبيق المحلي".into());
        }
        Visit::new(a, req).map(Self::Local)
    }
    pub fn args(&self) -> &V {
        match self {
            Self::Web(args) => args,
            Self::Local(v) => &v.args,
        }
    }
    pub async fn actions(&mut self) -> ResultV {
        match self {
            Self::Web(_) => Err("Web actions require the host tab".into()),
            Self::Local(v) => Ok(json!(v.actions())),
        }
    }
}

// A browser gets its own real backend session on the same HTTP origin.
// No room history, project grant, drafts, or credentials are copied into it.
#[derive(Clone)]
pub struct Space {
    round: round::Active,
    db: Arc<Mutex<Connection>>,
    actions: Arc<Mutex<Vec<String>>>,
}
pub type Registry = Arc<Mutex<HashMap<String, Space>>>;

pub struct Visit {
    spaces: Registry,
    token: String,
    state: Space,
    pub args: V,
}

fn script_path() -> Result<PathBuf, String> {
    #[cfg(test)]
    let script = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("browser/server.cjs");
    #[cfg(not(test))]
    let script = std::env::current_exe()
        .map_err(|_| "تعذّر تحديد مجلد البرنامج")?
        .with_file_name("browser")
        .join("server.cjs");
    if !cfg!(test)
        && (!script.is_file()
            || !script
                .with_file_name("node_modules")
                .join("playwright-core")
                .is_dir())
    {
        return Err("أداة المتصفح غير مثبتة بجوار ملف التشغيل.".into());
    }
    Ok(script)
}
impl Visit {
    pub fn new(a: &App, req: &V) -> Result<Self, String> {
        let script = script_path()?;
        let cat = a.catalog.lock().unwrap();
        let members = req["members"]
            .as_array()
            .filter(|m| {
                !m.is_empty()
                    && m.iter()
                        .all(|i| i.as_u64().is_some_and(|n| cat.get(n as usize).is_some()))
            })
            .ok_or("تعذّر تحديد المشاركين")?;
        let db = Connection::open_in_memory().map_err(|_| "تعذّر إنشاء جلسة المتصفح")?;
        db.execute(
            "CREATE TABLE state(id INTEGER PRIMARY KEY,rev INTEGER,data TEXT)",
            [],
        )
        .map_err(|_| "تعذّر تهيئة الجلسة")?;
        let name = req["name"].as_str().unwrap_or("اجتماع جديد");
        let efforts = req["efforts"].as_object().cloned().unwrap_or_default();
        let data = json!([{"name":name,"members":members,"efforts":efforts,"msgs":[]}]);
        db.execute("INSERT INTO state VALUES(1,0,?1)", [data.to_string()])
            .map_err(|_| "تعذّر إنشاء الاجتماع")?;
        let state = Space {
            db: Arc::new(Mutex::new(db)),
            actions: Default::default(),
            round: Default::default(),
        };
        let mut key = [0u8; 16];
        getrandom::fill(&mut key).map_err(|_| "تعذّر بدء جلسة خاصة")?;
        let token = format!("{:032x}", u128::from_le_bytes(key));
        let args = json!([script, a.origin, token]);
        let spaces = a.visits.clone();
        spaces.lock().unwrap().insert(token.clone(), state.clone());
        Ok(Self {
            spaces,
            token,
            state,
            args,
        })
    }
    pub fn actions(&self) -> Vec<String> {
        std::mem::take(&mut *self.state.actions.lock().unwrap())
    }
}
impl Drop for Visit {
    fn drop(&mut self) {
        self.spaces.lock().unwrap().remove(&self.token);
    }
}

#[cfg(test)]
#[path = "browser_tests.rs"]
mod tests;

// Only the browser adapter sees the session handle, never the model or page.
pub fn route(a: &mut App, v: &V) -> Option<ResultV> {
    let token = v.get("visit")?;
    let Some(space) = token
        .as_str()
        .and_then(|s| a.visits.lock().unwrap().get(s).cloned())
    else {
        return Some(Err("انتهت جلسة المتصفح".into()));
    };
    a.db = space.db;
    a.round = space.round;
    a.feed = Default::default();
    match v["op"].as_str() {
        Some("load" | "save" | "round") => None,
        Some("live") if v.get("project").is_none() && v.get("browser").is_none() => None,
        Some("record") => {
            if let Some(
                action @ ("open" | "inspect" | "click" | "fill" | "select" | "key" | "resize"
                | "scroll" | "hover" | "drag" | "screenshot"),
            ) = v["action"].as_str()
            {
                space.actions.lock().unwrap().push(action.to_owned());
            }
            Some(Ok(json!({"ok":true})))
        }
        Some("refresh") => {
            let models = a.catalog.lock().unwrap();
            let mut available = json!({});
            for p in ["Claude", "Codex", "Gemini", "Muse"] {
                available[p] = json!(models.as_array().is_some_and(|l| {
                    l.iter().any(|m| m["provider"] == p && m["active"] == true)
                }));
            }
            Some(Ok(json!({"models":*models,"confirmed":available})))
        }
        Some("voiceKey") if v["action"] == "status" => Some(Ok(json!({"configured":false}))),
        _ => Some(Err("هذه العملية غير متاحة في جلسة المتصفح المنفصلة.".into())),
    }
}
