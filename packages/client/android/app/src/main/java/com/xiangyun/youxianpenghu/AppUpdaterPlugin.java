package com.xiangyun.youxianpenghu;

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
public class AppUpdaterPlugin extends Plugin {
    private static final String UPDATE_FILE_NAME = "youxian-penghu-update.apk";
    private static final int MAX_REDIRECTS = 5;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean downloading = new AtomicBoolean(false);
    private volatile File pendingApkFile;

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        try {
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
        } catch (Exception e) {
            call.reject("GET_APP_INFO_FAILED", e);
        }
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String rawUrl = call.getString("url");
        String expectedSha256 = call.getString("sha256", "");
        String version = call.getString("version", "");

        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("INVALID_URL", "Missing APK download URL");
            return;
        }
        final String downloadUrl = rawUrl.trim();
        if (!downloadUrl.startsWith("http://") && !downloadUrl.startsWith("https://")) {
            call.reject("INVALID_URL", "Download URL must use http or https");
            return;
        }
        final String normalizedExpected = expectedSha256 != null
            ? expectedSha256.trim().toLowerCase(Locale.US)
            : "";

        if (!downloading.compareAndSet(false, true)) {
            call.reject("DOWNLOAD_IN_PROGRESS", "An update download is already running");
            return;
        }

        executor.execute(() -> {
            File partFile = null;
            try {
                File updatesDir = resolveUpdatesDir();
                if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                    call.reject("STORAGE_ERROR", "Unable to create updates directory");
                    return;
                }

                File targetFile = new File(updatesDir, UPDATE_FILE_NAME);
                partFile = new File(updatesDir, UPDATE_FILE_NAME + ".part");
                if (partFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                }

                HttpURLConnection conn = openConnectionWithRedirects(downloadUrl);
                int statusCode = conn.getResponseCode();
                if (statusCode != HttpURLConnection.HTTP_OK) {
                    conn.disconnect();
                    call.reject("HTTP_ERROR", "Download failed with HTTP " + statusCode);
                    return;
                }

                long totalBytes = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                    ? conn.getContentLengthLong()
                    : conn.getContentLength();

                emitProgress("downloading", 0L, totalBytes, 0);

                MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
                long downloadedBytes = 0L;
                int lastPercent = 0;
                long lastUnknownNotifyBytes = 0L;

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(partFile)) {
                    byte[] buffer = new byte[16384];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        sha256.update(buffer, 0, read);
                        downloadedBytes += read;

                        if (totalBytes > 0) {
                            int percent = (int) Math.min(100L, (downloadedBytes * 100L) / totalBytes);
                            if (percent > lastPercent) {
                                lastPercent = percent;
                                emitProgress("downloading", downloadedBytes, totalBytes, percent);
                            }
                        } else if (downloadedBytes - lastUnknownNotifyBytes >= 131072L) {
                            lastUnknownNotifyBytes = downloadedBytes;
                            emitProgress("downloading", downloadedBytes, -1L, 0);
                        }
                    }
                    out.flush();
                } finally {
                    conn.disconnect();
                }

                long finalTotal = totalBytes > 0 ? totalBytes : downloadedBytes;
                emitProgress("verifying", downloadedBytes, finalTotal, 100);

                String actualSha256 = toHex(sha256.digest());
                if (!normalizedExpected.isEmpty() && !actualSha256.equals(normalizedExpected)) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                    call.reject("SHA256_MISMATCH", "Downloaded APK failed SHA-256 verification");
                    return;
                }

                if (targetFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    targetFile.delete();
                }
                if (!partFile.renameTo(targetFile)) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                    call.reject("STORAGE_ERROR", "Failed to finalize downloaded APK");
                    return;
                }
                partFile = null;
                pendingApkFile = targetFile;

                launchInstallerOrRequestPermission(targetFile, downloadedBytes, finalTotal, actualSha256, version, call);
            } catch (Exception e) {
                if (partFile != null && partFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                }
                call.reject("DOWNLOAD_FAILED", e.getMessage() != null ? e.getMessage() : "APK download failed", e);
            } finally {
                downloading.set(false);
            }
        });
    }

    @PluginMethod
    public void installPendingApk(PluginCall call) {
        File apkFile = pendingApkFile;
        if (apkFile == null || !apkFile.exists()) {
            File fallback = new File(resolveUpdatesDir(), UPDATE_FILE_NAME);
            if (fallback.exists() && fallback.length() > 0) {
                apkFile = fallback;
                pendingApkFile = fallback;
            }
        }
        if (apkFile == null || !apkFile.exists() || apkFile.length() == 0) {
            call.reject("NO_PENDING_APK", "No downloaded update APK found");
            return;
        }
        long size = apkFile.length();
        launchInstallerOrRequestPermission(apkFile, size, size, "", "", call);
    }

    private void launchInstallerOrRequestPermission(
        final File apkFile,
        final long downloadedBytes,
        final long totalBytes,
        final String sha256,
        final String version,
        final PluginCall call
    ) {
        Activity activity = getActivity();
        Context context = getContext();
        if (activity == null || context == null) {
            call.reject("NO_ACTIVITY", "Activity is not available");
            return;
        }

        activity.runOnUiThread(() -> {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    && !context.getPackageManager().canRequestPackageInstalls()) {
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
                }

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
            } catch (Exception e) {
                call.reject("INSTALL_FAILED", e.getMessage() != null ? e.getMessage() : "Unable to launch installer", e);
            }
        });
    }

    private File resolveUpdatesDir() {
        Context context = getContext();
        File external = context.getExternalFilesDir("updates");
        if (external != null) {
            return external;
        }
        return new File(context.getFilesDir(), "updates");
    }

    private HttpURLConnection openConnectionWithRedirects(String initialUrl) throws Exception {
        String currentUrl = initialUrl;
        for (int i = 0; i <= MAX_REDIRECTS; i++) {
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
                || code == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.isEmpty()) {
                    throw new IllegalStateException("Redirect without Location header");
                }
                currentUrl = new URL(url, location).toString();
                continue;
            }
            return conn;
        }
        throw new IllegalStateException("Too many redirects while downloading APK");
    }

    private void emitProgress(String phase, long downloadedBytes, long totalBytes, int percent) {
        JSObject data = new JSObject();
        data.put("phase", phase);
        data.put("downloadedBytes", downloadedBytes);
        data.put("totalBytes", totalBytes);
        data.put("percent", percent);
        notifyListeners("updateProgress", data);
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b & 0xff));
        }
        return sb.toString();
    }
}
