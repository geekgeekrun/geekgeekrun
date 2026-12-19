<#
.SYNOPSIS
  Builds the Windows installer for geekgeekrun-ui with the modern NSIS UI from nsis-modern-ui-demo.

.DESCRIPTION
  Replaces electron-builder's NSIS target: nsis-modern-ui-demo packages the same payload, under the
  same application identity (GUID, install directory, exe name, display name, shortcuts), so it can
  upgrade an existing electron-builder install in place.

  The artifact name follows the release convention the in-app updater expects
  (geekgeekrun-ui_<version>_x64_setup.exe: one .exe asset per GitHub release).

  The preferred CI flow downloads the self-contained prebuilt bundle published on the
  nsis-modern-ui-demo GitHub Release and passes it with -PrebuiltBundle (or NSIS_PREBUILT_BUNDLE)
  without -DemoRepo. The bundle is extracted to %TEMP% and its scripts/build.ps1 packages the
  installer without CMake/MSVC or a template repository checkout.

  This script only builds. It does not commit, tag or push, and it does not sign the installer.

.EXAMPLE
  ./scripts/build-nsis-installer.ps1 -SkipBuild -PrebuiltBundle C:\temp\nsis-modern-ui-prebuilt.zip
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
    # A nsis-modern-ui-demo checkout (branch geekgeekrun) or an extracted self-contained prebuilt
    # builder directory. Falls back to $env:NSIS_DEMO_REPO. Optional when -PrebuiltBundle points to
    # a self-contained bundle (zip or directory).
    [string] $DemoRepo = $env:NSIS_DEMO_REPO,
    # Precompiled bundle (scripts/prebuild.ps1 output; self-contained zip or directory). Defaults to
    # $env:NSIS_PREBUILT_BUNDLE, then <DemoRepo>\prebuilt\nsis-modern-ui-prebuilt.zip when present.
    # With a self-contained bundle no template checkout or C++ build is needed.
    [string] $PrebuiltBundle = $env:NSIS_PREBUILT_BUNDLE
)

$ErrorActionPreference = 'Stop'

function Step($name) { Write-Host "==> $name" -ForegroundColor Cyan }

$uiRoot = Split-Path -Parent $PSScriptRoot
$configPath = Join-Path $PSScriptRoot 'nsis-product.json'

