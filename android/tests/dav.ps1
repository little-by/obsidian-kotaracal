# Runs on a Windows JDK without an emulator. Android supplies org.json in
# the real application. The pinned Android JSON jar is for JVM tests only.
[CmdletBinding()]
param(
    [string] $JsonJar,
    [switch] $DownloadTestJar,
    [switch] $Loopback,
    [string] $JavaHome = $env:JAVA_HOME
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (!$JavaHome) { throw 'Specify -JavaHome or set JAVA_HOME to a JDK directory.' }
$java = (Resolve-Path -LiteralPath (Join-Path $JavaHome 'bin/java.exe')).ProviderPath
$javac = (Resolve-Path -LiteralPath (Join-Path $JavaHome 'bin/javac.exe')).ProviderPath
$android = Split-Path -Parent $PSScriptRoot
$output = Join-Path $android 'build'
if (!(Test-Path -LiteralPath $output)) { New-Item -ItemType Directory -Path $output | Out-Null }
if ((Get-Item -LiteralPath $output).Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw 'Refusing to follow a redirected build output.'
}
$artifact = 'https://repo.maven.apache.org/maven2/com/vaadin/external/google/android-json/0.0.20131108.vaadin1/android-json-0.0.20131108.vaadin1.jar'
$digest = 'DFB7BAE2F404CFE0B72B4D23944698CB716B7665171812A0A4D0F5926C0FAC79'
if ($JsonJar -and $DownloadTestJar) { throw 'Use either -JsonJar or -DownloadTestJar.' }
if (!$JsonJar) {
    $JsonJar = Join-Path $output 'android-json-test.jar'
    if (!(Test-Path -LiteralPath $JsonJar)) {
        if (!$DownloadTestJar) { throw 'Supply -JsonJar or use -DownloadTestJar once to obtain Android JSON from Maven Central.' }
        Invoke-WebRequest -UseBasicParsing -Uri $artifact -OutFile $JsonJar -TimeoutSec 45
    }
}
$jar = (Resolve-Path -LiteralPath $JsonJar).ProviderPath
if ((Get-FileHash -LiteralPath $jar -Algorithm SHA256).Hash -ne $digest) { throw "Checksum mismatch for $artifact" }
$src = Join-Path $android 'app/src/main/java/app/kotaracal/mobile'
$tests = Join-Path $android 'app/src/test/java/app/kotaracal/mobile'
$sources = @(Get-ChildItem -File -LiteralPath $src -Filter '*Dav*.java' | ForEach-Object { $_.FullName })
$sources += @(Get-ChildItem -File -LiteralPath $src -Filter 'Dida*.java' | ForEach-Object { $_.FullName })
$suites = @('WebDavTest','CalDavClientTest','CalDavDocumentTest','CalDavSyncTest',
            'DidaClientTest','DidaDocumentTest','DidaSyncTest')
foreach ($suite in $suites) { $sources += Join-Path $tests "$suite.java" }
$sources += Join-Path $tests 'Interop.java'
if ($Loopback) { $sources += Join-Path $tests 'WebDavLoopbackTest.java' }
$classes = Join-Path $output 'dav-tests'
if (!(Test-Path -LiteralPath $classes)) { New-Item -ItemType Directory -Path $classes | Out-Null }
if ((Get-Item -LiteralPath $classes).Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw 'Refusing to follow a redirected test output.'
}
& $javac -encoding UTF-8 --release 8 -Xlint:-options -d $classes -classpath $jar @sources
if ($LASTEXITCODE -ne 0) { throw 'DAV test compilation failed.' }
foreach ($suite in $suites) {
    & $java -ea -classpath "$classes;$jar" "app.kotaracal.mobile.$suite"
    if ($LASTEXITCODE -ne 0) { throw "$suite failed." }
}
if ($Loopback) {
    # Trust the temporary server certificate only in this isolated JVM.
    $keytool = (Resolve-Path -LiteralPath (Join-Path $JavaHome 'bin/keytool.exe')).ProviderPath
    $key = Join-Path $classes ('test-' + [Guid]::NewGuid().ToString('N') + '.keystore')
    try {
        & $keytool -genkeypair -alias test -keystore $key -storetype PKCS12 -storepass loopback -keypass loopback `
            -keyalg RSA -keysize 2048 -validity 1 -dname 'CN=Loopback Test' -ext 'SAN=IP:127.0.0.1' -noprompt
        if ($LASTEXITCODE -ne 0) { throw 'Could not create a temporary loopback test certificate.' }
        & $java -ea "-Djavax.net.ssl.trustStore=$key" '-Djavax.net.ssl.trustStorePassword=loopback' `
            '-Djavax.net.ssl.trustStoreType=PKCS12' -classpath "$classes;$jar" app.kotaracal.mobile.WebDavLoopbackTest $key
        if ($LASTEXITCODE -ne 0) { throw 'DAV loopback test failed.' }
    } finally {
        if (Test-Path -LiteralPath $key -PathType Leaf) { Remove-Item -LiteralPath $key -Force }
    }
}
