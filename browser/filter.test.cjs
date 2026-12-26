"use strict";
// Every project here is made up. Nothing is sent anywhere.
const test = require("node:test"),
  assert = require("node:assert/strict");
const { create } = require("./filter.cjs");
const COPIED = /repeats a passage from the project material/,
  SECRET = /key or password from the project material/,
  LOCAL = /No local paths/;
const passes = (f, s, url) => assert.doesNotThrow(() => f.check(s, url), s);
const stops = (f, s, why, url) => assert.throws(() => f.check(s, url), why, s);
const reading = (text, path = "notes.txt") => {
  const f = create();
  f.protect({ path, data: { text } });
  return f;
};
const DOCS = "https://docs.godotengine.org/en/stable/classes/class_characterbody2d.html";
function linked() {
  const f = create();
  f.protect({
    path: "",
    data: {
      entries: [
        "Sky Lantern Keeper/",
        "README.md",
        "enemy_ai.gd",
        "package.json",
        "player.gd",
        "project.godot",
      ],
    },
  });
  f.protect({
    path: "scripts/player.gd",
    data: {
      text: `extends CharacterBody2D
# The keeper lights every lantern before the storm reaches the village
const SPEED = 300.0
@onready var sprite: AnimatedSprite2D = $AnimatedSprite2D
func _physics_process(delta: float) -> void:
	velocity.y += gravity * delta
	move_and_slide()
	get_tree().change_scene_to_file("res://scenes/village.tscn")
`,
    },
  });
  f.protect({
    path: "README.md",
    data: {
      text: `# Sky Lantern Keeper
لعبة قصيرة عن حارس يشعل الفوانيس قبل ما توصل العاصفة إلى القرية الجبلية.
الموعد A-12 (VIP) الساعة 09:30 والسعر 125.50 ر.س
Guide: ${DOCS}.
`,
    },
  });
  f.protect({
    path: "package.json",
    data: {
      text: `{ "name": "sky-lantern-keeper", "dependencies": { "@fontsource/ibm-plex-sans-arabic": "5.3.1" } }`,
    },
  });
  f.protect({
    path: "",
    data: {
      hits: [
        { path: "/scripts/player.gd", sample: "\tmove_and_slide()" },
        { path: "/enemy_ai.gd", sample: "extends Node2D" },
      ],
    },
  });
  return f;
}

