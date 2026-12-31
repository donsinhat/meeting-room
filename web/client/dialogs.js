function modal(title, content, keepDrawer = false) {
  rememberOpener();
  if (!keepDrawer) panel();
  dlg.className = "";
  dlg.innerHTML = `<div class="between"><h3 id="dialogTitle">${title}</h3>${icon("x", "dlg.close()", T("إغلاق", "Close"))}</div><div class="stack">${content}</div>`;
  prepareFields(dlg);
  if (!dlg.open) dlg.showModal();
}
function input(id, hint, val = "", limit = 120, standalone = false) {
  const name = standalone ? ` aria-label="${esc(hint)}"` : "";
  return `<input id="${id}" dir="auto" maxlength="${limit}"${name} placeholder="${esc(hint)}" value="${esc(val)}">`;
}
function select(arr, v, act, id = "") {
  return `<select ${id ? `id="${id}"` : ""} onchange="${act}">${arr.map((n, i) => `<option value="${i}" ${i === v ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>`;
}

function preserve() {
  const scroll = $("#feed").scrollTop,
    old = $("#message");
  const selection = old && {
    value: old.value,
    from: old.selectionStart,
    to: old.selectionEnd,
    direction: old.selectionDirection,
    scroll: old.scrollTop,
  };
  draw();
  $("#feed").scrollTop = scroll;
  const input = $("#message");
  if (selection && selection.value === input.value) {
    input.setSelectionRange(selection.from, selection.to, selection.direction);
    input.scrollTop = selection.scroll;
    if (old === dialogOrigin) dialogOrigin = input;
    if (!dlg.open) requestAnimationFrame(() => revealCaret(input));
  }
}
let formRoom = null;
// When the storage is full nothing can be saved, so making room has to stay possible.
const full = () =>
  saveIssue?.code === "size" && !current && !rec && !loadingFiles && !committing && !persisting;
function roomForm(i) {
  if (hold() && !(i >= 0 && full())) return;
  const v = rooms[i];
  // The list can change on the other device while this form is open.
  formRoom = v?.id;
  modal(
    v ? T("خيارات الاجتماع", "Meeting options") : T("اجتماع جديد", "New meeting"),
    `<label>${T("اسم الاجتماع", "Meeting name")}${input("titleBox", T("عنوان الاجتماع", "Meeting title"), v && !v.untitled ? v.name : "")}</label>
 <label>${T("التصنيف", "Group")}${input("groupBox", T("اسم المشروع أو المجموعة (اختياري)", "Optional group or project"), v?.group || "")}</label>` +
      (v
        ? ""
        : `<label><input type="checkbox" id="sameTeam" ${r().members.length ? "checked" : ""}> ${T("استخدام نفس المشاركين", "Use the same participants")}</label>
 <small>${T("يبدأ بسجل فارغ دون مشاركة ملفات أو صلاحيات.", "Starts empty without sharing files or permissions.")}</small>`) +
      (v
        ? `<div class="between">${btn(T("حذف الاجتماع", "Delete meeting"), "deleteRoom()", "danger")}${btn(T("حفظ", "Save"), `saveRoom(${i})`, "primary")}</div>`
        : btn(T("إنشاء", "Create"), `saveRoom(${i})`, "primary")),
  );
  $("#titleBox").focus();
  $("#titleBox").onkeydown = (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    // The message box gets the focus next. The key must not end up there.
    e.preventDefault();
    saveRoom(i);
  };
}
async function deleteRoom() {
  const id = formRoom,
    room = rooms.find((v) => v.id === id);
  if (!room || (hold() && !full())) return;
  const sure = await confirmAction(
    T(
      `ينحذف «${roomTitle(room)}» بكل رسائله ومحضره من جهازك، وما ينفع ترجعه.`,
      `“${roomTitle(room)}” and all its messages and minutes will be deleted from this computer. This cannot be undone.`,
    ),
    T("حذف الاجتماع", "Delete meeting"),
  );
  // The list may have changed while the question was open.
  const i = rooms.findIndex((v) => v.id === id);
  if (!sure || i < 0 || (hold() && !full())) return;
  const open = r().id;
  closeAll();
  rooms.splice(i, 1);
  if (!rooms.length) rooms.push(starter());
  index = Math.max(
    0,
    rooms.findIndex((v) => v.id === open),
  );
  if (open === id) index = Math.min(i, rooms.length - 1);
  dlg.close();
  draw();
  saveIssue = null;
  persist();
  $("#message").focus();
}
function newRoom() {
  roomForm(-1);
}
function roomMenu(i) {
  roomForm(i);
}
function saveRoom(i) {
  if (hold()) return;
  if (i >= 0) {
    i = rooms.findIndex((room) => room.id === formRoom);
    if (i < 0) return dlg.close();
  }
  const name = fieldText($("#titleBox")).trim(),
    group = meaningful(fieldText($("#groupBox")));
  if (!hasText(name)) {
    const title = $("#titleBox");
    title.setCustomValidity(T("اكتب اسم الاجتماع.", "Enter a meeting name."));
    title.oninput = () => title.setCustomValidity("");
    title.focus();
    title.reportValidity();
    return;
  }
  if (i >= 0) {
    Object.assign(rooms[i], { name, group, untitled: false });
    dlg.close();
    if (i === index) closeAll();
    preserve();
  } else {
    const room = blank(name, $("#sameTeam").checked ? r().members : [], group);
    closeAll();
    rooms.unshift(room);
    index = 0;
    tab = 0;
    dlg.close();
    draw();
  }
  persist();
  $("#message").focus();
}
let memberBefore = [];
function member(i) {
  if (hold()) return;
  memberBefore = [role(i), level(i)];
  const model = info[i],
    levels = model.levels;
  modal(
    esc(nick(i)),
    `<div class="row">${face(i)}<div><bdi>${esc(modelProvider(i))}</bdi>${model.id === "default" ? "" : `<small class="path" dir="ltr">${esc(model.id)}</small>`}</div></div>` +
      (!model.active
        ? `<small class="err">${T("غير متاح في آخر قائمة. افتح الحسابات للتحديث.", "Unavailable in the last catalog. Refresh Accounts.")}</small>`
        : "") +
      `<label>${T("الدور في الاجتماع", "Meeting role")}${input("role", T("مثلًا، مراجع تقني", "e.g. technical reviewer"), role(i))}</label>` +
      (model.provider === "Muse" ? `<small>${museHint()}</small>` : "") +
      (levels.length
        ? `<label>${T("مستوى التفكير", "Reasoning effort")}${select(levels.map(levelName), levels.indexOf(level(i)), "", "level")}</label>`
        : `<small>${T("المزوّد يحدد مستوى التفكير.", "Effort is managed by the provider.")}</small>`) +
      `<div class="between memberActions">${btn(T("إزالة من الاجتماع", "Remove"), `removeMember(${i})`, "danger")}${btn(ic("at") + T("توجيه سؤال", "Mention"), `saveMember(${i});pick(${i})`, "outline")}${btn(T("حفظ", "Save"), `saveMember(${i})`, "primary")}</div>`,
    !!$("#right.open"),
  );
}
function saveMember(i) {
  if (hold()) return;
  // Only what was changed here. The other device may have changed the rest while this form was open.
  const [before, effort] = memberBefore,
    now = meaningful(fieldText($("#role"))),
    chosen = $("#level") && info[i].levels[+$("#level").value];
  if (now !== before) r().roles[i] = now;
  if (chosen && chosen !== effort) r().efforts[i] = chosen;
  disconnect(i);
  dlg.close();
  panel();
  persist();
  side();
  render(true);
}
function removeMember(i) {
  if (hold()) return;
  const room = r();
  room.members = room.members.filter((n) => n !== i);
  delete room.efforts[i];
  delete room.roles[i];
  delete room.autoMembers;
  if (room.writer === i) room.writer = -1;
  disconnect(i);
  dlg.close();
  panel();
  persist();
  side();
  render(true);
}

function availableModel(m) {
  return m.active && m.id !== "default";
}
const museHint = () =>
  T("ردود نصية حتى ١٠٢٤ توكن، بدون تصفّح.", "Text replies up to 1,024 tokens, without browser access.");
function add() {
  if (hold()) return;
  // Nothing to choose from. The accounts say which tool is missing and why.
  const last = $("#modelProvider")?.value;
  if (!scanning && !info.some(availableModel) && last !== "Muse") return settings(2);
  const choice = $("#modelChoice");
  const old = choice?.value || choice?.dataset.pending;
  const keys = Object.keys(providerNames).filter((k) =>
    info.some((m) => availableModel(m) && m.provider === k),
  );
  if (!isolated && catalogErrors.Muse && !keys.includes("Muse")) keys.push("Muse");
  const start = keys.includes(last)
    ? last
    : keys.find((k) =>
        info.some((m, i) => availableModel(m) && m.provider === k && !r().members.includes(i)),
      ) || keys[0];
  const lists = keys
    .map(
      (k) =>
        `<option value="${k}" ${k === start ? "selected" : ""}>\u2066${esc(providerNames[k])}\u2069</option>`,
    )
    .join("");
  modal(
    T("إضافة مشارك", "Add participant"),
    `
 <label>${T("المزوّد", "Provider")}<select id="modelProvider" onchange="loadChoices()" ${keys.length ? "" : "disabled"}>${lists || '<option value="">—</option>'}</select></label>
 <label>${T("النموذج", "Model")}<select id="modelChoice"></select></label>
 <small id="pickStatus" role="status"></small>
 <div class="between">
 ${isolated ? "<span></span>" : `<button type="button" class="dim" onclick="refresh();add()" ${scanning ? "disabled" : ""}>${ic("refresh")}${T("تحديث القائمة", "Refresh models")}</button>`}
 <button id="setupMuse" class="primary" onclick="settings(2)" hidden>${ic("link")}${T("إعداد الحساب", "Set up account")}</button>
 <button id="include" class="primary" onclick="include()">${ic("plus")}${T("إضافة", "Add")}</button>
 </div>`,
  );
  loadChoices(old);
  $("#modelProvider").focus();
}
function loadChoices(prev) {
  const provider = $("#modelProvider").value,
    box = $("#modelChoice");
  const picks = info.flatMap((m, i) =>
    m.provider === provider && availableModel(m) && !r().members.includes(i) ? [i] : [],
  );
  box.disabled = !picks.length;
  box.innerHTML =
    picks.map((i) => `<option value="${i}">\u2066${esc(info[i].name)}\u2069</option>`).join("") ||
    '<option value="">—</option>';
  if (prev && picks.includes(+prev)) box.value = prev;
  const needsSetup = provider === "Muse" && !picks.length && !!catalogErrors.Muse && !isolated;
  // Keep the previous stable slot only in this dialog while sign-in is unavailable.
  // A provider change or dismissal must discard it.
  if (needsSetup && prev) box.dataset.pending = prev;
  else delete box.dataset.pending;
  $("#include").disabled = !picks.length;
  $("#include").hidden = needsSetup;
  $("#setupMuse").hidden = !needsSetup;
  const status = $("#pickStatus");
  status.textContent = !provider
    ? modelStatus()
    : needsSetup
      ? catalogErrors.Muse.code === "install"
        ? T(
            "ثبّت Muse Code على الكمبيوتر وسجّل الدخول باشتراكك.",
            "Install Muse Code on the computer and sign in with your subscription.",
          )
        : message(catalogErrors.Muse)
      : !picks.length
        ? T("كل نماذج هذا المزوّد مشاركة بالفعل.", "All models from this provider are already here.")
        : scanning
          ? modelStatus()
          : catalogErrors[provider]
            ? message(catalogErrors[provider])
            : provider === "Muse"
              ? museHint()
              : "";
  status.hidden = !status.textContent;
}
function include() {
  const choice = $("#modelChoice");
  if (!choice || !choice.value || choice.disabled || !dlg.open || hold()) return;
  const i = Number(choice.value);
  if (
    !availableModel(info[i]) ||
    info[i].provider !== $("#modelProvider").value ||
    r().members.includes(i)
  )
    return;
  delete r().autoMembers;
  r().members.push(i);
  dlg.close();
  persist();
  if (!r().log.length) render(true);
  showParticipants();
}
function changeMode() {
  if (hold()) return;
  const order = [0, 1, 3, 2],
    current = currentMode();
  modal(
    T("طريقة الرد", "Reply mode"),
    order
      .map(
        (i) =>
          `<button class="modeOption ${i === current ? "active" : ""}" aria-pressed="${i === current}" data-mode="${i}" onclick="setMode(${i})"><span class="grow"><b>${modes()[i]}</b><small>${modeHint()[i]}</small></span>${i === current ? ic("check") : ""}</button>${i === 3 && i === current ? talkSlider(r().talk, "setTalk(this)") : ""}`,
      )
      .join("") + (current === 3 ? btn(T("تم", "Done"), "dlg.close()", "primary") : ""),
  );
  dlg.querySelector(".active")?.focus();
}
function setTalk(el) {
  if (hold()) return;
  r().talk = talkValue(el);
  persist();
  syncControls();
}
function setMode(i) {
  if (hold()) return;
  r().mode = i === 3 ? 0 : i;
  r().blind = i !== 1;
  r().review = i === 3;
  persist();
  preserve();
  // The length of the discussion belongs to this choice.
  if (i === 3) return changeMode();
  dlg.close();
  $("#message").focus();
}
function rememberPoll() {
  const q = fieldText($("#q")),
    ref = fieldText($("#ref")),
    choices = fieldText($("#opts textarea"));
  if (![q, ref, choices].some(hasText)) return voteDrafts.delete(r());
  voteDrafts.set(r(), { q, ref, choices, type: +$("#kind").value, blind: $("#blind").checked });
}
function poll() {
  if (hold()) return;
  if (!r().members.length) return add();
  if (!r().members.some((i) => info[i].active))
    return toast(T("اختر مشاركًا متاحًا.", "Choose an available participant first."));
  modal(
    T("تصويت جديد", "New poll"),
    input("q", T("اكتب سؤالك", "Your question"), "", 600, true) +
      input("ref", T("رابط أو مرجع اختياري", "Optional link or reference"), "", 1200, true) +
      `<label>${T("نوع التصويت", "Poll type")}${select(T(["نعم أو لا", "خيارات متعددة", "تقييم من 1 إلى 10"], ["Yes or no", "Multiple choice", "Rate from 1 to 10"]), 0, "$('#opts').hidden=this.value!=='1'", "kind")}</label>
 <div id="opts" hidden><textarea aria-label="${T("خيارات التصويت", "Poll choices")}" dir="auto" maxlength="2400" placeholder="${T("كل خيار في سطر", "One option per line")}"></textarea></div>
 <label><input type="checkbox" id="blind" ${r().blind ? "checked" : ""}> ${T("تصويت مستقل", "Blind voting")}</label>
 <small>${T("طلب لكل مشارك متاح. الرابط يُرسل كنص فقط. إذا أوقفت التصويت المستقل، يشوف كل مشارك أصوات اللي قبله.", "One call per available participant. References are text only. Turn off blind voting to show earlier votes to later voters.")}</small>` +
      btn(T("بدء التصويت", "Start poll"), "launch()", "primary"),
  );
  const draft = voteDrafts.get(r());
  if (draft) {
    $("#q").value = draft.q;
    $("#ref").value = draft.ref;
    $("#kind").value = String(draft.type);
    $("#opts").hidden = draft.type !== 1;
    $("#opts textarea").value = draft.choices;
    $("#blind").checked = draft.blind;
    prepareFields(dlg);
  }
  const form = dlg.querySelector(".stack");
  form.oninput = form.onchange = rememberPoll;
  $("#q").focus();
}
function projectDialog() {
  if (hold() || isolated) return;
  const room = r(),
    pr = room.project;
  if (phone) return phoneProject(room);
  modal(
    T("مجلد المشروع", "Project folder"),
    `<div class="row"><input class="grow" id="path" dir="ltr" maxlength="1024" placeholder="C:\\…" aria-label="${T("مسار المجلد", "Folder path")}" value="${esc(pr?.path || "")}">
 <button class="outline" id="browse">${T("تصفّح", "Browse")}</button></div>` +
      "<label>" +
      T("صلاحية المجلد", "Folder permission") +
      select(
        T(["قراءة فقط", "مراجعة كل تعديل"], ["Read only", "Review each edit"]),
        pr ? +pr.edit : p.access,
        "",
        "permission",
      ) +
      "</label>" +
      `<small>${T("يمكن للنماذج قراءة الملفات من هذا المجلد وإرسال محتواها إلى مزوّديها. التصفّح متاح أيضًا، وتصل عبارات البحث للمواقع. اختر مجلدًا مخصصًا دون أسرار. يتطلب كل تعديل موافقتك في معاينة منفصلة.", "Models may send file contents from this folder to their providers. Browsing is also enabled. Sites receive search terms. Use a dedicated folder without secrets. Each edit requires a separate approval.")}</small>
 <div id="projectError" class="err" role="alert"></div>
 <div class="between">${pr ? btn(T("فصل المشروع", "Unlink project"), "assignProject(null)", "danger") : ""}
 <button class="primary" id="linkProject">${pr ? T("حفظ", "Save") : T("ربط المشروع", "Link project")}</button></div>` +
      (room.audit.length
        ? `<details><summary>${T("سجل القرارات", "Decision history")}${ic("chevron")}</summary>${room.audit
            .slice(-30)
            .map((row) => `<p class="path">${decisionRow(row)}</p>`)
            .join("")}</details>`
        : ""),
  );
  const path = $("#path"),
    browse = $("#browse"),
    link = $("#linkProject"),
    msg = $("#projectError"),
    permission = $("#permission"),
    unlink = dlg.querySelector(".danger");
  path.oninput = () => {
    msg.textContent = "";
  };
  async function run(selecting) {
    if (link.disabled || hold() || r().id !== room.id || !dlg.open) return;
    const submitted = { path: path.value.trim(), edit: permission.value === "1" };
    if (!selecting && !submitted.path) {
      msg.textContent = T("أدخل مسار المجلد أو اختر تصفّح.", "Enter a folder path or choose Browse.");
      path.focus();
      return;
    }
    link.disabled = browse.disabled = path.disabled = permission.disabled = true;
    if (unlink) unlink.disabled = true;
    const action = selecting ? browse : link,
      label = action.textContent;
    action.setAttribute("aria-busy", "true");
    action.textContent = selecting ? T("جارٍ الفتح…", "Opening…") : T("جارٍ التحقق…", "Checking…");
    msg.textContent = "";
    try {
      const res = await request(
        selecting ? { op: "pick", lang: T("ar", "en") } : { op: "project", path: submitted.path },
        selecting ? 215000 : 14000,
      );
      if ($("#path") !== path || !dlg.open || room.id !== r().id) return;
      if (selecting) {
        if (!res.cancel && typeof res.path === "string") path.value = res.path;
      } else if (typeof res.path === "string" && res.path.trim())
        assignProject({ path: res.path, edit: submitted.edit });
      else msg.textContent = T("تعذّر التحقق من المجلد.", "Could not verify the folder.");
    } catch (e) {
      msg.textContent = message(e);
    } finally {
      action.removeAttribute("aria-busy");
      action.textContent = label;
      link.disabled = browse.disabled = path.disabled = permission.disabled = false;
      if (unlink) unlink.disabled = false;
    }
  }
  browse.onclick = () => run(true);
  link.onclick = () => run(false);
  path.onkeydown = (e) => {
    if (e.key === "Enter") link.click();
  };
}
function assignProject(project) {
  if (hold() || isolated) return;
  closeAll();
  const room = r();
  if (room.project?.path !== project?.path || room.project?.edit !== project?.edit)
    room.projectVersion = (room.projectVersion || 0) + 1;
  if (project) r().project = project;
  else delete r().project;
  dlg.close();
  persist();
  preserve();
}
function field(n, html, help = "") {
  if (!n.includes("<")) html = html.replace(/<(select|input)\b/g, '<$1 aria-label="' + esc(n) + '"');
  return `<div class="field"><div class="grow">${n}${help ? `<small>${help}</small>` : ""}</div>${html}</div>`;
}
const choose = (k, n, a) => field(n, select(a, p[k], `set('${k}',+this.value)`));
const flip = (k, n, help) => field(n, btn(sw(p[k]), `set('${k}',!p.${k})`, "", n), help);

async function resetPrefs() {
  if (
    !(await confirmAction(
      T(
        "ترجع السمة واللون والخط وحجم الردود وعرض الشريطين للوضع الأصلي؟ ما راح تتغيّر إعدادات المحادثة أو الاجتماعات.",
        "Reset theme, accent, font, text size and panel widths? Your chat and meeting preferences will be kept.",
      ),
      T("استعادة المظهر", "Reset appearance"),
    ))
  )
    return;
  for (const key of ["theme", "font", "size", "accent"]) p[key] = defaults[key];
  widths.left = widths.right = 0;
  try {
    localStorage.removeItem("meeting-room-rails");
  } catch {}
  set("theme", 0);
}
function set(k, v) {
  if (k === "mode") {
    p.mode = v === 3 ? 0 : v;
    p.rounds = +(v === 3);
    p.blind = v !== 1;
  } else p[k] = v;
  savePrefs();
  preserve();
  if (dlg.open) {
    const group = [...dlg.querySelectorAll("section select,section button,section input")];
    const pos = group.indexOf(document.activeElement),
      y = $("section")?.scrollTop;
    settings(page);
    if (pos >= 0)
      dlg
        .querySelectorAll("section select,section button,section input")
        [pos]?.focus({ preventScroll: true });
    if (y) $("section").scrollTop = y;
  }
}
function accounts() {
  const rows = Object.entries(providerNames)
    .map(([k, name]) => {
      const count = info.filter((m) => m.provider === k && availableModel(m)).length;
      const error = catalogErrors[k],
        ok = confirmed[k];
      const total = T(
        count === 1
          ? "نموذج واحد"
          : count === 2
            ? "نموذجان"
            : count + " " + (count > 2 && count < 11 ? "نماذج" : "نموذجًا"),
        count + " " + (count === 1 ? "model" : "models"),
      );
      const help = error
        ? message(error)
        : ok
          ? T("وصلت قائمة النماذج.", "Catalog received.")
          : T("آخر قائمة محلية.", "Last local catalog.");
      return field(
        `<bdi>${esc(name)}</bdi>`,
        `<span class="${error ? "err" : ok ? "green" : "dim"}">${error?.code === "install" ? T("ناقصة", "Missing") : error?.code === "auth" && k === "Muse" ? T("غير متصل", "Not connected") : total}</span>`,
        k !== "Muse"
          ? esc(help)
          : error?.code === "install"
            ? T(
                "ثبّت <bdi>Muse Code</bdi> حسب دليل «ابدأ هنا»، ثم شغّل <bdi>muse login</bdi> بحساب اشتراكك.",
                "Install Muse Code using Start here, then run <bdi>muse login</bdi> with your subscription account.",
              )
            : ok
              ? T(
                  "تم التحقق من الاشتراك. مشاركة المحتوى للتدريب معطّلة.",
                  "Subscription connected. Contributor mode is off.",
                ) +
                " " +
                museHint()
              : esc(help),
      );
    })
    .join("");
  return (
    `<p class="dim">${T("سجّل الدخول باشتراكك في أداة المزوّد على الكمبيوتر، ثم حدّث النماذج. ظهور النموذج لا يضمن توفر الحصة.", "Sign in with your plan in the provider’s tool on this computer, then refresh models. A listed model may still hit an account limit.")}</p>` +
    rows +
    (!isolated && !host.node
      ? field(
          "<bdi>Node.js</bdi>",
          `<span class="err">${T("ناقصة", "Missing")}</span>`,
          T(
            "يحتاجها المشاركون للبحث في الويب وفتح المواقع. النقاش يعمل بدونها.",
            "Participants need it to search the web and open sites. Discussion works without it.",
          ),
        )
      : "") +
    (!isolated
      ? `<button class="outline mt" ${scanning || current ? "disabled" : ""} onclick="refresh()">${ic("refresh")}${scanning ? T("جارٍ التحديث…", "Refreshing…") : T("تحديث النماذج", "Refresh models")}</button>`
      : "")
  );
}
function meetingPrefs() {
  const writers = info.map((m, i) => i).filter((i) => availableModel(info[i]));
  return (
    `<small>${T("تسري الخيارات التالية على الاجتماعات الجديدة.", "Defaults for new meetings.")}</small>` +
    field(
      T("طريقة الرد", "Reply mode"),
      select(modes(), p.rounds ? 3 : p.mode, "set('mode',+this.value)"),
      modeHint()[p.rounds ? 3 : p.mode],
    ) +
    (p.rounds ? talkSlider(p.talk, "set('talk',talkValue(this))") : "") +
    choose("effort", T("مستوى التفكير", "Reasoning effort"), effort()) +
    flip(
      "notes",
      T("تضمين الردود في المحضر", "Include replies in minutes"),
      T("ويُكتب المحضر من تبويب «المحضر».", "Write the minutes from the Minutes tab."),
    ) +
    field(
      T("كاتب المحضر", "Writer"),
      select(
        [T("تلقائي", "Automatic"), ...writers.map(nick)],
        writers.indexOf(p.writer) + 1,
        `set('writer',[${[-1, ...writers].join(",")}][+this.value])`,
      ),
      T("إن لم يكن حاضرًا يُختار مشارك متاح.", "Falls back to an available participant."),
    ) +
    `<label class="mt">${T("توجيهات عامة لكل الاجتماعات", "Instructions for all meetings")}<textarea id="instructions" dir="auto" maxlength="1800" oninput="p.instructions=fieldText(this);savePrefs()" placeholder="${T("مثلًا، اختصر الرد في ثلاث نقاط", "For example, limit answers to three points")}">${esc(p.instructions)}</textarea></label>`
  );
}
function settings(n) {
  if (rec) return;
  const fromNav = dlg.open && document.activeElement?.closest("nav");
  const fromPicker = dlg.open && document.activeElement?.id === "sectionPicker";
  page = n;
  rememberOpener();
  panel();
  let labels = T(
    ["عام", "المظهر", "الحسابات", "المحادثة", "الاجتماعات", "الصوت", "الصلاحيات", "البيانات", "الجوال"],
    ["General", "Appearance", "Accounts", "Chat", "Meetings", "Voice", "Permissions", "Data", "Phone"],
  );
  let icons = ["sliders", "sun", "link", "chat", "users", "mic", "lock", "folder", "phone"];
  let html = [
    () =>
      field(
        T("الاسم", "Display name"),
        `<input dir="auto" maxlength="${displayNameLimit}" aria-describedby="nameLimit" value="${esc(p.name)}" oninput="p.name=fieldText(this);savePrefs()" onchange="preserve()">`,
        `<span id="nameLimit">${T(`حتى ${displayNameLimit} حرفًا`, `Up to ${displayNameLimit} characters`)}</span>`,
      ) +
      choose("lang", T("لغة الواجهة", "Language"), ["العربية", "English"]) +
      `<p class="dim">${T("تُحفظ التفضيلات على جهازك.", "Preferences are saved on this device.")}</p>`,
    () =>
      choose(
        "theme",
        T("السمة", "Theme"),
        T(["داكن", "فاتح", "حسب النظام"], ["Dark", "Light", "System"]),
      ) +
      field(
        T("لون الواجهة", "Accent"),
        `<div class="row">${colors[+light()].map((c, i) => `<button title="${T(["أزرق", "بنفسجي", "نعناعي", "خوخي", "وردي"], ["Blue", "Purple", "Mint", "Peach", "Rose"])[i]}" style="background:${c}" aria-pressed="${p.accent === i}" class="swatch ${p.accent === i ? "sel" : ""}" onclick="set('accent',${i})"></button>`).join("")}</div>`,
      ) +
      choose("font", T("الخط", "Font"), ["IBM Plex Sans Arabic", "Segoe UI", "Arial"]) +
      field(
        T("حجم الردود", "Reply size"),
        `<input type="range" min="12" max="21" value="${p.size}" oninput="p.size=+this.value;applyAppearance();$('#px').textContent=p.size;savePrefs()"><bdi><span id="px">${p.size}</span> px</bdi>`,
      ) +
      `<article class="agent" style="--c:var(--ac);margin-top:16px"><b class="accent">Opus</b><p>${T("هنا تقدر تجرّب حجم الخط قبل ما ترجع للاجتماع.", "Preview the text size before returning to the room.")}</p></article>`,

    () => accounts(),
    () =>
      flip("plain", T("فواصل بدل البطاقات", "Dividers instead of cards")) +
      flip("dense", T("تقليل المسافات", "Compact spacing")) +
      flip("wide", T("توسيع المحادثة", "Wide conversation")) +
      flip("times", T("عرض الوقت", "Show timestamps")) +
      flip("roles", T("إظهار الأدوار", "Show roles")) +
      flip("tools", T("عرض نشاط الأدوات", "Show tool activity")),
    () => meetingPrefs(),
    () => voicePanel(),
    () =>
      choose(
        "access",
        T("عند ربط مشروع جديد", "New project access"),
        T(["قراءة فقط", "مراجعة كل تعديل"], ["Read only", "Review each edit"]),
      ) +
      field(
        T("مجلد هذا الاجتماع", "Current folder"),
        !isolated && !hold() ? btn(T("إدارة الربط", "Manage"), "projectDialog()", "outline") : "",
        esc(r().project?.path || T("غير مرتبط", "No project")),
      ) +
      '<p class="dim">' +
      T(
        "تغيير الإعداد الافتراضي لا يغيّر صلاحيات المجلد الحالي. وإذا طلبت من مشارك يجرّب هذا البرنامج نفسه من عنوانه المحلي، يفتح نسخة فارغة بدون سجلك أو مجلدك أو مفاتيح الصوت، والرسائل اللي يرسلها داخلها تُحسب من اشتراكك.",
        "The default applies to new links only. If you ask a participant to try this app itself at its local address, it opens an empty copy without your history, project folder or voice keys. Messages it sends there use your allowance.",
      ) +
      "</p>",
    () =>
      "<p>" +
      T(
        "يُحفظ سجل الاجتماعات والمراجع والملخصات في قاعدة بيانات محلية. تُرسل الأسئلة والسياق إلى مزوّدي المشاركين عند الطلب. المسودات غير المرسلة تُفقد عند الإغلاق أو إعادة التحميل.",
        "History, references, and minutes are stored in the local database. Requests send context to the selected providers. Unsent drafts are discarded on close or reload.",
      ) +
      "</p>" +
      (appVersion ? updatePanel() : "") +
      (isolated
        ? ""
        : `<p class="origin">${T("عنوان هذه النسخة", "Local address")} <bdi dir="ltr">${esc(location.origin)}/</bdi></p>`) +
      (isolated
        ? ""
        : field(
            "JSON",
            btn(ic("download") + T("تصدير الكل", "Export all"), "exportState()", "outline") +
              `<small id="exportWait" role="status" hidden>${T("يتاح التصدير بعد اكتمال التصويت المستقل.", "Export is available when the blind vote ends.")}</small>`,
            T(
              "يشمل السجل والمراجع والمسودات. يحفظ أسماء المرفقات دون الملفات نفسها، ويستبعد مفاتيح الصوت.",
              "Includes history, references and drafts. Attachment names are included without the original files. Voice keys are excluded.",
            ),
          )) +
      field(
        T("تفضيلات العرض", "Appearance preferences"),
        btn(T("استعادة المظهر", "Reset appearance"), "resetPrefs()", "outline"),
        T("يعيد المظهر وعرض الشريطين فقط.", "Only appearance and panel sizes are reset."),
      ),
    () => phonePanel(),
  ][n]();
  dlg.className = "settings";
  dlg.innerHTML = `<header class="between"><strong id="dialogTitle">${T("الإعدادات", "Settings")}</strong>${icon("x", "dlg.close()", T("إغلاق", "Close"))}</header><div class="grid"><label class="sectionPicker">${select(labels, n, "settings(+this.value)", "sectionPicker").replace("<select ", '<select aria-label="' + T("قسم الإعدادات", "Settings section") + '" ')}</label><nav>${labels.map((v, i) => btn(ic(icons[i]) + v + (i === 7 ? newsDot() : ""), `settings(${i})`, n === i ? "active" : "")).join("")}</nav><section><h3>${labels[n]}</h3>${html}</section></div>`;
  if (!dlg.open) dlg.showModal();
  prepareFields(dlg);
  syncExport();
  if (n === 5 && isCloud(engine()) && !isolated) keyAction("status");
  if (n === 8) void phoneStatus();
  showUpdate();
  if (fromPicker) $("#sectionPicker").focus({ preventScroll: true });
  if (fromNav) $("nav .active").focus({ preventScroll: true });
  $("nav .active").setAttribute("aria-current", "page");
  if (innerWidth > 630) $("nav .active").scrollIntoView({ block: "nearest", inline: "nearest" });
}
