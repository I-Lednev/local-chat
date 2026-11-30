package com.localchat.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.Toast;

import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.provider.Settings;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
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

public class MainActivity extends Activity {
    static final String TAG = "LocalChat";
    static final int REQ_FILE = 1001;
    static final int DISCOVERY_PORT = 8099;

    WebView web;
    NotesStore notes;
    SharedPreferences prefs;
    ValueCallback<Uri[]> pendingFiles;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences("localchat", MODE_PRIVATE);
        notes = new NotesStore(this);

        web = new WebView(this);
        setContentView(web, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        try {
            getWindow().setStatusBarColor(0xFF0B0F14);
            getWindow().setNavigationBarColor(0xFF0D131A);
        } catch (Throwable ignored) {
        }

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        // страница грузится из assets (file://), а чат ходит на http://ПК:8080 —
        // без этих двух флагов WebView такие запросы блокирует
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setSupportMultipleWindows(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100);
        try {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        } catch (Throwable ignored) {
        }

        web.addJavascriptInterface(new Bridge(), "Native");
        web.setWebChromeClient(new Chrome());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (u == null) return false;
                String scheme = u.getScheme() == null ? "" : u.getScheme();
                if (scheme.equals("http") || scheme.equals("https")) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, u));
                        return true;
                    } catch (Exception ignored) {
                        return false;
                    }
                }
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
            }
        });

        web.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                        String mimeType, long contentLength) {
                download(url, guessName(contentDisposition, url));
            }
        });

        CookieManager.getInstance().setAcceptCookie(true);
        web.loadUrl("file:///android_asset/index.html");
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript(
                "(window.onAndroidBack && window.onAndroidBack()) ? 'true' : 'false'",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        if (!"true".equals(value)) {
                            if (web.canGoBack()) web.goBack();
                            else finish();
                        }
                    }
                });
    }

    void toast(String msg) {
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show();
    }

    void callJs(final String js) {
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    web.evaluateJavascript(js, null);
                } catch (Exception ignored) {
                }
            }
        });
    }

    static String guessName(String disposition, String url) {
        try {
            if (disposition != null) {
                String[] parts = disposition.split(";");
                for (String p : parts) {
                    p = p.trim();
                    if (p.toLowerCase().startsWith("filename*=")) {
                        String v = p.substring(10);
                        int q = v.lastIndexOf("''");
                        if (q >= 0) v = v.substring(q + 2);
                        return Uri.decode(v);
                    }
                    if (p.toLowerCase().startsWith("filename=")) {
                        String v = p.substring(9).replace("\"", "");
                        return Uri.decode(v);
                    }
                }
            }
            String path = Uri.parse(url).getLastPathSegment();
            if (path != null && path.length() > 0) return path;
        } catch (Exception ignored) {
        }
        return "file";
    }

    void download(String url, String name) {
        try {
            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            req.setTitle(name);
            req.setDescription("Загрузка из «Заметки и чат»");
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            if (Build.VERSION.SDK_INT >= 29) {
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            } else {
                req.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, name);
            }
            dm.enqueue(req);
            toast("Скачивается: " + name);
        } catch (Exception e) {
            toast("Не удалось скачать: " + e.getMessage());
        }
    }

    void doDiscover() {
        new Thread(new Runnable() {
            public void run() {
                DatagramSocket sock = null;
                try {
                    sock = new DatagramSocket();
                    sock.setBroadcast(true);
                    sock.setSoTimeout(1600);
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
                    } catch (Exception ignored) {
                    }
                    try {
                        targets.add(InetAddress.getByName("255.255.255.255"));
                    } catch (Exception ignored) {
                    }

                    for (InetAddress a : targets) {
                        try {
                            sock.send(new DatagramPacket(msg, msg.length, a, DISCOVERY_PORT));
                        } catch (Exception ignored) {
                        }
                    }

                    byte[] buf = new byte[4096];
                    DatagramPacket p = new DatagramPacket(buf, buf.length);
                    sock.receive(p);
                    JSONObject o = new JSONObject(new String(buf, 0, p.getLength(), "UTF-8"));
                    int port = o.optInt("port", 8080);
                    String ip = p.getAddress().getHostAddress();
                    JSONObject res = new JSONObject();
                    res.put("url", "http://" + ip + ":" + port);
                    res.put("name", o.optString("name", "ПК"));
                    callJs("window.onDiscovered(" + JSONObject.quote(res.toString()) + ")");
                } catch (Exception e) {
                    Log.w(TAG, "discover: " + e);
                    callJs("window.onDiscovered(null)");
                } finally {
                    if (sock != null) sock.close();
                }
            }
        }).start();
    }

    String appVersionName() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "?";
        }
    }

    int appVersionCode() {
        try {
            PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= 28) return (int) pi.getLongVersionCode();
            return pi.versionCode;
        } catch (Exception e) {
            return 0;
        }
    }

    static String readAll(InputStream in) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        return new String(bos.toByteArray(), "UTF-8");
    }

    /** Спрашивает у GitHub последнюю версию и отдаёт результат странице. */
    void checkUpdate() {
        new Thread(new Runnable() {
            public void run() {
                JSONObject res = new JSONObject();
                try {
                    String url = getString(R.string.update_url);
                    if (url == null || url.trim().length() == 0) throw new IOException("адрес обновлений не задан");
                    // обход кэша: GitHub отдаёт редирект с max-age, иначе телефон
                    // может «видеть» старую версию ещё несколько минут
                    String bust = url + (url.indexOf('?') >= 0 ? "&" : "?") + "t=" + System.currentTimeMillis();
                    HttpURLConnection c = (HttpURLConnection) new URL(bust).openConnection();
                    c.setUseCaches(false);
                    c.setConnectTimeout(12000);
                    c.setReadTimeout(15000);
                    c.setInstanceFollowRedirects(true);
                    c.setRequestProperty("Cache-Control", "no-cache");
                    c.setRequestProperty("User-Agent", "LocalChat-Android");
                    int code = c.getResponseCode();
                    if (code != 200) throw new IOException("HTTP " + code);
                    JSONObject o = new JSONObject(readAll(c.getInputStream()));
                    c.disconnect();
                    int vc = o.optInt("versionCode", 0);
                    String apk = o.optString("apk", "LocalChat.apk");
                    String base = url.substring(0, url.lastIndexOf('/') + 1);
                    res.put("versionCode", vc);
                    res.put("versionName", o.optString("versionName", ""));
                    res.put("notes", o.optString("notes", ""));
                    res.put("newer", vc > appVersionCode());
                    res.put("url", base + apk);
                    res.put("current", appVersionName());
                } catch (Exception e) {
                    res = new JSONObject();
                    try {
                        res.put("error", String.valueOf(e.getMessage()));
                    } catch (Exception ignored) {
                    }
                }
                callJs("window.onUpdateInfo(" + JSONObject.quote(res.toString()) + ")");
            }
        }).start();
    }

    volatile boolean updateCancel = false;

    void sendStage(String stage, int pct, long done, long total) {
        try {
            JSONObject o = new JSONObject();
            o.put("stage", stage);
            o.put("pct", pct);
            o.put("done", done);
            o.put("total", total);
            callJs("window.onUpdateProgress(" + JSONObject.quote(o.toString()) + ")");
        } catch (Exception ignored) {
        }
    }

    void cancelUpdate() {
        updateCancel = true;
    }

    /** Скачивает APK, показывает этапы и передаёт файл системному установщику. */
    void installUpdate(final String url) {
        updateCancel = false;
        new Thread(new Runnable() {
            public void run() {
                HttpURLConnection c = null;
                File out = new File(getCacheDir(), "update.apk");
                try {
                    sendStage("preparing", -1, 0, 0);
                    if (out.exists() && !out.delete()) throw new IOException("не удалось заменить старый файл");
                    if (updateCancel) {
                        sendStage("cancelled", 0, 0, 0);
                        return;
                    }
                    c = (HttpURLConnection) new URL(url + (url.indexOf('?') >= 0 ? "&" : "?") + "t=" + System.currentTimeMillis()).openConnection();
                    c.setUseCaches(false);
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(30000);
                    c.setInstanceFollowRedirects(true);
                    c.setRequestProperty("Cache-Control", "no-cache");
                    c.setRequestProperty("User-Agent", "LocalChat-Android");
                    int code = c.getResponseCode();
                    if (code != 200) throw new IOException("HTTP " + code);
                    long total = c.getContentLength();
                    InputStream in = c.getInputStream();
                    FileOutputStream fos = new FileOutputStream(out);
                    byte[] buf = new byte[65536];
                    long done = 0;
                    long lastSend = 0;
                    int n;
                    sendStage("download", total > 0 ? 0 : -1, 0, total);
                    while ((n = in.read(buf)) > 0) {
                        if (updateCancel) {
                            fos.close();
                            in.close();
                            out.delete();
                            sendStage("cancelled", 0, done, total);
                            return;
                        }
                        fos.write(buf, 0, n);
                        done += n;
                        long now = System.currentTimeMillis();
                        if (now - lastSend > 120 || (total > 0 && done >= total)) {
                            lastSend = now;
                            sendStage("download", total > 0 ? (int) (done * 100 / total) : -1, done, total);
                        }
                    }
                    fos.close();
                    in.close();
                    if (total > 0 && done < total) throw new IOException("файл скачался не полностью");
                    sendStage("verify", 100, done, total);
                    FileInputStream chk = new FileInputStream(out);
                    int b1 = chk.read();
                    int b2 = chk.read();
                    chk.close();
                    if (b1 != 'P' || b2 != 'K') throw new IOException("скачался не APK");
                    sendStage("install", 100, done, total);
                    launchInstaller();
                } catch (Exception e) {
                    callJs("window.onUpdateError(" + JSONObject.quote(String.valueOf(e.getMessage())) + ")");
                } finally {
                    if (c != null) c.disconnect();
                }
            }
        }).start();
    }

    void launchInstaller() {
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    File apk = new File(getCacheDir(), "update.apk");
                    if (!apk.exists()) {
                        toast("Файл обновления не найден");
                        return;
                    }
                    if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
                        toast("Разрешите установку из «Заметки и чат» и нажмите «Скачать» ещё раз");
                        callJs("window.onUpdateNeedPermission()");
                        startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + getPackageName())));
                        return;
                    }
                    PackageInstaller installer = getPackageManager().getPackageInstaller();
                    PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(
                            PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                    params.setAppPackageName(getPackageName());
                    int sessionId = installer.createSession(params);
                    PackageInstaller.Session session = installer.openSession(sessionId);
                    try {
                        OutputStream os = session.openWrite("update.apk", 0, apk.length());
                        FileInputStream in = new FileInputStream(apk);
                        byte[] buf = new byte[65536];
                        int n;
                        while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                        in.close();
                        session.fsync(os);
                        os.close();
                    } finally {
                        session.close();
                    }
                    Intent result = new Intent(MainActivity.this, InstallResultReceiver.class);
                    result.setAction(InstallResultReceiver.ACTION);
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                    if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
                    PendingIntent pi = PendingIntent.getBroadcast(MainActivity.this, sessionId, result, flags);
                    session.commit(pi.getIntentSender());
                } catch (Exception e) {
                    toast("Не удалось запустить установку: " + e.getMessage());
                    callJs("window.onUpdateError(" + JSONObject.quote(String.valueOf(e.getMessage())) + ")");
                }
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE) {
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int n = data.getClipData().getItemCount();
                    result = new Uri[n];
                    for (int i = 0; i < n; i++) result[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    result = new Uri[]{data.getData()};
                }
            }
            if (pendingFiles != null) {
                pendingFiles.onReceiveValue(result);
                pendingFiles = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    /** Мост для страницы: window.Native.* */
    class Bridge {
        @JavascriptInterface
        public String list() {
            return notes.listJson();
        }

        @JavascriptInterface
        public String get(String id) {
            return notes.getJson(id);
        }

        @JavascriptInterface
        public String save(String json) {
            return notes.saveJson(json);
        }

        @JavascriptInterface
        public void remove(String id) {
            notes.remove(id);
        }

        @JavascriptInterface
        public String getServer() {
            return prefs.getString("server", "");
        }

        @JavascriptInterface
        public void setServer(String url) {
            prefs.edit().putString("server", url == null ? "" : url).apply();
        }

        @JavascriptInterface
        public void discover() {
            doDiscover();
        }

        @JavascriptInterface
        public void open(String url) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (Exception e) {
                toast("Не удалось открыть: " + e.getMessage());
            }
        }

        @JavascriptInterface
        public void download(String url, String name) {
            MainActivity.this.download(url, name);
        }

        @JavascriptInterface
        public void toast(String msg) {
            MainActivity.this.toast(msg);
        }

        @JavascriptInterface
        public String version() {
            return appVersionName();
        }

        @JavascriptInterface
        public String versionName() {
            return appVersionName();
        }

        @JavascriptInterface
        public int versionCode() {
            return appVersionCode();
        }

        @JavascriptInterface
        public void checkUpdate() {
            MainActivity.this.checkUpdate();
        }

        @JavascriptInterface
        public void installUpdate(String url) {
            MainActivity.this.installUpdate(url);
        }

        @JavascriptInterface
        public void cancelUpdate() {
            MainActivity.this.cancelUpdate();
        }
    }

    class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                         FileChooserParams params) {
            if (pendingFiles != null) pendingFiles.onReceiveValue(null);
            pendingFiles = callback;
            try {
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                startActivityForResult(Intent.createChooser(i, "Выберите файл"), REQ_FILE);
                return true;
            } catch (Exception e) {
                pendingFiles = null;
                return false;
            }
        }

        @Override
        public boolean onConsoleMessage(ConsoleMessage m) {
            Log.d(TAG, m.message() + " @" + m.lineNumber());
            return true;
        }

        @Override
        public boolean onJsAlert(WebView view, String url, String message, final JsResult result) {
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton("OK", new DialogInterface.OnClickListener() {
                        public void onClick(DialogInterface d, int w) {
                            result.confirm();
                        }
                    })
                    .setOnCancelListener(new DialogInterface.OnCancelListener() {
                        public void onCancel(DialogInterface d) {
                            result.cancel();
                        }
                    })
                    .show();
            return true;
        }

        @Override
        public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton("OK", new DialogInterface.OnClickListener() {
                        public void onClick(DialogInterface d, int w) {
                            result.confirm();
                        }
                    })
                    .setNegativeButton("Отмена", new DialogInterface.OnClickListener() {
                        public void onClick(DialogInterface d, int w) {
                            result.cancel();
                        }
                    })
                    .setOnCancelListener(new DialogInterface.OnCancelListener() {
                        public void onCancel(DialogInterface d) {
                            result.cancel();
                        }
                    })
                    .show();
            return true;
        }

        @Override
        public boolean onJsPrompt(WebView view, String url, String message, String defaultValue,
                                  final JsPromptResult result) {
            final EditText input = new EditText(MainActivity.this);
            input.setSingleLine(true);
            input.setText(defaultValue == null ? "" : defaultValue);
            new AlertDialog.Builder(MainActivity.this)
                    .setTitle(message)
                    .setView(input)
                    .setPositiveButton("OK", new DialogInterface.OnClickListener() {
                        public void onClick(DialogInterface d, int w) {
                            result.confirm(input.getText().toString());
                        }
                    })
                    .setNegativeButton("Отмена", new DialogInterface.OnClickListener() {
                        public void onClick(DialogInterface d, int w) {
                            result.cancel();
                        }
                    })
                    .setOnCancelListener(new DialogInterface.OnCancelListener() {
                        public void onCancel(DialogInterface d) {
                            result.cancel();
                        }
                    })
                    .show();
            return true;
        }
    }
}
