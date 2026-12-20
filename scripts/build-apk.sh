#!/usr/bin/env bash
set -euo pipefail

# 湘韵·攸县碰胡 Android APK 一键签名打包脚本
# 产物：
#   releases/youxian-penghu.apk
#   releases/latest.json
#   /var/www/youxian-penghu-apk/{youxian-penghu.apk,latest.json,index.html}

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CLIENT_DIR="$ROOT_DIR/packages/client"
ANDROID_DIR="$CLIENT_DIR/android"
RELEASES_DIR="$ROOT_DIR/releases"
DEFAULT_KEYSTORE="$ROOT_DIR/deploy/keystore/youxian-release.jks"

SKIP_WEB_BUILD=0
SKIP_CAP_INSTALL=0
ALLOW_SAME_VERSION=0
CLI_VERSION=""
CLI_VERSION_CODE=""
MIN_SUPPORTED_VERSION_CODE="${MIN_SUPPORTED_VERSION_CODE:-1}"
FORCE_UPDATE="${FORCE_UPDATE:-false}"
DOWNLOAD_BASE_URL="${DOWNLOAD_BASE_URL:-https://youxianserver.petsanything.com/apk}"
EXPECTED_CERT_SHA256="${EXPECTED_CERT_SHA256:-ab5e7bfcf15aed7aa4c9a755035575c49edfe9f9259795cccf067b5ad2203618}"
CLI_NOTES=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-web-build)
      SKIP_WEB_BUILD=1
      shift
      ;;
    --skip-cap-install)
      SKIP_CAP_INSTALL=1
      shift
      ;;
    --allow-same-version)
      ALLOW_SAME_VERSION=1
      shift
      ;;
    --version)
      [[ $# -ge 2 ]] || { echo "[build-apk] --version requires a value" >&2; exit 1; }
      CLI_VERSION="$2"
      shift 2
      ;;
    --version-code)
      [[ $# -ge 2 ]] || { echo "[build-apk] --version-code requires a value" >&2; exit 1; }
      CLI_VERSION_CODE="$2"
      shift 2
      ;;
    --min-supported-version-code)
      [[ $# -ge 2 ]] || { echo "[build-apk] --min-supported-version-code requires a value" >&2; exit 1; }
      MIN_SUPPORTED_VERSION_CODE="$2"
      shift 2
      ;;
    --force-update)
      FORCE_UPDATE="true"
      shift
      ;;
    --download-base-url)
      [[ $# -ge 2 ]] || { echo "[build-apk] --download-base-url requires a value" >&2; exit 1; }
      DOWNLOAD_BASE_URL="$2"
      shift 2
      ;;
    --notes)
      [[ $# -ge 2 ]] || { echo "[build-apk] --notes requires a value" >&2; exit 1; }
      CLI_NOTES+=("$2")
      shift 2
      ;;
    -h|--help)
      cat <<'EOF'
Usage: ./scripts/build-apk.sh [options]

Options:
  --skip-web-build                     Skip npm build:shared && build:client
  --skip-cap-install                   Skip installing @capacitor/* packages
  --allow-same-version                 Allow versionCode <= published latest.json versionCode
  --version <ver>                      Override Android/Web versionName (default: auto patch bump from latest.json)
  --version-code <num>                 Override Android/Web versionCode (default: latest.json versionCode + 1)
  --min-supported-version-code <num>   minSupportedVersionCode in latest.json (default: 1)
  --force-update                       Set forceUpdate=true in latest.json
  --download-base-url <url>            Public base URL for downloadUrl in latest.json
  --notes <text>                       Release note line (repeatable)

Environment overrides:
  ANDROID_SDK_ROOT / ANDROID_HOME      Android SDK path (auto-detected if unset)
  JAVA_HOME                            JDK 17+ path (auto-detected if unset)
  KEYSTORE_PATH                        Path to release JKS/PKCS12 keystore
  KEYSTORE_PASSWORD                    Keystore password
  KEY_ALIAS                            Signing key alias
  KEY_PASSWORD                         Signing key password
  EXPECTED_CERT_SHA256                 Expected signing cert SHA-256 fingerprint for upgrade compatibility
  APP_VERSION / VERSION_CODE           Version overrides
EOF
      exit 0
      ;;
    *)
      echo "[build-apk] Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

log() {
  printf '\n[build-apk] %s\n' "$*"
}

fail() {
  printf '\n[build-apk] ERROR: %s\n' "$*" >&2
  exit 1
}

# 1. 自动探测 JAVA_HOME (需 JDK 17+)
detect_java() {
  if [[ -n "${JAVA_HOME:-}" && -x "$JAVA_HOME/bin/java" ]]; then
    return 0
  fi
  for candidate in \
    /usr/lib/jvm/java-17-openjdk-amd64 \
    /usr/lib/jvm/java-17-openjdk-arm64 \
    /usr/lib/jvm/java-21-openjdk-amd64 \
    /usr/lib/jvm/java-21-openjdk-arm64 \
    /usr/lib/jvm/default-java; do
    if [[ -x "$candidate/bin/java" ]]; then
      export JAVA_HOME="$candidate"
      return 0
    fi
  done
  if command -v java >/dev/null 2>&1; then
    local java_bin
    java_bin="$(readlink -f "$(command -v java)")"
    export JAVA_HOME="$(dirname "$(dirname "$java_bin")")"
    return 0
  fi
  fail "未找到 JDK 17+，请先安装 OpenJDK 17 或设置 JAVA_HOME。"
}

# 2. 自动探测 Android SDK
detect_android_sdk() {
  for candidate in \
    "${ANDROID_SDK_ROOT:-}" \
    "${ANDROID_HOME:-}" \
    /opt/android-sdk \
    /root/android-sdk \
    "${HOME:-/root}/android-sdk" \
    "${HOME:-/root}/Android/Sdk" \
    /usr/local/android-sdk; do
    if [[ -n "$candidate" && -d "$candidate/platforms" && -d "$candidate/build-tools" ]]; then
      export ANDROID_SDK_ROOT="$candidate"
      export ANDROID_HOME="$candidate"
      return 0
    fi
  done
  fail "未找到 Android SDK（需包含 platforms 与 build-tools），请安装至 /opt/android-sdk 或设置 ANDROID_SDK_ROOT。"
}

detect_java
detect_android_sdk

BUILD_TOOLS_DIR="$(find "$ANDROID_SDK_ROOT/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -n 1)"
[[ -n "$BUILD_TOOLS_DIR" && -d "$BUILD_TOOLS_DIR" ]] || fail "Android build-tools 未安装。"

export PATH="$JAVA_HOME/bin:$ANDROID_SDK_ROOT/platform-tools:$BUILD_TOOLS_DIR:$PATH"

JAVA_VER="$("$JAVA_HOME/bin/java" -version 2>&1 | head -n 1)"
log "环境检查通过"
echo "  JAVA_HOME        = $JAVA_HOME ($JAVA_VER)"
echo "  ANDROID_SDK_ROOT = $ANDROID_SDK_ROOT"
echo "  BUILD_TOOLS_DIR  = $BUILD_TOOLS_DIR"

command -v node >/dev/null 2>&1 || fail "未找到 node"
command -v npm >/dev/null 2>&1 || fail "未找到 npm"
command -v keytool >/dev/null 2>&1 || fail "未找到 keytool"
command -v unzip >/dev/null 2>&1 || fail "未找到 unzip"
command -v python3 >/dev/null 2>&1 || fail "未找到 python3"

# 3. 准备发布签名证书与严格单调递增版本号（三方单一真相源：Web / APK / latest.json）
KEYSTORE_PATH="${KEYSTORE_PATH:-$DEFAULT_KEYSTORE}"
KEYSTORE_PASSWORD="${KEYSTORE_PASSWORD:-youxian2026release}"
KEY_ALIAS="${KEY_ALIAS:-youxian-release}"
KEY_PASSWORD="${KEY_PASSWORD:-$KEYSTORE_PASSWORD}"

PKG_VERSION="$(node -e 'console.log(require(process.argv[1]).version || "1.0.0")' "$CLIENT_DIR/package.json")"

RESOLVED_VERSION_META="$(python3 - "$RELEASES_DIR/latest.json" "$PKG_VERSION" "$CLI_VERSION" "${APP_VERSION:-}" "$CLI_VERSION_CODE" "${VERSION_CODE:-}" "$ALLOW_SAME_VERSION" "$EXPECTED_CERT_SHA256" <<'PYEOF'
import json
import re
import sys
from pathlib import Path

latest_path = Path(sys.argv[1])
pkg_ver = sys.argv[2]
cli_ver = sys.argv[3]
env_ver = sys.argv[4]
cli_code = sys.argv[5]
env_code = sys.argv[6]
allow_same = sys.argv[7] == "1"
default_cert = sys.argv[8].strip().lower()

prev_ver = ""
prev_code = 0
prev_cert = default_cert

if latest_path.exists():
    data = json.loads(latest_path.read_text(encoding="utf-8"))
    prev_ver = str(data.get("version", "")).strip()
    prev_code = int(data.get("versionCode", 0))
    if data.get("signingCertSha256"):
        prev_cert = str(data["signingCertSha256"]).strip().lower()

def bump_patch(ver: str) -> str:
    m = re.match(r"^(\d+)\.(\d+)\.(\d+)$", ver)
    if not m:
        return "1.0.1"
    return f"{m.group(1)}.{m.group(2)}.{int(m.group(3)) + 1}"

if cli_code:
    code = int(cli_code)
elif env_code:
    code = int(env_code)
else:
    code = prev_code + 1 if prev_code > 0 else 1

if code <= 0:
    sys.stderr.write(f"[build-apk] ERROR: versionCode 必须为正整数，当前为 {code}\n")
    sys.exit(1)

if prev_code > 0 and code <= prev_code and not allow_same:
    sys.stderr.write(
        f"[build-apk] ERROR: versionCode ({code}) <= 已发布版本 ({prev_code})，"
        f"将导致真机无法触发自动更新或覆盖安装失败！请递增 versionCode 或显式传 --allow-same-version。\n"
    )
    sys.exit(1)

if cli_ver:
    ver = cli_ver.strip()
elif env_ver:
    ver = env_ver.strip()
elif prev_ver:
    ver = bump_patch(prev_ver)
else:
    ver = pkg_ver

if not re.match(r"^\d+\.\d+\.\d+$", ver):
    sys.stderr.write(f"[build-apk] ERROR: versionName 格式不合法（需为 X.Y.Z）：{ver}\n")
    sys.exit(1)

print(f"{ver}|{code}|{prev_ver}|{prev_code}|{prev_cert}")
PYEOF
)"

IFS='|' read -r APP_VERSION VERSION_CODE PREV_VERSION PREV_VERSION_CODE EXPECTED_CERT_SHA256 <<< "$RESOLVED_VERSION_META"
log "版本计划（三方同步注入 Web / APK / latest.json）"
echo "  上一版本        = ${PREV_VERSION:-<无>} (Build ${PREV_VERSION_CODE:-0})"
echo "  本次目标版本    = $APP_VERSION (versionCode=$VERSION_CODE)"
echo "  预期签名指纹    = $EXPECTED_CERT_SHA256"

if [[ ! -f "$KEYSTORE_PATH" ]]; then
  log "生成发布签名证书: $KEYSTORE_PATH"
  mkdir -p "$(dirname "$KEYSTORE_PATH")"
  keytool -genkeypair -noprompt \
    -storetype PKCS12 \
    -keystore "$KEYSTORE_PATH" \
    -alias "$KEY_ALIAS" \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -storepass "$KEYSTORE_PASSWORD" \
    -keypass "$KEY_PASSWORD" \
    -dname "CN=Xiangyun Youxian Penghu, OU=Mobile, O=Xiangyun Studio, L=Zhuzhou, ST=Hunan, C=CN"
else
  log "复用现有签名证书（确保真机无损覆盖升级）: $KEYSTORE_PATH"
fi

# 4. 构建最新前端产物（注入 VITE_APP_VERSION 与 VITE_APP_VERSION_CODE）
if [[ "$SKIP_WEB_BUILD" -eq 0 ]]; then
  log "构建共享包与前端产物 (VITE_APP_VERSION=$APP_VERSION VITE_APP_VERSION_CODE=$VERSION_CODE)"
  (cd "$ROOT_DIR" && npm run build:shared && VITE_APP_VERSION="$APP_VERSION" VITE_APP_VERSION_CODE="$VERSION_CODE" npm run build:client)
else
  log "跳过前端构建 (--skip-web-build)"
fi

[[ -f "$CLIENT_DIR/dist/index.html" ]] || fail "缺少前端构建产物: $CLIENT_DIR/dist/index.html"

# 5. 确保 Capacitor v6 依赖已安装（与 JDK 17 / Android SDK 34 匹配）
if [[ "$SKIP_CAP_INSTALL" -eq 0 ]]; then
  NEED_CAP_INSTALL="$(node -e '
    const pkg = require(process.argv[1]);
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    const missing = ["@capacitor/core", "@capacitor/cli", "@capacitor/android"].filter((k) => !deps[k]);
    console.log(missing.length > 0 ? "1" : "0");
  ' "$CLIENT_DIR/package.json")"

  if [[ "$NEED_CAP_INSTALL" == "1" ]]; then
    log "在 packages/client 中安装 Capacitor 6 依赖 (@capacitor/core, @capacitor/cli, @capacitor/android)"
    (cd "$ROOT_DIR" && npm --workspace=@youxian/client install --no-audit --no-fund @capacitor/core@^6.2.4 @capacitor/android@^6.2.4 && npm --workspace=@youxian/client install --save-dev --no-audit --no-fund @capacitor/cli@^6.2.4)
  fi
fi

# 6. 初始化 / 同步 Android 工程
if [[ ! -d "$ANDROID_DIR" ]]; then
  log "初始化 Capacitor Android 工程 (npx cap add android)"
  (cd "$CLIENT_DIR" && npx cap add android)
fi

log "同步前端静态资源至 Android 工程 (npx cap sync android)"
(cd "$CLIENT_DIR" && npx cap sync android)

# 7. 应用湘韵·攸县碰胡 Android 原生工程配置
APP_ID="com.xiangyun.youxianpenghu"
APP_NAME="湘韵·攸县碰胡"

log "配置 Android 清单、全屏样式、原生更新插件 AppUpdaterPlugin、图标与 Release 签名"

cat > "$ANDROID_DIR/local.properties" <<EOF
sdk.dir=$ANDROID_SDK_ROOT
EOF

umask 077
cat > "$ANDROID_DIR/keystore.properties" <<EOF
storeFile=$KEYSTORE_PATH
storePassword=$KEYSTORE_PASSWORD
keyAlias=$KEY_ALIAS
keyPassword=$KEY_PASSWORD
EOF
umask 022

python3 - "$CLIENT_DIR" "$ANDROID_DIR" "$APP_ID" "$APP_NAME" "$APP_VERSION" "$VERSION_CODE" <<'PYEOF'
import re
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

client_dir = Path(sys.argv[1])
android_dir = Path(sys.argv[2])
app_id = sys.argv[3]
app_name = sys.argv[4]
app_version = sys.argv[5]
version_code = int(sys.argv[6])

app_dir = android_dir / "app"
res_dir = app_dir / "src" / "main" / "res"

# --- 7.1 AndroidManifest.xml ---
manifest_path = app_dir / "src" / "main" / "AndroidManifest.xml"
ANDROID_NS = "http://schemas.android.com/apk/res/android"
ET.register_namespace("android", ANDROID_NS)
tree = ET.parse(manifest_path)
root = tree.getroot()

application = root.find("application")
if application is None:
    raise RuntimeError("AndroidManifest.xml missing <application>")

application.set(f"{{{ANDROID_NS}}}usesCleartextTraffic", "true")

for activity in application.findall("activity"):
    name = activity.get(f"{{{ANDROID_NS}}}name", "")
    if "MainActivity" in name:
        activity.set(f"{{{ANDROID_NS}}}screenOrientation", "sensorLandscape")
        activity.set(
            f"{{{ANDROID_NS}}}configChanges",
            "orientation|keyboardHidden|keyboard|screenSize|smallestScreenSize|locale|layoutDirection|fontScale|screenLayout|density|uiMode",
        )

existing_perms = {
    el.get(f"{{{ANDROID_NS}}}name")
    for el in root.findall("uses-permission")
}
for perm in (
    "android.permission.INTERNET",
    "android.permission.RECORD_AUDIO",
    "android.permission.MODIFY_AUDIO_SETTINGS",
    "android.permission.REQUEST_INSTALL_PACKAGES",
):
    if perm not in existing_perms:
        el = ET.SubElement(root, "uses-permission")
        el.set(f"{{{ANDROID_NS}}}name", perm)

existing_features = {
    el.get(f"{{{ANDROID_NS}}}name")
    for el in root.findall("uses-feature")
}
if "android.hardware.microphone" not in existing_features:
    feat = ET.SubElement(root, "uses-feature")
    feat.set(f"{{{ANDROID_NS}}}name", "android.hardware.microphone")
    feat.set(f"{{{ANDROID_NS}}}required", "false")

tree.write(manifest_path, encoding="utf-8", xml_declaration=True)
print("  [ok] AndroidManifest.xml updated (sensorLandscape + full configChanges + usesCleartextTraffic + RECORD_AUDIO/MODIFY_AUDIO_SETTINGS/REQUEST_INSTALL_PACKAGES)")

# --- 7.1b res/xml/file_paths.xml (FileProvider paths for in-app APK updater) ---
file_paths_xml = """<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <external-path name="my_images" path="." />
    <cache-path name="my_cache_images" path="." />
    <external-files-path name="updates" path="updates/" />
    <files-path name="internal_updates" path="updates/" />
</paths>
"""
xml_dir = res_dir / "xml"
xml_dir.mkdir(parents=True, exist_ok=True)
(xml_dir / "file_paths.xml").write_text(file_paths_xml, encoding="utf-8")
print("  [ok] res/xml/file_paths.xml updated (external-files-path updates/)")

# --- 7.2 strings.xml ---
strings_path = res_dir / "values" / "strings.xml"
strings_xml = f"""<?xml version='1.0' encoding='utf-8'?>
<resources>
    <string name="app_name">{app_name}</string>
    <string name="title_activity_main">{app_name}</string>
    <string name="package_name">{app_id}</string>
    <string name="custom_url_scheme">{app_id}</string>
</resources>
"""
strings_path.write_text(strings_xml, encoding="utf-8")
print("  [ok] strings.xml updated (湘韵·攸县碰胡)")

# --- 7.2b styles.xml & values-v28/styles.xml (fullscreen + transparent system bars + shortEdges cutout) ---
styles_xml = """<?xml version="1.0" encoding="utf-8"?>
<resources>

    <!-- Base application theme. -->
    <style name="AppTheme" parent="Theme.AppCompat.Light.DarkActionBar">
        <item name="colorPrimary">@color/colorPrimary</item>
        <item name="colorPrimaryDark">@color/colorPrimaryDark</item>
        <item name="colorAccent">@color/colorAccent</item>
        <item name="android:windowBackground">#120806</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:windowFullscreen">true</item>
        <item name="android:windowBackground">#120806</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
        <item name="android:background">@null</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">@drawable/splash</item>
        <item name="android:windowFullscreen">true</item>
        <item name="android:windowBackground">#120806</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
    </style>
</resources>
"""
(res_dir / "values" / "styles.xml").write_text(styles_xml, encoding="utf-8")

styles_v28_dir = res_dir / "values-v28"
styles_v28_dir.mkdir(parents=True, exist_ok=True)
styles_v28_xml = """<?xml version="1.0" encoding="utf-8"?>
<resources>

    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:windowFullscreen">true</item>
        <item name="android:windowBackground">#120806</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
        <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>
        <item name="android:background">@null</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">@drawable/splash</item>
        <item name="android:windowFullscreen">true</item>
        <item name="android:windowBackground">#120806</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
        <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>
    </style>
</resources>
"""
(styles_v28_dir / "styles.xml").write_text(styles_v28_xml, encoding="utf-8")
print("  [ok] styles.xml & values-v28/styles.xml updated (fullscreen + transparent bars + shortEdges cutout)")

# --- 7.3a AppUpdaterPlugin.java (native in-app APK updater with progress, SHA-256 verification & FileProvider installer) ---
pkg_rel = Path(*app_id.split("."))
java_pkg_dir = app_dir / "src" / "main" / "java" / pkg_rel
java_pkg_dir.mkdir(parents=True, exist_ok=True)

app_updater_java = f"""package {app_id};

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {{
    private static final String UPDATE_FILE_NAME = "youxian-penghu-update.apk";
    private static final int MAX_REDIRECTS = 5;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean downloading = new AtomicBoolean(false);
    private volatile File pendingApkFile;

    @PluginMethod
    public void getAppInfo(PluginCall call) {{
        try {{
            Context context = getContext();
            PackageManager pm = context.getPackageManager();
            PackageInfo info = pm.getPackageInfo(context.getPackageName(), 0);
            long versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? info.getLongVersionCode()
                : info.versionCode;

            JSObject ret = new JSObject();
            ret.put("versionName", info.versionName != null ? info.versionName : "1.0.0");
            ret.put("versionCode", versionCode);
            ret.put("packageName", context.getPackageName());
            call.resolve(ret);
        }} catch (Exception e) {{
            call.reject("GET_APP_INFO_FAILED", e);
        }}
    }}

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {{
        String rawUrl = call.getString("url");
        String expectedSha256 = call.getString("sha256", "");
        String version = call.getString("version", "");

        if (rawUrl == null || rawUrl.trim().isEmpty()) {{
            call.reject("INVALID_URL", "Missing APK download URL");
            return;
        }}
        final String downloadUrl = rawUrl.trim();
        if (!downloadUrl.startsWith("http://") && !downloadUrl.startsWith("https://")) {{
            call.reject("INVALID_URL", "Download URL must use http or https");
            return;
        }}
        final String normalizedExpected = expectedSha256 != null
            ? expectedSha256.trim().toLowerCase(Locale.US)
            : "";

        if (!downloading.compareAndSet(false, true)) {{
            call.reject("DOWNLOAD_IN_PROGRESS", "An update download is already running");
            return;
        }}

        executor.execute(() -> {{
            File partFile = null;
            try {{
                File updatesDir = resolveUpdatesDir();
                if (!updatesDir.exists() && !updatesDir.mkdirs()) {{
                    call.reject("STORAGE_ERROR", "Unable to create updates directory");
                    return;
                }}

                File targetFile = new File(updatesDir, UPDATE_FILE_NAME);
                partFile = new File(updatesDir, UPDATE_FILE_NAME + ".part");
                if (partFile.exists()) {{
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                }}

                HttpURLConnection conn = openConnectionWithRedirects(downloadUrl);
                int statusCode = conn.getResponseCode();
                if (statusCode != HttpURLConnection.HTTP_OK) {{
                    conn.disconnect();
                    call.reject("HTTP_ERROR", "Download failed with HTTP " + statusCode);
                    return;
                }}

                long totalBytes = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                    ? conn.getContentLengthLong()
                    : conn.getContentLength();

                emitProgress("downloading", 0L, totalBytes, 0);

                MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
                long downloadedBytes = 0L;
                int lastPercent = 0;
                long lastUnknownNotifyBytes = 0L;

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(partFile)) {{
                    byte[] buffer = new byte[16384];
                    int read;
                    while ((read = in.read(buffer)) != -1) {{
                        out.write(buffer, 0, read);
                        sha256.update(buffer, 0, read);
                        downloadedBytes += read;

                        if (totalBytes > 0) {{
                            int percent = (int) Math.min(100L, (downloadedBytes * 100L) / totalBytes);
                            if (percent > lastPercent) {{
                                lastPercent = percent;
                                emitProgress("downloading", downloadedBytes, totalBytes, percent);
                            }}
                        }} else if (downloadedBytes - lastUnknownNotifyBytes >= 131072L) {{
                            lastUnknownNotifyBytes = downloadedBytes;
                            emitProgress("downloading", downloadedBytes, -1L, 0);
                        }}
                    }}
                    out.flush();
                }} finally {{
                    conn.disconnect();
                }}

                long finalTotal = totalBytes > 0 ? totalBytes : downloadedBytes;
                emitProgress("verifying", downloadedBytes, finalTotal, 100);

                String actualSha256 = toHex(sha256.digest());
                if (!normalizedExpected.isEmpty() && !actualSha256.equals(normalizedExpected)) {{
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                    call.reject("SHA256_MISMATCH", "Downloaded APK failed SHA-256 verification");
                    return;
                }}

                if (targetFile.exists()) {{
                    //noinspection ResultOfMethodCallIgnored
                    targetFile.delete();
                }}
                if (!partFile.renameTo(targetFile)) {{
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                    call.reject("STORAGE_ERROR", "Failed to finalize downloaded APK");
                    return;
                }}
                partFile = null;
                pendingApkFile = targetFile;

                launchInstallerOrRequestPermission(targetFile, downloadedBytes, finalTotal, actualSha256, version, call);
            }} catch (Exception e) {{
                if (partFile != null && partFile.exists()) {{
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                }}
                call.reject("DOWNLOAD_FAILED", e.getMessage() != null ? e.getMessage() : "APK download failed", e);
            }} finally {{
                downloading.set(false);
            }}
        }});
    }}

    @PluginMethod
    public void installPendingApk(PluginCall call) {{
        File apkFile = pendingApkFile;
        if (apkFile == null || !apkFile.exists()) {{
            File fallback = new File(resolveUpdatesDir(), UPDATE_FILE_NAME);
            if (fallback.exists() && fallback.length() > 0) {{
                apkFile = fallback;
                pendingApkFile = fallback;
            }}
        }}
        if (apkFile == null || !apkFile.exists() || apkFile.length() == 0) {{
            call.reject("NO_PENDING_APK", "No downloaded update APK found");
            return;
        }}
        long size = apkFile.length();
        launchInstallerOrRequestPermission(apkFile, size, size, "", "", call);
    }}

    private void launchInstallerOrRequestPermission(
        final File apkFile,
        final long downloadedBytes,
        final long totalBytes,
        final String sha256,
        final String version,
        final PluginCall call
    ) {{
        Activity activity = getActivity();
        Context context = getContext();
        if (activity == null || context == null) {{
            call.reject("NO_ACTIVITY", "Activity is not available");
            return;
        }}

        activity.runOnUiThread(() -> {{
            try {{
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    && !context.getPackageManager().canRequestPackageInstalls()) {{
                    Intent permIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + context.getPackageName())
                    );
                    permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(permIntent);

                    JSObject ret = new JSObject();
                    ret.put("status", "permission_required");
                    ret.put("filePath", apkFile.getAbsolutePath());
                    if (!sha256.isEmpty()) ret.put("sha256", sha256);
                    if (!version.isEmpty()) ret.put("version", version);
                    call.resolve(ret);
                    return;
                }}

                emitProgress("installing", downloadedBytes, totalBytes, 100);

                Uri apkUri = FileProvider.getUriForFile(
                    context,
                    context.getPackageName() + ".fileprovider",
                    apkFile
                );
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(installIntent);

                JSObject ret = new JSObject();
                ret.put("status", "installing");
                ret.put("filePath", apkFile.getAbsolutePath());
                if (!sha256.isEmpty()) ret.put("sha256", sha256);
                if (!version.isEmpty()) ret.put("version", version);
                call.resolve(ret);
            }} catch (Exception e) {{
                call.reject("INSTALL_FAILED", e.getMessage() != null ? e.getMessage() : "Unable to launch installer", e);
            }}
        }});
    }}

    private File resolveUpdatesDir() {{
        Context context = getContext();
        File external = context.getExternalFilesDir("updates");
        if (external != null) {{
            return external;
        }}
        return new File(context.getFilesDir(), "updates");
    }}

    private HttpURLConnection openConnectionWithRedirects(String initialUrl) throws Exception {{
        String currentUrl = initialUrl;
        for (int i = 0; i <= MAX_REDIRECTS; i++) {{
            URL url = new URL(currentUrl);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", "YouxianPenghuUpdater/1.0");
            conn.setRequestProperty("Accept", "application/vnd.android.package-archive,*/*");
            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                || code == HttpURLConnection.HTTP_MOVED_TEMP
                || code == HttpURLConnection.HTTP_SEE_OTHER
                || code == 307
                || code == 308) {{
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.isEmpty()) {{
                    throw new IllegalStateException("Redirect without Location header");
                }}
                currentUrl = new URL(url, location).toString();
                continue;
            }}
            return conn;
        }}
        throw new IllegalStateException("Too many redirects while downloading APK");
    }}

    private void emitProgress(String phase, long downloadedBytes, long totalBytes, int percent) {{
        JSObject data = new JSObject();
        data.put("phase", phase);
        data.put("downloadedBytes", downloadedBytes);
        data.put("totalBytes", totalBytes);
        data.put("percent", percent);
        notifyListeners("updateProgress", data);
    }}

    private static String toHex(byte[] bytes) {{
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {{
            sb.append(String.format(Locale.US, "%02x", b & 0xff));
        }}
        return sb.toString();
    }}
}}
"""
(java_pkg_dir / "AppUpdaterPlugin.java").write_text(app_updater_java, encoding="utf-8")
print("  [ok] AppUpdaterPlugin.java generated (getAppInfo + downloadAndInstall + installPendingApk + SHA-256 + FileProvider)")

# --- 7.3b MainActivity.java (registerPlugin(AppUpdaterPlugin) + immersive fullscreen + cutout shortEdges + keep screen on + RECORD_AUDIO WebChromeClient + mixed content) ---
main_activity_path = java_pkg_dir / "MainActivity.java"
main_activity_java = f"""package {app_id};

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.Arrays;

