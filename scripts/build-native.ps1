# Compiles native/KickBackHelper.cs with the C# compiler that ships with Windows (.NET Framework 4.x).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw "csc.exe sa nenašiel: $csc" }
$outDir = Join-Path $root 'native\bin'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
& $csc /nologo /optimize+ /target:exe /platform:x64 /out:"$outDir\KickBackHelper.exe" "$root\native\KickBackHelper.cs"
if ($LASTEXITCODE -ne 0) { throw "Kompilácia helpera zlyhala" }
Write-Host "Helper hotový: $outDir\KickBackHelper.exe"
