# Launches KOOKIE (.gemini) - single AI bot: voice engine + system bridge + orb UI.
# Run: powershell -File start_bot.ps1
$ErrorActionPreference = 'SilentlyContinue'

# 1) services
$voicePy = "C:\Users\Krish\MasterAgent\.venv-voice\Scripts\python.exe"
$projDir = "C:\Users\Krish\MasterAgent\MasterAgent"
$bridge  = "C:\Users\Krish\.gemini\kookie-server.js"
$log     = "$env:TEMP\kenpachi"
New-Item -ItemType Directory -Force -Path $log | Out-Null

function Start-Detach([string]$exe, [string[]]$argList, [string]$cwd, [string]$out) {
    Start-Process -FilePath $exe -ArgumentList $argList -WorkingDirectory $cwd `
        -WindowStyle Hidden -RedirectStandardOutput $out -RedirectStandardError "$out.err" | Out-Null
}

try { $null = Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8766/health -TimeoutSec 3 } catch {
    if (Test-Path $voicePy) { Start-Detach $voicePy @('-m','voice_engine','serve') $projDir "$log\voice.log" }
}
try { $null = Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8765/ -Method POST -ContentType 'application/json' -Body '{"action":"ping"}' -TimeoutSec 3 } catch {
    if (Test-Path $bridge) { Start-Detach 'node' @($bridge) (Split-Path $bridge) "$log\bridge.log" }
}

# 2) orb UI (the one user-facing interface)
$orb = 'file:///C:/Users/Krish/.gemini/kookie-kenpachi-burst.html'
$flags = @('--new-window',"--app=$orb",
           '--autoplay-policy=no-user-gesture-required',
           '--use-fake-ui-for-media-stream',
           '--disable-features=PreloadMediaEngagementAutoplay,MediaEngagementBypassAutoplayPolicies')
$browsers = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
foreach ($b in $browsers) {
    if (Test-Path $b) { Start-Process $b -ArgumentList $flags; "Orb launched: $b"; break }
}

"Voice engine : http://127.0.0.1:8766 (warming ~20s on first launch)"
"Bridge       : http://127.0.0.1:8765"
