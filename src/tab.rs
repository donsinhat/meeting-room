use super::*;
use tokio::io::{AsyncBufReadExt, BufReader, Lines};
use tokio::process::{Child, ChildStdout};

const FAILED: &str = "تعذّر فتح رابط التطبيق في المتصفح المحلي.";
pub struct Tab {
    child: Option<Child>,
    seq: u64,
    lines: Lines<BufReader<ChildStdout>>,
    pub tools: V,
    pub observation: String,
}

impl Tab {
    pub(super) async fn call(&mut self, method: &str, params: V) -> ResultV {
        self.seq += 1;
        let msg = json!({"jsonrpc":"2.0","id":self.seq,"method":method,"params":params});
        self.child
            .as_mut()
            .ok_or(FAILED)?
            .stdin
            .as_mut()
            .ok_or(FAILED)?
            .write_all((msg.to_string() + "\n").as_bytes())
            .await
            .map_err(|_| FAILED)?;
        timeout(
            Duration::from_secs(if method == "prepare" { 48 } else { 30 }),
            async {
                loop {
                    let line = self
                        .lines
                        .next_line()
                        .await
                        .map_err(|_| FAILED)?
                        .ok_or(FAILED)?;
                    let Ok(mut response) = serde_json::from_str::<V>(&line) else {
                        continue;
                    };
                    if response["id"] != self.seq || response.get("method").is_some() {
                        continue;
                    }
                    if response["result"].is_null() {
                        let reason = match response["error"]["code"].as_i64() {
                            Some(-32002) => "لا يوجد Chrome أو Edge متاح لتشغيل المتصفح المحلي.",
                            Some(-32003) => "انتهت مهلة تحميل صفحة الاجتماع في المتصفح.",
                            Some(-32004) => "تعذّر تحميل بيانات جلسة المتصفح.",
                            _ => FAILED,
                        };
                        return Err(reason.to_owned());
                    }
                    return Ok(response["result"].take());
                }
            },
        )
        .await
        .map_err(|_| "انتهت مهلة أداة المتصفح المحلي.")?
    }
    pub async fn open(a: &App, args: &V, relay: bool) -> Result<Self, String> {
        let mut c = cmd("node", a);
        for arg in args.as_array().ok_or(FAILED)? {
            c.arg(arg.as_str().ok_or(FAILED)?);
        }
        if relay {
            c.arg("--serve");
        }
        let mut child = c.stderr(Stdio::null()).spawn().map_err(|_| FAILED)?;
        let lines = BufReader::new(child.stdout.take().ok_or(FAILED)?).lines();
        let mut tab = Self {
            child: Some(child),
            seq: 0,
            lines,
            observation: String::new(),
            tools: V::Null,
        };
        let mut response = tab.call("prepare", json!({})).await?;
        tab.observation = json!({"browser_tab":response["tab"]}).to_string();
        tab.tools = response["tools"].take();
        for spec in tab.tools.as_array_mut().ok_or(FAILED)? {
            spec["type"] = json!("function");
            spec["deferLoading"] = json!(false);
        }
        Ok(tab)
    }
    pub async fn dynamic(&mut self, p: &V) -> ResultV {
        let result = self
            .call(
                "tools/call",
                json!({"name":p["tool"],"arguments":p["arguments"]}),
            )
            .await?;
        let mut items = vec![];
        for c in result["content"].as_array().ok_or(FAILED)? {
            match c["type"].as_str(){
                Some("text")=>items.push(json!({"type":"inputText","text":c["text"]})),
                Some("image")=>items.push(json!({"type":"inputImage","imageUrl":format!("data:image/jpeg;base64,{}",c["data"].as_str().ok_or(FAILED)?)})),
                _=>return Err(FAILED.into()),
            }
        }
        Ok(json!({"success":result["isError"]!=true,"contentItems":items}))
    }
}

impl Drop for Tab {
    fn drop(&mut self) {
        let Some(mut child) = self.child.take() else {
            return;
        };
        // Closing stdin lets the adapter close its Chromium first, including on Windows.
        drop(child.stdin.take());
        if let Ok(runtime) = tokio::runtime::Handle::try_current() {
            runtime.spawn(async move {
                if timeout(Duration::from_secs(5), child.wait()).await.is_err() {
                    let _ = child.kill().await;
                }
            });
        }
    }
}
