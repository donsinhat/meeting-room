// Produce a self-contained UI for the local Rust host. No remote scripts, fonts, or analytics.
const fs = require("node:fs"),
  path = require("node:path");
const read = (p) => fs.readFileSync(path.join(__dirname, p), "utf8");
const fonts = "node_modules/@fontsource/ibm-plex-sans-arabic/";
let css = "";
for (const weight of [400, 500, 600, 700]) {
  for (const range of ["arabic", "latin"]) {
    const file = fonts + "files/ibm-plex-sans-arabic-" + range + "-" + weight + "-normal.woff2";
    const data = fs.readFileSync(path.join(__dirname, file)).toString("base64");
    const block = read(fonts + weight + ".css")
      .split("/* ibm-plex-sans-arabic-" + range + "-" + weight + "-normal */")[1]
      .split("}")[0];
    css +=
      block.replace(/src:.*?;/, "src: url(data:font/woff2;base64," + data + ') format("woff2");') +
      "}\n";
  }
}
const scripts = [
  "icons",
  "messages",
  "state",
  "transport",
  "meetings",
  "room",
  "viewer",
  "dialogs",
  "voice",
  "phone",
  "update",
  "boot",
]
  .map((s) => read("client/" + s + ".js"))
  .join("\n;\n");
const markdown = read("node_modules/markdown-it/dist/browser/markdown-it.umd.min.js").split(
  "//# sourceMappingURL",
)[0];
const js = markdown + "\n;\n" + scripts;
new Function(js);
const html = read("client/index.html")
  .replace("/*THEME*/", () => css + read("client/room.css"))
  .replace("/*CLIENT*/", () => js.replace(/<\/script/gi, "<\\/script"));
fs.writeFileSync(path.join(__dirname, "room.html"), html);
const libs = [
  "markdown-it",
  "@fontsource/ibm-plex-sans-arabic",
  "entities",
  "linkify-it",
  "mdurl",
  "punycode.js",
  "uc.micro",
];
fs.writeFileSync(
  path.join(__dirname, "NOTICES.txt"),
  libs
    .map((pkg) => {
      let d = "node_modules/" + pkg;
      let l = fs.readdirSync(path.join(__dirname, d)).find((f) => /^license([.-].*)?$/i.test(f));
      if (!l) throw Error("Missing license for " + pkg);
      return pkg + "\n" + read(d + "/" + l);
    })
    .concat(read("client/icons.LICENSE.txt").trim())
    .join("\n\n"),
);
console.log("Embedded client:", Buffer.byteLength(html), "bytes");
