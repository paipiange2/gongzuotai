param(
  [string]$Installer = '',
  [switch]$Keep
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$package = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $root 'package.json') | ConvertFrom-Json
if (-not $Installer) {
  $Installer = Join-Path $root (".artifacts\windows\paipiange-Setup-" + $package.version + "-x64.exe")
}
if (-not (Test-Path -LiteralPath $Installer)) { throw ("Installer not found: " + $Installer) }
$installerPath = (Resolve-Path -LiteralPath $Installer).Path
$hashPath = $installerPath + '.sha256'
if (-not (Test-Path -LiteralPath $hashPath)) { throw ('Installer checksum file not found: ' + $hashPath) }
$expectedHash = ((Get-Content -Raw -Encoding ASCII -LiteralPath $hashPath).Trim() -split '\s+')[0].ToLowerInvariant()
$actualHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $installerPath).Hash.ToLowerInvariant()
if (-not $expectedHash -or $expectedHash -ne $actualHash) { throw ('Installer SHA-256 mismatch: expected ' + $expectedHash + ', got ' + $actualHash) }
$tempRoot = Join-Path (Join-Path $root '.artifacts') ('installer-smoke-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
$installLeaf = ([char]0x5B89).ToString() + ([char]0x88C5).ToString() + ' ' + ([char]0x76EE).ToString() + ([char]0x5F55).ToString()
$installDir = Join-Path $tempRoot $installLeaf
$profile = Join-Path $tempRoot 'profile'
[void][IO.Directory]::CreateDirectory($profile)

$ws = New-Object -ComObject WScript.Shell
$originalPath = $env:PATH
$nodeExe = (Get-Command node -ErrorAction Stop).Source
$desktopDir = [Environment]::GetFolderPath('Desktop')
$programsDir = [Environment]::GetFolderPath('Programs')

function Get-ShortcutMap([string]$dir) {
  $map = @{}
  if (-not (Test-Path -LiteralPath $dir)) { return $map }
  Get-ChildItem -LiteralPath $dir -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
    try {
      $shortcut = $ws.CreateShortcut($_.FullName)
      $map[$_.FullName] = [string]$shortcut.TargetPath
    } catch { }
  }
  return $map
}

