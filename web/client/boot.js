function confirmAction(question, action) {
  if (!window.meetingDesktop) return window.confirm(question);
  if (document.querySelector("dialog.confirmAction[open]")) return false;
  const popup = document.createElement("dialog");
  popup.className = "confirmAction";
  popup.setAttribute("aria-labelledby", "confirmTitle");
  popup.setAttribute("aria-describedby", "confirmText");
  popup.innerHTML = `<h3 id="confirmTitle">${esc(action)}</h3><p id="confirmText">${esc(question)}</p><div class="row"><button autofocus class="outline">${T("إلغاء", "Cancel")}</button><button class="primary">${esc(action)}</button></div>`;
  document.body.appendChild(popup);
  return new Promise((resolve) => {
    popup.querySelector(".outline").onclick = () => popup.close("cancel");
    popup.querySelector(".primary").onclick = () => popup.close("accept");
    popup.onclose = () => {
      const choice = popup.returnValue === "accept";
      popup.remove();
      resolve(choice);
    };
    popup.showModal();
  });
}

let desktopClosing = false;
async function confirmDesktopClose() {
  let decision = "stay";
  // The window waits for the answer. Without this sign of life a second click on X closes it.
  window.ipc?.postMessage("asked");
  try {
    const hasDrafts = rooms.some(unsent);
    if (
      (current || rec || loadingFiles || hasDrafts) &&
      !(await confirmAction(
        T(
          "الإغلاق يوقف العمل الجاري ويفقدك المسودات والمرفقات غير المرسلة. تبي تغلق؟",
          "Closing stops active work and discards unsent drafts and attachments. Close?",
        ),
        T("إغلاق التطبيق", "Close app"),
      ))
    )
      return;
    if (current) stop();
    rec?.abort();
    while (persisting) await persisting;
    if (
      saveIssue &&
      !(await confirmAction(
        T(
          "فيه تغييرات ما انحفظت. تبي تغلق وتفقدها؟",
          "Some changes were not saved. Close and discard them?",
        ),
        T("إغلاق التطبيق", "Close app"),
      ))
    )
      return;
    if (restarting) await releaseForUpdate();
    closeAll();
    desktopClosing = true;
    decision = "close";
  } catch (e) {
    toast(message(e));
  } finally {
    window.ipc?.postMessage(decision);
  }
}
let dialogOrigin;
function rememberOpener() {
  if (!dlg.open) dialogOrigin = document.activeElement;
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (dlg.open || document.querySelector("dialog.confirmAction[open]")) return;
    const open = $("aside.open");
    if (open) closeDrawer(open.id);
    hideMentions();
  }
});
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest("#mentions, #message")) hideMentions();
});
dlg.addEventListener("close", () => {
  if (!dlg.open) {
    if ($("#voiceKey")) $("#voiceKey").value = "";
    // A completed turn can redraw the roster while its preview is open.
    const previous = dialogOrigin?.classList?.contains("watchEye")
      ? document.getElementById(dialogOrigin.id)
      : dialogOrigin;
    dialogOrigin = null;
    dlg.replaceChildren();
    dlg.className = "";
    if (
      document.activeElement === document.body ||
      !document.activeElement?.isConnected ||
      dlg.contains(document.activeElement)
    ) {
      const target =
        previous?.isConnected && previous.getClientRects().length ? previous : $("#message");
      target?.focus({ preventScroll: true });
    }
  }
});
matchMedia("(prefers-color-scheme: light)").onchange = () => {
  if (p.theme === 2 && ready && !rec) preserve();
};
// Versions before 0.7 always started in Arabic and saved nothing until a setting changed. Meetings
// without saved settings come from there and keep Arabic. The first start then records its language.
function settleLanguage(saved) {
  try {
    if (isolated || phone || localStorage.getItem(key)) return;
  } catch {
    return;
  }
  if (saved.some((room) => room?.log?.length)) p.lang = 0;
  applyAppearance();
  savePrefs();
}
async function boot() {
  ready = false;
  try {
    applyAppearance();
    if (location.protocol === "file:" || location.hostname === "localhost") {
      const port = /^[0-9]+$/.test(location.port) ? location.port : "18795";
      $app.innerHTML = `<div id="alert"><h2>Meeting Room</h2><p>${T("شغّل ملف meeting-room.exe، ثم افتح رابط الخادم المحلي.", "Start meeting-room.exe, then open the local server link.")}</p>
     <a href="http://127.0.0.1:${port}/" class="outline accent" dir="ltr">http://127.0.0.1:${port}/</a></div>`;
      return;
    }
    $app.innerHTML = `<p id="loading" role="status">${T("جارٍ تحميل الاجتماع…", "Loading meeting…")}</p>`;
    let v = await request({ op: "load" }, 14000);
    if (v.busy) {
      $app.innerHTML = `<div id="alert" role="status"><h2>Meeting Room</h2><p>${T("فيه جولة شغّالة في نافذة ثانية. بيفتح الاجتماع تلقائيًا بعد انتهائها.", "A round is running in another window. This meeting will open automatically when it finishes.")}</p></div>`;
      while (v.busy) {
        await new Promise((resolve) => setTimeout(resolve, 700));
        v = await request({ op: "load" }, 14000);
      }
    }
    if (!Number.isInteger(v.rev) || !Array.isArray(v.rooms) || !Array.isArray(v.models))
      throw Error(
        T(
          "تعذّر قراءة السجل أو قائمة النماذج. البيانات الأصلية محفوظة.",
          "Invalid history or model catalog. No data was changed.",
        ),
      );
    isolated = !!v.isolated;
    appVersion = typeof v.version === "string" ? v.version : "";
    phone = v.phone || null;
    host = { ...host, ...v.host };
    if (phone && borrowPreferences()) return;
    settleLanguage(v.rooms);
    take(v);
    index = Math.max(
      0,
      rooms.findIndex((room) => room.selectedForVisit),
    );
    draw();
    ready = true;
    syncControls();
    if (!isolated) {
      follow();
      void refresh().then(() => {
        if (ready && !current && needsCodexCheck(r().members)) void refresh();
      });
      void watchUpdates();
    }
  } catch (e) {
    ready = false;
    $app.innerHTML = `<div id="alert" role="alert"><h2>${T("تعذّر فتح الاجتماع", "Could not open meeting")}</h2><p>${esc(message(e))}</p>${btn(T("إعادة المحاولة", "Retry"), "boot()", "outline")}</div>`;
  }
}
boot();
