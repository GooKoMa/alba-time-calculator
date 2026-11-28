package com.alba.timecalc;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * 얇은 껍데기: 웹 화면을 띄우고, 캘린더 읽기만 네이티브로 해줍니다.
 * 화면은 REMOTE_URL(인터넷)에서 받아오고, 실패하면 앱에 들어있는 화면을 씁니다.
 */
public class MainActivity extends Activity {

    static final int REQ_CALENDAR = 1001;
    static final String LOCAL_URL = "file:///android_asset/index.html";

    private WebView webView;
    private boolean usingLocal = false;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.addJavascriptInterface(new CalendarBridge(this), "AlbaNative");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String url = uri.toString();
                if (url.startsWith("file:///android_asset/")) return false;
                String remote = BuildConfig.REMOTE_URL;
                if (!remote.isEmpty() && url.startsWith(remote)) return false;
                // 그 밖의 링크는 브라우저로 엽니다.
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) { }
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) loadLocal();
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request,
                                            android.webkit.WebResourceResponse resp) {
                if (request.isForMainFrame() && resp.getStatusCode() >= 400) loadLocal();
            }
        });

        if (BuildConfig.REMOTE_URL.isEmpty()) {
            loadLocal();
        } else {
            webView.loadUrl(BuildConfig.REMOTE_URL);
        }
    }

    private void loadLocal() {
        if (usingLocal) return;
        usingLocal = true;
        webView.loadUrl(LOCAL_URL);
    }

    boolean hasCalendarPermission() {
        return checkSelfPermission(Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED;
    }

    boolean hasWritePermission() {
        return checkSelfPermission(Manifest.permission.WRITE_CALENDAR) == PackageManager.PERMISSION_GRANTED;
    }

    void askCalendarPermission() {
        runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.READ_CALENDAR}, REQ_CALENDAR));
    }

    void askWritePermission() {
        runOnUiThread(() -> requestPermissions(new String[]{
                Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR}, REQ_CALENDAR));
    }

    void openAppSettings() {
        runOnUiThread(() -> {
            Intent i = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", getPackageName(), null));
            startActivity(i);
        });
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_CALENDAR) {
            boolean ok = hasCalendarPermission();
            boolean write = hasWritePermission();
            webView.evaluateJavascript("window.onAlbaPermission && window.onAlbaPermission(" + ok + "," + write + ")", null);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        // 캘린더를 고치고 돌아오면 다시 계산하도록 알려줍니다.
        if (webView != null) {
            webView.evaluateJavascript("window.onAlbaResume && window.onAlbaResume()", null);
        }
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }
}