function Get-AppShortcuts([hashtable]$beforeDesktop, [hashtable]$beforePrograms, [hashtable]$afterDesktop, [hashtable]$afterPrograms, [string]$targetDir) {
  $prefix = $targetDir.TrimEnd('\').ToLowerInvariant()
  $found = @()
  foreach ($pair in @(@($beforeDesktop, $afterDesktop), @($beforePrograms, $afterPrograms))) {
    $before = $pair[0]
    $after = $pair[1]
    foreach ($key in $after.Keys) {
      if ($before.ContainsKey($key)) { continue }
      $target = [string]$after[$key]
      if ($target -and $target.ToLowerInvariant().StartsWith($prefix)) { $found += $key }
    }
  }
  return $found
}

function Get-UninstallEntries {
  $entries = @()
  $roots = @(
    'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall'
  )
  foreach ($regRoot in $roots) {
    Get-ChildItem -LiteralPath $regRoot -ErrorAction SilentlyContinue | ForEach-Object {
      $props = Get-ItemProperty -LiteralPath $_.PSPath -ErrorAction SilentlyContinue
      if ($props -and $props.DisplayName -and ($props.UninstallString -or $props.DisplayIcon -or $props.InstallLocation)) {
        $entries += [pscustomobject]@{
          DisplayName = [string]$props.DisplayName
          InstallLocation = [string]$props.InstallLocation
          UninstallString = [string]$props.UninstallString
          DisplayIcon = [string]$props.DisplayIcon
        }
      }
    }
  }
  return $entries
}

function Test-InstallEntry($entry, [string]$dir) {
  $normalized = $dir.TrimEnd('\').ToLowerInvariant()
  if ($entry.InstallLocation -and $entry.InstallLocation.TrimEnd('\').ToLowerInvariant() -eq $normalized) { return $true }
  foreach ($field in @($entry.UninstallString, $entry.DisplayIcon)) {
    $value = ([string]$field).Trim().Trim('"').ToLowerInvariant()
    if ($value.StartsWith($normalized + '\') -or $value.StartsWith($normalized + ',') -or $value -eq $normalized) { return $true }
  }
  return $false
}

function Wait-Path([string]$path, [int]$seconds) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    if (Test-Path -LiteralPath $path) { return $true }
    Start-Sleep -Milliseconds 400
  }
  return (Test-Path -LiteralPath $path)
}

function Stop-ProcessTree([int]$processId) {
  try { & taskkill.exe /PID $processId /T /F 2>$null | Out-Null } catch { }
  Start-Sleep -Milliseconds 800
}

function Invoke-Installer([string]$label) {
  $proc = Start-Process -FilePath $installerPath -ArgumentList @('/S', ("/D=" + $installDir)) -PassThru -Wait
  if ($proc.ExitCode -ne 0) { throw ($label + " installer exited with " + $proc.ExitCode) }
  $exeItem = Get-ChildItem -LiteralPath $installDir -Filter '*.exe' -ErrorAction SilentlyContinue | Where-Object { $_.Name -notlike 'Uninstall*' } | Select-Object -First 1
  if (-not $exeItem) { throw ($label + ' installed executable missing') }
  $exePath = Join-Path $installDir $exeItem.Name
  if (-not (Wait-Path $exePath 30)) { throw ($label + ' installed executable missing') }
  if (-not (Test-Path -LiteralPath (Join-Path $installDir 'resources\app.asar'))) { throw ($label + ' app.asar missing') }
  return $exePath
}

$result = [ordered]@{
  installer = $installerPath
  version = $package.version
  installDir = $installDir
  sha256Verified = $true
  notices = $false
  installedLaunch = $false
  installedVideo = $false
  upgraded = $false
  dataPreserved = $false
  uninstalled = $false
  profilePreserved = $false
  shortcutsRemoved = $false
  reinstalled = $false
  reinstalledLaunch = $false
  dataPreservedAfterReinstall = $false
  uninstalledAfterReinstall = $false
  shortcutsRemovedAfterReinstall = $false
}
$log = @()
$installedExe = $null
$installed = $false
$launchedAppId = $null
$uninstaller = $null

try {
  $desktopBefore = Get-ShortcutMap $desktopDir
  $programsBefore = Get-ShortcutMap $programsDir
  $entriesBefore = @(Get-UninstallEntries)

  Write-Host 'stage: install'
  $installedExe = Invoke-Installer 'install'
  $installed = $true
  $result.installedExe = $installedExe
  $uninstaller = Get-ChildItem -LiteralPath $installDir -Filter 'Uninstall*.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $uninstaller) { throw 'Uninstaller missing after install' }
  $result.uninstaller = $uninstaller.FullName

  $required = @(
    'resources\bin\ffmpeg.exe',
    'resources\bin\ffprobe.exe',
    'resources\fonts\NotoSansSC-VF.woff2',
    'resources\fonts\SourceHanSerifSC-Heavy.woff2',
    'resources\fonts\OFL.txt',
    'resources\ffmpeg-notices\LICENSE-ffmpeg.txt',
    'resources\ffmpeg-notices\README.txt',
    'resources\ffmpeg-notices\VERSION.txt',
    'resources\ffmpeg-notices\SOURCE-OFFER.txt'
  )
  foreach ($relative in $required) {
    if (-not (Test-Path -LiteralPath (Join-Path $installDir $relative))) { throw ('Installed file missing: ' + $relative) }
  }
  $offer = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $installDir 'resources\ffmpeg-notices\SOURCE-OFFER.txt')
  if ($offer -notmatch 'b08d7969c5' -or $offer -notmatch 'GPL') { throw 'FFmpeg source offer is incomplete' }
  $result.notices = $true

  $desktopAfter = Get-ShortcutMap $desktopDir
  $programsAfter = Get-ShortcutMap $programsDir
  $appShortcuts = @(Get-AppShortcuts $desktopBefore $programsBefore $desktopAfter $programsAfter $installDir)
  $result.shortcuts = $appShortcuts.Count
  if ($appShortcuts.Count -lt 2) { throw ('Expected desktop and start menu shortcuts, found ' + $appShortcuts.Count) }

  $entriesAfterInstall = @(Get-UninstallEntries)
  $matching = @($entriesAfterInstall | Where-Object { Test-InstallEntry $_ $installDir })
  if ($matching.Count -lt 1) { throw 'Uninstall registry entry missing after install' }
  $result.uninstallEntry = $matching[0].DisplayName

  Write-Host 'stage: launch installed app with isolated profile'
  $env:PATH = (Join-Path $env:SystemRoot 'System32') + ';' + $env:SystemRoot
  foreach ($name in @('DSH_HOME', 'NODE_PATH', 'NODE_OPTIONS', 'ELECTRON_RUN_AS_NODE', 'PAIPIANGE_FFMPEG_DIR', 'PAIPIANGE_FONTS_DIR')) {
    Remove-Item ('Env:' + $name) -ErrorAction SilentlyContinue
  }
  $result.sanitizedEnv = $true
  $launchArgs = '--user-data-dir="' + $profile + '"'
  $app = Start-Process -FilePath $installedExe -ArgumentList $launchArgs -WindowStyle Hidden -PassThru
  $launchedAppId = $app.Id
  $dbPath = Join-Path (Join-Path $profile 'workspace') 'paipiange.sqlite'
  $deadline = (Get-Date).AddSeconds(35)
  while ((Get-Date) -lt $deadline) {
    if (Test-Path -LiteralPath $dbPath) { break }
    if ($app.HasExited) { throw ('Installed app exited before creating data store, exit code ' + $app.ExitCode) }
    Start-Sleep -Milliseconds 500
  }
  if (-not (Test-Path -LiteralPath $dbPath)) {
    Stop-ProcessTree $app.Id
    throw 'Installed app did not create paipiange.sqlite in isolated profile'
  }
  Stop-ProcessTree $app.Id
  $launchedAppId = $null
  $result.installedLaunch = $true

  $markerPath = Join-Path $profile 'installer-smoke-marker.txt'
  Set-Content -LiteralPath $markerPath -Value ('profile-' + [Guid]::NewGuid().ToString('N')) -Encoding ASCII

  Write-Host 'stage: packaged video smoke using installed binaries'
  $env:PAIPIANGE_BROWSER_PATH = $installedExe
  $env:PAIPIANGE_RESOURCES_DIR = Join-Path $installDir 'resources'
  $videoOut = & $nodeExe (Join-Path $root 'desktop\video-smoke.mjs') 2>&1
  if ($LASTEXITCODE -ne 0) { throw ('Installed video smoke failed: ' + ($videoOut | Out-String)) }
  $videoJson = (($videoOut | Out-String).Trim().Split("`n") | Select-Object -Last 1) | ConvertFrom-Json
  if ($videoJson.codec -ne 'h264' -or $videoJson.width -ne 640 -or $videoJson.height -ne 360 -or $videoJson.frames -ne 12 -or $videoJson.audio -ne 'aac' -or -not $videoJson.narrationSrt -or -not $videoJson.cancelled) {
    throw ('Unexpected installed video smoke result: ' + ($videoOut | Out-String))
  }
  $result.installedVideo = $true
  $result.video = $videoJson

  Write-Host 'stage: upgrade in place'
  $installedExe = Invoke-Installer 'upgrade'
  if (-not (Test-Path -LiteralPath (Join-Path $installDir 'resources\ffmpeg-notices\SOURCE-OFFER.txt'))) { throw 'Upgrade lost FFmpeg notices' }
  if (-not (Test-Path -LiteralPath $dbPath)) { throw 'Upgrade removed isolated database' }
  if (-not (Test-Path -LiteralPath $markerPath)) { throw 'Upgrade removed isolated marker' }
  $result.upgraded = $true
  $result.dataPreserved = $true

  Write-Host 'stage: uninstall'
  $uninstallProc = Start-Process -FilePath $uninstaller.FullName -ArgumentList '/S' -PassThru -Wait
  if ($uninstallProc.ExitCode -ne 0) { throw ('Uninstaller exited with ' + $uninstallProc.ExitCode) }
  $uninstallDeadline = (Get-Date).AddSeconds(40)
  while ((Get-Date) -lt $uninstallDeadline) {
    if (-not (Test-Path -LiteralPath $installedExe)) { break }
    Start-Sleep -Milliseconds 500
  }
  if (Test-Path -LiteralPath $installedExe) { throw 'Installed executable remains after uninstall' }
  $result.uninstalled = $true

  if (-not (Test-Path -LiteralPath $dbPath)) { throw 'Uninstall removed isolated database' }
  if (-not (Test-Path -LiteralPath $markerPath)) { throw 'Uninstall removed isolated marker' }
  $result.profilePreserved = $true

  $entriesAfterUninstall = @(Get-UninstallEntries)
  $stillRegistered = @($entriesAfterUninstall | Where-Object { Test-InstallEntry $_ $installDir })
  if ($stillRegistered.Count -gt 0) { throw 'Uninstall registry entry remains after uninstall' }
  $remainingShortcuts = @($appShortcuts | Where-Object { Test-Path -LiteralPath $_ })
  if ($remainingShortcuts.Count -gt 0) { throw ('Shortcuts remain after uninstall: ' + ($remainingShortcuts -join ', ')) }
  $result.shortcutsRemoved = $true

  Write-Host 'stage: reinstall after uninstall'
  $installedExe = Invoke-Installer 'reinstall'
  $installed = $true
  $uninstaller = Get-ChildItem -LiteralPath $installDir -Filter 'Uninstall*.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $uninstaller) { throw 'Uninstaller missing after reinstall' }
  if (-not (Test-Path -LiteralPath $dbPath)) { throw 'Reinstall removed isolated database' }
  if (-not (Test-Path -LiteralPath $markerPath)) { throw 'Reinstall removed isolated marker' }
  $result.reinstalled = $true
  $result.dataPreservedAfterReinstall = $true

  $app = Start-Process -FilePath $installedExe -ArgumentList $launchArgs -WindowStyle Hidden -PassThru
  $launchedAppId = $app.Id
  Start-Sleep -Seconds 4
  if ($app.HasExited) { throw ('Reinstalled app exited unexpectedly with ' + $app.ExitCode) }
  Stop-ProcessTree $app.Id
  $launchedAppId = $null
  $result.reinstalledLaunch = $true

  Write-Host 'stage: uninstall after reinstall'
  $uninstallProc = Start-Process -FilePath $uninstaller.FullName -ArgumentList '/S' -PassThru -Wait
  if ($uninstallProc.ExitCode -ne 0) { throw ('Second uninstaller exited with ' + $uninstallProc.ExitCode) }
  $uninstallDeadline = (Get-Date).AddSeconds(40)
  while ((Get-Date) -lt $uninstallDeadline) {
    if (-not (Test-Path -LiteralPath $installedExe)) { break }
    Start-Sleep -Milliseconds 500
  }
  if (Test-Path -LiteralPath $installedExe) { throw 'Installed executable remains after second uninstall' }
  $result.uninstalledAfterReinstall = $true
  if (-not (Test-Path -LiteralPath $dbPath)) { throw 'Second uninstall removed isolated database' }
  if (-not (Test-Path -LiteralPath $markerPath)) { throw 'Second uninstall removed isolated marker' }
  $entriesAfterSecondUninstall = @(Get-UninstallEntries)
  $stillRegistered = @($entriesAfterSecondUninstall | Where-Object { Test-InstallEntry $_ $installDir })
  if ($stillRegistered.Count -gt 0) { throw 'Uninstall registry entry remains after second uninstall' }
  $remainingShortcuts = @($appShortcuts | Where-Object { Test-Path -LiteralPath $_ })
  if ($remainingShortcuts.Count -gt 0) { throw ('Shortcuts remain after second uninstall: ' + ($remainingShortcuts -join ', ')) }
  $result.shortcutsRemovedAfterReinstall = $true

  $result.ok = $true
} catch {
  $result.ok = $false
  $result.error = $_.Exception.Message
  if ($launchedAppId) { Stop-ProcessTree $launchedAppId }
  if ($installed -and $uninstaller -and (Test-Path -LiteralPath $uninstaller.FullName)) {
    try {
      Start-Process -FilePath $uninstaller.FullName -ArgumentList '/S' -PassThru -Wait | Out-Null
      Start-Sleep -Seconds 3
      if ($installedExe -and (Test-Path -LiteralPath $installedExe) -and (Test-Path -LiteralPath $uninstaller.FullName)) {
        Start-Process -FilePath $uninstaller.FullName -ArgumentList '/S' -PassThru -Wait | Out-Null
        Start-Sleep -Seconds 3
      }
    } catch { }
  }
} finally {
  Remove-Item Env:\PAIPIANGE_BROWSER_PATH -ErrorAction SilentlyContinue
  Remove-Item Env:\PAIPIANGE_RESOURCES_DIR -ErrorAction SilentlyContinue
  if ($originalPath) { $env:PATH = $originalPath }
  if (-not $Keep -and (Test-Path -LiteralPath $tempRoot)) {
    Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}

$result | ConvertTo-Json -Depth 6
if (-not $result.ok) { exit 1 }
