// New versions. The program looks, downloads and exchanges the files. This page asks and shows.
let update = { stage: "" },
  updateTimer = 0,
  restarting = false;
const updatable = () => !isolated && !phone;
const hasNews = () => updatable() && !!update.latest;
const newsDot = () => {
  const text = T("فيه نسخة جديدة", "A new version is available");
  return `<i class="newsDot" role="img" aria-label="${text}" title="${text}"></i>`;
};
const updateProblem = (code) =>
  ({
    offline: T(
      "تعذّر الوصول إلى GitHub. تأكد من الإنترنت وحاول مرة ثانية.",
      "GitHub could not be reached. Check your connection and try again.",
    ),
    limit: T(
      "GitHub أوقف الطلبات مؤقتًا. حاول بعد ساعة.",
      "GitHub is limiting requests for now. Try again in an hour.",
    ),
    none: T("ما فيه نسخة منشورة للحين.", "No version has been published yet."),
    format: T(
      "آخر نسخة ما اكتملت في صفحة المشروع. حاول بعدين.",
      "The latest version is not complete on the project page. Try again later.",
    ),
    damaged: T(
      "الملف اللي نزل ما طابق الأصل، فانحذف. ما تغيّر شيء.",
      "The download did not match the original and was deleted. Nothing was changed.",
    ),
    blocked: T(
      "ويندوز ما سمح للنسخة الجديدة تشتغل. نسختك باقية مثل ما هي.",
      "Windows did not let the new version start. Your version is unchanged.",
    ),
    disk: T(
      "تعذّر الحفظ في مجلد البرنامج. تأكد من المساحة وصلاحية الكتابة.",
      "The app folder could not be written. Check the free space and write access.",
    ),
    busy: T("نسخة ثانية من نفس المجلد قاعدة تتحدّث.", "Another copy from the same folder is updating."),
    source: T(
      "هذي نسخة تشتغل من المصدر. حدّثها من هناك.",
      "This copy runs from its source. Update it there.",
    ),
  })[code] || "";
