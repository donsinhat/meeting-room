use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use futures_util::{SinkExt, StreamExt};
use tokio_tungstenite::{
    connect_async,
    tungstenite::{Message as Remote, client::IntoClientRequest},
};

const LOST: &str = "انقطع الاتصال بمزوّد الإملاء.";
const INVALID: &str = "تحقق من مفتاح المزوّد وصلاحياته في إعدادات الصوت.";
const STORE: &str = "تعذّر الوصول إلى مدير بيانات اعتماد ويندوز.";
type Result<T> = std::result::Result<T, &'static str>;

fn provider(v: &V) -> Result<&str> {
    match v["provider"].as_str() {
        Some(p @ ("openai" | "grok" | "openrouter" | "elevenlabs")) => Ok(p),
        _ => Err("مزوّد إملاء غير معروف."),
    }
}

// Only the local Rust process reads credentials. Never return their values over /ws.
#[cfg(windows)]
fn vault(p: &str, change: Option<&str>) -> Result<Option<String>> {
    let name = format!("MeetingRoom/Voice/{p}");
    // Keys saved before 0.7.0 keep working and move to the new name when they change.
    let old = format!("MeetingRoomQA/Voice/{p}");
    match change {
        None => match credential(&name, None)? {
            None => credential(&old, None),
            key => Ok(key),
        },
        Some(_) => {
            let saved = credential(&name, change)?;
            credential(&old, Some(""))?;
            Ok(saved)
        }
    }
}
#[cfg(windows)]
fn credential(target: &str, change: Option<&str>) -> Result<Option<String>> {
    use windows_sys::Win32::Security::Credentials::*;
    let mut name: Vec<u16> = format!("{target}\0").encode_utf16().collect();
    // All buffers live through the synchronous call. CredRead owns its result until CredFree.
    unsafe {
        if let Some(key) = change {
            if key.is_empty() {
                if CredDeleteW(name.as_ptr(), CRED_TYPE_GENERIC, 0) == 0
                    && std::io::Error::last_os_error().raw_os_error() != Some(1168)
                {
                    return Err(STORE);
                }
                return Ok(None);
            }
            let item = CREDENTIALW {
                Type: CRED_TYPE_GENERIC,
                TargetName: name.as_mut_ptr(),
                CredentialBlob: key.as_ptr().cast_mut(),
                CredentialBlobSize: key.len() as u32,
                Persist: CRED_PERSIST_LOCAL_MACHINE,
                ..Default::default()
            };
            if CredWriteW(&item, 0) == 0 {
                return Err(STORE);
            }
        }
        let mut ptr = std::ptr::null_mut();
        if CredReadW(name.as_ptr(), CRED_TYPE_GENERIC, 0, &mut ptr) == 0 {
            return if std::io::Error::last_os_error().raw_os_error() == Some(1168) {
                Ok(None)
            } else {
                Err(STORE)
            };
        }
        let c = &*ptr;
        let key = if c.CredentialBlob.is_null() || c.CredentialBlobSize == 0 {
            None
        } else {
            std::str::from_utf8(std::slice::from_raw_parts(
                c.CredentialBlob,
                c.CredentialBlobSize as usize,
            ))
            .ok()
            .map(str::to_owned)
        };
        CredFree(ptr.cast());
        Ok(key)
    }
}
#[cfg(not(windows))]
fn vault(_: &str, _: Option<&str>) -> Result<Option<String>> {
    Err("حفظ مفاتيح الإملاء متاح حاليًا على ويندوز.")
}

pub fn settings(v: &V) -> ResultV {
    let p = provider(v)?;
    let change = match v["action"].as_str() {
        Some("save") => {
            let k = v["key"].as_str().unwrap_or("").trim();
            if !(12..=2048).contains(&k.len()) || !k.bytes().all(|b| b.is_ascii_graphic()) {
                return Err(INVALID.into());
            }
            Some(k)
        }
        Some("delete") => Some(""),
        Some("status") => None,
        _ => return Err(INVALID.into()),
    };
    Ok(json!({"configured":vault(p,change)?.is_some()}))
}

async fn emit(ws: &mut WebSocket, v: V) -> Result<()> {
    ws.send(Message::Text(v.to_string().into()))
        .await
        .map_err(|_| LOST)
}

pub async fn serve(mut ws: WebSocket, v: V) {
    static SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);
    let task = async {
        let _slot = SLOTS.try_acquire().map_err(|_| "الإملاء مشغول.")?;
        let p = provider(&v)?;
        let key = vault(p, None)?.ok_or(INVALID)?;
        if p == "openai" {
            live(&mut ws, &key).await
        } else {
            batch(&mut ws, p.to_owned(), key).await
        }
    };
    if let Err(e) = timeout(Duration::from_secs(760), task)
        .await
        .unwrap_or(Err("انتهت مهلة الإملاء."))
    {
        let _ = emit(&mut ws, json!({"error":e})).await;
    }
}

