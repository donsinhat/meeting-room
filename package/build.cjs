// Makes the folder and ZIP that are given to other people: node package/build.cjs OUTPUT_FOLDER
// It starts from a fresh build and copies only the files named here, so meetings, keys and the
// builder's own paths can never come along.
"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  { spawnSync } = require("node:child_process");
const root = path.join(__dirname, ".."),
  version = /^version="([^"]+)"/m.exec(fs.readFileSync(path.join(root, "Cargo.toml"), "utf8"))[1],
  output = path.resolve(process.argv[2] || path.join(root, "target", "package")),
  name = "Meeting Room " + version,
  folder = path.join(output, name);
function run(program, args, options = {}) {
  const r = spawnSync(program, args, { cwd: root, encoding: "utf8", maxBuffer: 1e9, ...options });
  if (r.status !== 0)
    throw Error(program + " failed\n" + (r.stderr || r.error || "").toString().slice(-3000));
  return r.stdout;
}
// Empty when Git is absent or has no name set. A copy downloaded as a ZIP builds too.
const identity = (key) =>
  (spawnSync("git", ["config", key], { cwd: root, encoding: "utf8" }).stdout || "").trim();
if (fs.existsSync(folder)) throw Error("Already exists: " + folder);
// The build adds up to 129 characters, and the Microsoft linker cannot open a path beyond 260.
if (root.length > 120)
  throw Error(
    `This folder path has ${root.length} characters and the build works up to 120. Move the project to a shorter one, such as C:\\src\\meeting-room`,
  );

// 1. The program, with neutral paths inside.
run(process.execPath, ["web/build.cjs"]);
const cargo = process.env.CARGO_HOME || path.join(os.homedir(), ".cargo"),
  sysroot = run("rustc", ["--print", "sysroot"]).trim(),
  target = path.join(root, "target", "share");
const flags = [
  "--remap-path-prefix=" + os.homedir() + "=home",
  "--remap-path-prefix=" + sysroot + "=rust",
  "--remap-path-prefix=" + cargo + "=cargo",
  "--remap-path-prefix=" + root + "=app",
  "-Clink-arg=/PDBALTPATH:%_PDB%",
];
run("cargo", ["build", "--release", "--locked"], {
  env: { ...process.env, CARGO_TARGET_DIR: target, CARGO_ENCODED_RUSTFLAGS: flags.join("\x1f") },
});
fs.mkdirSync(folder, { recursive: true });
fs.copyFileSync(path.join(target, "release", "meeting-room.exe"), path.join(folder, "Meeting Room.exe"));

// 2. The browser helper with exactly the dependency from its lock file.
const helper = path.join(folder, "browser");
fs.mkdirSync(helper);
for (const f of fs.readdirSync(path.join(root, "browser")))
  if (/^(package(-lock)?\.json|[a-z]+\.cjs)$/.test(f) && !/^(smoke|protect-test)\.cjs$/.test(f))
    fs.copyFileSync(path.join(root, "browser", f), path.join(helper, f));
run("cmd.exe", ["/d", "/c", "npm.cmd ci --ignore-scripts --omit=dev --no-audit --no-fund"], {
  cwd: helper,
});
fs.rmSync(path.join(helper, "node_modules", ".package-lock.json"), { force: true });

// 3. Licences of everything inside.
const licence = /^(licen[cs]e|copying|notice|unlicense|thirdpartynotices)/i;
const texts = (dir) =>
  fs
    .readdirSync(dir)
    .filter((f) => licence.test(f) && fs.statSync(path.join(dir, f)).isFile())
    .map((f) => fs.readFileSync(path.join(dir, f), "utf8").trim());
const meta = JSON.parse(
    run("cargo", [
      "metadata",
      "--format-version",
      "1",
      "--locked",
      "--filter-platform",
      "x86_64-pc-windows-msvc",
    ]),
  ),
  used = new Set(),
  nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
(function walk(id) {
  if (used.has(id)) return;
  used.add(id);
  for (const d of nodes.get(id).deps) if (d.dep_kinds.some((k) => k.kind !== "dev")) walk(d.pkg);
})(meta.resolve.root);
const shared = new Map(),
  bare = [];
