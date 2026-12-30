$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$bundle = Join-Path $PSScriptRoot 'dist'
$exe = Join-Path $PSScriptRoot 'node_modules/electron/dist/electron.exe'
$manifest = Join-Path $bundle 'package.json'
$saved = [IO.File]::ReadAllText($manifest)
$test = $saved | ConvertFrom-Json
$test.main = 'smoke.mjs'
$profile = Join-Path (Join-Path $root '.artifacts') ('桌面验收-' + [Guid]::NewGuid())
[void][IO.Directory]::CreateDirectory($profile)
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'smoke.mjs') -Destination (Join-Path $bundle 'smoke.mjs')
[IO.File]::WriteAllText($manifest, ($test | ConvertTo-Json))
try {
  foreach ($stage in 'create','reopen','restored') {
    $process = Start-Process -FilePath $exe -WindowStyle Hidden -PassThru -ArgumentList "`"$bundle`" --user-data-dir=`"$profile`" $stage"
    if (-not $process.WaitForExit(40000)) { Stop-Process -Id $process.Id; throw 'Electron smoke timeout' }
    $result = Get-Content -Raw -Encoding utf8 -LiteralPath (Join-Path $profile "smoke-$stage.json") | ConvertFrom-Json
    if (!$result.ok) { throw $result.error }
    $result | ConvertTo-Json
  }
} finally {
  [IO.File]::WriteAllText($manifest, $saved)
  Remove-Item -LiteralPath (Join-Path $bundle 'smoke.mjs')
}
