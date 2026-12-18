package com.yungkocherov.tableduel;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Обновления игры без переустановки.
 *
 * Почти вся игра (вопросы, темы, интерфейс, правила) лежит в папке www. К каждому релизу на GitHub
 * приложен архив этой папки и файл update.json. При запуске приложение читает update.json последнего
 * релиза и, если версия новее:
 *  - когда оболочка (этот Java-код) не менялась, тихо скачивает архив www, проверяет его контрольную
 *    сумму и распаковывает во внутреннюю память; со следующего запуска игра работает из него;
 *  - когда оболочка менялась, сообщает игре, что нужен новый APK; по кнопке скачивает его и открывает
 *    системный установщик.
 *
 * Запросы идут только на github.com. Если интернета нет, ничего не происходит: игра работает как была.
 */
final class Updater {

    interface Sink {
        void emit(String json);
    }

    private static final String REPO = "https://github.com/yungkocherov/Table-duels-game/releases";
    private static final String LATEST_INFO = REPO + "/latest/download/update.json";
    private static final String PREFS = "updater";
    private static final long CHECK_EVERY_MS = 10 * 60 * 1000L;
    private static final long MAX_BYTES = 60L * 1024 * 1024;

    private final Context context;
    private final Sink sink;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private volatile JSONObject apkInfo;

    Updater(Context context, Sink sink) {
        this.context = context.getApplicationContext();
        this.sink = sink;
    }

    private static File root(Context c) {
        return new File(c.getFilesDir(), "ota");
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Версия скачанной папки www, которой сейчас надо пользоваться, или 0, если работаем из APK. */
    static int downloadedVersion(Context c) {
        int version = prefs(c).getInt("current", 0);
        if (version <= BuildConfig.VERSION_CODE || !new File(new File(root(c), String.valueOf(version)), "index.html").isFile()) {
            // установлен более новый APK или папка повреждена: скачанное больше не нужно
            if (version != 0) {
                prefs(c).edit().remove("current").apply();
                deleteRecursively(root(c));
            }
            return 0;
        }
        return version;
    }

    static File bundleDir(Context c, int version) {
        return new File(root(c), String.valueOf(version));
    }

    /** Версия игры, которая сейчас будет показана: скачанная или встроенная в APK. */
    static int webVersion(Context c) {
        int downloaded = downloadedVersion(c);
        return downloaded > 0 ? downloaded : BuildConfig.VERSION_CODE;
    }

    /** Скачанная версия не запустилась: удаляем её и больше не скачиваем именно её. */
    static void discard(Context c, int version) {
        prefs(c).edit().remove("current").putInt("bad", version).apply();
        deleteRecursively(root(c));
    }

    /** Проверить последний релиз. Вызывается при запуске, работает в фоне. */
    void check() {
        io.execute(() -> {
            try {
                SharedPreferences p = prefs(context);
                long now = System.currentTimeMillis();
                if (now - p.getLong("checkedAt", 0) < CHECK_EVERY_MS) return;
                JSONObject info = new JSONObject(new String(download(LATEST_INFO, 64 * 1024), StandardCharsets.UTF_8));
                p.edit().putLong("checkedAt", now).apply();
                int version = info.getInt("version");
                if (version <= webVersion(context)) return;
                if (info.getInt("native") > BuildConfig.NATIVE_VERSION) {
                    apkInfo = info;
                    sink.emit(new JSONObject().put("kind", "apk").put("state", "available").put("version", "1.0." + version).toString());
                    return;
                }
                if (version == p.getInt("bad", 0)) return;
                installWeb(info, version);
                sink.emit(new JSONObject().put("kind", "web").put("state", "ready").put("version", "1.0." + version).toString());
            } catch (Exception e) {
                // нет интернета, нет релиза или файл повреждён: игра просто остаётся на текущей версии
            }
        });
    }

    private void installWeb(JSONObject info, int version) throws Exception {
        String tag = "v1.0." + version;
        File dir = root(context);
        deleteRecursively(dir);
        if (!dir.mkdirs()) throw new IOException("не создаётся папка обновления");
        File zip = new File(dir, "www.zip");
        downloadTo(REPO + "/download/" + tag + "/" + info.getString("www"), zip);
        if (!sha256(zip).equalsIgnoreCase(info.getString("sha256"))) {
            deleteRecursively(dir);
            throw new IOException("контрольная сумма не сошлась");
        }
        File target = bundleDir(context, version);
        unzip(zip, target);
        //noinspection ResultOfMethodCallIgnored
        zip.delete();
        if (!new File(target, "index.html").isFile() || !new File(target, "data.json").isFile()) {
            deleteRecursively(dir);
            throw new IOException("в архиве нет игры");
        }
        prefs(context).edit().putInt("current", version).apply();
    }

    /** Скачать новый APK и открыть системный установщик. Вызывается по кнопке в игре. */
    void installApk(final Activity activity) {
        final JSONObject info = apkInfo;
        if (info == null) return;
        io.execute(() -> {
            try {
                int version = info.getInt("version");
                sink.emit(new JSONObject().put("kind", "apk").put("state", "downloading").put("version", "1.0." + version).toString());
                File dir = new File(context.getCacheDir(), "update");
                deleteRecursively(dir);
                if (!dir.mkdirs()) throw new IOException("не создаётся папка обновления");
                File apk = new File(dir, "table-duel.apk");
                downloadTo(REPO + "/download/v1.0." + version + "/" + info.getString("apk"), apk);
                Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".files", apk);
                Intent intent = new Intent(Intent.ACTION_VIEW)
                        .setDataAndType(uri, "application/vnd.android.package-archive")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.runOnUiThread(() -> {
                    try {
                        activity.startActivity(intent);
                    } catch (Exception e) {
                        emitApkError(version);
                    }
                });
                sink.emit(new JSONObject().put("kind", "apk").put("state", "ready").put("version", "1.0." + version).toString());
            } catch (Exception e) {
                emitApkError(info.optInt("version"));
            }
        });
    }

