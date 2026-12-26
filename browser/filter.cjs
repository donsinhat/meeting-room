"use strict";
// Stops a participant from sending project text to a website. All of it stays in this session's memory.
// Ordinary searching comes first: games, engines, libraries, error messages, file names and a single
// stock line of code pass. Refused: a copied passage, and what looks like a key or a password.
const PASSAGE = 40; // Letters and digits in a row, about eight words of notes or two lines of code.
const LINE = 80; // The same inside one line of code, one name or one error message.
const SEED = 17; // Seeds sit side by side. Any run of PASSAGE holds at least one whole seed.
const KEY = 16;
const MAX_TEXT = 2_000_000;
const MAX_KEYS = 300_000;
const fail = (msg) => {
  throw new Error(msg);
};
const western = (s) =>
  s.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (c) => String.fromCharCode(48 + (c.charCodeAt(0) & 15)));
// Spaces, punctuation, letter case, plus signs, tatweel and invisible marks never hide a copy.
const plain = (s) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+|\u0640+/gu, "");
// The text as written, then with each layer of percent encoding removed.
function readings(s) {
  const all = [western(s)];
  for (let i = 0; i < 10; i++) {
    const next = all[i].replace(/(?:%[0-9a-f]{2})+/gi, (part) =>
      Buffer.from(part.replaceAll("%", ""), "hex").toString("utf8"),
    );
    if (next === all[i]) break;
    all.push(western(next));
  }
  return all;
}

// Code, paths and error messages are mostly symbols and joined words. Notes and dialogue are not.
function technical(line) {
  if (/(?:error|exception)\b[\w ]{0,60}:|^\s*(?:error|warning)\b/i.test(line)) return true;
  const marks = line.match(/[(){}[\]<>=;$&|\\]|[_./:](?=[A-Za-z_])|[a-z][A-Z]/g);
  return !!marks && marks.length >= 0.6 * line.trim().split(/\s+/).length;
}

const mixed = (s) => /\p{L}/u.test(s) && /\d/.test(s);
// Generated keys keep switching between small letters, capitals and digits. Names such as
// PhysicsShapeQueryParameters2D rarely do, or are mostly made of capitalized words.
function generated(token, joined = false) {
  if (!mixed(token)) return false;
  const s = token.replace(/(?<!\d)(?:8|16|32|64|128|256|512)(?!\d)/g, (n) => "x".repeat(n.length));
  const kind = (c) => (c <= "9" ? 0 : c <= "Z" ? 1 : 2);
  let switches = 0,
    digits = 0;
  for (let i = 1; i < s.length; i++) {
    const a = kind(s[i - 1]),
      b = kind(s[i]);
    if (a === b) continue;
    switches++;
    if (!a || !b) digits++;
  }
  const cased = /[a-z]/.test(s) && /[A-Z]/.test(s);
  if (switches / (s.length - 1) < 0.45 && (joined || digits < 4)) return false;
  if (!cased) return !joined;
  const words = (s.match(/(?:^[a-z]|[A-Z])[a-z]{2,}/g) || []).filter((w) => /[aeiouy]/i.test(w));
  return words.join("").length < s.length / 2;
}
const TOKEN = /(?<![A-Za-z0-9])[A-Za-z0-9]{16,200}(?![A-Za-z0-9])/g;
const JOINED = /(?<![\w+/-])[\w+/-]{20,200}(?![\w+/-])/g;
const KNOWN =
  /(?<![\w-])(?:(?:AKIA|ASIA)[A-Z0-9]{16}|(?=[A-Z-]*\d)[A-Z0-9]{4,8}(?:-[A-Z0-9]{4,8}){3,7})(?![\w-])/g;