for (const p of meta.packages.filter((p) => used.has(p.id) && p.id !== meta.resolve.root)) {
  const found = texts(path.dirname(p.manifest_path));
  if (!found.length) bare.push(`${p.name} ${p.version} (${p.license || "see " + p.repository})`);
  for (const t of found) shared.set(t, [...(shared.get(t) || []), `${p.name} ${p.version}`]);
}
const line = "\n\n" + "=".repeat(78) + "\n\n";
fs.writeFileSync(
  path.join(folder, "NOTICES.txt"),
  [
    "Meeting Room contains the following third party work. Names and logos of Claude, OpenAI Codex,\nGoogle Antigravity and Meta Muse Code belong to their owners. This app is not made or endorsed by them.",
    fs.readFileSync(path.join(root, "web", "NOTICES.txt"), "utf8").trim(),
    ...["playwright-core", "pdfjs-dist", "fflate"].map((id) => id + "\n\n" + texts(path.join(helper,"node_modules",id)).join("\n\n")),
    ...[...shared].map(([text, who]) => who.join(", ") + "\n\n" + text),
    "Packages that state a licence without including its text:\n\n" + bare.join("\n"),
  ].join(line) + "\n",
);

// 4. Guide, setup notes and check.
run(process.execPath, ["package/guide.cjs", folder]);
for (const f of ["check.ps1", "AGENT.md"])
  fs.copyFileSync(path.join(__dirname, f), path.join(folder, f));
for (const f of ["CHANGELOG.md", "CHANGELOG.ar.md", "LICENSE"])
  fs.copyFileSync(path.join(root, f), path.join(folder, f));

// 5. Nothing personal may be inside. Checked on the finished files, as text and as UTF-16.
const own = [
  os.userInfo().username,
  os.homedir(),
  os.hostname(),
  identity("user.email"),
  identity("user.name"),
]
  .filter(Boolean)
  .map((s) => s.toLowerCase());
// Very short names are part of ordinary words. Say so instead of skipping them quietly.
const short = own.filter((s) => s.length <= 3);
if (short.length) console.warn("Too short to search for, check yourself: " + short.join(", "));
const files = fs
  .readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => path.join(f.parentPath, f.name));
// The address of the project page is public and names the account that it belongs to.
const home = /^repository="([^"]+)"/m.exec(fs.readFileSync(path.join(root, "Cargo.toml"), "utf8"))?.[1],
  account = home ? new URL(home).pathname.slice(1).toLowerCase() : "\0";
const leaks = [];
for (const f of files) {
  const raw = fs.readFileSync(f),
    views = ["latin1", "utf8", "utf16le"].map((kind) =>
      raw.toString(kind).toLowerCase().replaceAll(account, ""),
    );
  for (const s of own)
    if (s.length > 3 && views.some((v) => v.includes(s)))
      leaks.push(path.relative(folder, f) + " contains " + s);
  if (/\.(sqlite|lock|pdb|log)$|preferences\.json|remote\.json/i.test(f))
    leaks.push("unexpected file " + f);
}
if (leaks.length) throw Error("Not packed:\n" + leaks.join("\n"));

// GitHub changes spaces in file names, and the app looks for exactly this one.
const zip = path.join(output, `Meeting-Room-${version}.zip`);
// .NET writes UTF-8 names, so the Arabic file name survives in every unzip tool. The switch
// makes Windows PowerShell write forward slashes, as the format asks.
const quote = (v) => "'" + v.replaceAll("'", "''") + "'";
run("powershell.exe", [
  "-NoProfile",
  "-Command",
  `$ErrorActionPreference='Stop'; [AppContext]::SetSwitch('Switch.System.IO.Compression.ZipFile.UseBackslash', $false); Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory(${quote(folder)}, ${quote(zip)}, [IO.Compression.CompressionLevel]::Optimal, $true, [Text.Encoding]::UTF8)`,
]);
const size = (n) => (n / 1048576).toFixed(1) + " MB";
console.log(
  JSON.stringify(
    {
      folder,
      zip,
      files: files.length,
      unpacked: size(files.reduce((n, f) => n + fs.statSync(f).size, 0)),
      packed: size(fs.statSync(zip).size),
    },
    null,
    1,
  ),
);