// Release notes hold both languages. The marks are invisible on GitHub.
function updateNotes(text) {
  const part = String(text || "").split(T("<!-- ar -->", "<!-- en -->"))[1];
  return (part ?? String(text || "")).split("<!--")[0].trim();
}
function updatePanel() {
  const version = `<span class="origin" id="appVersion">${T("إصدار البرنامج", "App version")} <bdi dir="ltr">${esc(appVersion)}</bdi></span>`;
  if (!updatable()) return `<p>${version}</p>`;
  const s = update.stage,
    number = `<bdi dir="ltr">${esc(update.latest || "")}</bdi>`,
    problem = updateProblem(update.problem);
  const state = {
    looking: T("جارٍ التحقق…", "Checking…"),
    current: T("هذي آخر نسخة.", "This is the latest version."),
    found: T(
      "اجتماعاتك وإعداداتك تبقى مثل ما هي. البرنامج يقفل ويفتح من جديد.",
      "Your meetings and settings stay as they are. The app closes and opens again.",
    ),
    downloading: `${T("جارٍ التنزيل", "Downloading")} <bdi>${update.done || 0}%</bdi>`,
    testing: T("جارٍ التأكد من النسخة الجديدة…", "Checking the new version…"),
    ready: restarting
      ? T("جارٍ إعادة التشغيل…", "Restarting…")
      : T("النسخة الجديدة جاهزة.", "The new version is ready."),
  };
  const action = {
    found: btn(T("حدّث الآن", "Update now"), "installUpdate()", "primary"),
    downloading: btn(T("إلغاء", "Cancel"), "cancelUpdate()", "outline"),
    testing: btn(T("إلغاء", "Cancel"), "cancelUpdate()", "outline"),
    ready: restarting ? "" : btn(T("أعد التشغيل الآن", "Restart now"), "restartForUpdate()", "primary"),
  };
  const offered = ["found", "downloading", "testing", "ready"].includes(s);
  return `<div id="updatePanel" class="${offered ? "offered" : ""}"><div class="field"><div class="grow">${
    offered ? `<b>${T("فيه نسخة جديدة", "A new version is available")} ${number}</b>` : version
  }<small id="updateState" role="status">${problem || state[s] || ""}${problem && update.page ? ` <a class="textLink" href="${esc(update.page)}" onclick="return showLink(this)">${T("صفحة الإصدارات", "Releases page")}</a>` : ""}</small>${
    offered ? `<small>${version}</small>` : ""
  }</div>${action[s] || btn(T("تحقق من التحديثات", "Check for updates"), "checkUpdate()", "outline")}</div>${
    s === "downloading"
      ? `<progress max="100" value="${+update.done || 0}" aria-label="${T("جارٍ التنزيل", "Downloading")}"></progress>`
      : ""
  }${
    offered && updateNotes(update.notes)
      ? `<details><summary>${T("وش تغيّر؟", "What changed?")}</summary><div id="updateNotes"></div></details>`
      : ""
  }</div>${flip(
    "updates",
    T("البحث عن تحديثات", "Look for updates"),
    T(
      "عند فتح البرنامج ومرة كل يوم يسأل صفحة المشروع في GitHub عن آخر إصدار، وما يرسل لها شيء من اجتماعاتك. ما يتحدّث إلا إذا ضغطت.",
      "Asks the project page on GitHub for the latest version when the app opens and once a day, and sends nothing from your meetings. It never updates by itself.",
    ),
  )}`;
}
function showUpdate() {
  $("#left .settingsLink")?.classList.toggle("news", hasNews());
  $('dialog.settings nav [onclick="settings(7)"]')?.classList.toggle("news", hasNews());
  const box = $("#updatePanel");
  if (box) {
    const open = box.querySelector("details")?.open,
      focused = box.contains(document.activeElement);
    const next = document.createElement("div");
    next.innerHTML = updatePanel();
    box.replaceWith(next.querySelector("#updatePanel"));
    if (open && $("#updatePanel details")) $("#updatePanel details").open = true;
    if (focused) $("#updatePanel button")?.focus({ preventScroll: true });
  }
  if ($("#updateNotes")) $("#updateNotes").innerHTML = rich(updateNotes(update.notes));
}
async function askUpdate(action, ms = 60000) {
  const v = await request({ op: "update", action }, ms);
  const known = v.result || update.result;
  update = { ...v, result: known };
  showUpdate();
  return v;
}
async function checkUpdate(quiet = false) {
  if (!updatable() || ["looking", "downloading", "testing", "ready"].includes(update.stage)) return;
  const before = update;
  if (!quiet) {
    update = { ...update, stage: "looking", problem: "" };
    showUpdate();
  }
  try {
    await askUpdate("check");
    // Nobody asked, so a missing connection is no news.
    if (quiet && update.problem) update.problem = "";
  } catch {
    update = { ...before, problem: quiet ? "" : "offline" };
  }
  showUpdate();
}
async function installUpdate() {
  update = { ...update, stage: "downloading", done: 0, problem: "" };
  showUpdate();
  try {
    await askUpdate("install", 15000);
  } catch {}
  followUpdate();
}
// Also after a reload of the page in the middle of a download.
function followUpdate() {
  clearInterval(updateTimer);
  let asking = false;
  const look = async () => {
    if (asking) return;
    asking = true;
    try {
      if (["downloading", "testing"].includes(update.stage)) await askUpdate("status", 15000);
    } catch {}
    asking = false;
    if (["downloading", "testing"].includes(update.stage)) return;
    clearInterval(updateTimer);
    // Someone who is still reading or writing decides when to restart.
    if (update.stage === "ready" && dlg.open && $("#updatePanel") && !occupied() && !rooms.some(unsent))
      void restartForUpdate(true);
  };
  updateTimer = setInterval(look, 500);
  void look();
}
async function cancelUpdate() {
  try {
    await askUpdate("cancel", 15000);
  } catch {}
}
const updateHeld = () =>
  T(
    "اقفل نافذة الحفظ وانتظر الجولة الشغّالة، ثم أعد التشغيل.",
    "Close the save window and let the running round end, then restart.",
  );
// The program refuses while a save window is open or a round is running on another device.
async function releaseForUpdate() {
  const { held } = await request({ op: "update", action: "restart" }, 15000);
  if (held) throw Error(updateHeld());
}
async function restartForUpdate(byItself = false) {
  if (restarting) return;
  if (occupied() || awayReason()) return void toast(updateHeld());
  restarting = true;
  showUpdate();
  if (window.meetingDesktop) {
    // Asks about unsent drafts like the X of the window does, then tells the program to come back.
    await confirmDesktopClose();
    restarting = desktopClosing;
    return showUpdate();
  }
  try {
    await releaseForUpdate();
  } catch (e) {
    restarting = false;
    if (!byItself) toast(message(e));
    return showUpdate();
  }
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 700));
    try {
      await request({ op: "load" }, 5000);
      return location.reload();
    } catch {}
  }
}
// The first question after the start also tells how an update before it went.
async function watchUpdates() {
  if (!updatable() || !window.meetingDesktop) return;
  try {
    const { result, stage } = await askUpdate("status", 15000);
    if (["downloading", "testing"].includes(stage)) followUpdate();
    if (result?.ok) toast(T(`تحدّث البرنامج إلى ${result.to}.`, `Updated to ${result.to}.`));
    else if (result)
      noteError(
        result.whole
          ? T(
              "ما اكتمل التحديث، ورجعت نسختك السابقة. حاول مرة ثانية من الإعدادات.",
              "The update could not be completed and your previous version is back. Try again in Settings.",
            )
          : T(
              "ما اكتمل التحديث، وبعض ملفات البرنامج ما رجعت. اجتماعاتك سليمة. حدّث مرة ثانية من الإعدادات.",
              "The update could not be completed and some app files did not come back. Your meetings are safe. Update again in Settings.",
            ),
      );
  } catch {}
  const look = () => p.updates && void checkUpdate(true);
  look();
  setInterval(look, 24 * 3600 * 1000);
}
