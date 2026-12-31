//! Read only from a file handle the host has checked. Offsets are characters
//! for extracted text and bytes for opaque data. Never execute a selected file.
use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
    process::Command as Process,
};

fn reader(file: File, kind: &str, offset: u64, length: usize) -> Option<V> {
    #[cfg(test)]
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("browser");
    #[cfg(not(test))]
    let dir = std::env::current_exe().ok()?.with_file_name("browser");
    let mut command = Process::new(tools::find("node")?);
    command
        .current_dir(&dir)
        .arg("--max-old-space-size=512")
        .arg(dir.join("documents.cjs"))
        .arg(offset.to_string())
        .arg(length.to_string())
        .arg(kind)
        .env_remove("NODE_OPTIONS")
        .env_remove("NODE_PATH");
    let bytes = run_reader(command, file)?;
    serde_json::from_slice(&bytes).ok()
}

fn run_reader(mut cmd: Process, file: File) -> Option<Vec<u8>> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut child = cmd
        .stdin(Stdio::from(file))
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut output = child.stdout.take()?;
    let thread = std::thread::spawn(move || {
        let mut buf = Vec::new();
        output.by_ref().take(8 << 20).read_to_end(&mut buf).ok()?;
        Some(buf)
    });
    let start = std::time::Instant::now();
    let ok = loop {
        if let Ok(Some(result)) = child.try_wait() {
            break result.success();
        }
        if start.elapsed() > Duration::from_secs(35) {
            let _ = child.kill();
            let _ = child.wait();
            break false;
        }
        std::thread::sleep(Duration::from_millis(15));
    };
    thread.join().ok()?.filter(|_| ok)
}

fn picture(mut file: File, kind: &str, offset: u64) -> Option<V> {
    file.rewind().ok()?;
    let mut command = Process::new(tools::find("ffmpeg")?);
    // No file names, URLs, playlists or external streams are passed to the decoder.
    command.args([
        "-nostdin",
        "-loglevel",
        "error",
        "-protocol_whitelist",
        "pipe",
        "-f",
        kind,
        "-i",
        "pipe:0",
    ]);
    if offset > 0 {
        command.args(["-ss", &offset.to_string()]);
    }
    command.args([
        "-an",
        "-frames:v",
        "1",
        "-vf",
        "scale=w='min(1500,iw)':h='min(1500,ih)':force_original_aspect_ratio=decrease",
        "-c:v",
        "mjpeg",
        "-q:v",
        "3",
        "-f",
        "image2pipe",
        "pipe:1",
    ]);
    let bytes = run_reader(command, file)?;
    if !bytes.starts_with(&[255, 216]) || !bytes.ends_with(&[255, 217]) {
        return None;
    }
    Some(json!({"format":"jpeg","frameSeconds":offset,"image":STANDARD.encode(bytes)}))
}

fn page(mut file: File, offset: u64, length: usize) -> Option<V> {
    file.rewind().ok()?;
    let mut reader = std::io::BufReader::new(file);
    let mut buf = [0u8; 32768];
    let mut count = 0u64;
    let mut carry = 0;
    let mut out = String::new();
    loop {
        let n = reader.read(&mut buf[carry..]).ok()?;
        if n == 0 {
            return (carry == 0).then(|| json!({"text":out,"characters":count,"offset":offset}));
        }
        let bytes = &buf[..carry + n];
        let s = match std::str::from_utf8(bytes) {
            Ok(value) => value,
            Err(e) if e.error_len().is_none() => {
                std::str::from_utf8(&bytes[..e.valid_up_to()]).ok()?
            }
            Err(_) => return None,
        };
        for ch in s.chars() {
            if ch == '\0' {
                return None;
            }
            if count >= offset.saturating_add(length as u64) {
                return Some(json!({"text":out,"offset":offset,"next":count}));
            }
            if count >= offset {
                out.push(ch)
            }
            count += 1;
        }
        let used = s.len();
        carry = bytes.len() - used;
        buf.copy_within(used..used + carry, 0);
    }
}

pub fn read(mut file: File, name: &str, offset: u64, length: usize, raw: bool) -> ResultV {
    let fail = "تعذّرت قراءة الملف.";
    let meta = file.metadata().map_err(|_| fail)?;
    if !meta.is_file() {
        return Err(fail.into());
    }
    let size = meta.len();
    let mut head = [0u8; 32];
    let n = file.read(&mut head).map_err(|_| fail)?;
    let h = &head[..n];
    let ext = Path::new(name)
        .extension()
        .and_then(|x| x.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let mut reason = "Raw bytes only. Do not claim to have decoded the content.";
    if !raw {
        let kind = if h.starts_with(b"%PDF-") {
            Some("pdf")
        } else if h.starts_with(b"PK")
            && matches!(
                ext.as_str(),
                "docx" | "docm" | "pptx" | "xlsx" | "odt" | "ods" | "odp"
            )
        {
            Some(ext.as_str())
        } else {
            None
        };
        if let Some(kind) = kind {
            file.rewind().map_err(|_| fail)?;
            if let Some(result) = reader(file.try_clone().map_err(|_| fail)?, kind, offset, length)
            {
                return Ok(result);
            }
            reason = "No text extracted. The document may be scanned, protected, damaged or the reader unavailable. Do not guess.";
        } else {
            let media = if h.starts_with(b"\x89PNG") {
                Some("png_pipe")
            } else if h.starts_with(b"\xff\xd8") {
                Some("jpeg_pipe")
            } else if h.get(4..8) == Some(b"ftyp") {
                Some("mov")
            } else if h.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) {
                Some("matroska")
            } else if h.starts_with(b"GIF8") {
                Some("gif")
            } else if h.get(8..12) == Some(b"WEBP") {
                Some("webp_pipe")
            } else {
                None
            };
            if let Some(fmt) = media {
                if let Some(v) = picture(file.try_clone().map_err(|_| fail)?, fmt, offset) {
                    return Ok(v);
                }
                if matches!(fmt, "png_pipe" | "jpeg_pipe") && size <= 4_000_000 {
                    file.rewind().map_err(|_| fail)?;
                    let mut bytes = Vec::new();
                    file.by_ref()
                        .take(size)
                        .read_to_end(&mut bytes)
                        .map_err(|_| fail)?;
                    return Ok(
                        json!({"format":if fmt=="png_pipe"{"png"}else{"jpeg"},"image":STANDARD.encode(bytes)}),
                    );
                }
                reason = "No preview available. Do not infer the contents from the file name.";
            } else if let Some(data) = page(file.try_clone().map_err(|_| fail)?, offset, length) {
                return Ok(data);
            }
        }
    }
    file.seek(SeekFrom::Start(offset)).map_err(|_| fail)?;
    let mut bytes = vec![0u8; length.min(if raw { 8192 } else { 192 })];
    let n = file.read(&mut bytes).map_err(|_| fail)?;
    let mut data = json!({"format":"binary","bytes":size,"offset":offset,"base64":STANDARD.encode(&bytes[..n]),"note":reason});
    if offset.saturating_add(n as u64) < size {
        data["nextByte"] = json!(offset + n as u64);
    }
    Ok(data)
}
