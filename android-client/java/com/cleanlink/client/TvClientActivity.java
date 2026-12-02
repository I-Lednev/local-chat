package com.cleanlink.client;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.InputType;
import android.util.Log;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.webkit.DownloadListener;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.URL;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;

/**
 * Клиент для Android TV / Google TV. Своего сервера нет: находит телефон
 * в сети и показывает его интерфейс. Без телефона не работает — так и задумано.
 */
public class TvClientActivity extends Activity {
    static final String TAG = "CleanLinkTV";
    static final int DISCOVERY_PORT = 8099;

    WebView web;
    SharedPreferences prefs;
    final Handler ui = new Handler(Looper.getMainLooper());
    String base = "";
    boolean connected = false;
    boolean discovering = false;
    static final String REPO = "I-Lednev/local-chat";
    static final String CLIENT_TAG = "client-v";
    boolean updateBusy = false;
    boolean pendingInstall = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences("client", MODE_PRIVATE);

        FrameLayout root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        try { s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW); } catch (Throwable ignored) { }

        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                connected = true;
            }

            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                if (failingUrl != null && base.length() > 0 && failingUrl.startsWith(base)) {
                    connected = false;
                    showSearching("Телефон не отвечает");
                }
            }
        });

        web.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                        String mimeType, long contentLength) {
                download(url, mimeType);
            }
        });

        base = prefs.getString("server", "");
        if (base.length() > 0) {
            load(base);
        } else {
            showSearching("Ищу телефон в сети…");
        }

        ui.postDelayed(new Runnable() {
            public void run() {
                if (!connected) discover();
                ui.postDelayed(this, 4000);
            }
        }, 400);
        checkUpdates(false);
    }

    void load(String b) {
        base = b;
        connected = false;
        String u = b.replaceAll("/+$", "");
        web.loadUrl(u + "/?client=tv");
    }

    void showSearching(String note) {
        String html = "<!doctype html><html><head><meta charset='utf-8'>"
                + "<meta name='viewport' content='width=device-width,initial-scale=1'>"
                + "<style>html,body{height:100%;margin:0;background:radial-gradient(900px 500px at 50% -10%,#14202e,#0b0f14 60%);"
                + "color:#e7edf4;font:20px/1.5 system-ui,'Segoe UI',Roboto,Arial,sans-serif;display:grid;place-items:center}"
                + ".b{text-align:center;max-width:640px;padding:24px}.v{width:56px;height:56px;margin:0 auto 18px;border-radius:50%;"
                + "border:4px solid #24303f;border-top-color:#4c9aff;animation:s 1s linear infinite}@keyframes s{to{transform:rotate(360deg)}}"
                + "h1{font-size:26px;margin:0 0 10px}p{color:#8b98a8;margin:0 0 6px}.u{font-family:Consolas,monospace;color:#bcd3ee;font-size:16px}"
                + ".h{margin-top:16px;color:#6f7d8d;font-size:15px}</style></head><body><div class='b'>"
                + "<div class='v'></div><h1>CleanLink</h1>"
                + "<p>__NOTE__</p>"
                + (base.length() > 0 ? "<p class='u'>" + base + "</p>" : "")
                + "<div class='h'>Телефон должен быть включён и в той же Wi-Fi сети.<br>"
                + "Нажмите OK на пульте, чтобы ввести адрес вручную.<br>"
                + "<a href='https://chat.l-chat.ru/?client=tv' style='color:#8ec2ff;text-decoration:none'>Войти в облако по логину</a></div></div></body></html>";
        html = html.replace("__NOTE__", note == null ? "Ищу телефон в сети…" : note);
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    void discover() {
        if (discovering) return;
        discovering = true;
        new Thread(new Runnable() {
            public void run() {
                DatagramSocket sock = null;
                try {
                    sock = new DatagramSocket();
                    sock.setBroadcast(true);
                    sock.setSoTimeout(1500);
                    byte[] msg = "LOCALCHAT?".getBytes("UTF-8");
                    List<InetAddress> targets = new ArrayList<InetAddress>();
                    try {
                        Enumeration<NetworkInterface> ifs = NetworkInterface.getNetworkInterfaces();
                        while (ifs != null && ifs.hasMoreElements()) {
                            NetworkInterface ni = ifs.nextElement();
                            if (!ni.isUp() || ni.isLoopback()) continue;
                            for (InterfaceAddress ia : ni.getInterfaceAddresses()) {
                                if (ia.getBroadcast() != null) targets.add(ia.getBroadcast());
                            }
                        }
                    } catch (Exception ignored) { }
                    try { targets.add(InetAddress.getByName("255.255.255.255")); } catch (Exception ignored) { }

                    for (InetAddress a : targets) {
                        try { sock.send(new DatagramPacket(msg, msg.length, a, DISCOVERY_PORT)); } catch (Exception ignored) { }
                    }

                    byte[] buf = new byte[4096];
                    DatagramPacket p = new DatagramPacket(buf, buf.length);
                    sock.receive(p);
                    JSONObject o = new JSONObject(new String(buf, 0, p.getLength(), "UTF-8"));
                    int port = o.optInt("port", 80);
                    String ip = p.getAddress().getHostAddress();
                    final String url = "http://" + ip + (port == 80 ? "" : ":" + port);
                    prefs.edit().putString("server", url).apply();
                    ui.post(new Runnable() {
                        public void run() {
                            connected = false;
                            base = url;
                            web.loadUrl(url + "/");
                        }
                    });
                } catch (Exception e) {
                    Log.w(TAG, "discover: " + e);
                } finally {
                    if (sock != null) sock.close();
                    discovering = false;
                }
            }
        }).start();
    }

    void download(String url, String mime) {
        try {
            String name = url.substring(url.lastIndexOf('/') + 1);
            try {
                name = java.net.URLDecoder.decode(name, "UTF-8");
            } catch (Exception ignored) { }
            if (name.length() > 80) name = name.substring(name.length() - 80);
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            req.setMimeType(mime);
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            dm.enqueue(req);
            Toast.makeText(this, "Скачивается: " + name, Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(this, "Не удалось скачать", Toast.LENGTH_SHORT).show();
        }
    }

    String versionName(){
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
        catch (Exception e) { return "?"; }
    }

    void toast(String s){
        Toast.makeText(this, s, Toast.LENGTH_SHORT).show();
    }

    /**
     * MENU: сначала пробуем открыть полноэкранные настройки внутри веб-интерфейса.
     * Старые серверы/страницы без window.openSettings остаются с нативным меню.
     */
    void showMenu(){
        runOnUiThread(new Runnable() {
            public void run() {
                final WebView w = web;
                if (w == null) {
                    showNativeMenu();
                    return;
                }
                try {
                    w.evaluateJavascript(
                            "window.openSettings ? (window.openSettings(), 'true') : 'false'",
                            new ValueCallback<String>() {
                                @Override
                                public void onReceiveValue(String value) {
                                    // evaluateJavascript отдаёт JSON: строка 'true' придёт как "true".
                                    if (!isJsTrue(value)) showNativeMenu();
                                }
                            });
                } catch (Throwable t) {
                    Log.w(TAG, "openSettings: " + t);
                    showNativeMenu();
                }
            }
        });
    }

    static boolean isJsTrue(String value){
        if (value == null) return false;
        String v = value.trim();
        if (v.length() >= 2 && v.charAt(0) == '"' && v.charAt(v.length() - 1) == '"') {
            v = v.substring(1, v.length() - 1).replace("\\\"", "\"");
        }
        return "true".equals(v);
    }

    /** Прежнее нативное меню — используется, если веб-настройки недоступны. */
    void showNativeMenu(){
        final String[] items = new String[]{"Проверить обновления", "Найти телефон в сети", "Войти в облако", "Ввести адрес сервера"};
        new AlertDialog.Builder(this)
                .setTitle("CleanLink Client " + versionName())
                .setItems(items, new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int which) {
                        if (which == 0) checkUpdates(true);
                        else if (which == 1) {
                            connected = false;
                            discovering = false;
                            showSearching("Ищу телефон в сети…");
                            discover();
                        }
                        else if (which == 2) load("https://chat.l-chat.ru");
                        else askAddress();
                    }
                })
                .setNegativeButton("Отмена", null)
                .show();
    }

    void checkUpdates(final boolean manual){
        if (updateBusy) return;
        updateBusy = true;
        if (manual) toast("Проверяю обновления…");
        new Thread(new Runnable() {
            public void run() {
                try {
                    String api = "https://api.github.com/repos/" + REPO + "/releases?per_page=30&t=" + System.currentTimeMillis();
                    HttpURLConnection c = (HttpURLConnection) new URL(api).openConnection();
                    c.setConnectTimeout(12000);
                    c.setReadTimeout(20000);
                    c.setRequestProperty("User-Agent", "CleanLink-Client");
                    c.setRequestProperty("Accept", "application/vnd.github+json");
                    int code = c.getResponseCode();
                    if (code != 200) throw new IOException("HTTP " + code);
                    JSONArray arr = new JSONArray(readAll(c.getInputStream()));
                    c.disconnect();
                    JSONObject rel = null;
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject r = arr.optJSONObject(i);
                        if (r == null) continue;
                        String tag = r.optString("tag_name", "");
                        if (r.optBoolean("draft") || r.optBoolean("prerelease")) continue;
                        if (tag.startsWith(CLIENT_TAG)) { rel = r; break; }
                    }
                    if (rel == null) throw new IOException("нет релизов клиента");
                    String tag = rel.optString("tag_name", "");
                    String manifestUrl = null, apkUrl = null;
                    JSONArray assets = rel.optJSONArray("assets");
                    for (int i = 0; assets != null && i < assets.length(); i++) {
                        JSONObject a = assets.optJSONObject(i);
                        if (a == null) continue;
                        String n = a.optString("name", "");
                        if (n.equals("client-version.json")) manifestUrl = a.optString("browser_download_url", "");
                        if (n.equals("CleanLink-Client-TV.apk")) apkUrl = a.optString("browser_download_url", "");
                    }
                    if (manifestUrl == null) throw new IOException("нет client-version.json");
                    JSONObject ver = new JSONObject(readUrl(manifestUrl));
                    int vc = ver.optInt("versionCode", 0);
                    final String vn = ver.optString("versionName", tag.replace(CLIENT_TAG, ""));
                    String apkName = ver.optString("apk", "CleanLink-Client-TV.apk");
                    if (apkUrl == null || apkUrl.length() == 0) {
                        apkUrl = "https://github.com/" + REPO + "/releases/download/" + tag + "/" + apkName;
                    }
                    final String apkFinal = apkUrl;
                    int current = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
                    if (vc > current) {
                        runOnUiThread(new Runnable() {
                            public void run() {
                                new AlertDialog.Builder(TvClientActivity.this)
                                        .setTitle("Обновление CleanLink Client")
                                        .setMessage("Доступна версия " + vn + ". Обновить сейчас?")
                                        .setPositiveButton("Обновить", new DialogInterface.OnClickListener() {
                                            public void onClick(DialogInterface d, int w) { downloadUpdate(apkFinal); }
                                        })
                                        .setNegativeButton("Позже", null)
                                        .show();
                            }
                        });
                    } else if (manual) {
                        runOnUiThread(new Runnable() {
                            public void run() { toast("У вас последняя версия " + versionName()); }
                        });
                    }
                } catch (final Exception e) {
                    if (manual) {
                        runOnUiThread(new Runnable() {
                            public void run() { toast("Не удалось проверить: " + e.getMessage()); }
                        });
                    }
                } finally {
                    updateBusy = false;
                }
            }
        }).start();
    }

    String readAll(InputStream in) throws IOException {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        in.close();
        return out.toString("UTF-8");
    }

    String readUrl(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(12000);
        c.setReadTimeout(15000);
        c.setInstanceFollowRedirects(true);
        c.setRequestProperty("User-Agent", "CleanLink-Client");
        int code = c.getResponseCode();
        if (code != 200) throw new IOException("HTTP " + code);
        String s = readAll(c.getInputStream());
        c.disconnect();
        return s;
    }

    void downloadUpdate(final String url){
        toast("Скачиваю обновление…");
        new Thread(new Runnable() {
            public void run() {
                HttpURLConnection c = null;
                try {
                    File out = new File(getCacheDir(), "client-update.apk");
                    if (out.exists()) out.delete();
                    String u = url + (url.indexOf('?') >= 0 ? "&" : "?") + "t=" + System.currentTimeMillis();
                    c = (HttpURLConnection) new URL(u).openConnection();
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(60000);
                    c.setInstanceFollowRedirects(true);
                    c.setRequestProperty("User-Agent", "CleanLink-Client");
                    int code = c.getResponseCode();
                    if (code != 200) throw new IOException("HTTP " + code);
                    long total = c.getContentLength();
                    InputStream in = c.getInputStream();
                    FileOutputStream fos = new FileOutputStream(out);
                    byte[] buf = new byte[65536];
                    int n;
                    long done = 0;
                    while ((n = in.read(buf)) > 0) { fos.write(buf, 0, n); done += n; }
                    fos.close();
                    in.close();
                    if (total > 0 && done < total) throw new IOException("файл скачался не полностью");
                    FileInputStream chk = new FileInputStream(out);
                    int b1 = chk.read(), b2 = chk.read();
                    chk.close();
                    if (b1 != 'P' || b2 != 'K') throw new IOException("скачался не APK");
                    runOnUiThread(new Runnable() {
                        public void run() { installUpdate(); }
                    });
                } catch (final Exception e) {
                    runOnUiThread(new Runnable() {
                        public void run() { toast("Не удалось скачать: " + e.getMessage()); }
                    });
                } finally {
                    if (c != null) c.disconnect();
                }
            }
        }).start();
    }

    void installUpdate(){
        try {
            File apk = new File(getCacheDir(), "client-update.apk");
            if (!apk.exists()) { toast("Файл обновления не найден"); return; }
            if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
                pendingInstall = true;
                toast("Разрешите установку приложений для CleanLink Client");
                startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName())));
                return;
            }
            pendingInstall = false;
            Uri uri = Uri.parse("content://" + UpdateProvider.AUTHORITY + "/client-update.apk");
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (Exception e) {
            toast("Не удалось запустить установщик: " + e.getMessage());
        }
    }

    @Override
    protected void onResume(){
        super.onResume();
        if (pendingInstall) {
            File apk = new File(getCacheDir(), "client-update.apk");
            if (apk.exists() && (Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls())) {
                installUpdate();
            }
        }
    }

    void askAddress() {
        final EditText ed = new EditText(this);
        ed.setInputType(InputType.TYPE_CLASS_TEXT);
        ed.setHint("http://192.168.1.5");
        ed.setText(base);
        new AlertDialog.Builder(this)
                .setTitle("Адрес телефона")
                .setView(ed)
                .setPositiveButton("Подключиться", new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int w) {
                        String v = ed.getText().toString().trim();
                        if (v.length() == 0) return;
                        if (!v.startsWith("http://") && !v.startsWith("https://")) v = "http://" + v;
                        v = v.replaceAll("/+$", "");
                        prefs.edit().putString("server", v).apply();
                        load(v);
                    }
                })
                .setNegativeButton("Отмена", null)
                .show();
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_MENU) {
            showMenu();
            return true;
        }
        if (keyCode == KeyEvent.KEYCODE_DPAD_CENTER && !connected) {
            askAddress();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack() && connected) web.goBack();
        else super.onBackPressed();
    }
}
