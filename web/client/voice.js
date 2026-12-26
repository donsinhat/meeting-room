const providers = {
  off: ["متوقف", "زر الميكروفون مخفي حتى تختار طريقة للإملاء."],
  local: ["Whisper Small", "يحوّل الصوت بالعربية على جهازك بعد الإيقاف. يحتاج تثبيت Whisper محليًا."],
  browser: [
    "إملاء المتصفح",
    "يكتب أثناء الكلام إذا كان المتصفح يدعم الإملاء بالعربية. قد يرسل المتصفح الصوت لخدمته.",
  ],
  openai: ["OpenAI", "يكتب أثناء الكلام ويرسل الصوت مباشرة إلى OpenAI.", "GPT-Live-Transcribe"],
  grok: ["Grok Voice Transcribe", "يرسل المقطع إلى Grok بعد الإيقاف.", "Grok Voice Transcribe 2.0"],
  openrouter: [
    "OpenRouter",
    "يرسل المقطع بعد الإيقاف إلى OpenRouter ومزوّد النموذج.",
    "OpenAI Whisper Large V3",
  ],
  elevenlabs: ["ElevenLabs", "يرسل المقطع إلى ElevenLabs بعد الإيقاف.", "Scribe v2"],
};

const engines = Object.keys(providers),
  engine = () => engines[p.voice] || "off";
