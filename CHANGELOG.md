# Changelog

New features raise the middle number, fixes raise the last one. 1.0.0 is the first public release. [بالعربية](CHANGELOG.ar.md)

## 1.2.3 — 31 December 2026

- Distinguish stopped replies from failed replies in the participant list.

## 1.2.2 — 31 December 2026

- Keep the progress bar compact and Stop clickable while waiting for a reply or retrying one.

## 1.2.1 — 31 December 2026

- Drop files anywhere in the meeting to attach them to the draft, including while waiting for replies.
- Recheck unavailable Codex participants before sending or retrying. Keep the selected model and never resubmit a previous message automatically.

## 1.2.0 — 31 December 2026

- Attach any file without a fixed file size, extension or count limit. The originals live in data/attachments, separately from history.
- Read PDF text, Office documents and large text files from attachments and linked projects. Other formats offer byte ranges or visual previews when available. The model's context and the available disk space still apply.

## 1.1.0 — 28 December 2026

- Add Meta Muse with your own Muse Code subscription. Install Muse Code, run `muse login`, then refresh models in Settings → Accounts and choose Muse Code under Add participant.
- Meeting Room checks your subscription without sending a prompt. It ignores Meta API keys and turns Contributor mode off for these requests. Muse replies are text only, up to 1,024 output tokens, without browser access.
- Verified with the official Windows CLI while signed out and a simulated subscription for replies. A live subscriber's conversation has not been verified.

## 1.0.0 — 26 December 2026

- The first public version.
- Updates from inside the app. A dot on the Settings button shows that there is a new version, and "Update now" under Settings → Data downloads it, checks it, and opens the app again. Meetings and settings stay, and the previous version is kept.
- When it opens and once a day after that, the app asks the project page on GitHub for the latest version number. You can switch this off.

## 0.9.1 — 26 December 2026

- The guide, the setup notes for an AI assistant and the project page say where the folder should be, how to bring meetings along from an older version, and what to do without an assistant.
- The project page starts with how to download and start the app. Assistants that open the source find their own instructions in AGENTS.md.
- The check for missing parts warns about a temporary folder and about another copy that is running. It ends with an error code when something required is missing.
- An open discussion is described the same way everywhere: it ends by itself when nobody has anything to add, and you can stop it sooner.
- Building in a very long folder path stops at once with a clear message.

## 0.9.0 — 26 December 2026

- Open discussion. After their replies the participants talk to each other in turn, for as many rounds as you choose or until nobody has anything to add. It ends with an outcome. You can ask for the outcome or stop at any time.
- Models are shown with the name and number that their own tool reports. A reply, a vote and minutes keep the name of the model that wrote them.
- A thought cloud above a participant who is thinking, a check after a reply and a mark after a failure. These replace the grey and green dots.
- The line under the message box says how many calls to expect, or that there is no limit.
- A name with a version, such as Opus 5.6, keeps its order inside Arabic text, and an Arabic list item that starts with an English name is no longer reversed.
- The pointer no longer stays a resize arrow when the page is redrawn while a panel is being resized.

## 0.8.2 — 25 December 2026

- Exporting minutes, proposals and data from the desktop window asks where to save. The file used to land in Downloads without any sign.
- A message then names the file and opens its folder. A failed save is reported.

## 0.8.1 — 25 December 2026

- Stop also interrupts a page that is still loading, and a hanging model list no longer leaves a tool running.
- The model list is read without your Claude hooks, like the replies.
- A middle click on a link shows the address first as well.
- A hostile page can no longer send an oversized description of itself.
- More invisible characters are marked in the approval window.

## 0.8.0 — 25 December 2026

Security:

- Claude Code attached any file on the computer whose path followed an @ in the discussion, even inside a reply of another participant. That is switched off, together with its hooks.
- Codex had its own web search, image viewer and helpers beside the ones of the app. They are switched off.
- A passage that one participant read in a linked folder can no longer reach a website through another participant.
- The approval window spells out hidden characters and wraps long lines, so what you see is what is saved.

New:

- Delete a meeting from its options. Its text is also cleared from the file on disk.
- A notice before the history is full. All meetings together can take up to 7 MB.
- Links in replies open in your browser, after the whole address was shown.
- Exported files are named after the meeting and carry the date. New messages remember their day.

Fixed:

- Stop also ends tools that were installed through npm. They used to keep working.
- A participant who thinks for more than 200 seconds is no longer cut off.
- Without any installed tool, sending a message leads to the accounts page.
- Naming two participants at the start of a message is pointed out instead of dropping the second.
- Reply times, ratings and lists follow the Arabic direction. Larger touch areas on a phone.
- Versions and names such as v1.2.3 are no longer turned around inside Arabic text.
- A role set on one device is no longer erased by saving something else on the other.
- Windows itself and the whole user profile can no longer be linked as a project.
- Poll names in exports are written literally.
- A window that stopped answering can be closed with X.

## 0.7.0 — 24 December 2026

- Every message of the program is available in Arabic and English. The first start follows the language of Windows.
- Codex participants no longer load the MCP servers from your own Codex settings. Those could reach files and programs on the computer, and they made every request larger.
- SQLite is updated for a published security fix.
- Voice keys are stored under a new name in Windows Credential Manager. Older keys keep working.

## 0.6.1 — 24 December 2026

- A new computer is told which tools are missing, on the first screen and under Settings, Accounts.
- Tools are found right after installation without a restart, including those installed through npm.
- Missing local dictation is explained before the microphone is requested. Python 3.12 is accepted from its usual folder.
- A package for sharing, with an illustrated guide, a check for missing parts and instructions for an AI assistant.

## 0.6.0 — 24 December 2026

- Open the meetings from a phone over your own Tailscale network. Turn it on under Settings, Phone and pair each phone once with a code.
- The computer and the phone follow each other. Changes are merged instead of reported as conflicts, and drafts stay where they are.
- The phone's screen stays on during replies. A phone that disappears frees the meeting in under a minute.
- Better touch and keyboard behaviour on small screens.

## 0.5.1 — 24 December 2026

- With a linked project, ordinary searches for file names, engine functions and error messages are no longer refused. Links in the project open.
- Copied passages are recognised in any formatting, and short keys and passwords are recognised too. A single line of code is allowed.
- Long sessions no longer lose access to the project.

## 0.5.0 — 24 December 2026

- Web search uses Parallel first and falls back to Exa.
- The version is shown under Settings, Data and in the file properties.

## 0.4.0 — 23 December 2026

- Web search through Exa.

## 0.3.0 — 23 December 2026

- Browsing works in meetings that are linked to a project.

## 0.2.0 — 23 December 2026

- A separate browser for each participant, with a live view.

## 0.1.0 — 23 December 2026

- First Windows version.
