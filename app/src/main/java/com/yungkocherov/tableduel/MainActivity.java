package com.yungkocherov.tableduel;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

/**
 * Оболочка игры: одно окно с WebView, в котором работает игра из папки assets/www.
 * Сама игра написана на JavaScript. Отсюда ей даётся только одно: связь с телефоном поблизости
 * (объект AndroidLink в JavaScript, см. NearbyLink и www/js/link.js).
 */
public class MainActivity extends Activity {

    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/assets/www/index.html";
    private static final int REQUEST_NEARBY = 41;

    private WebView web;
    private NearbyLink link;
    private Updater updater;
    private String pendingMode;
    private String pendingName;
    /** Версия папки www, из которой сейчас показана игра (скачанная или встроенная в APK). */
    private int servedVersion;
    private volatile boolean bootOk;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.bg));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        setContentView(web);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setTextZoom(100);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);

        // Файлы игры отдаются с https-адреса, чтобы работали fetch и localStorage.
        // Берутся из скачанного обновления, если оно есть, иначе из самого APK. Адрес страницы один и тот же.
        final int downloaded = Updater.downloadedVersion(this);
        servedVersion = downloaded > 0 ? downloaded : BuildConfig.VERSION_CODE;
        WebViewAssetLoader.Builder loader = new WebViewAssetLoader.Builder().setDomain(HOST);
        if (downloaded > 0) {
            File bundle = Updater.bundleDir(this, downloaded);
            loader.addPathHandler("/assets/www/", new WebViewAssetLoader.InternalStoragePathHandler(this, bundle));
        } else {
            loader.addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this));
        }
        final WebViewAssetLoader assets = loader.build();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assets.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !HOST.equals(request.getUrl().getHost());
            }
        });

        link = new NearbyLink(this, this::emit);
        updater = new Updater(this, json -> runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript("window.__nativeUpdate&&window.__nativeUpdate(" + JSONObject.quote(json) + ")", null);
        }));
        web.addJavascriptInterface(new Bridge(), "AndroidLink");
        web.loadUrl(START_URL);

        // Если скачанное обновление не смогло запуститься, возвращаемся к версии из APK
        if (downloaded > 0) {
            web.postDelayed(() -> {
                if (!bootOk && web != null) {
                    Updater.discard(this, downloaded);
                    recreate();
                }
            }, 12000);
        }
        updater.check();
    }

    /** Событие связи в игру: window.__nativeLink(имя, json). */
    private void emit(final String event, final String json) {
        runOnUiThread(() -> {
            if (web == null) return;
            String js = "window.__nativeLink&&window.__nativeLink(" + JSONObject.quote(event) + "," + JSONObject.quote(json) + ")";
            web.evaluateJavascript(js, null);
        });
    }

    /** То, что игра может вызвать из JavaScript. Методы приходят не из главного потока. */
    private final class Bridge {
        @JavascriptInterface
        public void start(final String mode, final String name) {
            runOnUiThread(() -> startLink(mode, name));
        }

        @JavascriptInterface
        public void connect(final String id) {
            runOnUiThread(() -> link.connect(id));
        }

        @JavascriptInterface
        public void send(String text) {
            link.send(text);
        }

        @JavascriptInterface
        public void stop() {
            runOnUiThread(() -> link.stop());
        }

        /** Версия игры на экране: меняется и при тихом обновлении, и при установке нового APK. */
        @JavascriptInterface
        public String version() {
            return "1.0." + servedVersion;
        }

        /** Игра сообщает, что загрузилась и показала первый экран. */
        @JavascriptInterface
        public void bootOk() {
            bootOk = true;
        }

        /** Перейти на скачанное обновление: окно пересоздаётся и открывает новую папку www. */
        @JavascriptInterface
        public void applyUpdate() {
            runOnUiThread(() -> {
                if (Updater.webVersion(MainActivity.this) != servedVersion) recreate();
            });
        }

        /** Скачать новый APK и открыть установщик. */
        @JavascriptInterface
        public void installUpdate() {
            updater.installApk(MainActivity.this);
        }
    }

    private void startLink(String mode, String name) {
        List<String> missing = new ArrayList<>();
        for (String permission : nearbyPermissions()) {
            if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) missing.add(permission);
        }
        if (missing.isEmpty()) {
            link.start(mode, name);
        } else {
            pendingMode = mode;
            pendingName = name;
            requestPermissions(missing.toArray(new String[0]), REQUEST_NEARBY);
        }
    }

    /** Какие разрешения нужно спросить у человека, зависит от версии Android. */
    private static String[] nearbyPermissions() {
        if (Build.VERSION.SDK_INT >= 33) {
            return new String[]{
                    Manifest.permission.BLUETOOTH_ADVERTISE,
                    Manifest.permission.BLUETOOTH_CONNECT,
                    Manifest.permission.BLUETOOTH_SCAN,
                    Manifest.permission.NEARBY_WIFI_DEVICES};
        }
        if (Build.VERSION.SDK_INT >= 31) {
            return new String[]{
                    Manifest.permission.BLUETOOTH_ADVERTISE,
                    Manifest.permission.BLUETOOTH_CONNECT,
                    Manifest.permission.BLUETOOTH_SCAN,
                    Manifest.permission.ACCESS_COARSE_LOCATION,
                    Manifest.permission.ACCESS_FINE_LOCATION};
        }
        if (Build.VERSION.SDK_INT >= 29) {
            return new String[]{
                    Manifest.permission.ACCESS_COARSE_LOCATION,
                    Manifest.permission.ACCESS_FINE_LOCATION};
        }
        return new String[]{Manifest.permission.ACCESS_COARSE_LOCATION};
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQUEST_NEARBY) return;
        boolean granted = grantResults.length > 0;
        for (int result : grantResults) {
            if (result != PackageManager.PERMISSION_GRANTED) granted = false;
        }
        String mode = pendingMode;
        String name = pendingName;
        pendingMode = null;
        pendingName = null;
        if (granted && mode != null) {
            link.start(mode, name);
        } else {
            emit("denied", "{}");
        }
    }

    /** «Назад»: сначала спрашиваем игру (выход в меню по двойному нажатию), иначе закрываем приложение. */
    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (web == null) {
            finish();
            return;
        }
        web.evaluateJavascript("(window.__back&&window.__back())===true", value -> {
            if (!"true".equals(value)) finish();
        });
    }

    @Override
    protected void onDestroy() {
        if (link != null) link.stop();
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
