# Lists what this computer has and lacks for Meeting Room. It installs nothing and changes no setting. It never
# reads accounts, keys or meetings. It asks each tool for its version and, to see whether the folder can be
# written, creates one empty file and deletes it again.
#   powershell -NoProfile -ExecutionPolicy Bypass -File check.ps1
# Add -Json for a machine readable answer. The exit code is 0 when everything required is there and 1 when not.
param([switch]$Json)
$ErrorActionPreference = 'SilentlyContinue'
$rows = New-Object System.Collections.ArrayList
# State is ok, partly or missing. Optional parts that are absent are shown as a dash.
function Add-Row($Name, $Need, $State, $Detail) { [void]$rows.Add([pscustomobject]@{ name = $Name; need = $Need; state = $State; detail = "$Detail" }) }
function Select-State($Found) { if ($Found) { 'ok' } else { 'missing' } }
function Find-Tool($Name) {
  $dirs = @($env:PATH -split ';') + @("$env:USERPROFILE\.local\bin", "$env:LOCALAPPDATA\Programs\OpenAI\Codex\bin", "$env:LOCALAPPDATA\agy\bin", "$env:LOCALAPPDATA\Programs\muse", "$env:LOCALAPPDATA\Microsoft\WinGet\Links", "$env:ProgramFiles\nodejs", "$env:APPDATA\npm")
  foreach ($kind in 'exe', 'cmd') { foreach ($d in $dirs) { if ($d -and [IO.Path]::IsPathRooted($d)) { $p = Join-Path $d "$Name.$kind"; if (Test-Path -LiteralPath $p -PathType Leaf) { return $p } } } }
}
function Get-Version($Path) { if ($Path) { "$((& $Path --version 2>$null) | Select-Object -First 1)" -replace '[^\x20-\x7e]', '' } }

$build = [Environment]::OSVersion.Version.Build
Add-Row 'Windows' 'required' (Select-State ([Environment]::Is64BitOperatingSystem -and $build -ge 17763)) "build $build"
$webview = foreach ($k in 'HKLM:\SOFTWARE\WOW6432Node', 'HKLM:\SOFTWARE', 'HKCU:\SOFTWARE') { (Get-ItemProperty "$k\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}").pv }
$webview = $webview | Where-Object { $_ -and $_ -ne '0.0.0.0' } | Select-Object -First 1
Add-Row 'WebView2' 'required' (Select-State $webview) $webview
$sac = "$((Get-MpComputerStatus).SmartAppControlState)"
$stop = @()
if ($sac -eq 'On') { Add-Row 'Smart App Control' 'should not block' 'partly' 'on. Windows will probably block this unsigned app'; $stop += 'Smart App Control is on and will probably block this app' }
elseif ($sac -ne 'Off') { Add-Row 'Smart App Control' 'should not block' 'partly' "$(if ($sac) { $sac } else { 'state unknown' }). It may block this unsigned app later" }
else { Add-Row 'Smart App Control' 'should not block' 'ok' 'off' }

