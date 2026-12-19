<#
.SYNOPSIS
  Builds the Windows installer for geekgeekrun-ui with the modern NSIS UI from nsismodern-ui-demo.

.DESCRIPTION
  Replaces electron-builder's NSIS target: nsis-modern-ui-demo packages the same payload, under the
  same application identity (GUID, install directory, exe name, display name, shortcuts), so it can
  upgrade an existing electron-builder install in place.

  The artifact name follows the release convention the in-app updater expects
  (geekgeekrun-ui_<version>_x64_setup.exe: one .exe asset per GitHub release).

  This script only builds. It does not commit, tag or push, and it does not sign the installer.

.EXAMPLE
  ./scripts/build-nsis-installer.ps1 -BumpVersion -DemoRepo D:\src\nsis-modern-ui-demo
  ./scripts/build-nsis-installer.ps1 -SkipBuild -DemoRepo D:\src\nsis-modern-ui-demo
  # -SkipBuild reuses an existing dist\win-unpacked.
#>
[CmdletBinding()]
param(
    # Bump the patch version of package.json (and build-info) before packaging.
    [switch] $BumpVersion,
    # Skip "npm run build:unpack": package the dist\win-unpacked that is already there.
    [switch] $SkipBuild,
    # Version to stamp into the installer instead of the one in package.json.
    [string] $Version,
    # Where nsis-modern-ui-demo is checked out. Falls back to $env:NSIS_DEMO_REPO.
    [string] $DemoRepo = $env:NSIS_DEMO_REPO
)

$ErrorActionPreference = 'Stop'

if (-not $DemoRepo) {
    throw 'nsis-modern-ui-demo path is required: pass -DemoRepo <path> or set NSIS_DEMO_REPO'
}