public class MainActivity extends BridgeActivity {{
    private PermissionRequest pendingAudioPermissionRequest;
    private ActivityResultLauncher<String[]> audioPermissionLauncher;
    private boolean chromeClientInstalled = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {{
        registerPlugin(AppUpdaterPlugin.class);
        audioPermissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestMultiplePermissions(),
            results -> {{
                PermissionRequest req = pendingAudioPermissionRequest;
                pendingAudioPermissionRequest = null;
                if (req == null) {{
                    return;
                }}
                Boolean micGranted = results.get(Manifest.permission.RECORD_AUDIO);
                boolean hasMic = Boolean.TRUE.equals(micGranted) ||
                    ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                        == PackageManager.PERMISSION_GRANTED;
                if (hasMic) {{
                    req.grant(req.getResources());
                }} else {{
                    req.deny();
                }}
            }}
        );
        super.onCreate(savedInstanceState);
        installNativeBackBridge();
        applyImmersiveFullscreen();
        configureWebView();
        installAudioPermissionBridge();
    }}

    private void installNativeBackBridge() {{
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {{
            @Override
            public void handleOnBackPressed() {{
                WebView webView = MainActivity.this.bridge == null ? null : MainActivity.this.bridge.getWebView();
                if (webView == null) {{
                    finish();
                    return;
                }}
                webView.evaluateJavascript(
                    "(function(){{try{{return window.__youxianHandleNativeBack ? Boolean(window.__youxianHandleNativeBack()) : false;}}catch(e){{return false;}}}})();",
                    value -> {{
                        if (!"true".equals(value)) {{
                            runOnUiThread(() -> finish());
                        }}
                    }}
                );
            }}
        }});
    }}

    @Override
    public void onStart() {{
        super.onStart();
        applyImmersiveFullscreen();
        configureWebView();
    }}

    @Override
    public void onResume() {{
        super.onResume();
        applyImmersiveFullscreen();
    }}

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {{
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {{
            applyImmersiveFullscreen();
        }}
    }}

    private void installAudioPermissionBridge() {{
        if (chromeClientInstalled || this.bridge == null) {{
            return;
        }}
        WebView webView = this.bridge.getWebView();
        if (webView == null) {{
            return;
        }}
        chromeClientInstalled = true;
        webView.setWebChromeClient(new BridgeWebChromeClient(this.bridge) {{
            @Override
            public void onPermissionRequest(final PermissionRequest request) {{
                String[] resources = request.getResources();
                boolean wantsAudio = resources != null &&
                    Arrays.asList(resources).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
                if (!wantsAudio) {{
                    super.onPermissionRequest(request);
                    return;
                }}
                runOnUiThread(() -> {{
                    boolean granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.M ||
                        ContextCompat.checkSelfPermission(
                            MainActivity.this,
                            Manifest.permission.RECORD_AUDIO
                        ) == PackageManager.PERMISSION_GRANTED;
                    if (granted) {{
                        request.grant(resources);
                        return;
                    }}
                    if (pendingAudioPermissionRequest != null) {{
                        pendingAudioPermissionRequest.deny();
                    }}
                    pendingAudioPermissionRequest = request;
                    audioPermissionLauncher.launch(new String[] {{
                        Manifest.permission.RECORD_AUDIO,
                        Manifest.permission.MODIFY_AUDIO_SETTINGS
                    }});
                }});
            }}
        }});
    }}

    private void applyImmersiveFullscreen() {{
        Window window = getWindow();
        if (window == null) {{
            return;
        }}
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WindowCompat.setDecorFitsSystemWindows(window, false);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {{
            WindowManager.LayoutParams attributes = window.getAttributes();
            attributes.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(attributes);
        }}

        View decorView = window.getDecorView();
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(window, decorView);
        if (controller != null) {{
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }}
    }}

    private void configureWebView() {{
        if (this.bridge == null) {{
            return;
        }}
        WebView webView = this.bridge.getWebView();
        if (webView == null) {{
            return;
        }}
        webView.setBackgroundColor(0xFF120806);
        WebSettings settings = webView.getSettings();
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setDomStorageEnabled(true);
    }}

    @Override
    public void onDestroy() {{
        PermissionRequest request = pendingAudioPermissionRequest;
        pendingAudioPermissionRequest = null;
        if (request != null) {{
            try {{
                request.deny();
            }} catch (RuntimeException ignored) {{
                // WebView may already have torn down the request during Activity destruction.
            }}
        }}
        super.onDestroy();
    }}
}}
"""
main_activity_path.write_text(main_activity_java, encoding="utf-8")
print("  [ok] MainActivity.java configured (AppUpdaterPlugin + immersive fullscreen + shortEdges + KEEP_SCREEN_ON + RECORD_AUDIO bridge)")

# --- 7.4 Launcher Icons from public/icon.svg ---
svg_path = client_dir / "public" / "icon.svg"
if svg_path.exists():
    from PIL import Image, ImageDraw

    base_png = android_dir / ".icon-512.png"
    rsvg_bin = shutil.which("rsvg-convert")
    if rsvg_bin:
        subprocess.run(
            [rsvg_bin, "-w", "512", "-h", "512", str(svg_path), "-o", str(base_png)],
            check=True,
        )
        base_img = Image.open(base_png).convert("RGBA")
        base_png.unlink(missing_ok=True)
    else:
        base_img = Image.new("RGBA", (512, 512), (66, 11, 11, 255))
        draw = ImageDraw.Draw(base_img)
        draw.rounded_rectangle((20, 20, 492, 492), radius=92, outline=(227, 177, 65, 255), width=12)
        draw.rounded_rectangle((178, 72, 334, 440), radius=22, fill=(246, 234, 212, 255), outline=(191, 164, 116, 255), width=6)

    def make_round(img: Image.Image, size: int) -> Image.Image:
        resized = img.resize((size, size), Image.Resampling.LANCZOS)
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
        out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        out.paste(resized, (0, 0), mask)
        return out

    def make_foreground(img: Image.Image, size: int) -> Image.Image:
        inner = max(1, int(round(size * 0.68)))
        resized = img.resize((inner, inner), Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        offset = (size - inner) // 2
        canvas.paste(resized, (offset, offset), resized)
        return canvas

    densities = {
        "mdpi": (48, 108),
        "hdpi": (72, 162),
        "xhdpi": (96, 216),
        "xxhdpi": (144, 324),
        "xxxhdpi": (192, 432),
    }

    for density, (launcher_px, fg_px) in densities.items():
        mdir = res_dir / f"mipmap-{density}"
        mdir.mkdir(parents=True, exist_ok=True)
        base_img.resize((launcher_px, launcher_px), Image.Resampling.LANCZOS).save(
            mdir / "ic_launcher.png", "PNG"
        )
        make_round(base_img, launcher_px).save(mdir / "ic_launcher_round.png", "PNG")
        make_foreground(base_img, fg_px).save(mdir / "ic_launcher_foreground.png", "PNG")

    bg_xml = res_dir / "values" / "ic_launcher_background.xml"
    bg_xml.write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<resources>\n'
        '    <color name="ic_launcher_background">#2B0808</color>\n'
        '</resources>\n',
        encoding="utf-8",
    )
    print("  [ok] Launcher icons generated from public/icon.svg")

# --- 7.5 app/build.gradle (version + Release signingConfig) ---
build_gradle_path = app_dir / "build.gradle"
gradle_text = build_gradle_path.read_text(encoding="utf-8")

gradle_text = re.sub(r"versionCode\s+\d+", f"versionCode {version_code}", gradle_text)
gradle_text = re.sub(r'versionName\s+"[^"]*"', f'versionName "{app_version}"', gradle_text)

gradle_text = re.sub(
    r"\n// BEGIN YOUXIAN SIGNING[\s\S]*?// END YOUXIAN SIGNING\n?",
    "\n",
    gradle_text,
)

signing_block = """
// BEGIN YOUXIAN SIGNING
def youxianKeystorePropsFile = rootProject.file("keystore.properties")
def youxianKeystoreProps = new Properties()
if (youxianKeystorePropsFile.exists()) {
    youxianKeystorePropsFile.withInputStream { stream ->
        youxianKeystoreProps.load(stream)
    }
}