// Identifiers that are published on purpose, or only mean something inside the project.
const PUBLIC =
  /PublicKeyToken=\w{1,40}|\bguid:? {0,2}[0-9a-f]{32}\b|\buid:\/\/\w{1,40}|"integrity": {0,2}"[^"]{1,200}"|\bchecksum = "[^"]{1,200}"/gi;

const PASSWORD = "(?:password|passwd|pwd|passphrase|كلمة (?:السر|المرور)|الرقم السري|باسورد|باسوورد)";
const NAME = `(?:${PASSWORD}|secret|token|credential|(?:api|access|private|secret)[_-]?key(?:_base)?)`;
// Matches name = "value" in its usual forms: JSON, :=, =>, a typed declaration or a config["name"].
const QUOTED = new RegExp(
  `(${NAME})["'\`]?\\]?(?:\\s{0,4}:\\s{0,4}[&\\w<>.]{1,30})?\\s{0,8}(?::=|=>|[:=])\\s{0,8}(["'\`])([^"'\`\\r\\n]{6,200})\\2`,
  "gi",
);
const SETTER = new RegExp(
  `set\\w{0,20}\\(\\s{0,4}["'](${NAME})(["'])\\s{0,4},\\s{0,4}["']([^"'\\r\\n]{6,200})["']`,
  "gi",
);
const ELEMENT = new RegExp(`<(${NAME})()>([^<\\s]{6,200})<`, "gi");
const BARE = new RegExp(
  `(${NAME})()\\s{0,8}[:=]\\s{0,8}([^\\s"'\`,;&#(){}<>[\\]]{8,200})(?=[ \\t]{0,8}(?:[\\r\\n&#]|$))`,
  "gi",
);
const PAIR = new RegExp(`(${NAME})()=([^\\s"'\`,;&(){}<>[\\]]{6,200});`, "gi");
const LOGIN = /:\/\/[^\s/:@]{1,100}:([^\s/@]{6,200})@/g;
const TYPE = /^(?:u?int|float|big|vec|mat|sha|base|utf|md|packed)/i;
function passwordsIn(raw) {
  const found = [...raw.matchAll(LOGIN)].map((m) => m[1]).filter(mixed);
  for (const form of [QUOTED, SETTER, ELEMENT, BARE, PAIR])
    for (const [, name, , value] of raw.matchAll(form)) {
      if (!mixed(value) || TYPE.test(value)) continue;
      if (/\s/.test(value) && value.length < 12) continue;
      // Settings such as token: "blue-500" or private_key = "id_ed25519" only name something.
      const label =
        value.length < 8 ||
        /^[a-z]+(?:[-_. ][a-z]+)*[-_. ]?\d{1,5}$/i.test(value) ||
        (/^[a-z\d]+(?:[-_.][a-z\d]+)+$/.test(value) && /(?<![a-z\d])[a-z]{4,}(?![a-z\d])/.test(value));
      if (label && !new RegExp("^" + PASSWORD + "$", "i").test(name)) continue;
      found.push(value);
    }
  return found.map((s) => s.toLowerCase());
}

const LINK = /https:\/\/[^\s"'`<>()[\]{}|\\^]{1,2000}/gi;
const address = (s) => {
  try {
    return new URL(s);
  } catch {}
};
function memory() {
  return {
    size: 0,
    texts: new Set(),
    seeds: new Map(),
    around: new Set(),
    keys: new Set(),
    passwords: new Set(),
    links: new Set(),
    folders: new Set(),
  };
}

function create() {
  // Two halves. When one fills up the older half is forgotten, so a long session never locks.
  let halves = [memory()],
    last = {};
  const known = (set, value) => halves.some((m) => m[set].has(value));
  function remember(raw, names = false) {
    const starts = [],
      flags = [];
    let text = "";
    for (const line of raw.split(/\r?\n/)) {
      const part = plain(line);
      if (!part) continue;
      starts.push(text.length);
      flags.push(names || technical(line));
      text += part;
    }
    if (!text || halves[0].texts.has(text)) return;
    if (halves[0].size + text.length > MAX_TEXT || halves[0].keys.size > MAX_KEYS)
      halves = [memory(), halves[0]];
    const m = halves[0];
    m.size += text.length;
    m.texts.add(text);
    const source = { text, starts, flags };
    for (let i = 0; i + SEED <= text.length; i += SEED) {
      // Repeated boilerplate is stored once, together with everything a match could reach.
      const near = text.slice(Math.max(0, i - LINE + SEED), i) + " " + text.slice(i, i + LINE);
      if (m.around.has(near)) continue;
      m.around.add(near);
      const seed = text.slice(i, i + SEED),
        spots = m.seeds.get(seed);
      if (!spots) m.seeds.set(seed, [[source, i]]);
      else if (spots.length < 1024) spots.push([source, i]);
    }
    const own = raw.replace(PUBLIC, " ");
    const found = [...own.matchAll(KNOWN)].map(([token]) => token);
    for (const [token] of own.matchAll(TOKEN)) if (generated(token)) found.push(token);
    for (const [token] of own.matchAll(JOINED))
      if (generated(token.replace(/[^A-Za-z0-9]/g, ""), true)) found.push(token);
    for (const token of found) {
      const key = plain(token);
      for (let i = 0; i + KEY <= key.length; i++) m.keys.add(key.slice(i, i + KEY));
    }
    for (const value of passwordsIn(own)) m.passwords.add(value);
    for (const [link] of raw.matchAll(LINK)) {
      const url = address(link.replace(/[.,;:!?*_]{1,20}$/, ""));
      if (!url) continue;
      m.links.add(url.href);
      const parts = url.pathname.split("/");
      while (parts.length > 1) {
        parts.pop();
        m.folders.add(url.origin + parts.join("/") + "/");
      }
    }
  }
  function protect({ path, data }) {
    if (path) remember(path, true);
    if (data.text) {
      // A long file arrives in slices. Join the edge so a passage across two of them stays whole.
      const joined = last.path === path && last.end === data.offset ? last.tail : "";
      last = { path, end: (data.offset || 0) + [...data.text].length, tail: data.text.slice(-2 * LINE) };
      for (const reading of readings(joined + data.text)) remember(reading);
    }
    if (data.entries?.length) remember(data.entries.join("\n"), true);
    for (const hit of data.hits || []) {
      if (hit.path) remember(hit.path, true);
      if (hit.sample) remember(hit.sample);
    }
    active = true;
  }
  let active = false;
  function copied(text) {
    for (let i = 0; i + SEED <= text.length; i++) {
      const seed = text.slice(i, i + SEED);
      for (const m of halves)
        for (const [source, at] of m.seeds.get(seed) || []) {
          let from = 0,
            to = SEED;
          const same = (n) =>
            i + n >= 0 && at + n >= 0 && i + n < text.length && text[i + n] === source.text[at + n];
          while (to - from < LINE && same(from - 1)) from--;
          while (to - from < LINE && same(to)) to++;
          if (to - from >= LINE) return true;
          if (to - from < PASSAGE) continue;
          let row = source.starts.length - 1;
          while (source.starts[row] > at + from) row--;
          const whole = at + to <= (source.starts[row + 1] ?? Infinity);
          if (!whole || !source.flags[row]) return true;
        }
    }
    return false;
  }
  // Pass url for an address about to be opened. A link written in the project may be opened as it is,
  // and so may its neighbours: only what follows their shared folder is compared.
  function check(s, url = false) {
    if (!s || !active) return;
    let rest = s;
    const target = url && address(s);
    if (target) {
      if (known("links", target.href)) return;
      const parts = target.pathname.split("/");
      while (parts.length > 1) {
        parts.pop();
        const folder = target.origin + parts.join("/") + "/";
        if (!known("folders", folder)) continue;
        rest = target.href.slice(folder.length);
        break;
      }
    }
    for (const reading of readings(s)) {
      const local = reading.replace(/\b(?:https?|wss?):\/\//gi, " ");
      if (/(?<![a-z0-9])[a-z]:[\\/]+(?!windows\b|program files|[\s\\/]|$)|file:\/\/+[\w.]/i.test(local))
        fail("No local paths.");
      const lower = reading.toLowerCase(),
        text = plain(reading);
      let secret = halves.some((m) => [...m.passwords].some((p) => lower.includes(p)));
      for (let i = 0; !secret && i + KEY <= text.length; i++)
        secret = known("keys", text.slice(i, i + KEY));
      if (secret) fail("That contains a key or password from the project material. Do not send it.");
    }
    for (const reading of readings(rest))
      if (copied(plain(reading)))
        fail(
          "That repeats a passage from the project material. Rephrase it in a few general words and try again.",
        );
  }
  return { protect, check };
}
module.exports = { create };