    private void emitApkError(int version) {
        try {
            sink.emit(new JSONObject().put("kind", "apk").put("state", "error").put("version", "1.0." + version).toString());
        } catch (Exception ignored) {
            // строка всегда кладётся в JSON без ошибок
        }
    }

    // ---------- сеть и файлы ----------

    private static HttpURLConnection open(String address) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(address).openConnection();
        c.setConnectTimeout(8000);
        c.setReadTimeout(20000);
        c.setInstanceFollowRedirects(true);
        c.setRequestProperty("User-Agent", "table-duel-updater");
        int code = c.getResponseCode();
        if (code != 200) {
            c.disconnect();
            throw new IOException("ответ " + code);
        }
        return c;
    }

    private static byte[] download(String address, int limit) throws IOException {
        HttpURLConnection c = open(address);
        try (InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            copy(in, out, limit);
            return out.toByteArray();
        } finally {
            c.disconnect();
        }
    }

    private static void downloadTo(String address, File file) throws IOException {
        HttpURLConnection c = open(address);
        try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(file)) {
            copy(in, out, MAX_BYTES);
        } finally {
            c.disconnect();
        }
    }

    private static void copy(InputStream in, OutputStream out, long limit) throws IOException {
        byte[] buffer = new byte[16 * 1024];
        long total = 0;
        int n;
        while ((n = in.read(buffer)) > 0) {
            total += n;
            if (total > limit) throw new IOException("файл слишком большой");
            out.write(buffer, 0, n);
        }
    }

    private static String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[16 * 1024];
            int n;
            while ((n = in.read(buffer)) > 0) digest.update(buffer, 0, n);
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : digest.digest()) hex.append(String.format("%02x", b));
        return hex.toString();
    }

    private static void unzip(File zip, File target) throws IOException {
        String base = target.getCanonicalPath() + File.separator;
        long total = 0;
        try (ZipInputStream in = new ZipInputStream(new FileInputStream(zip))) {
            ZipEntry entry;
            byte[] buffer = new byte[16 * 1024];
            while ((entry = in.getNextEntry()) != null) {
                File out = new File(target, entry.getName());
                // архив не должен писать за пределы своей папки
                if (!(out.getCanonicalPath() + File.separator).startsWith(base)) throw new IOException("плохой путь в архиве");
                if (entry.isDirectory()) {
                    //noinspection ResultOfMethodCallIgnored
                    out.mkdirs();
                    continue;
                }
                File parent = out.getParentFile();
                if (parent != null && !parent.isDirectory() && !parent.mkdirs()) throw new IOException("не создаётся папка");
                try (OutputStream os = new FileOutputStream(out)) {
                    int n;
                    while ((n = in.read(buffer)) > 0) {
                        total += n;
                        if (total > MAX_BYTES) throw new IOException("архив слишком большой");
                        os.write(buffer, 0, n);
                    }
                }
            }
        }
    }

    private static void deleteRecursively(File file) {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) deleteRecursively(child);
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }
}