android {
    signingConfigs {
        release {
            if (youxianKeystoreProps.getProperty("storeFile")) {
                storeFile file(youxianKeystoreProps.getProperty("storeFile"))
                storePassword youxianKeystoreProps.getProperty("storePassword")
                keyAlias youxianKeystoreProps.getProperty("keyAlias")
                keyPassword youxianKeystoreProps.getProperty("keyPassword")
                enableV1Signing true
                enableV2Signing true
            }
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.release
            minifyEnabled false
        }
    }
}
// END YOUXIAN SIGNING
"""

gradle_text = gradle_text.rstrip() + "\n" + signing_block
build_gradle_path.write_text(gradle_text, encoding="utf-8")
print(f"  [ok] app/build.gradle configured (versionName={app_version}, versionCode={version_code}, release signing)")
PYEOF

# 8. 编译 Release 签名 APK
log "开始 Gradle 编译签名 Release APK (./gradlew --no-daemon assembleRelease)"
chmod +x "$ANDROID_DIR/gradlew"
(cd "$ANDROID_DIR" && ./gradlew --no-daemon assembleRelease)

SIGNED_APK="$ANDROID_DIR/app/build/outputs/apk/release/app-release.apk"
[[ -f "$SIGNED_APK" ]] || fail "未生成预期 Release APK: $SIGNED_APK"

# 9. 自检：检查 APK 内部资源与数字签名
log "校验 APK 内容与数字签名"
python3 - "$SIGNED_APK" "$CLIENT_DIR/dist" <<'PYEOF'
import sys, zipfile
from pathlib import Path
apk_path = sys.argv[1]
dist_dir = Path(sys.argv[2])
with zipfile.ZipFile(apk_path, "r") as zf:
    names = set(zf.namelist())
if "assets/public/index.html" not in names:
    sys.stderr.write("[build-apk] ERROR: APK 中缺少 assets/public/index.html\n")
    sys.exit(1)
audio_entries = sorted(n for n in names if n.startswith("assets/public/audio/"))
dist_audio_dir = dist_dir / "audio"
if dist_audio_dir.exists() and not audio_entries:
    sys.stderr.write("[build-apk] ERROR: dist/audio 存在但 APK 中缺少 assets/public/audio/\n")
    sys.exit(1)
art_entries = sorted(n for n in names if n.startswith("assets/public/art/"))
dist_art_dir = dist_dir / "art"
if dist_art_dir.exists() and not art_entries:
    sys.stderr.write("[build-apk] ERROR: dist/art 存在但 APK 中缺少 assets/public/art/\n")
    sys.exit(1)
print(f"  [ok] APK 包含 assets/public/index.html（音频资源 {len(audio_entries)} 个，原画资源 {len(art_entries)} 个）")
PYEOF

APKSIGNER_BIN="$BUILD_TOOLS_DIR/apksigner"
SIGNING_CERT_SHA256=""
if [[ -x "$APKSIGNER_BIN" ]]; then
  VERIFY_OUT="$("$APKSIGNER_BIN" verify --verbose --print-certs "$SIGNED_APK" 2>&1)"
  printf '%s\n' "$VERIFY_OUT"
  SIGNING_CERT_SHA256="$(printf '%s\n' "$VERIFY_OUT" | sed -n 's/^Signer #1 certificate SHA-256 digest: *//p' | head -n 1 | tr 'A-F' 'a-f' | tr -d '[:space:]')"
  [[ -n "$SIGNING_CERT_SHA256" ]] || fail "无法解析 APK 签名证书 SHA-256 指纹"
  if [[ -n "$EXPECTED_CERT_SHA256" && "$SIGNING_CERT_SHA256" != "$EXPECTED_CERT_SHA256" ]]; then
    fail "签名证书指纹不匹配！预期=$EXPECTED_CERT_SHA256 实际=$SIGNING_CERT_SHA256（将导致旧版无法覆盖升级 INSTALL_FAILED_UPDATE_INCOMPATIBLE）"
  fi
  echo "  [ok] 签名证书指纹一致，支持从旧版无损覆盖升级: $SIGNING_CERT_SHA256"
else
  jarsigner -verify -verbose -certs "$SIGNED_APK"
  SIGNING_CERT_SHA256="$EXPECTED_CERT_SHA256"
fi

# 10. 原子发布到 releases/ 并生成标准自动更新清单 latest.json
mkdir -p "$RELEASES_DIR"
FINAL_APK="$RELEASES_DIR/youxian-penghu.apk"
TMP_APK="$RELEASES_DIR/.youxian-penghu.apk.tmp.$$"
cp "$SIGNED_APK" "$TMP_APK"
mv -f "$TMP_APK" "$FINAL_APK"

SIZE_BYTES="$(stat -c%s "$FINAL_APK")"
SHA256_HASH="$(sha256sum "$FINAL_APK" | awk '{print $1}')"
SHA256_SHORT="${SHA256_HASH:0:12}"
BUILT_AT="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
DOWNLOAD_URL="${DOWNLOAD_BASE_URL%/}/youxian-penghu.apk?v=${SHA256_SHORT}"

MIN_SDK="$(grep -Eo 'minSdkVersion\s*=\s*[0-9]+' "$ANDROID_DIR/variables.gradle" | grep -Eo '[0-9]+' | head -n 1 || echo 22)"
TARGET_SDK="$(grep -Eo 'targetSdkVersion\s*=\s*[0-9]+' "$ANDROID_DIR/variables.gradle" | grep -Eo '[0-9]+' | head -n 1 || echo 34)"

TMP_JSON="$RELEASES_DIR/.latest.json.tmp.$$"
python3 - "$TMP_JSON" "$APP_VERSION" "$VERSION_CODE" "$MIN_SUPPORTED_VERSION_CODE" "$FORCE_UPDATE" "$DOWNLOAD_URL" "$SIZE_BYTES" "$SHA256_HASH" "$BUILT_AT" "$MIN_SDK" "$TARGET_SDK" "$APP_ID" "$APP_NAME" "$SIGNING_CERT_SHA256" "${CLI_NOTES[@]}" <<'PYEOF'
import json
import os
import sys

out_path = sys.argv[1]
version = sys.argv[2]
version_code = int(sys.argv[3])
min_supported = int(sys.argv[4])
force_update = sys.argv[5].lower() in ("1", "true", "yes")
download_url = sys.argv[6]
size_bytes = int(sys.argv[7])
sha256 = sys.argv[8]
built_at = sys.argv[9]
min_sdk = int(sys.argv[10])
target_sdk = int(sys.argv[11])
package_id = sys.argv[12]
app_name = sys.argv[13]
signing_cert_sha256 = sys.argv[14]
cli_notes = [n.strip() for n in sys.argv[15:] if n.strip()]

if not cli_notes and os.environ.get("RELEASE_NOTES"):
    cli_notes = [line.strip() for line in os.environ["RELEASE_NOTES"].splitlines() if line.strip()]

if not cli_notes:
    cli_notes = [
        "全面去网页化国风视觉重塑：新增 9 张手绘级湘韵原画与角色肖像（攸县老汤、洣水阿娇、大同桥琴仔、主角牌师）",
        "全新场景化红木茶楼大厅与 3D 立体牌匾入口、悬浮木质牌桌 HUD 与全站鎏金国风矢量图标",
        "修复手工理牌控制条重叠与选中牌重影，手坎升级为温润金边红印样式",
        "强化游戏内自动升级与三方版本号同步机制，支持从 v1.0.3 无损覆盖升级",
    ]

data = {
    "version": version,
    "versionCode": version_code,
    "minSupportedVersionCode": min_supported,
    "forceUpdate": force_update,
    "releaseNotes": cli_notes,
    "fileName": "youxian-penghu.apk",
    "downloadUrl": download_url,
    "sizeBytes": size_bytes,
    "sha256": sha256,
    "builtAt": built_at,
    "minSdk": min_sdk,
    "targetSdk": target_sdk,
    "packageId": package_id,
    "appName": app_name,
    "signed": True,
    "signingCertSha256": signing_cert_sha256,
}
with open(out_path, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
    f.write("\n")
PYEOF
mv -f "$TMP_JSON" "$RELEASES_DIR/latest.json"
printf '%s  youxian-penghu.apk\n' "$SHA256_HASH" > "$RELEASES_DIR/.SHA256SUMS.txt.tmp.$$"
mv -f "$RELEASES_DIR/.SHA256SUMS.txt.tmp.$$" "$RELEASES_DIR/SHA256SUMS.txt"
chmod 644 "$FINAL_APK" "$RELEASES_DIR/latest.json" "$RELEASES_DIR/SHA256SUMS.txt"

# 11. 同步发布到 Apache 静态分发目录 (/var/www/youxian-penghu-apk/)
WEB_PUBLISH_DIR="${WEB_PUBLISH_DIR:-/var/www/youxian-penghu-apk}"
if [[ -n "$WEB_PUBLISH_DIR" ]]; then
  if mkdir -p "$WEB_PUBLISH_DIR" 2>/dev/null && [[ -w "$WEB_PUBLISH_DIR" ]]; then
    chmod 755 "$WEB_PUBLISH_DIR" 2>/dev/null || true
    TMP_WEB_APK="$WEB_PUBLISH_DIR/.youxian-penghu.apk.tmp.$$"
    TMP_WEB_JSON="$WEB_PUBLISH_DIR/.latest.json.tmp.$$"
    TMP_WEB_SUMS="$WEB_PUBLISH_DIR/.SHA256SUMS.txt.tmp.$$"
    cp "$FINAL_APK" "$TMP_WEB_APK"
    cp "$RELEASES_DIR/latest.json" "$TMP_WEB_JSON"
    cp "$RELEASES_DIR/SHA256SUMS.txt" "$TMP_WEB_SUMS"
    chmod 644 "$TMP_WEB_APK" "$TMP_WEB_JSON" "$TMP_WEB_SUMS"
    mv -f "$TMP_WEB_APK" "$WEB_PUBLISH_DIR/youxian-penghu.apk"
    mv -f "$TMP_WEB_JSON" "$WEB_PUBLISH_DIR/latest.json"
    mv -f "$TMP_WEB_SUMS" "$WEB_PUBLISH_DIR/SHA256SUMS.txt"
    log "已同步至 Web 静态发布目录: $WEB_PUBLISH_DIR (644, www-data 可读)"
    GEN_PAGE_JS="$ROOT_DIR/packages/server/dist/generateDownloadPage.js"
    if [[ -f "$GEN_PAGE_JS" ]]; then
      node "$GEN_PAGE_JS" "$RELEASES_DIR/index.html" "$WEB_PUBLISH_DIR/index.html"
      log "已刷新静态下载页 ?v=${SHA256_SHORT} 链接"
    fi
  else
    log "跳过 Web 发布目录同步（无写入权限: $WEB_PUBLISH_DIR）"
  fi
fi

log "APK 打包与校验完成！"
echo "  APK 路径    : $FINAL_APK"
echo "  元数据      : $RELEASES_DIR/latest.json"
echo "  Web 发布    : $WEB_PUBLISH_DIR/youxian-penghu.apk"
echo "  下载地址    : $DOWNLOAD_URL"
echo "  版本        : $APP_VERSION (versionCode=$VERSION_CODE, minSupported=$MIN_SUPPORTED_VERSION_CODE, forceUpdate=$FORCE_UPDATE)"
echo "  包名        : $APP_ID"
echo "  大小        : $SIZE_BYTES bytes"
echo "  SHA256      : $SHA256_HASH"
echo "  SDK         : minSdk=$MIN_SDK / targetSdk=$TARGET_SDK"
