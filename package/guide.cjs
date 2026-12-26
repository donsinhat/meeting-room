// Writes the illustrated guide in Arabic and English, each as one offline file: node package/guide.cjs OUTPUT_FOLDER
"use strict";
const fs = require("node:fs"),
  path = require("node:path");
const root = path.join(__dirname, ".."),
  read = (p) => fs.readFileSync(path.join(root, p), "utf8"),
  version = /^version="([^"]+)"/m.exec(read("Cargo.toml"))[1],
  // Set `repository` in Cargo.toml when the project has a public page. Until then a copy is handed on.
  home = /^repository="([^"]+)"/m.exec(read("Cargo.toml"))?.[1],
  fonts = "web/node_modules/@fontsource/ibm-plex-sans-arabic/";
let css = "";
for (const weight of [400, 600])
  for (const range of ["arabic", "latin"]) {
    const id = `ibm-plex-sans-arabic-${range}-${weight}-normal`,
      data = fs.readFileSync(path.join(root, fonts, "files", id + ".woff2")).toString("base64"),
      rule = read(fonts + weight + ".css")
        .split(`/* ${id} */`)[1]
        .split("}")[0];
    css += rule.replace(/src:.*?;/, `src:url(data:font/woff2;base64,${data}) format("woff2");`) + "}\n";
  }
css += read("package/guide.css");
const page = (lang, dir, title, copy, copied, body) => `<!DOCTYPE html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${title}</title>
<style>
${css}</style>
</head>
<body><main>
<div class="brand"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M3 10v4M7.5 6v12M12 2v20M16.5 7v10M21 9v6"/></svg><span dir="ltr">Meeting Room ${version}</span></div>
${body}</main>
<script>
document.querySelectorAll(".cmd button").forEach((b) => (b.onclick = async () => {
  const code = b.previousElementSibling;
  try { await navigator.clipboard.writeText(code.textContent); b.textContent = "${copied}"; }
  catch { getSelection().selectAllChildren(code); b.textContent = "Ctrl+C"; }
  setTimeout(() => (b.textContent = "${copy}"), 1800);
}));
</script>
</body></html>
`;
const report = home
  ? {
      ar: `<strong>لقيت مشكلة؟</strong> افتح بلاغ في <a href="${home}/issues">صفحة المشروع</a>، واكتب وش كنت تسوي ورقم الإصدار من الإعدادات ← البيانات. الصفحة عامة، فلا ترفع مجلد <kbd>data</kbd> أو صورة فيها كلام خاص.`,
      en: `<strong>Found a problem?</strong> Open an issue on the <a href="${home}/issues">project page</a>. Say what you were doing and add the version from Settings → Data. The page is public, so leave out the <kbd>data</kbd> folder and pictures with private text.`,
    }
  : {
      ar: "<strong>رأيك يفرق.</strong> هذي نسخة تجربة. إذا لقيت مشكلة أرسل للي عطاك البرنامج: وش كنت تسوي، وصورة للشاشة، ورقم الإصدار من الإعدادات ← البيانات. وخبّره بعد وش عجبك ووش لخبطك. لا ترسل مجلد <kbd>data</kbd>.",
      en: "<strong>Tell us how it went.</strong> This is a trial copy. If you hit a problem, tell the person who gave you the app what you were doing, with a screenshot and the version from Settings → Data. Never share the <kbd>data</kbd> folder.",
    };
for (const [lang, dir, file, copy, copied] of [
  ["ar", "rtl", "ابدأ هنا", "نسخ", "انتسخ"],
  ["en", "ltr", "Start here", "Copy", "Copied"],
]) {
  const text = read(`package/guide.${lang}.html`).replace("{{report}}", report[lang]);
  const body = text.replace(
    /\{\{(\w+)\}\}/g,
    (_, name) =>
      "data:image/png;base64," +
      fs.readFileSync(path.join(__dirname, "images", lang, name + ".png")).toString("base64"),
  );
  fs.writeFileSync(
    path.join(process.argv[2], file + ".html"),
    page(lang, dir, "Meeting Room · " + file, copy, copied, body),
  );
}