$uiRoot = Split-Path -Parent $PSScriptRoot
$configPath = Join-Path $PSScriptRoot 'nsis-product.json'
$demoBuild = Join-Path $DemoRepo 'scripts\build.ps1'
if (-not (Test-Path -LiteralPath $demoBuild)) {
    throw "nsis-modern-ui-demo build script not found: $demoBuild (pass -DemoRepo)"
}
# The product agreement and wording live on the demo checkout's geekgeekrun branch; master carries
# the demo skin. Packaging from the wrong branch silently ships the demo terms.
$demoBranch = (& git -C $DemoRepo rev-parse --abbrev-ref HEAD 2>$null)
if ($demoBranch -ne 'geekgeekrun') {
    throw "nsis-modern-ui-demo is on '$demoBranch', not 'geekgeekrun': git -C `"$DemoRepo`" switch geekgeekrun"
}

function Step($name) { Write-Host "==> $name" -ForegroundColor Cyan }

if ($BumpVersion) {
    Step 'Increasing the patch version'
    Push-Location $uiRoot
    try {
        & node --input-type=module --eval "import inc from './scripts/steps/increase-package-version.mjs'; await inc('patch')"
        if ($LASTEXITCODE) { throw 'Version bump failed' }
    } finally { Pop-Location }
}

$appVersion = if ($Version) { $Version } else {
    (Get-Content -LiteralPath (Join-Path $uiRoot 'package.json') -Raw -Encoding utf8 | ConvertFrom-Json).version
}
# NSIS VIProductVersion needs 3 or 4 numeric parts; a prerelease tag cannot be expressed there.
if ($appVersion -notmatch '^\d+\.\d+\.\d+$') {
    throw "Installer version must be x.y.z (got '$appVersion'); pass -Version if package.json has a prerelease tag"
}

$unpacked = Join-Path $uiRoot 'dist\win-unpacked'
if (-not $SkipBuild) {
    Step 'Building the unpacked app (npm run build:unpack)'
    Push-Location $uiRoot
    try {
        & npm run build:unpack
        if ($LASTEXITCODE) { throw 'npm run build:unpack failed' }
    } finally { Pop-Location }
}
$productExe = Join-Path $unpacked 'geekgeekrun.exe'
if (-not (Test-Path -LiteralPath $productExe)) {
    throw "geekgeekrun.exe not found in $unpacked (run without -SkipBuild)"
}

# The agreement page is built once in this repo and injected into the installer skin; the NSIS checkout
# must not keep a second copy of the terms (specs/008-product-agreement-page in nsis-modern-ui-demo).
$landingPageDir = (Resolve-Path -LiteralPath (Join-Path $uiRoot '..\landing-page')).Path
$agreementPage = Join-Path $landingPageDir 'dist\page.html'
Step 'Building the agreement page (@geekgeekrun/landing-page)'
Push-Location $uiRoot
try {
    & pnpm --filter '@geekgeekrun/landing-page' build
    if ($LASTEXITCODE) { throw 'landing-page build failed' }
} finally { Pop-Location }
if (-not (Test-Path -LiteralPath $agreementPage)) {
    throw "Agreement page not found: $agreementPage"
}

$outName = "geekgeekrun-ui_${appVersion}_x64_setup.exe"
Step "Packaging $outName"
# The uninstaller footer needs the build number and commit from build-info.json; merge them into a
# temporary product config so the checked-in nsis-product.json stays free of per-build values.
$buildInfoPath = Join-Path $uiRoot 'src\common\build-info.json'
$buildInfo = Get-Content -LiteralPath $buildInfoPath -Raw -Encoding utf8 | ConvertFrom-Json
if ($null -eq $buildInfo.buildVersion -or -not $buildInfo.buildHash) {
    throw "build-info.json is missing buildVersion/buildHash: $buildInfoPath"
}
$productConfig = Get-Content -LiteralPath $configPath -Raw -Encoding utf8 | ConvertFrom-Json
# The temp config lives in %TEMP%; relative paths in nsis-product.json (the installer / uninstaller
# icons) must be resolved against the checked-in config's folder before the NSIS build sees them.
foreach ($iconKey in 'icon', 'uninstallerIcon') {
    if (($productConfig.PSObject.Properties.Name -contains $iconKey) -and $productConfig.$iconKey -and
        -not [IO.Path]::IsPathRooted([string] $productConfig.$iconKey)) {
        $productConfig.$iconKey = (Resolve-Path -LiteralPath (Join-Path (Split-Path -Parent $configPath) $productConfig.$iconKey)).Path
    }
}
$productConfig | Add-Member -NotePropertyName buildVersion -NotePropertyValue $buildInfo.buildVersion -Force
$productConfig | Add-Member -NotePropertyName buildHash -NotePropertyValue $buildInfo.buildHash -Force
# Analytics config comes from the same CI-injected env vars as the app's Vite build. Never log the values.
$gtagMeasurementId = [string] $env:VITE_APP_GTAG_MEASUREMENT_ID
$gtagApiSecret = [string] $env:VITE_APP_GTAG_API_SECRET
$hasGtagId = -not [string]::IsNullOrWhiteSpace($gtagMeasurementId)
$hasGtagSecret = -not [string]::IsNullOrWhiteSpace($gtagApiSecret)
if ($hasGtagId -xor $hasGtagSecret) {
    throw 'VITE_APP_GTAG_MEASUREMENT_ID and VITE_APP_GTAG_API_SECRET must be set together (or both empty)'
}
if ($hasGtagId) {
    $productConfig | Add-Member -NotePropertyName gtagMeasurementId -NotePropertyValue $gtagMeasurementId.Trim() -Force
    $productConfig | Add-Member -NotePropertyName gtagApiSecret -NotePropertyValue $gtagApiSecret.Trim() -Force
}
$runtimeConfig = Join-Path ([IO.Path]::GetTempPath()) ("geekgeekrun-nsis-" + [guid]::NewGuid().ToString('N') + '.json')
$productConfig | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $runtimeConfig -Encoding utf8

# CMake looks up CMakePresets.json in the current directory, so the demo build must run from its own
# checkout rather than from this package.
Push-Location $DemoRepo
try {
    & $demoBuild -Payload $unpacked -ProductConfig $runtimeConfig -ProductVersion $appVersion -OutName $outName -NoBaseline -SkipTests -AgreementPage $agreementPage
    if ($LASTEXITCODE) { throw 'Installer build failed' }
} finally {
    Remove-Item -LiteralPath $runtimeConfig -Force -ErrorAction SilentlyContinue
    Pop-Location
}

$artifact = Join-Path $DemoRepo "dist\$outName"
if (-not (Test-Path -LiteralPath $artifact)) { throw "Installer not found: $artifact" }

$outDir = Join-Path $uiRoot 'dist'
New-Item -ItemType Directory -Force $outDir | Out-Null
$target = Join-Path $outDir $outName
Copy-Item -LiteralPath $artifact -Destination $target -Force

$file = Get-Item -LiteralPath $target
Write-Host "Built $target ($([math]::Round($file.Length / 1MB, 2)) MB, $appVersion)" -ForegroundColor Green
$file.VersionInfo | Format-List ProductName, FileDescription, FileVersion, ProductVersion, CompanyName | Out-String | Write-Host