const isCloud = (m) => engines.indexOf(m) > 2;
function updateMic() {
  const mic = $("#mic"),
    box = $("#message"),
    panel = $("#dictation");
  if (!box) return;
  const mode = engine();
  mic.hidden = mode === "off" || isolated;
  mic.title = rec
    ? T("إيقاف الإملاء", "Stop dictation")
    : T("إملاء · ", "Dictate · ") + (p.lang && mode === "browser" ? "Browser" : providers[mode][0]);
  mic.ariaLabel = mic.title;
  mic.setAttribute("aria-pressed", String(!!rec));
  mic.classList.toggle("rec", !!rec);
  mic.innerHTML = rec
    ? '<svg viewBox="0 0 20 20"><rect x="4" y="4" width="12" height="12" rx="2" fill="currentColor"/></svg>'
    : ic("mic");
  panel.hidden = !rec;
  box.readOnly = !!rec;
  syncControls();
}
function voicePanel() {
  const mode = engine(),
    hints = [
      "Mic hidden until dictation is enabled.",
      "Transcribes Arabic on this device after stopping. Requires the local Whisper model.",
      "Browser speech recognition can send audio to its own service.",
      "Streams audio to OpenAI during dictation.",
      "Sends the recording to Grok after stopping.",
      "Sends the recording to OpenRouter and its provider after stopping.",
      "Sends the recording to ElevenLabs after stopping.",
    ];
  if (isolated)
    return `<p>${T("الإملاء غير متاح في جلسات الفحص.", "Voice is disabled for isolated visits.")}</p>`;
  const config = !isCloud(mode)
    ? mode === "local" && !host.dictation
      ? `<p class="err">${T("Whisper غير مركّب على هذا الكمبيوتر. اختر طريقة ثانية من القائمة، أو ركّبه من خطوات «الإملاء المحلي» في الدليل.", "Whisper is not installed on this computer. Choose another method, or follow “Local dictation” in the guide.")}</p>`
      : ""
    : phone
      ? `<small>${T("يستخدم المفتاح المحفوظ على الكمبيوتر. لإضافته أو حذفه افتح الإعدادات من الكمبيوتر.", "Uses the key saved on the computer. Add or remove it from Settings there.")}</small>`
      : `<div class="stack"><bdi>${esc(providers[mode][2])}</bdi>
 <small>${T("يُحفظ المفتاح في إدارة بيانات اعتماد Windows لهذه النسخة. مفاتيح الصوت منفصلة عن اشتراكات المحادثة.", "Keys are stored in Windows Credential Manager for this copy. Voice API access is separate from chat subscriptions.")}</small>
 <label>${T("مفتاح الخدمة", "API key")}<input id="voiceKey" type="password" maxlength="2048" dir="ltr" autocomplete="off" spellcheck="false" placeholder="${T("ألصق مفتاح الخدمة", "Paste API key")}"></label>
 <small id="keyStatus" role="status"></small>
 <div class="between"><button id="forgetKey" class="danger" hidden onclick="keyAction('delete')">${T("حذف المفتاح", "Forget key")}</button>
 ${btn(T("حفظ المفتاح", "Save key"), "keyAction('save')", "primary")}</div></div>`;
  const names = engines.map((k) =>
    p.lang && k === "browser" ? "Browser" : p.lang && k === "off" ? "Off" : providers[k][0],
  );
  return (
    choose("voice", T("مزوّد الإملاء", "Dictation provider"), names) +
    `<p>${T(providers[mode][1], hints[p.voice])}</p>` +
    config
  );
}
let keyRequest = 0;
async function keyAction(action) {
  const provider = engine(),
    slot = $("#voiceKey"),
    status = $("#keyStatus"),
    del = $("#forgetKey");
  if (!isCloud(provider) || !slot || isolated || !dlg.open) return;
  if (
    action === "delete" &&
    !(await confirmAction(
      T("حذف مفتاح هذا المزوّد؟", "Remove this provider key?"),
      T("حذف المفتاح", "Forget key"),
    ))
  )
    return;
  if (action === "save" && !slot.value.trim()) {
    slot.focus();
    return;
  }
  const id = ++keyRequest;
  try {
    const data = { op: "voiceKey", action, provider };
    if (action === "save") {
      data.key = slot.value.trim();
      slot.value = "";
    }
    const res = await request(data);
    if (id !== keyRequest || slot !== $("#voiceKey")) return;
    del.hidden = !res.configured;
    status.textContent = res.configured
      ? T("المفتاح محفوظ.", "Key stored.")
      : T("لا يوجد مفتاح محفوظ.", "No key stored.");
  } catch (e) {
    if (id === keyRequest) status.textContent = message(e);
  }
}
const stamp = (s) => String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
function voice() {
  if (rec) {
    rec.stop();
    return;
  }
  if (hold() || isolated || engine() === "off") return;
  // Say what is missing before asking for the microphone.
  if (engine() === "local" && !host.dictation) return settings(5);
  const box = $("#message"),
    mode = engine(),
    owner = r(),
    raw = owner.draft,
    marks = editorState.get(box)?.marks || [],
    pos = plainPosition(marks, box.selectionStart),
    end = plainPosition(marks, box.selectionEnd);
  const part = $("#micState"),
    bars = $("#meter"),
    elapsed = $("#elapsed");
  const original = raw.slice(0, pos),
    tail = raw.slice(end);
  let stream, ctx, worker, socket, speech;
  let buffer = [],
    ready = false,
    ending = false,
    done = false,
    flushed = false,
    sendAfter = false;
  let started = 0,
    partial = "",
    clock,
    deadline,
    last = 0,
    animation = 0;
  function transcript(s) {
    if (done || r() !== owner) return;
    partial = meaningful(s);
    const prefix = original && !/\s$/.test(original) ? original + " " : original;
    const suffix = tail && !/^\s/.test(tail) ? " " + tail : tail;
    box.value = partial ? prefix + partial + suffix : raw;
    box.oninput();
    box.scrollTop = box.scrollHeight;
  }
  function release() {
    stream?.getTracks().forEach((t) => t.stop());
    cancelAnimationFrame(animation);
    clearInterval(clock);
    if (ctx && ctx.state !== "closed") void ctx.close().catch(() => {});
  }
  function finish(error = "", abort = false) {
    if (done) return;
    done = true;
    release();
    clearTimeout(deadline);
    if (speech) {
      speech.onend = speech.onerror = speech.onresult = null;
      try {
        speech.abort();
      } catch {}
    }
    socket?.close();
    buffer = [];
    if (rec !== control) return;
    rec = null;
    updateMic();
    if (owner !== r()) return;
    if (abort) {
      box.value = raw;
      box.oninput();
      box.setSelectionRange(displayPosition(box, pos), displayPosition(box, end));
      return;
    }
    if (!error && !partial)
      error = T("ما التقطت كلامًا واضحًا. جرّب مرة ثانية.", "No clear speech was detected. Try again.");
    if (error) {
      noteError(error);
    }
    box.focus();
    const cursor = displayPosition(box, partial ? owner.draft.length - tail.length : pos);
    box.setSelectionRange(cursor, cursor);
    if (!error && sendAfter) void send();
  }
  function commit() {
    if (ready && flushed && socket.readyState === 1) {
      socket.send("stop");
      part.textContent = T("تحويل الصوت إلى نص…", "Transcribing…");
    }
  }
  function stop(sendNow = false) {
    if (done) return;
    sendAfter = sendAfter || sendNow;
    if (ending) return;
    if (!started) {
      finish("", true);
      return;
    }
    ending = true;
    part.textContent = T("تحويل الصوت إلى نص…", "Transcribing…");
    clearInterval(clock);
    clearTimeout(deadline);
    deadline = window.setTimeout(
      () =>
        finish(
          T("تأخر الرد. راجع النص قبل الإرسال.", "Dictation timed out. Check your text before sending."),
        ),
      150000,
    );
    if (speech) {
      try {
        speech.stop();
      } catch {
        finish();
      }
      release();
    } else if (worker) {
      worker.port.postMessage("flush");
      stream.getTracks().forEach((t) => t.stop());
    } else finish("", true);
  }
  const control = { stop, abort: () => finish("", true) };
  rec = control;
  noteError("");
  updateMic();
  elapsed.textContent = "00:00";
  part.textContent = T("فتح الميكروفون…", "Opening microphone…");
  bars.replaceChildren(...Array.from({ length: 52 }, () => document.createElement("i")));
  const heights = Array(52).fill(3);
  function meter(analyser) {
    const samples = new Float32Array(analyser.fftSize);
    function paint(time) {
      if (done || ending) return;
      if (time - last >= 44) {
        last = time;
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const x of samples) sum += x * x;
        const rms = Math.sqrt(sum / samples.length);
        const h = 3 + Math.min(26, Math.round(Math.log1p(rms * 95) * 10));
        heights.shift();
        heights.push(h);
        heights.forEach((v, i) => (bars.children[i].style.height = v + "px"));
      }
      animation = requestAnimationFrame(paint);
    }
    animation = requestAnimationFrame(paint);
  }
  async function startAudio() {
    if (!navigator.mediaDevices?.getUserMedia)
      throw Error(T("الميكروفون غير متاح في هذا المتصفح.", "A microphone is unavailable here."));
    if (isCloud(mode)) {
      const result = await request({
        op: "voiceKey",
        provider: mode,
        action: "status",
      });
      if (done) return;
      if (!result.configured) {
        finish("", true);
        settings(5);
        $("#voiceKey").focus();
        return;
      }
    }
    ctx = new AudioContext({ sampleRate: mode === "openai" ? 24000 : 16000 });
    const resume = ctx.resume();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    if (done) {
      release();
      return;
    }
    await resume;
    if (done) return;
    const src = ctx.createMediaStreamSource(stream),
      analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    src.connect(analyser);
    meter(analyser);
    stream.getAudioTracks()[0].onended = () => {
      if (!ending) finish(T("انقطع الميكروفون.", "Microphone disconnected."));
    };
    if (mode !== "browser") {
      const recording =
        mode === "local"
          ? T("تسجيل محلي", "Recording on this device")
          : T("تسجيل · ", "Recording · ") + (mode === "grok" ? "Grok" : providers[mode][0]);
      await ctx.audioWorklet.addModule("/capture.js");
      if (done) return;
      worker = new AudioWorkletNode(ctx, "dictation-input", {
        numberOfOutputs: 0,
        channelCount: 1,
        channelCountMode: "explicit",
      });
      worker.onprocessorerror = () => finish(T("توقف التقاط الصوت.", "Audio capture stopped."));
      socket = new WebSocket(socketURL());
      socket.onopen = () => socket.send(JSON.stringify({ op: "dictate", provider: mode }));
      deadline = window.setTimeout(
        () =>
          finish(
            T(
              "تعذّر بدء الإملاء. تحقق من الاتصال والإعدادات.",
              "Could not start dictation. Check your connection and settings.",
            ),
          ),
        16000,
      );
      socket.onmessage = (e) => {
        if (done) return;
        let v;
        try {
          v = JSON.parse(e.data);
        } catch {
          return finish(T("تعذّر قراءة رد الإملاء.", "Invalid dictation response."));
        }
        if (v.error) {
          finish(
            p.lang
              ? programEnglish[v.error] ||
                  errorLabels[v.code] ||
                  "Dictation failed. Check the selected service and microphone settings."
              : v.error,
          );
          return;
        }
        if (v.ready) {
          ready = true;
          if (!ending) clearTimeout(deadline);
          for (const packet of buffer) socket.send(packet);
          buffer = [];
          if (!ending) part.textContent = recording;
          commit();
        }
        if (typeof v.delta === "string") {
          live += v.delta;
          transcript(live);
        }
        if (typeof v.final === "string") {
          transcript(v.final);
          finish();
        }
      };
      let live = "";
      socket.onclose = () => {
        if (!done)
          finish(
            T(
              "انقطع اتصال الإملاء. راجع النص قبل الإرسال.",
              "Dictation disconnected. Check the text before sending.",
            ),
          );
      };
      worker.port.onmessage = (e) => {
        if (done) return;
        if (e.data === null) {
          flushed = true;
          release();
          commit();
          return;
        }
        if (ready && socket.readyState === 1) socket.send(e.data);
        else if (!ready) buffer.push(e.data);
      };
      src.connect(worker);
      part.textContent = recording;
    } else {
      const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!Recognition)
        throw Error(
          T(
            "المتصفح ما يدعم الإملاء. جرّب Chrome أو اختر Whisper من الإعدادات.",
            "Speech recognition is unavailable here. Select Whisper in Voice settings.",
          ),
        );
      speech = new Recognition();
      speech.lang = T("ar-SA", "en-US");
      speech.interimResults = true;
      speech.continuous = true;
      speech.onresult = (e) =>
        transcript(Array.from(e.results, (item) => item[0].transcript.trim()).join(" "));
      speech.onend = () => finish();
      speech.onerror = (e) => {
        if (ending && e.error === "aborted") return;
        finish(
          e.error === "not-allowed"
            ? T(
                "اسمح باستخدام الميكروفون من إعدادات التطبيق أو ويندوز.",
                "Allow microphone access in the app or Windows settings.",
              )
            : T(
                "تعذّر إملاء المتصفح. راجع اتصالك وإذن الميكروفون.",
                "Speech recognition failed. Check your connection and microphone permission.",
              ),
        );
      };
      speech.start();
      part.textContent = T("أستمع · المتصفح", "Listening · Browser");
    }
    started = performance.now();
    clock = window.setInterval(() => {
      const seconds = Math.floor((performance.now() - started) / 1000);
      elapsed.textContent = stamp(seconds);
      if (seconds >= 599) stop();
    }, 250);
  }
  startAudio().catch((e) =>
    finish(
      e.name === "NotAllowedError"
        ? T(
            "اسمح باستخدام الميكروفون من إعدادات التطبيق أو ويندوز.",
            "Allow microphone access in the app or Windows settings.",
          )
        : e.name === "NotFoundError"
          ? T("ما لقيت ميكروفون متصل.", "No microphone connected.")
          : e.code && errorLabels[e.code]
            ? message(e)
            : e.message && /^(?:Speech recognition|A microphone|المتصفح|الميكروفون)/.test(e.message)
              ? e.message
              : T("تعذّر تشغيل الميكروفون.", "Could not start the microphone."),
    ),
  );
}
