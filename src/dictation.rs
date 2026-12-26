use super::*;
const ERROR: &str = "تعذّر تشغيل Whisper المحلي. تحقق من النموذج ومكتبات الصوت.";
const LOST: &str = "انقطع اتصال الإملاء المحلي.";
async fn tell(ws: &mut WebSocket, v: V) -> Result<(), &'static str> {
    ws.send(Message::Text(v.to_string().into()))
        .await
        .map_err(|_| LOST)
}
pub async fn serve(mut ws: WebSocket) {
    let result = timeout(Duration::from_secs(780), dictate(&mut ws))
        .await
        .unwrap_or(Err("انتهت مهلة الإملاء."));
    if let Err(e) = result {
        let _ = tell(&mut ws, json!({"error":e})).await;
    }
}
// Whisper is optional. It needs a Python 3.12, its libraries beside the program and the model.
fn runtime() -> Option<(PathBuf, PathBuf)> {
    let from = |name: &str, rest: &str| Some(PathBuf::from(std::env::var_os(name)?).join(rest));
    let python = match std::env::var_os("MEETING_PYTHON") {
        Some(chosen) => Some(PathBuf::from(chosen)),
        None => [
            from(
                "USERPROFILE",
                ".cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe",
            ),
            from("LOCALAPPDATA", "Programs/Python/Python312/python.exe"),
            from("ProgramFiles", "Python312/python.exe"),
        ]
        .into_iter()
        .flatten()
        // The libraries are built for exactly this version.
        .find(|p| p.is_file() && p.with_file_name("python312.dll").is_file()),
    }?;
    let deps = match std::env::var_os("MEETING_VOICE_RUNTIME") {
        Some(chosen) => PathBuf::from(chosen),
        None => std::env::current_exe()
            .ok()?
            .with_file_name("voice-runtime"),
    };
    deps.join("faster_whisper")
        .is_dir()
        .then_some((python, deps))
}
pub fn ready() -> bool {
    let model = std::env::var_os("MEETING_WHISPER_MODEL").is_some()
        || std::env::var_os("USERPROFILE").is_some_and(|home| {
            let hub = PathBuf::from(home)
                .join(".cache/huggingface/hub/models--Systran--faster-whisper-small");
            std::fs::read_to_string(hub.join("refs/main")).is_ok_and(|id| {
                hub.join("snapshots")
                    .join(id.trim())
                    .join("model.bin")
                    .is_file()
            })
        });
    model && runtime().is_some()
}
async fn dictate(ws: &mut WebSocket) -> Result<(), &'static str> {
    static SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);
    let _slot = SLOTS.try_acquire().map_err(|_| "الإملاء المحلي مشغول.")?;
    let (python, deps) = runtime().ok_or(ERROR)?;
    let mut cmd = Command::new(python);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    let mut proc = cmd
        .args(["-I", "-S", "-c", include_str!("whisper.py")])
        .arg(deps)
        .env_remove("OPENAI_API_KEY")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| ERROR)?;
    tell(ws, json!({"ready":true})).await?;
    let mut audio = Vec::new();
    loop {
        match ws.recv().await {
            Some(Ok(Message::Binary(buf))) if buf.len() <= 32000 && buf.len() % 2 == 0 => {
                if audio.len() + buf.len() > 32000 * 601 {
                    return Err("انتهت مدة الإملاء.");
                }
                audio.extend_from_slice(&buf);
            }
            Some(Ok(Message::Text(t))) if t == "stop" => break,
            _ => return Ok(()),
        }
    }
    if audio.len() < 4800 {
        return Err("التسجيل قصير جدًا.");
    }
    let mut stdin = proc.stdin.take().ok_or(ERROR)?;
    let output = tokio::select! {
    _=ws.recv()=>return Ok(()),
    out=async move{
    stdin.write_all(&audio).await.map_err(|_|ERROR)?;drop(stdin);
    proc.wait_with_output().await.map_err(|_|ERROR)
    }=>out?
    };
    if !output.status.success() {
        return Err(ERROR);
    }
    let result: V = serde_json::from_slice(&output.stdout).map_err(|_| ERROR)?;
    tell(ws, result).await
}