$tempExtractDirs = New-Object 'System.Collections.Generic.List[string]'
function Remove-TempBuilderDirs {
    foreach ($dir in $tempExtractDirs) {
        if ($dir -and (Test-Path -LiteralPath $dir)) {
            Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
    $tempExtractDirs.Clear()
}

function Test-SelfContainedBuilderDir([string] $Dir) {
    if (-not (Test-Path -LiteralPath $Dir -PathType Container)) { return $false }
    return ((Test-Path -LiteralPath (Join-Path $Dir 'scripts\build.ps1')) -and
            (Test-Path -LiteralPath (Join-Path $Dir 'installer\installer.nsi')) -and
            (Test-Path -LiteralPath (Join-Path $Dir 'ui\skin')) -and
            (Test-Path -LiteralPath (Join-Path $Dir 'prebuilt\DuiInstaller.dll')))
}

function Find-SelfContainedBuilderRoot([string] $Dir) {
    if (Test-SelfContainedBuilderDir $Dir) { return (Resolve-Path -LiteralPath $Dir).Path }
    $markers = Get-ChildItem -LiteralPath $Dir -Filter 'prebuilt.json' -File -Recurse -ErrorAction SilentlyContinue
    foreach ($marker in $markers) {
        $candidate = Split-Path -Parent $marker.FullName
        if (Test-SelfContainedBuilderDir $candidate) { return $candidate }
    }
    return $null
}

function Expand-BuilderZip([string] $Zip) {
    $dest = Join-Path ([IO.Path]::GetTempPath()) ("geekgeekrun-nsis-builder-" + [guid]::NewGuid().ToString('N'))
    [void](New-Item -ItemType Directory -Force -Path $dest)
    $tempExtractDirs.Add($dest)
    try {
        Expand-Archive -LiteralPath $Zip -DestinationPath $dest -Force
    } catch {
        Remove-Item -LiteralPath $dest -Recurse -Force -ErrorAction SilentlyContinue
        throw
    }
    return $dest
}

$builderRoot = $null   # Self-contained prebuilt bundle root used as the build tree.
$repoRoot = $null      # nsis-modern-ui-demo git checkout used as the build tree.
$bundleOnly = $null    # Self-contained bundle path when no DemoRepo was given.

if ($DemoRepo) {
    if (-not (Test-Path -LiteralPath $DemoRepo)) {
        throw "nsis-modern-ui-demo path not found: $DemoRepo"
    }
    $resolvedDemo = (Resolve-Path -LiteralPath $DemoRepo).Path
    if (Test-SelfContainedBuilderDir $resolvedDemo) {
        $builderRoot = $resolvedDemo
    } elseif (Test-Path -LiteralPath (Join-Path $resolvedDemo 'scripts\build.ps1')) {
        # The product agreement and wording live on the demo checkout's geekgeekrun branch; master
        # carries the demo skin. Packaging from the wrong branch silently ships the demo terms.
        $demoBranch = (& git -C $resolvedDemo rev-parse --abbrev-ref HEAD 2>$null)
        if ($demoBranch -ne 'geekgeekrun') {
            throw "nsis-modern-ui-demo is on '$demoBranch', not 'geekgeekrun': git -C `"$resolvedDemo`" switch geekgeekrun"
        }
        $repoRoot = $resolvedDemo
    } else {
        throw "nsis-modern-ui-demo build script not found under: $resolvedDemo (expected scripts\build.ps1)"
    }
} elseif ($PrebuiltBundle) {
    if (-not (Test-Path -LiteralPath $PrebuiltBundle)) {
        throw "Prebuilt bundle not found: $PrebuiltBundle"
    }
    $bundleOnly = (Resolve-Path -LiteralPath $PrebuiltBundle).Path
} else {
    throw 'nsis-modern-ui-demo path or prebuilt bundle is required: pass -DemoRepo / -PrebuiltBundle or set NSIS_DEMO_REPO / NSIS_PREBUILT_BUNDLE'
}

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

try {
    if (-not $builderRoot -and -not $repoRoot) {
        if (Test-Path -LiteralPath $bundleOnly -PathType Container) {
            $found = Find-SelfContainedBuilderRoot $bundleOnly
            if (-not $found) {
                throw "Prebuilt bundle is not a self-contained builder and no -DemoRepo was provided: $bundleOnly"
            }
            $builderRoot = $found
        } else {
            $extracted = Expand-BuilderZip $bundleOnly
            $found = Find-SelfContainedBuilderRoot $extracted
            if (-not $found) {
                throw "Prebuilt bundle is not a self-contained builder and no -DemoRepo was provided: $bundleOnly"
            }
            $builderRoot = $found
        }
    }

    if ($builderRoot) {
        $demoBuild = Join-Path $builderRoot 'scripts\build.ps1'
        $prebuiltForBuild = $builderRoot
        $buildRoot = $builderRoot
        $artifactRoot = $builderRoot
    } else {
        $demoBuild = Join-Path $repoRoot 'scripts\build.ps1'
        $prebuiltForBuild = $PrebuiltBundle
        if (-not $prebuiltForBuild) {
            $defaultBundle = Join-Path $repoRoot 'prebuilt\nsis-modern-ui-prebuilt.zip'
            if (Test-Path -LiteralPath $defaultBundle) { $prebuiltForBuild = $defaultBundle }
        }
        if ($prebuiltForBuild) {
            if (-not (Test-Path -LiteralPath $prebuiltForBuild)) {
                throw "Prebuilt bundle not found: $prebuiltForBuild"
            }
            $prebuiltForBuild = (Resolve-Path -LiteralPath $prebuiltForBuild).Path
        }
        $buildRoot = $repoRoot
        $artifactRoot = $repoRoot
    }

    # CMake looks up CMakePresets.json in the current directory, so the demo build must run from its own
    # checkout (or extracted builder) rather than from this package.
    Push-Location $buildRoot
    try {
        $demoArgs = @{
            Payload        = $unpacked
            ProductConfig  = $runtimeConfig
            ProductVersion = $appVersion
            OutName        = $outName
            NoBaseline     = $true
            SkipTests      = $true
            AgreementPage  = $agreementPage
        }
        if ($prebuiltForBuild) { $demoArgs.PrebuiltBundle = $prebuiltForBuild }
        & $demoBuild @demoArgs
        if ($LASTEXITCODE) { throw 'Installer build failed' }

        $artifact = Join-Path $artifactRoot "dist\$outName"
        if (-not (Test-Path -LiteralPath $artifact)) { throw "Installer not found: $artifact" }

        $outDir = Join-Path $uiRoot 'dist'
        New-Item -ItemType Directory -Force $outDir | Out-Null
        $target = Join-Path $outDir $outName
        Copy-Item -LiteralPath $artifact -Destination $target -Force
    } finally {
        Pop-Location
    }
} finally {
    Remove-Item -LiteralPath $runtimeConfig -Force -ErrorAction SilentlyContinue
    Remove-TempBuilderDirs
}

$file = Get-Item -LiteralPath $target
Write-Host "Built $target ($([math]::Round($file.Length / 1MB, 2)) MB, $appVersion)" -ForegroundColor Green
$file.VersionInfo | Format-List ProductName, FileDescription, FileVersion, ProductVersion, CompanyName | Out-String | Write-Host