test("Ordinary searches pass while a project is linked", () => {
  const f = linked();
  for (const q of [
    "ابحث عن لعبة Hollow Knight",
    "أفضل ألعاب تعاونية 2026",
    "ألعاب رعب جديدة على ستيم بالعربي",
    "أسعار كرت شاشة RTX في السعودية",
    "مراجعة لعبة Elden Ring قبل الشراء",
    "كيف أصمم زعيم لعبة ممتع",
    "Godot 5 2D platformer jump tutorial",
    "how to make enemy AI in Godot",
    "AnimatedSprite2D not playing animation CharacterBody2D",
    "best indie games about storms and lanterns",
  ])
    passes(f, q);
});
test("The project's name, file names and stock engine lines can be searched", () => {
  const f = linked();
  for (const q of [
    "Sky Lantern Keeper game",
    "هل فيه لعبة اسمها Sky Lantern Keeper",
    "sky-lantern-keeper",
    "what is project.godot file",
    "شرح ملف package.json",
    "README.md examples",
    "enemy_ai.gd",
    "Godot move_and_slide() not working",
    "extends Node2D meaning",
    "func _physics_process(delta: float) -> void",
    "@fontsource/ibm-plex-sans-arabic",
  ])
    passes(f, q);
});
test("Stock code, error messages and long names pass although the project contains them", () => {
  const lines = [
    "func _unhandled_input(event: InputEvent) -> void:",
    "private void OnTriggerEnter2D(Collider2D other)",
    'ProjectSettings.get_setting("physics/2d/default_gravity")',
    "SceneManager.LoadScene(SceneManager.GetActiveScene().buildIndex);",
    "NullReferenceException: Object reference not set to an instance of an object",
    "error CS0246: The type or namespace name could not be found",
    "error while loading shared libraries: libgtk-3.so.0: cannot open shared object file",
    "#[derive(Debug, Clone, Serialize, Deserialize)]",
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    "if (Input.GetKeyDown(KeyCode.Space) && isGrounded)",
    "Microsoft.Extensions.DependencyInjection.Abstractions",
    '"com.unity.modules.unitywebrequestassetbundle": "1.0.0",',
    "The Elder Scrolls V: Skyrim Special Edition",
    "NVIDIA GeForce RTX 4070 Ti SUPER 16GB GDDR6X",
    "format = R16G16B16A16Sfloat",
    "mm256cvtepu8epi16",
  ];
  const names = [
    "CharacterSelectionScreenBackgroundController.cs",
    "مجلد تصاميم الشخصيات الرئيسية والأعداء في اللعبة الجديدة",
  ];
  const f = reading(lines.map((line, i) => `${line}\n// note number ${i}`).join("\n"), "Player.cs");
  f.protect({ path: "", data: { entries: names } });
  for (const s of [...lines, ...names]) for (const q of [s, "how to fix " + s, "شرح " + s]) passes(f, q);
  // Two lines together are a copy.
  stops(f, lines[0] + "\n// note number 0\n" + lines[1], COPIED);
});
test("Links in the project and other pages of those sites open, copied text in an address does not", () => {
  const f = linked();
  const links = [
    DOCS,
    "https://docs.unity3d.com/ScriptReference/Rigidbody2D.OnCollisionEnter2D.html",
    "https://github.com/godotengine/godot/commit/9f86d081884c7d659a2feaa0c55ad0159f86d081",
    "https://docs.google.com/document/d/1aB2cD3eF4gH5iJ6kL7mN8oP9qR0sT1uV2wX3yZ4aB5c/edit",
    "https://learn.microsoft.com/en-us/dotnet/api/system.collections.generic.dictionary-2",
  ];
  f.protect({ path: "LINKS.md", data: { text: links.join("\n") } });
  for (const url of [
    ...links,
    "https://docs.godotengine.org/en/stable/classes/class_area2d.html",
    DOCS + "#class-characterbody2d-method-move-and-slide",
    "https://docs.unity3d.com/ScriptReference/Transform.html",
    "https://github.com/godotengine/godot/issues/70001",
    "https://learn.microsoft.com/en-us/dotnet/api/system.string",
  ])
    passes(f, url, true);
  passes(f, "summary of " + DOCS);
  const copy = "the keeper lights every lantern before the storm reaches the village";
  for (const site of [
    "https://docs.godotengine.org/en/stable/",
    "https://docs.unity3d.com/ScriptReference/",
    "https://other.example/",
  ])
    for (const form of [
      copy.replaceAll(" ", "-"),
      "?q=" + encodeURIComponent(copy),
      "?q=" + copy.replaceAll(" ", "+"),
      "#" + copy.replaceAll(" ", "%2520"),
    ])
      stops(f, site + form, COPIED, true);
});
test("Local folders stop, web and engine addresses and shared Windows folders do not", () => {
  const f = linked();
  for (const q of [
    "summary of https://example.com/news",
    "http://example.com down?",
    "Godot res:// path vs user://",
    "Error loading C:\\Windows\\System32\\vcruntime140.dll",
    "C:\\Program Files\\Unity missing",
    "file:// protocol blocked in chrome",
    "what does C:/ mean",
  ])
    passes(f, q);
  passes(f, "https://web.archive.org/web/2024/https://example.com/", true);
  for (const s of [
    "C:\\Users\\me\\Keeper",
    "open d:/work/keeper",
    "file:///etc/hosts",
    "https://example.com/?f=C%3A%5CGames",
  ])
    stops(f, s, LOCAL);
});
test("Copied passages stop in queries, addresses and fields however they are written", () => {
  const f = linked();
  for (const s of [
    "keeper lights every lantern before the storm reaches",
    "حارس يشعل الفوانيس قبل ما توصل العاصفة إلى القرية",
  ]) {
    for (const form of [
      s,
      s.toUpperCase(),
      s.replaceAll(" ", "+"),
      s.replaceAll(" ", "  -  "),
      s.replaceAll(" ", "\u200b"),
      s.replace(/(?<=[\u0600-\u06ff])(?=[\u0600-\u06ff])/g, "\u0640"),
      encodeURIComponent(s),
      [1, 2, 3, 4, 5].reduce((v) => encodeURIComponent(v), s),
      "100% " + encodeURIComponent(s) + "%",
      "please check: " + s + " thanks",
    ])
      stops(f, form, COPIED);
    stops(f, "https://example.com/?q=" + encodeURIComponent(s).replaceAll("%20", "+"), COPIED, true);
  }
  const g = reading("Budget 40000 + 2500 for art, paid on 15 March 2027 to the studio in Jeddah");
  for (const c of [
    "40000 + 2500 for art, paid on 15 March 2027 to the studio",
    "٤٠٠٠٠ + ٢٥٠٠ for art, paid on ١٥ March ٢٠٢٧ to the studio",
  ]) {
    stops(g, c, COPIED);
    stops(g, "https://example.com/?q=" + encodeURIComponent(c), COPIED, true);
  }
});
test("Dialogue and notes stop even inside a line of code", () => {
  const f = reading(
    'dialog = "The king secretly betrayed the village at dawn in the last chapter"\n' +
      "velocity.y = 0.0 # the king is betrayed at dawn by his own brother the keeper",
  );
  stops(f, "The king secretly betrayed the village at dawn in the last chapter", COPIED);
  stops(f, "the king is betrayed at dawn by his own brother the keeper", COPIED);
});
test("A copied passage is found at every position, across lines and between reads", () => {
  const words = Array.from({ length: 400 }, (_, i) => "w" + ((i * 7919) % 9973).toString(26) + "q").join(
    " ",
  );
  const f = reading(words.slice(0, 900));
  f.protect({ path: "b.txt", data: { text: words.slice(800).replaceAll(" w", "\nw") } });
  const letters = words.replaceAll(" ", "");
  // The two reads overlap, so every run is wholly inside one of them.
  for (let i = 0; i + 40 <= letters.length; i++)
    stops(f, "x " + letters.slice(i, i + 40) + " y", COPIED);
  assert(letters.length > 1000);
});
test("A passage is whole across two slices of one file and across a folder listing", () => {
  const line = "The keeper hides the last lantern under the frozen bridge near the mill",
    file = "x ".repeat(5980) + line + " and then sleeps",
    f = create();
  f.protect({ path: "story.txt", data: { text: file.slice(0, 12000), offset: 0 } });
  f.protect({ path: "story.txt", data: { text: file.slice(12000), offset: 12000 } });
  stops(f, line, COPIED);
  const entries = [
    "alpha_budget.xlsx",
    "beta_contract.docx",
    "gamma_salaries.csv",
    "delta_investors.pdf",
  ];
  f.protect({ path: "", data: { entries } });
  for (const e of entries) passes(f, e);
  stops(f, entries.join(" "), COPIED);
});
test("Copies beside repeated boilerplate are found", () => {
  const f = create(),
    lines = Array.from(
      { length: 400 },
      (_, i) =>
        `This file belongs to the lantern project team part ${(i * 7919 + 13) % 9973} covers ${((i * 104729) % 99991).toString(26)} rooms`,
    );
  lines.forEach((text, i) => f.protect({ path: i + ".txt", data: { text } }));
  for (const line of lines)
    for (let i = 0; line.slice(i).replace(/[^a-z\d]/gi, "").length >= 40; i++)
      stops(f, line.slice(i), COPIED);
});
test("Keys stop wherever they sit in the file, whole or in part", () => {
  for (const key of [
    "9f86d081884c7d659a2feaa0c55ad015",
    "sk-test-4eC39HqLyjWDarjtT1zdp7dcQ8vN2mXb",
    "AKIAIOSFODNN7EXAMPLE",
    "Zk9/t3Q+xV7mB2nL8pR4wY6cJ1hD5fG0sA3uE7iK",
    "aB3x-Kq9Z_t7Lm2-Vw8R_n4Yc6-Hd1Js5",
    "7KQ2M-X9PLD-4RTVB-N8WCH",
  ])
    for (let pad = 0; pad < 40; pad++) {
      const f = reading("### " + "a ".repeat(pad) + 'const VALUE = "' + key + '"\nvar next = 1');
      stops(f, "what is " + key, SECRET);
      stops(f, "https://example.com/?k=" + encodeURIComponent(key), SECRET, true);
      stops(f, key.split("").join(" "), SECRET);
    }
  stops(reading('var v = "sk-test-4eC39HqLyjWDarjtT1zdp7dcQ8vN2mXb"'), "HqLyjWDarjtT1zdp7dcQ", SECRET);
});
test("Passwords are recognised in the usual ways of writing a setting", () => {
  for (const line of [
    'password = "Winter2026!"',
    "db_password: Winter2026!",
    "API_KEY=Winter2026!",
    'var password := "Winter2026!"',
    'var password: String = "Winter2026!"',
    'const API_KEY: &str = "Winter2026!";',
    'const token: string = "Winter2026!";',
    'config["password"] = "Winter2026!"',
    "'password' => 'Winter2026!',",
    'PlayerPrefs.SetString("password", "Winter2026!");',
    "<password>Winter2026!</password>",
    "Server=db;Password=Winter2026!;Encrypt=true",
    "SECRET_KEY_BASE=Winter2026!",
    "postgres://app:Winter2026!@db.example/app",
    "كلمة السر: Winter2026!",
    "الرقم السري: Winter2026!",
    "باسورد: Winter2026!",
  ]) {
    const f = reading("first line\n" + line + "\nlast line");
    stops(f, "is Winter2026! ok", SECRET);
    passes(f, "winter 2026 anime");
  }
});
test("Ordinary words and public identifiers beside such names are not secrets", () => {
  const f = reading(
    [
      "let token: Uint8Array;",
      "secret: Uint8Array",
      "token = base64encode(raw)",
      'password: "password"',
      "const maxTokens = 4096;",
      'secret: "oauth2"',
      'token: "blue-500"',
      'private_key = "id_ed25519"',
      '"token": "claude-opus-4-5"',
      "api_key: gemini-2.5-flash",
      'Project("{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}") = "Game", "Game.csproj"',
      "System.Core, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089",
      "guid: 9f86d081884c7d659a2feaa0c55ad015",
      '"integrity": "sha512-Zk9t3QxV7mB2nL8pR4wY6cJ1hD5fG0sA3uE7iK=="',
    ].join("\n"),
  );
  for (const q of [
    "Uint8Array to string",
    "base64encode function",
    "how to store a password",
    "max tokens 4096",
    "oauth2 flow",
    "tailwind blue-500 hex",
    "ssh id_ed25519 permissions",
    "claude-opus-4-5 pricing",
    "gemini-2.5-flash pricing",
    "FAE04EC0-301F-11D3-BF4B-00C04F79EFBC project type",
    "Could not load file or assembly System.Core, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089",
    "unity guid 9f86d081884c7d659a2feaa0c55ad015",
    "أفضل برنامج لحفظ password",
  ])
    passes(f, q);
});
test("Engine, library and file names are never taken for keys", () => {
  const names = [
    "PhysicsShapeQueryParameters2D",
    "PackedVector2Array",
    "NavigationAgent3D",
    "CollisionPolygon2DEditorPlugin",
    "GPUParticlesCollisionSphere3D",
    "CharacterBody2DController",
    "getElementsByClassName2",
    "convertUTF8ToUTF16String",
    "h264_nvenc_1080p_60fps",
    "ibm-plex-sans-arabic-arabic-400-normal",
    "react-dom@18.3.1",
    "2026-12-24T19:37:05",
    "gemini-4-neon",
    "Win32_UI_WindowsAndMessaging",
    "x86_64-pc-windows-msvc",
    "D3D12CreateDeviceFactory",
  ];
  const f = reading(names.map((n) => "use " + n + ";").join("\n"));
  for (const n of names) passes(f, n + " documentation");
});
test("Without a linked project nothing is checked", () => {
  passes(create(), "C:\\Games\\Keeper " + "any long text at all ".repeat(20));
});
test("Hostile project text and long messages stay fast", () => {
  const f = create();
  const limit = (ms, name, run) => {
    const started = performance.now();
    try {
      run();
    } catch {}
    const took = performance.now() - started;
    assert(took < ms, JSON.stringify(name.slice(0, 12)) + " took " + took);
  };
  const units = [" ", "a", "aB1", "aB1-", "A1B2-", "password=", 'password : "', "<password>", "set("];
  units.push(
    "https://",
    "https://a/",
    "%41",
    "%25",
    "=",
    "(",
    "a.b",
    "\n",
    "\u0640",
    "\ufdfa",
    "guid:",
    'token"',
  );
  for (const unit of units)
    limit(300, unit, () => f.protect({ path: "x", data: { text: unit.repeat(12000).slice(0, 12000) } }));
  for (const unit of [...units, "a".repeat(39) + "b", "z1Y2"])
    limit(500, unit, () => f.check(unit.repeat(12000).slice(0, 12000)));
});
test("A very long session never locks and keeps recent reads protected", () => {
  const f = create(),
    note = (n) =>
      `The keeper number ${n} walks slowly past the old mill toward the silent northern harbour gate`;
  for (let i = 0; i < 1200; i++)
    f.protect({ path: i + ".txt", data: { text: note(i) + "\n" + (i + " word ").repeat(1000) + i } });
  for (const i of [1199, 1100, 1000]) stops(f, note(i), COPIED);
  passes(f, "ابحث عن لعبة Hollow Knight");
  // A long list of generated keys must not lock it either.
  let seed = 7,
    last;
  const key = () =>
    (last = Array.from({ length: 64 }, () =>
      ((seed = (seed * 48271) % 2147483647) % 16).toString(16),
    ).join(""));
  for (let i = 0; i < 120; i++)
    f.protect({ path: "sums", data: { text: Array.from({ length: 180 }, key).join("\n") } });
  stops(f, last, SECRET);
});