fn status(code: u16) -> &'static str {
    match code {
        401 | 403 => INVALID,
        402 | 429 => "راجع الرصيد وحدود الاستخدام لدى مزوّد الإملاء.",
        _ => "تعذّر تحويل الصوت. تحقق من توفّر النموذج لدى المزوّد.",
    }
}
async fn live(ws: &mut WebSocket, key: &str) -> Result<()> {
    let mut req = "wss://api.openai.com/v1/realtime?intent=transcription"
        .into_client_request()
        .map_err(|_| LOST)?;
    req.headers_mut().insert(
        "Authorization",
        format!("Bearer {key}").parse().map_err(|_| INVALID)?,
    );
    let (mut upstream, _) = timeout(Duration::from_secs(12), connect_async(req))
        .await
        .map_err(|_| LOST)?
        .map_err(|e| match e {
            tokio_tungstenite::tungstenite::Error::Http(r) => status(r.status().as_u16()),
            _ => LOST,
        })?;
    let setup = json!({"type":"session.update","session":{"type":"transcription","audio":{"input":{
        "format":{"type":"audio/pcm","rate":24000},"transcription":{"model":"gpt-live-transcribe"},"turn_detection":null
    }}}});
    upstream
        .send(Remote::text(setup.to_string()))
        .await
        .map_err(|_| LOST)?;
    let mut ready = false;
    let mut stopped = false;
    let mut size = 0;
    loop {
        tokio::select! {
            msg=ws.recv()=> {
                let packet=match msg{
                    Some(Ok(Message::Binary(b))) if ready && !stopped && b.len()<=48000 && b.len()%2==0=>{
                        size+=b.len();
                        if size>48000*600{return Err("تجاوزت مدة التسجيل عشر دقائق.")}
                        json!({"type":"input_audio_buffer.append","audio":STANDARD.encode(b)})
                    }
                    Some(Ok(Message::Text(t))) if ready && !stopped && t=="stop"=>{
                        if size<4800{return Err("التسجيل قصير جدًا.")}
                        stopped=true;
                        json!({"type":"input_audio_buffer.commit"})
                    }
                    Some(Ok(Message::Ping(_)|Message::Pong(_)))=>continue,
                    _=>return Ok(())
                };
                upstream.send(Remote::text(packet.to_string())).await.map_err(|_|LOST)?;
            }
            msg=upstream.next()=>{
                let raw=match msg{
                    Some(Ok(Remote::Text(t)))=>t,
                    Some(Ok(Remote::Ping(_)))=>{upstream.flush().await.map_err(|_|LOST)?;continue},
                    Some(Ok(Remote::Pong(_)))=>continue,
                    _=>return Err(LOST)
                };
                let e:V=serde_json::from_str(&raw).map_err(|_|LOST)?;
                match e["type"].as_str(){
                    Some("session.updated") if !ready=>{ready=true;emit(ws,json!({"ready":true})).await?}
                    Some("conversation.item.input_audio_transcription.delta")=>emit(ws,json!({"delta":e["delta"]})).await?,
                    Some("conversation.item.input_audio_transcription.completed") if stopped=>return emit(ws,json!({"final":e["transcript"].as_str().ok_or(LOST)?})).await,
                    Some("error"|"conversation.item.input_audio_transcription.failed")=>return Err(match e["error"]["code"].as_str(){
                        Some("invalid_api_key")=>INVALID,
                        Some("insufficient_quota"|"rate_limit_exceeded")=>status(429),
                        _=>status(400)
                    }),
                    _=>{}
                }
            }
        }
    }
}

async fn batch(ws: &mut WebSocket, p: String, key: String) -> Result<()> {
    emit(ws, json!({"ready":true})).await?;
    let mut audio = Vec::new();
    loop {
        match ws.recv().await {
            Some(Ok(Message::Binary(b)))
                if audio.len() + b.len() <= 32000 * 600 && b.len() % 2 == 0 =>
            {
                audio.extend_from_slice(&b)
            }
            Some(Ok(Message::Text(t))) if t == "stop" => break,
            Some(Ok(Message::Ping(_) | Message::Pong(_))) => continue,
            _ => return Ok(()),
        }
    }
    if audio.len() < 3200 {
        return Err("التسجيل قصير جدًا.");
    }
    let text = tokio::task::spawn_blocking(move || upload(&p, &key, &audio))
        .await
        .map_err(|_| LOST)??;
    emit(ws, json!({"final":text})).await
}

