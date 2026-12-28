# Setting up Meeting Room for its user

You are helping a person who received this folder. Get Meeting Room running on their Windows computer with as little effort from them as possible. Talk to them in their language, in short plain sentences. Many are not developers.

## Rules

- Check first. Install only what is missing and wanted. Name one thing at a time and get a yes for it. Run the check again after each install.
- Use only the commands and pages below. If one fails, read that tool's official page before trying anything else. If your own settings block a command, give it to the person to paste.
- If `winget` is missing or fails, the person downloads from the maker: [Chrome](https://www.google.com/chrome/), [Edge](https://www.microsoft.com/edge), [Node.js](https://nodejs.org/en/download), [Tailscale](https://tailscale.com/download) or [Python 3.12](https://www.python.org/downloads/windows/).
- When Windows asks for permission, the person decides. Do not press it for them.
- Never ask for, type, read or store passwords, codes, API keys or the phone pairing code, in text or in a screenshot. The person signs in alone, in the window that the tool opens.
- Do not open or upload the `data` folder. It holds their meetings. Copy it only when they come from an older version, as part 5 says.
- Do not turn off Defender, SmartScreen, Smart App Control, the firewall or any policy. Do not change the files of this app.
- At the end say what works, what was left out and what you could not check.

## 1. Check

The app saves the meetings beside itself, so its folder needs a place that stays, such as `C:\Users\NAME\Meeting Room`. If you are the one who unzips it, ask where, and do not use a temporary folder, Downloads or OneDrive.

From this folder:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File check.ps1
```

`Bypass` applies to this one run and changes no setting. The check installs nothing. `READY` means the required parts and at least one provider tool are installed. It cannot see whether the person is signed in. The exit code is 0 for `READY` and 1 for everything else.

| Mark | Meaning |
| --- | --- |
| `OK` | Present |
| `-` | Absent and not required. One provider tool is enough and the rest is optional. Leave out what they do not want |
| `MISSING` | Required and absent |
| `PARTLY` | Present, but something is left. The same line says what |

What to do about them:

- **WebView2 is missing.** The window cannot open without it. With a yes: `winget install --id Microsoft.EdgeWebView2Runtime -e --source winget`
- **Windows is missing.** It is too old or 32-bit. The app cannot run here. Tell the person and stop.
- **Another copy** is running. They may have an older version of this app. Ask, and read "If they come from an older version" in part 5 before anything is opened.
- **Smart App Control** is `Eval` or unknown. Windows has not decided yet. Tell the person that it may block this unsigned app later, and go on.
- **A provider tool does not answer.** Have the person open it as in part 3 and read what it says.
- **Node.js** is too old: part 4. **Tailscale**: part 6. **Local dictation**: part 7. All three are optional.

`STOP FIRST` needs attention before anything else:

- **Smart App Control is on.** Windows will probably block this unsigned app, and there is no exception for one app. Tell the person now and stop. Turning it off is their own decision and may not be reversible, so do not suggest it.
- **The folder is in a temporary place or inside OneDrive.** Windows may delete temporary files and the meetings with them. OneDrive would upload them. If you unzipped or built it yourself and nobody has opened the app yet, put it in a place that stays: unzip or build it there, or ask the person to move the folder. Otherwise you are running inside this folder, so do not move it yourself. Ask the person to close you and this terminal window, move the whole folder (cut and paste, not copy) into their own folder under `C:\Users`, open you there and paste the same request again. The new session will not remember this one, so leave the other questions for it.

## 2. Browser

Signing in happens in a browser, and participants need Chrome or Edge to open sites. If the check finds neither, ask which one they want. Someone who has another browser and does not want web search can skip this.

```powershell
winget install --id Google.Chrome -e --source winget
```

```powershell
winget install --id Microsoft.Edge -e --source winget
```

## 3. Provider tools

Ask which subscription they have and install only that. Claude Code brings Claude, Codex brings GPT, Antigravity brings Gemini and Muse Code brings Muse. One is enough and can bring several models. If you are one of these tools yourself and the check does not list you, you are running inside another app. Meeting Room still needs the command line version.

**Claude Code**, for a paid Claude plan. The free plan does not include it. [Official page](https://code.claude.com/docs/en/setup)

```powershell
irm https://claude.ai/install.ps1 | iex
```

**Codex**, for a ChatGPT plan. Which plans include it changes, so check there. [Official page](https://github.com/openai/codex)

```powershell
irm https://chatgpt.com/codex/install.ps1 | iex
```

**Antigravity**, for a Google account. [Official page](https://antigravity.google/docs)

```powershell
irm https://antigravity.google/cli/install.ps1 | iex
```

**Muse Code**, for a [Muse Code subscription](https://dev.meta.ai/docs/muse-code/subscriptions). [Official page](https://dev.meta.ai/docs/muse-code)

```powershell
irm https://dev.meta.ai/install.ps1 | iex
```

For Muse, have the person run `muse login` privately in a fresh terminal and check that `muse usage` shows a subscription allowance. No API key. After sign-in, use Settings → Accounts → Refresh models, then Add participant → Muse Code. Its replies are text only, up to 1,024 output tokens, without browser access. Meeting Room sets Contributor mode off for its requests.

For the other providers, open the tool in its own window so the person can sign in. A window that you start does not know new tools by name yet, so use the full path and their home folder. For Codex:

```powershell
Start-Process powershell -WorkingDirectory $env:USERPROFILE -ArgumentList '-NoExit','-Command',"& '$env:LOCALAPPDATA\Programs\OpenAI\Codex\bin\codex.exe'"
```

For the others replace the path with `$env:USERPROFILE\.local\bin\claude.exe` or `$env:LOCALAPPDATA\agy\bin\agy.exe`. If a tool is somewhere else, use the path that the check prints. Tell the person to choose signing in with their own plan or personal account, not an API key or paid billing, unless they want that. Wait until they say it is done.

## 4. Web search

Participants search the web and open sites when Node.js 20 or newer is present. Discussion works without it.

```powershell
winget install --id OpenJS.NodeJS.LTS -e --source winget
```

## 5. Open it

Ask the person to double-click `Meeting Room.exe`. Do not start it from your shell, because that can hide the Windows warning that is theirs to decide on.

The app is not signed, so Windows may show a blue warning. You cannot vouch for it. It is as trustworthy as the person or page it came from. If they trust that, the choice is under "More info", then "Run anyway". If there is no such choice, stop and tell them.

In the app, **Settings, Accounts** (الإعدادات ← الحسابات) lists the models that each tool offers. If a tool shows 0 models, they are not signed in to it yet. After signing in, press "Refresh models" (تحديث النماذج). No restart is needed.

A first question to three participants uses three requests from their own subscriptions. Let them send it.

### If they come from an older version

Their meetings, settings and paired phones are in the `data` folder beside the old `Meeting Room.exe`. From 1.0.0 on the person updates inside the app under **Settings, Data** (الإعدادات ← البيانات) with "Update now" (حدّث الآن), and none of this is needed. A version before 1.0.0 has no such button, and a new version does not find its meetings by itself. Data from 0.6.0 and later has been tested. Do this before the new version is opened for the first time:

1. Ask which folder the old version is in, and say the path back to them before you copy. The `Another copy` line of the check is only a hint. It shows one copy that is running now, which may be a different one, and it never shows a closed one.
2. The person closes the old version. Do not end it for them.
3. The new version stays in a folder of its own, for example beside the old one. Do not unzip it over the old one.
4. Copy `data` without opening what is in it. The command stops if the old version is still open or the new folder already has meetings, and compares the copy at the end:

   ```powershell
   $old = 'OLD FOLDER'; $new = 'NEW FOLDER'
   if (Get-Process 'Meeting Room' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq "$old\Meeting Room.exe" }) { throw 'The old version is still open. Ask the person to close it.' }
   if (Test-Path -LiteralPath "$new\data") { throw 'The new version was opened before. Close it and rename its data folder to data-new first.' }
   Copy-Item -LiteralPath "$old\data" -Destination $new -Recurse -ErrorAction Stop
   if ((Get-FileHash -LiteralPath "$old\data\meetings.sqlite").Hash -ne (Get-FileHash -LiteralPath "$new\data\meetings.sqlite").Hash) { throw 'The copy is not complete.' }
   'Copied.'
   ```

5. If the old folder has `voice-runtime`, copy it in the same way.
6. The person opens the new version and looks whether their meetings are there. The old folder stays as it is until then. Deleting it is their decision.

A copy that has nothing to do with this may stay open. Each copy has its own meetings, so the person should work in one of them only.

## 6. Phone, optional

It works while the computer is on and the app is open.

1. The computer and the phone need Tailscale, signed in to the same account. On the phone it comes from the app store. On the computer use the command, then the person opens Tailscale from the Start menu and signs in:

   ```powershell
   winget install --id Tailscale.Tailscale -e --source winget
   ```

2. Before going on, show the person the computer's full name in Tailscale:

   ```powershell
   (& "$env:ProgramFiles\Tailscale\tailscale.exe" status --json | Out-String | ConvertFrom-Json).Self.DNSName
   ```

   With HTTPS certificates it is written in a public certificate log and cannot be removed later. If the check says that they are on already, the name may be in that log by now. If it contains a personal name, offer to change it now:

   ```powershell
   & "$env:ProgramFiles\Tailscale\tailscale.exe" set --hostname=NEW-NAME
   ```

3. On the [DNS page](https://console.tailscale.com/admin/dns) the person turns on MagicDNS, then HTTPS Certificates.
4. In the app they open **Settings, Phone** (الإعدادات ← الجوال), turn it on, press "Pair a phone" (ربط جوال) and scan the code with the phone's camera.

## 7. Local dictation, optional

It turns Arabic speech into text on the computer itself. It takes about 1 GB. Mention it in one sentence and go on only if they ask for it. It needs Python 3.12. If the check says `model: True`, the model is here already, so leave out the last two lines below. If the check already prints a Python path, use that path for `$py` and skip the first command.

```powershell
winget install --id Python.Python.3.12 -e --source winget --scope user
```

From this folder:

```powershell
$py = "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe"
if (-not (Test-Path $py)) { throw "Python 3.12 is not at $py" }
& $py -m pip install --target voice-runtime faster-whisper==1.2.1
$env:PYTHONPATH = "$PWD\voice-runtime"
& $py -c "from huggingface_hub import snapshot_download; snapshot_download('Systran/faster-whisper-small')"
```

Warnings about symbolic links or a missing HF token can be ignored. Run the check again. The other choices under **Settings, Voice** need no installation, only the person's own key for that service.

## If something fails

| What they see | Usual cause |
| --- | --- |
| The window does not open | WebView2 is missing. Install the Evergreen runtime from [Microsoft](https://developer.microsoft.com/microsoft-edge/webview2/) |
| Windows blocks the app and offers no way to continue | Smart App Control, or a policy of their workplace. Stop there |
| Their old meetings are not there | They are still in the `data` folder of the old version. See part 5 |
| 0 models for a tool | Not signed in. Open the tool once and sign in |
| Participants do not search the web | Node.js is missing or old, or `browser` was moved away from the app |
| Phone section shows an error | It names the cause. Usually HTTPS Certificates are off in Tailscale |
| "Usage limit" on a reply | The limit of that person's own subscription |
