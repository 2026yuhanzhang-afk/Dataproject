# 重新构建 Android 客户端（Windows PowerShell）
# 依赖（本包不内置 Android 构建链）：
#   JAVA_HOME、ANDROID_HOME，或项目根目录 .buildtools 下的 jdk / android\sdk
# 签名：
#   AIVESTOR_KEYSTORE、AIVESTOR_KS_PASS、AIVESTOR_KEY_PASS
# 产物：<项目根>\dist\aivestor-ly.apk
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$bt = Join-Path $root '.buildtools'

if ($env:JAVA_HOME) { $jdk = $env:JAVA_HOME }
else {
  $jdkDir = Get-ChildItem (Join-Path $bt 'jdk') -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $jdkDir) { throw '未找到 JDK：请设置 JAVA_HOME 或放置 .buildtools\jdk' }
  $jdk = $jdkDir.FullName
}

if ($env:ANDROID_HOME) { $sdk = $env:ANDROID_HOME }
else {
  $sdk = Join-Path $bt 'android\sdk'
  if (-not (Test-Path $sdk)) { throw '未找到 Android SDK：请设置 ANDROID_HOME 或放置 .buildtools\android\sdk' }
}

$b = Join-Path $sdk 'build-tools\34.0.0'
$jar = Join-Path $sdk 'platforms\android-34\android.jar'
$work = Join-Path $PSScriptRoot 'build'
$src = Join-Path $PSScriptRoot 'src\com\aivestor\ly\MainActivity.java'
$manifest = Join-Path $PSScriptRoot 'AndroidManifest.xml'
$res = Join-Path $PSScriptRoot 'res'
$ks = if ($env:AIVESTOR_KEYSTORE) { $env:AIVESTOR_KEYSTORE } else { Join-Path $PSScriptRoot 'aivestor.keystore' }
$ksPass = $env:AIVESTOR_KS_PASS
$keyPass = if ($env:AIVESTOR_KEY_PASS) { $env:AIVESTOR_KEY_PASS } else { $ksPass }
$outDir = Join-Path $root 'dist'
$apk = Join-Path $outDir 'aivestor-ly.apk'

if (-not $ksPass) { throw '请设置 AIVESTOR_KS_PASS（签名库密码）' }
New-Item -ItemType Directory -Force $outDir | Out-Null

Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$work\classes", "$work\dex" | Out-Null

& "$jdk\bin\javac.exe" -encoding UTF-8 -source 8 -target 8 -bootclasspath $jar -d "$work\classes" $src
if ($LASTEXITCODE -ne 0) { throw 'javac failed' }

$classes = (Get-ChildItem "$work\classes" -Recurse -Filter *.class | ForEach-Object { $_.FullName })
& "$b\d8.bat" --lib $jar --min-api 24 --release --output "$work\dex" $classes
if ($LASTEXITCODE -ne 0) { throw 'd8 failed' }

& "$b\aapt2.exe" compile --dir $res -o "$work\res.zip"
if ($LASTEXITCODE -ne 0) { throw 'aapt2 compile failed' }

& "$b\aapt2.exe" link -o "$work\unsigned.apk" -I $jar --manifest $manifest --min-sdk-version 24 --target-sdk-version 34 --version-code 2 --version-name 1.1.0 "$work\res.zip"
if ($LASTEXITCODE -ne 0) { throw 'aapt2 link failed' }

& "$jdk\bin\jar.exe" uf "$work\unsigned.apk" -C "$work\dex" classes.dex
& "$b\zipalign.exe" -f -p 4 "$work\unsigned.apk" "$work\aligned.apk"
if ($LASTEXITCODE -ne 0) { throw 'zipalign failed' }

if (-not (Test-Path $ks)) {
  & "$jdk\bin\keytool.exe" -genkeypair -keystore $ks -alias aivestor -keyalg RSA -keysize 2048 -validity 10000 -storepass $ksPass -keypass $keyPass -dname "CN=Aivestor LY, OU=IT, O=Aivestor, L=Shanghai, ST=Shanghai, C=CN" -noprompt
  if ($LASTEXITCODE -ne 0) { throw 'keytool failed' }
}

& "$b\apksigner.bat" sign --ks $ks --ks-pass "pass:$ksPass" --key-pass "pass:$keyPass" --out $apk "$work\aligned.apk"
if ($LASTEXITCODE -ne 0) { throw 'apksigner failed' }

& "$b\apksigner.bat" verify --print-certs $apk | Select-Object -First 2
Get-Item $apk | Select-Object Name, Length, LastWriteTime