fn multipart(p: &str, audio: &[u8], boundary: &str) -> Result<(&'static str, Vec<u8>)> {
    let (url, fields): (&str, &[(&str, &str)]) = match p {
        "grok" => (
            "https://api.grok.com/v1/stt",
            &[("model", "grok-voice-transcribe-2.0")],
        ),
        "elevenlabs" => (
            "https://api.elevenlabs.io/v1/speech-to-text",
            &[("model_id", "scribe_v2")],
        ),
        "openrouter" => (
            "https://openrouter.ai/api/v1/audio/transcriptions",
            &[("model", "openai/whisper-large-v3")],
        ),
        _ => return Err(INVALID),
    };
    let mut body = Vec::with_capacity(audio.len() + 640);
    for (name, val) in fields {
        body.extend_from_slice(
            format!(
                "--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{val}\r\n"
            )
            .as_bytes(),
        );
    }
    body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"speech.wav\"\r\nContent-Type: audio/wav\r\n\r\n").as_bytes());
    // Wrap captured mono PCM16 in a WAV container without writing a temporary file.
    let n = audio.len() as u32;
    body.extend_from_slice(b"RIFF");
    body.extend_from_slice(&(36 + n).to_le_bytes());
    body.extend_from_slice(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
    body.extend_from_slice(&16000u32.to_le_bytes());
    body.extend_from_slice(&32000u32.to_le_bytes());
    body.extend_from_slice(b"\x02\0\x10\0data");
    body.extend_from_slice(&n.to_le_bytes());
    body.extend_from_slice(audio);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    Ok((url, body))
}

fn upload(p: &str, key: &str, audio: &[u8]) -> Result<String> {
    let boundary = format!("mr{:016x}", getrandom::u64().map_err(|_| LOST)?);
    let (url, body) = multipart(p, audio, &boundary)?;
    let req = ureq::AgentBuilder::new()
        .redirects(0)
        .timeout(Duration::from_secs(120))
        .build()
        .post(url)
        .set(
            "Content-Type",
            &format!("multipart/form-data; boundary={boundary}"),
        );
    let req = if p == "elevenlabs" {
        req.set("xi-api-key", key)
    } else {
        req.set("Authorization", &format!("Bearer {key}"))
    };
    let response = req.send_bytes(&body).map_err(|e| match e {
        ureq::Error::Status(code, _) => status(code),
        _ => LOST,
    })?;
    let data: V =
        serde_json::from_str(&response.into_string().map_err(|_| LOST)?).map_err(|_| LOST)?;
    data["text"].as_str().map(str::to_owned).ok_or(LOST)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(windows)]
    #[test]
    fn a_key_is_kept_read_and_forgotten_under_its_own_name() {
        let name = format!("MeetingRoom/Test/{}", std::process::id());
        assert_eq!(credential(&name, None), Ok(None));
        let saved = credential(&name, Some("synthetic-key-0001"));
        let forgotten = credential(&name, Some(""));
        assert_eq!(saved, Ok(Some("synthetic-key-0001".into())));
        assert_eq!((forgotten, credential(&name, None)), (Ok(None), Ok(None)));
        assert_eq!(
            credential(&name, Some("")),
            Ok(None),
            "forgetting twice is fine"
        );
    }
    #[test]
    fn reject_unknown_providers_and_invalid_keys() {
        for id in [
            "local",
            "browser",
            "off",
            "https://example.org",
            "../openai",
        ] {
            assert!(settings(&json!({"action":"status","provider":id})).is_err());
        }
        for value in ["", "short", "invalid\r\nheader"] {
            assert!(settings(&json!({"action":"save","provider":"openai","key":value})).is_err());
        }
    }
    #[test]
    fn batch_uploads_use_expected_host_and_wav_format() {
        for (name, host, model) in [
            ("grok", "api.grok.com", "grok-voice-transcribe-2.0"),
            ("openrouter", "openrouter.ai", "openai/whisper-large-v3"),
            ("elevenlabs", "api.elevenlabs.io", "scribe_v2"),
        ] {
            let (url, body) = multipart(name, &[], "boundary").unwrap();
            assert!(url.starts_with(&format!("https://{host}/")));
            let pos = body.windows(4).position(|s| s == b"RIFF").unwrap();
            let form = std::str::from_utf8(&body[..pos]).unwrap();
            assert!(form.find(model).unwrap() < form.find("filename=").unwrap());
            assert_eq!(&body[pos + 24..pos + 28], &16000u32.to_le_bytes());
            assert_eq!(&body[pos + 44..], b"\r\n--boundary--\r\n");
        }
        assert!(multipart("openai", &[], "boundary").is_err());
    }
}
