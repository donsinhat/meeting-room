// Prints the text for a release page from both changelogs: node package/notes.cjs [VERSION]
// The app shows the part between the marks for its language, see updateNotes in web/client/update.js.
"use strict";
const fs = require("node:fs"),
  path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8").replaceAll("\r\n", "\n"),
  version = process.argv[2] || /^version="([^"]+)"/m.exec(read("Cargo.toml"))[1];
const part = (file) => {
  const text = read(file).split(`## ${version} `)[1];
  if (!text) throw Error(`${file} has no section for ${version}`);
  return text.split("\n").slice(1).join("\n").split("\n## ")[0].trim();
};
console.log(`<!-- en -->
${part("CHANGELOG.md")}

<!-- end -->

**First time?** Download \`Meeting-Room-${version}.zip\` below, unzip it into a folder that stays and open \`Start here.html\` in it.

---

<div dir="rtl">

<!-- ar -->
${part("CHANGELOG.ar.md")}

<!-- end -->

**أول مرة؟** حمّل \`Meeting-Room-${version}.zip\` من تحت، وفك ضغطه في مجلد ثابت، وافتح \`ابدأ هنا.html\` من داخله.

</div>`);