foreach ($t in @(@('Claude Code', 'claude'), @('Codex', 'codex'), @('Antigravity', 'agy'), @('Muse Code', 'muse'))) {
  $p = Find-Tool $t[1]; $v = Get-Version $p
  if (-not $p) { Add-Row $t[0] 'one of four' 'missing' '' }
  elseif (-not $v) { Add-Row $t[0] 'one of four' 'partly' "found but does not answer: $p" }
  else { Add-Row $t[0] 'one of four' 'ok' "$v, sign-in not checked, $p" }
}
$node = Find-Tool 'node'; $v = Get-Version $node
if (-not $node) { Add-Row 'Node.js' 'web search' 'missing' '' }
elseif ([int]($v -replace '^v(\d+).*', '$1') -lt 20) { Add-Row 'Node.js' 'web search' 'partly' "$v is too old, 20 or newer is needed" }
else { Add-Row 'Node.js' 'web search' 'ok' $v }
$browser = foreach ($r in $env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) { foreach ($x in 'Google\Chrome\Application\chrome.exe', 'Microsoft\Edge\Application\msedge.exe') { if ($r -and (Test-Path -LiteralPath (Join-Path $r $x))) { $x.Split('\')[1] } } }
Add-Row 'Chrome or Edge' 'web search' (Select-State $browser) (($browser | Select-Object -Unique) -join ', ')
Add-Row 'Browser tools' 'web search' (Select-State (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'browser\node_modules\playwright-core'))) ''

$ts = "$env:ProgramFiles\Tailscale\tailscale.exe"
if (-not (Test-Path -LiteralPath $ts)) { Add-Row 'Tailscale' 'phone' 'missing' '' }
else {
  $s = & $ts status --json 2>$null | Out-String | ConvertFrom-Json
  if ($s.BackendState -ne 'Running') { Add-Row 'Tailscale' 'phone' 'partly' 'installed, not connected' }
  elseif (-not $s.CertDomains) { Add-Row 'Tailscale' 'phone' 'partly' 'connected, HTTPS certificates are off' }
  else { Add-Row 'Tailscale' 'phone' 'ok' 'connected, HTTPS certificates are on' }
}
$python = @("$env:USERPROFILE\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe", "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe", "$env:ProgramFiles\Python312\python.exe") | Where-Object { (Test-Path -LiteralPath $_) -and (Test-Path -LiteralPath (Join-Path (Split-Path $_) 'python312.dll')) } | Select-Object -First 1
$hub = "$env:USERPROFILE\.cache\huggingface\hub\models--Systran--faster-whisper-small"; $ref = "$(Get-Content -LiteralPath "$hub\refs\main" -TotalCount 1)".Trim()
$model = $ref -and (Test-Path -LiteralPath "$hub\snapshots\$ref\model.bin")
$libs = Test-Path -LiteralPath (Join-Path $PSScriptRoot 'voice-runtime\faster_whisper')
$parts = @($python, $model, $libs | Where-Object { $_ }).Count
Add-Row 'Local dictation' 'dictation' $(if ($parts -eq 3) { 'ok' } elseif ($libs) { 'partly' } else { 'missing' }) $(if ($python) { "libraries: $libs, model: $([bool]$model), Python 3.12: $python" } else { "libraries: $libs, model: $([bool]$model), Python 3.12: False" })

$probe = Join-Path $PSScriptRoot ('.write-' + [guid]::NewGuid().ToString('N')); $writes = $false
try { [IO.File]::WriteAllText($probe, ''); $writes = $true; Remove-Item -LiteralPath $probe -Confirm:$false } catch {}
$old = Get-Process -Name 'Meeting Room' | Where-Object { $_.Path -and (Split-Path $_.Path) -ne $PSScriptRoot } | ForEach-Object { Split-Path $_.Path } | Select-Object -First 1
if ($old) { Add-Row 'Another copy' 'your choice' 'partly' "running from $old. Its meetings do not come along by themselves" }
$passing = @($env:TEMP, $env:TMP, "$env:LOCALAPPDATA\Temp", "$env:SystemRoot\Temp") | Where-Object { $_ -and "$PSScriptRoot\".StartsWith("$_\", [StringComparison]::OrdinalIgnoreCase) }
$synced = @($env:OneDrive, $env:OneDriveConsumer, $env:OneDriveCommercial) | Where-Object { $_ -and "$PSScriptRoot\".StartsWith("$_\", [StringComparison]::OrdinalIgnoreCase) }
if (-not $writes) { Add-Row 'This folder' 'required' 'missing' 'cannot be written. Move it out of protected folders such as Program Files' }
elseif ($synced) { Add-Row 'This folder' 'required' 'partly' 'inside OneDrive. Meetings would be uploaded'; $stop += 'move this folder out of OneDrive, or the meetings will be uploaded' }
elseif ($passing) { Add-Row 'This folder' 'required' 'partly' 'temporary. Windows may delete it together with the meetings'; $stop += 'move this folder to a place that stays, because Windows may delete temporary files and the meetings with them' }
else { Add-Row 'This folder' 'required' 'ok' '' }

$missing = @($rows | Where-Object { $_.need -eq 'required' -and $_.state -eq 'missing' } | ForEach-Object { $_.name })
if (-not ($rows | Where-Object { $_.need -eq 'one of four' -and $_.state -eq 'ok' })) { $missing += 'one of Claude Code, Codex, Antigravity or Muse Code' }
$ready = $missing.Count + $stop.Count -eq 0
if ($Json) { [pscustomobject]@{ ready = $ready; stopFirst = @($stop); missing = @($missing); items = $rows } | ConvertTo-Json -Depth 4; exit [int](-not $ready) }
$optional = 'web search', 'phone', 'dictation'
foreach ($r in $rows) {
  $mark = switch ($r.state) { 'ok' { 'OK' } 'partly' { 'PARTLY' } default { if ($r.need -in $optional -or $r.need -eq 'one of four') { '-' } else { 'MISSING' } } }
  $need = if ($r.need -in $optional) { "optional, $($r.need)" } else { $r.need }
  '{0,-8} {1,-18} {2,-22} {3}' -f $mark, $r.name, $need, $r.detail
}
''
foreach ($x in $stop) { "STOP FIRST: $x." }
if ($missing.Count) { 'NOT READY. Still needed: ' + ($missing -join ', ') }
elseif ($old -and -not $stop -and -not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'data'))) { 'READY. Another copy is running. If its meetings should come along, move them before you open this one: "older version" in AGENT.md or Start here.html.' }
elseif (-not $stop) { 'READY. Sign in to at least one provider tool, then open "Meeting Room.exe".' }
exit [int](-not $ready)
