# Updates a published version the way the app does it: the installer starts in
# silent mode while the old version is still closing. Runs on a throwaway
# Windows machine (release.yml), never on yours: it installs NoteCore and
# creates a database.
#
#   test-update.ps1 -Old <old setup.exe> -New <new setup.exe> -Expected <new notecore.exe>
param(
  [Parameter(Mandatory)] [string] $Old,
  [Parameter(Mandatory)] [string] $New,
  [Parameter(Mandatory)] [string] $Expected
)
$ErrorActionPreference = 'Stop'
$app = "$env:LOCALAPPDATA\Programs\NoteCore\notecore.exe"
$data = "$env:APPDATA\NoteCore"

function Wait-For([string] $What, [int] $Seconds, [scriptblock] $Test) {
  for ($i = 0; $i -lt $Seconds * 2; $i++) {
    if (& $Test) { Write-Host "ok: $What"; return }
    Start-Sleep -Milliseconds 500
  }
  throw "not seen after $Seconds s: $What"
}

Start-Process $Old -ArgumentList '/S' -Wait
Wait-For 'old version installed' 10 { Test-Path $app }
$before = (Get-FileHash $app).Hash

# The installers since 0.8.0 start the app themselves.
Get-Process notecore -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 1
$running = Start-Process $app -PassThru
Wait-For 'old version created its database' 30 { Test-Path "$data\notecore.db" }
Start-Sleep 2
if ($running.HasExited) { throw 'the old version closed by itself: nothing to test' }

$setup = Start-Process $New -ArgumentList '/S' -PassThru
Start-Sleep 3
Stop-Process -Id $running.Id -Force
if (-not $setup.WaitForExit(90000)) { throw 'the installer did not finish' }
Write-Host "installer exit code: $($setup.ExitCode)"

$after = (Get-FileHash $app).Hash
if ($after -eq $before) { throw 'the old version is still installed' }
if ($after -ne (Get-FileHash $Expected).Hash) { throw 'the installed file is not the new version' }
Write-Host 'ok: new version installed'
Wait-For 'new version started by the installer' 20 { Get-Process notecore -ErrorAction SilentlyContinue }
Start-Sleep 3
Get-ChildItem $data | Format-Table Name, Length
Get-Process notecore -ErrorAction SilentlyContinue | Stop-Process -Force
