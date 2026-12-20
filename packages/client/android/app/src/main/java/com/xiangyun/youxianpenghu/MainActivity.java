package com.xiangyun.youxianpenghu;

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

public class MainActivity extends BridgeActivity {
    private PermissionRequest pendingAudioPermissionRequest;
    private ActivityResultLauncher<String[]> audioPermissionLauncher;
    private boolean chromeClientInstalled = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppUpdaterPlugin.class);
        audioPermissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestMultiplePermissions(),
            results -> {
                PermissionRequest req = pendingAudioPermissionRequest;
                pendingAudioPermissionRequest = null;
                if (req == null) {
                    return;
                }
                Boolean micGranted = results.get(Manifest.permission.RECORD_AUDIO);
                boolean hasMic = Boolean.TRUE.equals(micGranted) ||
                    ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                        == PackageManager.PERMISSION_GRANTED;
                if (hasMic) {
                    req.grant(req.getResources());
                } else {
                    req.deny();
                }
            }
        );
        super.onCreate(savedInstanceState);
        installNativeBackBridge();
        applyImmersiveFullscreen();
        configureWebView();
        installAudioPermissionBridge();
    }

    private void installNativeBackBridge() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = MainActivity.this.bridge == null ? null : MainActivity.this.bridge.getWebView();
                if (webView == null) {
                    finish();
                    return;
                }
                webView.evaluateJavascript(
                    "(function(){try{return window.__youxianHandleNativeBack ? Boolean(window.__youxianHandleNativeBack()) : false;}catch(e){return false;}})();",
                    value -> {
                        if (!"true".equals(value)) {
                            runOnUiThread(() -> finish());
                        }
                    }
                );
            }
        });
    }

    @Override
    public void onStart() {
        super.onStart();
        applyImmersiveFullscreen();
        configureWebView();
    }

    @Override
    public void onResume() {
        super.onResume();
        applyImmersiveFullscreen();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveFullscreen();
        }
    }

    private void installAudioPermissionBridge() {
        if (chromeClientInstalled || this.bridge == null) {
            return;
        }
        WebView webView = this.bridge.getWebView();
        if (webView == null) {
            return;
        }
        chromeClientInstalled = true;
        webView.setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                String[] resources = request.getResources();
                boolean wantsAudio = resources != null &&
                    Arrays.asList(resources).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
                if (!wantsAudio) {
                    super.onPermissionRequest(request);
                    return;
                }
                runOnUiThread(() -> {
                    boolean granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.M ||
                        ContextCompat.checkSelfPermission(
                            MainActivity.this,
                            Manifest.permission.RECORD_AUDIO
                        ) == PackageManager.PERMISSION_GRANTED;
                    if (granted) {
                        request.grant(resources);
                        return;
                    }
                    if (pendingAudioPermissionRequest != null) {
                        pendingAudioPermissionRequest.deny();
                    }
                    pendingAudioPermissionRequest = request;
                    audioPermissionLauncher.launch(new String[] {
                        Manifest.permission.RECORD_AUDIO,
                        Manifest.permission.MODIFY_AUDIO_SETTINGS
                    });
                });
            }
        });
    }

    private void applyImmersiveFullscreen() {
        Window window = getWindow();
        if (window == null) {
            return;
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WindowCompat.setDecorFitsSystemWindows(window, false);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams attributes = window.getAttributes();
            attributes.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(attributes);
        }

        View decorView = window.getDecorView();
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(window, decorView);
        if (controller != null) {
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }
    }

    private void configureWebView() {
        if (this.bridge == null) {
            return;
        }
        WebView webView = this.bridge.getWebView();
        if (webView == null) {
            return;
        }
        webView.setBackgroundColor(0xFF120806);
        WebSettings settings = webView.getSettings();
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setDomStorageEnabled(true);
    }

    @Override
    public void onDestroy() {
        PermissionRequest request = pendingAudioPermissionRequest;
        pendingAudioPermissionRequest = null;
        if (request != null) {
            try {
                request.deny();
            } catch (RuntimeException ignored) {
                // WebView may already have torn down the request during Activity destruction.
            }
        }
        super.onDestroy();
    }
}
