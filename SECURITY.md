# Security

Please report a vulnerability privately through **Security → Report a vulnerability** on this repository, not in a public issue. Include the version from Settings → Data and the steps. Leave out your `data` folder, keys and pairing codes.

This is a small project maintained in spare time, so there is no promised response time. Only the latest version receives fixes.

What the app is meant to protect:

- The meetings are served on `127.0.0.1` only, and requests from other web pages are refused.
- Phone access is off by default. It listens on a second local port that Tailscale forwards to, and accepts paired devices only.
- Linked folders are read only unless you choose otherwise. Every edit needs your approval on the exact change.
- Text that any participant has read from a linked folder since the app was opened is compared with what all of them send to websites. This stops copying by accident. It does not stop paraphrasing, other encodings, or quotes from before a restart.
- Claude Code is started without its tools, hooks and file attachments. Codex is started read only, without shell, its own web search, image viewer, hooks and your MCP servers. Antigravity is started in its own sandbox, and its other settings on your computer stay in effect.

- An update starts only from the app's own window. It comes from the releases of this repository over HTTPS, is compared with the checksum that GitHub lists, and has to start before anything is replaced. Your meetings are not part of it.

What it does not protect against:

- Other programs on this computer, including those of other Windows accounts. They can reach the local address like the app's own window does.
- Someone holding your unlocked paired phone.
- Another service that you publish under the same Tailscale name. Browsers send the phone's cookie to every port of a name.
- Someone who takes over this repository. Releases are not signed with a separate key, so the app would accept theirs.
- What the providers do with the questions you send them.

Meetings are stored unencrypted.
