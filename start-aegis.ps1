param(
    [switch]$DefaultDemo
)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$venvPython = Join-Path (Split-Path -Parent $projectRoot) ".venv\Scripts\python.exe"

if (-not (Test-Path -LiteralPath $venvPython)) {
    throw "Virtual environment not found: $venvPython"
}

$corePrefix = "Set-Location -LiteralPath '$projectRoot';"
if ($DefaultDemo) {
    $corePrefix += " `$env:AEGIS_DEFAULT_STREAM='true';"
}
$coreCommand = $corePrefix + " & '$venvPython' -m uvicorn backend.core.main:app --host 127.0.0.1 --port 8000"
$dashboardCommand = "Set-Location -LiteralPath '$projectRoot'; & '$venvPython' -m http.server 5501 --directory frontend/dashboard"

Start-Process -FilePath "powershell.exe" -WindowStyle Normal -ArgumentList @(
    "-NoExit",
    "-ExecutionPolicy", "Bypass",
    "-Command", $coreCommand
)

Start-Process -FilePath "powershell.exe" -WindowStyle Normal -ArgumentList @(
    "-NoExit",
    "-ExecutionPolicy", "Bypass",
    "-Command", $dashboardCommand
)

if ($DefaultDemo) {
    $cvCommand = "Set-Location -LiteralPath '$projectRoot'; & '$venvPython' -m backend.cv.main --zone Z1 --core-url http://127.0.0.1:8000 --loop --display --conf 0.25"
    Start-Process -FilePath "powershell.exe" -WindowStyle Normal -ArgumentList @(
        "-NoExit",
        "-ExecutionPolicy", "Bypass",
        "-Command", $cvCommand
    )
}

Write-Host "Aegis Core and dashboard started. Open http://127.0.0.1:5501"
Write-Host "Leave the opened PowerShell windows running."
if ($DefaultDemo) { Write-Host "Default demo CV started for Z1." }
