function refreshEye(i) {
  const eye = $("#eye" + i);
  if (eye) eye.outerHTML = eyeButton(i);
}
function eyeButton(i) {
  const waiting = channels.get(i)?.verification;
  const title =
    (waiting
      ? T("تحقق يدوي مطلوب · ", "Verification required · ")
      : T("مشاهدة متصفح ", "View browser · ")) + nick(i);
  return `<button id="eye${i}" type="button" class="watchEye${waiting ? " verify" : ""}" title="${esc(title)}" aria-label="${esc(title)}" onclick="watchBrowser(${i})"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3.1"/></svg></button>`;
}
function watchBrowser(i) {
  const owner = r();
  modal(
    T("متصفح ", "Browser · ") + esc(nick(i)),
    `<section class="browserView"><div class="viewBar"><span role="status"></span><bdi dir="ltr"></bdi></div>
    <div class="viewStage"><p>${T("تظهر الصفحة هنا عند بدء التصفّح.", "The page will appear when browsing starts.")}</p><img hidden alt="${T("معاينة مباشرة لصفحة المشارك", "Live participant browser preview")}" draggable="false"></div>
    <div class="manualHint" hidden>${T("أكمل التحقق هنا بنفسك، ثم أغلق المعاينة ووجّه للمشارك «كمّل».", "Complete verification here, close the preview and ask this participant to continue.")}</div></section>`,
  );
  const root = $(".browserView"),
    img = root.querySelector("img"),
    status = root.querySelector("[role=status]");
  let url = "",
    manual = false,
    session;
  const queue = [];
  function frame(f) {
    if (!dlg.open || !root.isConnected) return;
    if (f.state === "loading") {
      status.textContent = T("جارٍ التحميل…", "Loading…");
      return;
    }
    const ready = f.state === "ready";
    manual = !!f.manual;
    url = f.url || "";
    status.textContent = manual
      ? T("بانتظار التحقق", "Verification required")
      : ready
        ? T("مباشر", "Live")
        : T("لم يبدأ التصفّح", "No page open");
    root.querySelector("bdi").textContent = url ? new URL(url).hostname : "";
    root.querySelector("p").hidden = ready;
    root.querySelector(".manualHint").hidden = !manual;
    img.hidden = !ready;
    img.tabIndex = manual ? 0 : -1;
    img.classList.toggle("interactive", manual);
    if (ready) img.src = "data:image/jpeg;base64," + f.jpeg;
    else img.removeAttribute("src");
    if (queue.length) poll();
  }
  function poll() {
    if (!dlg.open || !root.isConnected || document.hidden || owner !== r()) return;
    const s = channels.get(i);
    if (s !== session) {
      if (session) session.onPreview = undefined;
      session = s;
      queue.length = 0;
      frame({ state: "idle" });
    }
    if (!s?.webReady || s.ws.readyState !== 1) {
      status.textContent = s?.abort
        ? T("جارٍ الاتصال…", "Connecting…")
        : T("لم يبدأ التصفّح", "No page open");
      return;
    }
    s.onPreview = frame;
    if (s.viewPending) return;
    s.viewPending = true;
    s.ws.send(JSON.stringify({ op: "preview", input: queue.shift() }));
  }
  function input(data) {
    if (!manual || queue.length >= 24) return;
    queue.push({ ...data, url });
    poll();
  }
  img.onclick = (e) => {
    const b = img.getBoundingClientRect();
    input({ kind: "click", x: (e.clientX - b.left) / b.width, y: (e.clientY - b.top) / b.height });
  };
  img.onwheel = (e) => {
    if (manual) {
      e.preventDefault();
      input({ kind: "scroll", delta: e.deltaY });
    }
  };
  img.onkeydown = (e) => {
    if (!manual || e.ctrlKey || e.metaKey || e.altKey || e.key === "Escape" || e.key === "Tab") return;
    e.preventDefault();
    input({ kind: "key", key: e.key });
  };
  frame({ state: "idle" });
  poll();
  const timer = setInterval(poll, 650);
  dlg.addEventListener(
    "close",
    () => {
      clearInterval(timer);
      if (session) session.onPreview = undefined;
      img.removeAttribute("src");
      queue.length = 0;
    },
    { once: true },
  );
}
