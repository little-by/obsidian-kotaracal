# Windows, JDK 17+ and Android SDK Platform 36 / Build Tools 36.0.0.
# Builds an installable test APK. No network, Gradle, global keystore or system changes.
[CmdletBinding()]
param(
    [string] $SdkRoot = $env:ANDROID_HOME,
    [string] $Platform,
    [string] $BuildTools,
    [string] $JavaHome = $env:JAVA_HOME,
    [string] $DebugKeyPath
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Invoke-BuildTool([string] $Tool, [string[]] $Options) {
    & $Tool @Options
    if ($LASTEXITCODE -ne 0) { throw "Build failed in $Tool (exit $LASTEXITCODE)." }
}

if (!$SdkRoot) { $SdkRoot = $env:ANDROID_SDK_ROOT }
if (!$JavaHome) { throw 'Specify -JavaHome or set JAVA_HOME to the JDK directory.' }
if (!$SdkRoot -and (!$Platform -or !$BuildTools)) {
    throw 'Set ANDROID_HOME, supply -SdkRoot, or supply both -Platform and -BuildTools.'
}
if (!$Platform) { $Platform = Join-Path $SdkRoot 'platforms/android-36' }
if (!$BuildTools) { $BuildTools = Join-Path $SdkRoot 'build-tools/36.0.0' }
$platformJar = (Resolve-Path -LiteralPath (Join-Path $Platform 'android.jar')).ProviderPath
$tools = (Resolve-Path -LiteralPath $BuildTools).ProviderPath
$jdk = (Resolve-Path -LiteralPath (Join-Path $JavaHome 'bin')).ProviderPath
$stubs = Join-Path $tools 'core-lambda-stubs.jar'
$compiler = Join-Path $jdk 'javac.exe'
$java = Join-Path $jdk 'java.exe'
$pack = Join-Path $jdk 'jar.exe'
$keytool = Join-Path $jdk 'keytool.exe'
$aapt = Join-Path $tools 'aapt2.exe'
$d8 = Join-Path $tools 'lib/d8.jar'
$align = Join-Path $tools 'zipalign.exe'
$signer = Join-Path $tools 'lib/apksigner.jar'
$main = Join-Path $PSScriptRoot 'app/src/main'
$manifest = Join-Path $main 'AndroidManifest.xml'
$license = Join-Path $PSScriptRoot 'LICENSE'
$assets = @('index.html', 'mobile.css', 'mobile.js', 'tasks.js')
foreach ($file in @($platformJar, $stubs, $compiler, $java, $pack, $keytool, $aapt, $d8,
                     $align, $signer, $manifest, $license)) {
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing build input $file" }
}
$version = ([xml][IO.File]::ReadAllText($manifest)).manifest.versionName
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Unexpected manifest version.' }
$output = Join-Path $PSScriptRoot 'build'
$apk = Join-Path $output "KotaraCal-$version-debug.apk"
$key = Join-Path $output 'kotaracal-local-debug.keystore'
# A clean build can reuse an existing KotaraCal test signature without
# copying the private keystore into the checkout. External keys are read only.
if ($DebugKeyPath) {
    $inputKey = Get-Item -LiteralPath $DebugKeyPath -Force
    if ($inputKey -isnot [IO.FileInfo] -or $inputKey.LinkTarget -or !$inputKey.Length) {
        throw 'Supply an existing, non-linked KotaraCal debug keystore.'
    }
    $key = $inputKey.FullName
}
if (!(Test-Path -LiteralPath $output)) { New-Item -ItemType Directory -Path $output | Out-Null }
$writePaths = @($output, $apk)
if (!$DebugKeyPath) { $writePaths += $key }
foreach ($path in $writePaths) {
    if ((Test-Path -LiteralPath $path) -and ((Get-Item -Force -LiteralPath $path).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Refusing to follow a redirected build output.'
    }
}

# A newly created, private work directory keeps old .class files out of the APK.
$name = 'work-' + [guid]::NewGuid().ToString('N')
$work = (New-Item -ItemType Directory -Path (Join-Path $output $name)).FullName
try {
    $classes = Join-Path $work 'classes'
    $generated = Join-Path $work 'generated'
    $payload = Join-Path $work 'assets'
    $dex = Join-Path $work 'dex'
    foreach ($dir in @($classes, $generated, $payload, $dex)) {
        New-Item -ItemType Directory -Path $dir | Out-Null
    }
    $resources = Join-Path $work 'resources.zip'
    $jar = Join-Path $work 'classes.jar'
    $unsigned = Join-Path $work 'unsigned.apk'
    $aligned = Join-Path $work 'aligned.apk'
    $signed = Join-Path $work 'signed.apk'
    Copy-Item -LiteralPath $license -Destination (Join-Path $payload 'LICENSE')
    foreach ($asset in $assets) {
        $src = Join-Path $main "assets/$asset"
        if (!(Test-Path -LiteralPath $src -PathType Leaf)) { throw "Missing asset $asset" }
        Copy-Item -LiteralPath $src -Destination (Join-Path $payload $asset)
    }
    Invoke-BuildTool $aapt @('compile', '--dir', (Join-Path $main 'res'), '-o', $resources)
    Invoke-BuildTool $aapt @('link', '-I', $platformJar, '--manifest', $manifest, '--java', $generated,
        '-A', $payload, '-o', $unsigned, $resources)
    $sources = @(Get-ChildItem -File -Recurse -LiteralPath (Join-Path $main 'java'), $generated -Filter '*.java' |
        Sort-Object FullName | ForEach-Object { $_.FullName })
    Invoke-BuildTool $compiler (@('-encoding', 'UTF-8', '-Xlint:-options', '-source', '8', '-target', '8',
        '-bootclasspath', "$platformJar;$stubs", '-classpath', $classes, '-d', $classes) + $sources)
    foreach ($class in @('MainActivity', 'Reminder')) {
        if (!(Test-Path -LiteralPath (Join-Path $classes "app/kotaracal/mobile/$class.class") -PathType Leaf)) {
            throw "Missing manifest component $class"
        }
    }
    Invoke-BuildTool $pack @('--create', '--no-manifest', '--file', $jar, '-C', $classes, '.')
    Invoke-BuildTool $java @('-cp', $d8, 'com.android.tools.r8.D8', '--min-api', '26', '--lib',
        $platformJar, '--output', $dex, $jar)
    if (!(Test-Path -LiteralPath (Join-Path $dex 'classes.dex'))) { throw 'Missing classes.dex.' }
    Invoke-BuildTool $pack @('--update', '--no-manifest', '--file', $unsigned, '-C', $dex, '.')
    Invoke-BuildTool $align @('4', $unsigned, $aligned)

    # This deliberately uses conventional public debug credentials. The private
    # test key stays in ignored build/ for repeat installation on this machine.
    $alias = 'kotaracal-local-debug'
    if (!$DebugKeyPath -and !(Test-Path -LiteralPath $key)) {
        Invoke-BuildTool $keytool @('-genkeypair', '-alias', $alias, '-keystore', $key, '-storetype', 'PKCS12',
            '-storepass', 'android', '-keypass', 'android', '-keyalg', 'RSA', '-keysize', '2048',
            '-validity', '3650', '-dname', 'CN=KotaraCal Local Test', '-noprompt')
    }
    Invoke-BuildTool $java @('-jar', $signer, 'sign', '--ks', $key, '--ks-key-alias', $alias, '--ks-pass',
        'pass:android', '--key-pass', 'pass:android', '--v4-signing-enabled', 'false', '--out', $signed, $aligned)
    Invoke-BuildTool $java @('-jar', $signer, 'verify', '--verbose', '--min-sdk-version', '26', $signed)
    Invoke-BuildTool $align @('-c', '4', $signed)
    Copy-Item -LiteralPath $signed -Destination $apk -Force
    if ((Get-FileHash -LiteralPath $signed).Hash -ne (Get-FileHash -LiteralPath $apk).Hash) {
        throw 'APK copy verification failed.'
    }
    Get-FileHash -LiteralPath $apk -Algorithm SHA256 | Format-List Path, Hash
} finally {
    # Only clean the fresh UUID-named scratch directory created by this run.
    $expected = Join-Path (Resolve-Path -LiteralPath $output).ProviderPath $name
    if ($work -eq $expected -and (Resolve-Path -LiteralPath $work).ProviderPath -eq $expected -and
        !((Get-Item -LiteralPath $work).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Remove-Item -LiteralPath $work -Recurse -Force
    }
}
