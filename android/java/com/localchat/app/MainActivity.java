package com.localchat.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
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

import fi.iki.elonen.NanoHTTPD;

import org.json.JSONArray;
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
import java.util.Collections;
import java.util.Comparator;
import java.util.Enumeration;
import java.util.List;

public class MainActivity extends Activity implements ServerHost {
    static final String TAG = "LocalChat";
    static final int REQ_FILE = 1001;
    static final int REQ_CAMERA = 1003;
    static final int REQ_GALLERY = 1004;
    static final int REQ_LINK_FILE = 1005;
    static final int REQ_MEDIA = 1006;
    static final int DISCOVERY_PORT = 8099;

    /** true — файлы из галереи храним ссылкой на оригинал, false — копией в files/. */
    static final String PREF_LINK_ORIGINALS = "link_originals";

    WebView web;
    NotesStore notes;
    ChatStore chat;
    SharedPreferences prefs;
    ValueCallback<Uri[]> pendingFiles;
    Uri cameraUri;
    android.media.MediaRecorder voiceRecorder;
    File voiceFile;
    long voiceStartedAt;
    String pickChat, pickDevId, pickDevName;
    /** Куда грузить выбранное: пусто — локальный сервер, иначе облако. */
    String pickBase = "", pickAuth = "";
    String shareText;
    final java.util.List<Uri> shareUris = new java.util.ArrayList<Uri>();
    boolean sharePending = false;
    int serverPort = 0;
    ConnectivityManager.NetworkCallback netCallback;
    boolean pageLoaded = false;
    /** true после onPageFinished — можно безопасно звать window.onNativeOpenChat. */
    boolean pageReady = false;
    /** Чат из нажатого уведомления, ждёт загрузки страницы. */
    String pendingChat;
    /** Маршрут из уведомления: chat:<id> или approval. */
    String pendingRoute;

    /* --- сетка медиа: фоновые превью и кэш --- */
    static final int MEDIA_THUMB_SIZE = 384;
    /* 2 потока: превью заполняются в порядке списка — сверху вниз */
    final java.util.concurrent.ExecutorService mediaThumbPool =
            java.util.concurrent.Executors.newFixedThreadPool(2);
    final Object mediaThumbLock = new Object();
    int mediaThumbGen = 0;
    final android.util.LruCache<String, String> mediaThumbMem =
            new android.util.LruCache<String, String>(4 * 1024 * 1024) {
                protected int sizeOf(String k, String v) {
                    return v == null ? 0 : v.length();
                }
            };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences("localchat", MODE_PRIVATE);

        web = new WebView(this);
        setContentView(web, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // Свайп от левого края открывает шторку. По умолчанию Android
        // забирает этот жест себе («назад») и закрывает приложение.
        web.addOnLayoutChangeListener(new android.view.View.OnLayoutChangeListener() {
            @Override
            public void onLayoutChange(android.view.View v, int l, int t, int r, int b,
                                       int ol, int ot, int or, int ob) {
                applyEdgeExclusion();
            }
        });

        try {
            // edge-to-edge: фон страницы заполняет статус-бар и низ
            android.view.Window w = getWindow();
            w.setStatusBarColor(0x00000000);
            w.setNavigationBarColor(0x00000000);
            if (Build.VERSION.SDK_INT >= 30) {
                w.setDecorFitsSystemWindows(false);
            } else {
                w.getDecorView().setSystemUiVisibility(
                        android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                                | android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                                | android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
            }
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
        // Google Password Manager / autofill не должен предлагать сохранять формы
        // из WebView: это чат, а не сайт с логином. Ввод при этом не ломается.
        try {
            s.setSaveFormData(false);
        } catch (Throwable ignored) {
        }
        try {
            s.setSavePassword(false);
        } catch (Throwable ignored) {
        }
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                // отключаем autofill для всего WebView и его потомков (полей чата)
                web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
            } catch (Throwable ignored) {
            }
        }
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
                pageReady = true;
                deliverPendingChat();
                deliverPendingRoute();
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
        // сервер живёт в фоновом сервисе: приложение можно свернуть или
        // заблокировать экран — чат продолжит работать
        AppCtx.init(this);
        chat = AppCtx.chat();
        notes = AppCtx.notes();
        askNotificationPermission();
        askAudioPermission();
        startServerService();
        registerNetworkWatch();
        handleShareIntent(getIntent());
        handleOpenChatIntent(getIntent());
    }

    /**
     * Не отдаём Android левый край экрана под системный жест «назад».
     * Система учитывает не больше 200dp по высоте, поэтому исключаем
     * полосу 200dp в середине экрана — там чаще всего начинают свайп.
     */
    void applyEdgeExclusion() {
        if (Build.VERSION.SDK_INT < 29 || web == null) return;
        web.post(new Runnable() {
            @Override
            public void run() {
                int h = web.getHeight();
                if (h <= 0) return;
                float d = getResources().getDisplayMetrics().density;
                int edge = Math.round(30 * d);
                int band = Math.min(h, Math.round(200 * d));
                int top = Math.max(0, (h - band) / 2);
                try {
                    web.setSystemGestureExclusionRects(
                            java.util.Collections.singletonList(new Rect(0, top, edge, top + band)));
                } catch (Throwable ignored) {
                }
            }
        });
    }

    /** Android 13+: без разрешения не показываются уведомления о запросах доступа. */
    void askNotificationPermission() {
        try {
            if (Build.VERSION.SDK_INT >= 33
                    && checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 7);
            }
        } catch (Exception ignored) {
        }
    }

    /** Микрофон для голосовых сообщений (WebView MediaRecorder). */
    void askAudioPermission() {
        try {
            if (checkSelfPermission("android.permission.RECORD_AUDIO")
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{"android.permission.RECORD_AUDIO"}, 8);
            }
        } catch (Exception ignored) {
        }
    }

    /** Телевизор (Android TV / Google TV): другой стиль интерфейса и управление пультом. */
    boolean isTvDevice() {
        try {
            if (getPackageManager().hasSystemFeature("android.software.leanback")) return true;
        } catch (Throwable ignored) {
        }
        int mode = getResources().getConfiguration().uiMode
                & android.content.res.Configuration.UI_MODE_TYPE_MASK;
        return mode == android.content.res.Configuration.UI_MODE_TYPE_TELEVISION;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleShareIntent(intent);
        handleOpenChatIntent(intent);
    }

    /** Нажатие на уведомление: открыть чат или экран подтверждения. */
    void handleOpenChatIntent(Intent intent) {
        if (intent == null) return;
        String route = intent.getStringExtra("route");
        if (route != null && route.trim().length() > 0) {
            pendingRoute = route.trim();
            deliverPendingRoute();
        }
        String cid = intent.getStringExtra("chat");
        if (cid == null || cid.trim().length() == 0) return;
        pendingChat = cid.trim();
        ServerService.setCurrentChatStatic(pendingChat);
        deliverPendingChat();
    }

    void deliverPendingChat() {
        if (!pageReady || pendingChat == null) return;
        String cid = pendingChat;
        pendingChat = null;
        callJs("window.onNativeOpenChat(" + JSONObject.quote(cid) + ")");
    }

    void deliverPendingRoute() {
        if (!pageReady || pendingRoute == null) return;
        String route = pendingRoute;
        pendingRoute = null;
        callJs("window.onNativeRoute(" + JSONObject.quote(route) + ")");
    }

    /** Приём «Поделиться» из других приложений. */
    void handleShareIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) return;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        java.util.ArrayList<Uri> uris = new java.util.ArrayList<Uri>();
        try {
            Uri u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) uris.add(u);
        } catch (Exception ignored) {
        }
        if (intent.getClipData() != null) {
            for (int i = 0; i < intent.getClipData().getItemCount(); i++) {
                Uri u = intent.getClipData().getItemAt(i).getUri();
                if (u != null && !uris.contains(u)) uris.add(u);
            }
        }
        if (uris.isEmpty() && Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            try {
                java.util.ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (list != null) {
                    for (Uri u : list) if (u != null && !uris.contains(u)) uris.add(u);
                }
            } catch (Exception ignored) {
            }
        }
        if ((text == null || text.trim().length() == 0) && uris.isEmpty()) return;
        shareText = text;
        shareUris.clear();
        shareUris.addAll(uris);
        sharePending = true;
        deliverShareWhenReady();
    }

    void deliverShareWhenReady() {
        if (!sharePending) return;
        final java.util.List<Uri> uris = new java.util.ArrayList<Uri>(shareUris);
        final String text = shareText;
        sharePending = false;
        shareText = null;
        shareUris.clear();
        promptShareChat(uris, text);
    }

    /** Спрашиваем, в какой чат отправить то, чем поделились. */
    void promptShareChat(final java.util.List<Uri> uris, final String text) {
        try {
            final JSONArray arr = chat.chatListJson();
            if (arr.length() == 0) return;
            final String[] ids = new String[arr.length()];
            final String[] names = new String[arr.length()];
            for (int i = 0; i < arr.length(); i++) {
                JSONObject c = arr.optJSONObject(i);
                ids[i] = c.optString("id");
                names[i] = c.optString("name", "Чат");
            }
            runOnUiThread(new Runnable() {
                public void run() {
                    try {
                        new AlertDialog.Builder(MainActivity.this)
                                .setTitle("Отправить в чат")
                                .setItems(names, new DialogInterface.OnClickListener() {
                                    public void onClick(DialogInterface d, int which) {
                                        sendShareTo(ids[which], uris, text);
                                    }
                                })
                                .show();
                    } catch (Exception ignored) {
                    }
                }
            });
        } catch (Exception e) {
            Log.w(TAG, "share prompt: " + e);
        }
    }

    void sendShareTo(String cid, java.util.List<Uri> uris, String text) {
        String devId = prefs.getString("devId", "");
        String devName = prefs.getString("devName", prefs.getString("name", "Телефон"));
        if (text != null && text.trim().length() > 0) sendTextNative(cid, text, devId, devName);
        for (Uri u : uris) uploadUri(u, cid, devId, devName);
        callJs("window.onNativeOpenChat(" + JSONObject.quote(cid) + ")");
    }

    /** Локальная точка доступа (без интернета) для доступа гостя к одному чату. */
    WifiManager.LocalOnlyHotspotReservation hotspotReservation;

    void startHotspot() {
        if (Build.VERSION.SDK_INT < 26) {
            callJs("window.onHotspot(null)");
            return;
        }
        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm == null) throw new IOException("нет Wi-Fi");
            wm.startLocalOnlyHotspot(new WifiManager.LocalOnlyHotspotCallback() {
                @Override
                public void onStarted(WifiManager.LocalOnlyHotspotReservation r) {
                    hotspotReservation = r;
                    try {
                        android.net.wifi.WifiConfiguration cfg = r.getWifiConfiguration();
                        JSONObject o = new JSONObject();
                        o.put("ssid", cfg.SSID);
                        o.put("pass", cfg.preSharedKey);
                        o.put("ip", hotspotIp());
                        o.put("port", serverPort);
                        callJs("window.onHotspot(" + JSONObject.quote(o.toString()) + ")");
                    } catch (Exception e) {
                        callJs("window.onHotspot(null)");
                    }
                }

                @Override
                public void onFailed(int reason) {
                    callJs("window.onHotspot(null)");
                }

                @Override
                public void onStopped() {
                    hotspotReservation = null;
                }
            }, new Handler(getMainLooper()));
        } catch (Exception e) {
            Log.w(TAG, "hotspot: " + e);
            callJs("window.onHotspot(null)");
        }
    }

    String hotspotIp() {
        try {
            java.util.Enumeration<java.net.NetworkInterface> ifs = java.net.NetworkInterface.getNetworkInterfaces();
            while (ifs != null && ifs.hasMoreElements()) {
                java.net.NetworkInterface ni = ifs.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                String name = ni.getName() == null ? "" : ni.getName().toLowerCase();
                for (java.net.InterfaceAddress ia : ni.getInterfaceAddresses()) {
                    java.net.InetAddress a = ia.getAddress();
                    if (a == null || a.getAddress().length != 4) continue;
                    String ip = a.getHostAddress();
                    if (ip.startsWith("192.168.49.") || name.startsWith("ap") || name.startsWith("swlan")) {
                        return ip;
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return "192.168.49.1";
    }

    void sendTextNative(final String chat, final String text, final String devId, final String devName) {
        new Thread(new Runnable() {
            public void run() {
                try {
                    if (serverPort <= 0) return;
                    JSONObject o = new JSONObject();
                    o.put("text", text);
                    o.put("chat", chat);
                    byte[] body = o.toString().getBytes("UTF-8");
                    String url = "http://127.0.0.1" + (serverPort == 80 ? "" : ":" + serverPort) + "/api/messages";
                    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(30000);
                    c.setRequestMethod("POST");
                    c.setDoOutput(true);
                    c.setFixedLengthStreamingMode(body.length);
                    c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                    c.setRequestProperty("X-Device-Id", devId == null ? "" : devId);
                    c.setRequestProperty("X-Device-Name",
                            java.net.URLEncoder.encode(devName == null ? "" : devName, "UTF-8"));
                    String pin = pinCode();
                    if (pin.length() > 0) c.setRequestProperty("X-Pin", pin);
                    OutputStream os = c.getOutputStream();
                    os.write(body);
                    os.close();
                    c.getResponseCode();
                    c.disconnect();
                } catch (Exception e) {
                    Log.w(TAG, "share text: " + e);
                }
            }
        }).start();
    }

    /** Слушаем смену сети: при подключении к другому Wi-Fi сразу публикуем новый адрес. */
    void registerNetworkWatch() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return;
            NetworkRequest req = new NetworkRequest.Builder()
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .build();
            netCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    republishSoon();
                    notifyWebNetwork();
                }

                @Override
                public void onLost(Network network) {
                    republishSoon();
                    notifyWebNetwork();
                }
            };
            cm.registerNetworkCallback(req, netCallback);
        } catch (Exception e) {
            Log.w(TAG, "network watch: " + e);
        }
    }

    void republishSoon() {
        new Handler(Looper.getMainLooper()).postDelayed(new Runnable() {
            public void run() {
                publishNow();
            }
        }, 3000);
    }

    /** Сообщаем странице, что сеть/VPN сменились — она сразу переподключится. */
    void notifyWebNetwork() {
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    if (web != null) web.evaluateJavascript(
                            "window.onNetworkChanged&&window.onNetworkChanged()", null);
                } catch (Exception ignored) {
                }
            }
        });
    }

    void publishNow() {
        ServerService.publishNow();
    }

    boolean bound = false;

    /** Запускает фоновый сервис с сервером и подключается к нему. */
    void startServerService() {
        Intent i = new Intent(this, ServerService.class);
        try {
            // если сервис уже жив, но сервер внутри остановлен таймером,
            // повторный startForegroundService ничего не пересоздаст
            if (!ServerService.serviceAlive()) {
                if (Build.VERSION.SDK_INT >= 26) startForegroundService(i);
                else startService(i);
            }
            if (!bound) bound = bindService(i, conn, Context.BIND_AUTO_CREATE);
            if (ServerService.serviceAlive()) ServerService.startServerIfNeeded();
        } catch (Exception e) {
            Log.w(TAG, "сервис не запустился: " + e);
            loadPage();
        }
        // страховка: если привязка почему-то не сработает, всё равно покажем интерфейс
        new Handler(Looper.getMainLooper()).postDelayed(new Runnable() {
            public void run() {
                loadPage();
            }
        }, 1500);
    }

    /** Кнопка «Запустить сервер» в настройках. */
    void startServerFromUi() {
        if (ServerService.serviceAlive()) ServerService.startServerIfNeeded();
        else startServerService();
    }

    ServiceConnection conn = new ServiceConnection() {
        public void onServiceConnected(ComponentName name, IBinder binder) {
            syncPort();
        }

        public void onServiceDisconnected(ComponentName name) {
            serverPort = 0;
        }
    };

    void syncPort() {
        int p = ServerService.port();
        if (p > 0) serverPort = p;
        loadPage();
    }

    /** Грузим интерфейс со своего же мини-сервера (так работают QR и API). */
    void loadPage() {
        if (pageLoaded) return;
        pageLoaded = true;
        if (serverPort <= 0) serverPort = ServerService.port();
        String url = serverPort > 0
                ? phoneServerLocalUrl() + "/"
                : "file:///android_asset/index.html";
        web.loadUrl(url);
    }

    String phoneServerUrl() {
        return "http://localchat.local" + (serverPort == 80 ? "" : ":" + serverPort);
    }

    public File chatFilesDir() {
        File d = new File(getFilesDir(), "files");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    @Override
    public InputStream openLinkedFile(String uri) {
        if (uri == null || uri.length() == 0) return null;
        Uri u;
        try {
            u = Uri.parse(uri);
        } catch (Exception e) {
            return null;
        }
        // openFileDescriptor + AutoCloseInputStream (это FileInputStream):
        // для видео нужен seek по FileChannel, без чтения всего файла.
        try {
            android.os.ParcelFileDescriptor pfd = getContentResolver().openFileDescriptor(u, "r");
            if (pfd != null) {
                try {
                    return new android.os.ParcelFileDescriptor.AutoCloseInputStream(pfd);
                } catch (Exception e) {
                    try {
                        pfd.close();
                    } catch (Exception ignored) {
                    }
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "linked pfd: " + e.getMessage());
        }
        try {
            return getContentResolver().openInputStream(u);
        } catch (Exception e) {
            Log.w(TAG, "linked file: " + e.getMessage());
            return null;
        }
    }

    boolean linkOriginals() {
        return prefs.getBoolean(PREF_LINK_ORIGINALS, true);
    }

    String phoneServerIpUrl() {
        String ip = MdnsResponder.localIpString();
        if (ip == null) return "";
        return "http://" + ip + (serverPort == 80 ? "" : ":" + serverPort);
    }
    String phoneServerLocalUrl() {
        if (serverPort <= 0) return "";
        return "http://127.0.0.1" + (serverPort == 80 ? "" : ":" + serverPort);
    }

    public String pinCode() {
        return prefs.getString("pin", "");
    }

    String ntfyTopic() {
        String t = prefs.getString("topic", "");
        if (t.length() > 0) return t;
        try {
            return getString(R.string.ntfy_topic);
        } catch (Exception e) {
            return "";
        }
    }

    static String sha256hex(String s) {
        try {
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
            byte[] d = md.digest(s.getBytes("UTF-8"));
            StringBuilder b = new StringBuilder();
            for (byte x : d) b.append(String.format("%02x", x));
            return b.toString();
        } catch (Exception e) {
            return "";
        }
    }

    public String phoneServerInfoJson() {
        try {
            JSONObject o = new JSONObject();
            o.put("app", "CleanLink");
            o.put("version", appVersionName());
            String nm = prefs.getString("name", "");
            if (nm.length() == 0) nm = android.os.Build.MODEL;
            o.put("name", nm);
            o.put("port", serverPort);
            org.json.JSONArray urls = new org.json.JSONArray();
            String ipUrl = phoneServerIpUrl();
            if (ipUrl.length() > 0) urls.put(ipUrl);
            urls.put(phoneServerUrl());
            o.put("urls", urls);
            o.put("pin_required", pinCode().length() > 0);
            o.put("files_dir", "");
            o.put("can_open_folder", false);
            o.put("host_os", "android");
            o.put("role", "phone");
            o.put("device", "Android " + android.os.Build.VERSION.RELEASE);
            o.put("notes", notes.count());
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    public String phoneManifestJson() {
        return "{\"name\":\"CleanLink\",\"short_name\":\"Заметки\",\"start_url\":\"./\","
                + "\"display\":\"standalone\",\"background_color\":\"#0b0f14\","
                + "\"theme_color\":\"#0b0f14\",\"icons\":[]}";
    }

    // ------------------------------------------------------------- ServerHost

    @Override
    public ChatStore chat() {
        return chat;
    }

    @Override
    public NotesStore notes() {
        return notes;
    }

    @Override
    public android.content.res.AssetManager assets() {
        return getAssets();
    }

    @Override
    public java.io.InputStream clientApk() {
        return null; // установщик раздаёт сервис
    }

    @Override
    public boolean deviceApproved(String id) {
        return ServerService.isApprovedDevice(id);
    }

    @Override
    public boolean requestDevice(String id, String name) {
        return false; // запросы регистрирует сервис
    }

    @Override
    public String pendingDevicesJson() {
        return ServerService.pendingDevices();
    }

    @Override
    public boolean approveDevice(String id, boolean allow) {
        return ServerService.approveDeviceStatic(id, allow);
    }

    @Override
    public void noteRemoteRequest() {
        ServerService.noteRemoteActivity();
    }

    @Override
    public void noteClientRequest(String id, String name, String info, int ping) {
        ServerService.noteClientRequestStatic(id, name, info, ping);
    }

    @Override
    public String clientsJson() {
        return ServerService.clientsJsonStatic();
    }

    @Override
    public String cloudSessionJson() {
        return ServerService.cloudSessionJsonStatic();
    }

    @Override
    public void setCloudSession(String token, String accountJson) {
        ServerService.setCloudSessionStatic(token, accountJson);
    }

    @Override
    public void clearCloudSession() {
        ServerService.clearCloudSessionStatic();
    }

    @Override
    protected void onDestroy() {
        try {
            if (netCallback != null) {
                ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
                if (cm != null) cm.unregisterNetworkCallback(netCallback);
            }
        } catch (Exception ignored) {
        }
        try {
            if (bound) unbindService(conn);
        } catch (Exception ignored) {
        }
        bound = false;
        ServerService.appVisible = false;
        ServerService.setUiVisible(false);
        // сервер остаётся жить в фоновом сервисе
        super.onDestroy();
    }

    @Override
    protected void onResume() {
        super.onResume();
        ServerService.appVisible = true;
        ServerService.setUiVisible(true);
        if (web != null) web.onResume();
        applyEdgeExclusion();
        // если сервер уснул в фоне — при возвращении в приложение поднимаем его
        if (pageLoaded && !ServerService.running()) startServerService();
        publishNow();
    }

    @Override
    protected void onPause() {
        ServerService.appVisible = false;
        ServerService.setUiVisible(false);
        if (web != null) web.onPause();
        super.onPause();
    }

    /**
     * Системная кнопка/жест «назад» — это навигация внутри интерфейса,
     * а не выход из приложения. Страница сама разбирает жест:
     *   true  — она уже всё сделала (закрыла шторку, вернулась на главную и т.п.);
     *   false — пробуем откатиться по истории WebView, если она есть.
     * Activity никогда не завершается отсюда: выйти можно системным
     * «Домой» или свайпом из списка недавних.
     */
    @Override
    public void onBackPressed() {
        if (web == null) return;
        try {
            web.evaluateJavascript(
                    "(function(){try{return (window.onAndroidBack && window.onAndroidBack()) ? 'true' : 'false';}"
                            + "catch(e){return 'false';}})()",
                    new ValueCallback<String>() {
                        @Override
                        public void onReceiveValue(String value) {
                            if ("true".equals(value)) return;
                            if (web == null) return;
                            if (web.canGoBack()) {
                                web.goBack();
                                return;
                            }
                            // главная страница: остаёмся в приложении, ничего не закрываем
                        }
                    });
        } catch (Exception e) {
            Log.w(TAG, "onBackPressed: " + e);
        }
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
            req.setDescription("Загрузка из «CleanLink»");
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
                        toast("Разрешите установку из «CleanLink» и нажмите «Скачать» ещё раз");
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

    /** Интент камеры: фото пишется во временный файл через наш провайдер. */
    Intent buildCameraIntent() {
        try {
            File f = new File(getCacheDir(), "camera.jpg");
            if (f.exists()) f.delete();
            cameraUri = Uri.parse("content://" + UpdateProvider.AUTHORITY + "/camera.jpg");
            Intent i = new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE);
            i.putExtra(android.provider.MediaStore.EXTRA_OUTPUT, cameraUri);
            i.setClipData(android.content.ClipData.newRawUri("photo", cameraUri));
            i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            return i;
        } catch (Exception e) {
            Log.w(TAG, "camera: " + e);
            return null;
        }
    }

    String displayName(Uri uri, String fallback) {
        try {
            android.database.Cursor c = getContentResolver().query(uri,
                    new String[]{android.provider.OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (c != null) {
                try {
                    if (c.moveToFirst()) {
                        String n = c.getString(0);
                        if (n != null && n.length() > 0) return n;
                    }
                } finally {
                    c.close();
                }
            }
        } catch (Exception ignored) {
        }
        String last = uri.getLastPathSegment();
        return last == null ? fallback : last;
    }

    /** Читает выбранный файл и отправляет его на локальный сервер. */
    void uploadUri(final Uri uri, final String chat, final String devId, final String devName) {
        uploadUri(uri, chat, devId, devName, false);
    }

    /** deleteSource — удалить исходный camera-файл после успешной загрузки. */
    void uploadUri(final Uri uri, final String chat, final String devId, final String devName,
                   final boolean deleteSource) {
        uploadUri(uri, chat, devId, devName, deleteSource, "", "", "");
    }

    /**
     * Загрузка байтов выбранного файла. baseUrl пустой — локальный сервер
     * (127.0.0.1:порт, X-Pin), иначе облако: baseUrl + /api/upload,
     * Authorization: Bearer authToken. В облаке ссылки на оригинал не используем.
     */
    void uploadUri(final Uri uri, final String chat, final String devId, final String devName,
                   final boolean deleteSource, final String baseUrl, final String authToken,
                   final String caption) {
        new Thread(new Runnable() {
            public void run() {
                boolean ok = false;
                File tmp = null;
                try {
                    String base = baseUrl == null ? "" : baseUrl.trim();
                    boolean cloud = base.length() > 0;
                    if (!cloud && serverPort <= 0) throw new IOException("сервер не запущен");
                    String mime = getContentResolver().getType(uri);
                    if (mime == null) mime = "application/octet-stream";
                    String name = displayName(uri, "image.jpg");
                    if (mime == null || mime.startsWith("application/octet-stream")) {
                        String byName = mimeByName(name);
                        if (byName != null && byName.length() > 0
                                && !byName.startsWith("application/octet-stream")) {
                            mime = byName;
                        }
                    }
                    long size = fileSize(uri);
                    // Если размер неизвестен — копируем потоком во временный файл.
                    if (size <= 0) {
                        tmp = copyUriToTemp(uri);
                        size = tmp.length();
                    }

                    // Фото >200 КБ сжимаем перед отправкой. Видео и фото >40 МБ
                    // не читаем в память — отправляем потоком.
                    boolean photo = mime != null && mime.startsWith("image/")
                            && !mime.contains("gif") && !mime.contains("svg");
                    byte[] data = null;
                    if (photo && size > 0 && size <= 40L * 1024 * 1024) {
                        InputStream in = tmp != null
                                ? new FileInputStream(tmp)
                                : getContentResolver().openInputStream(uri);
                        if (in == null) throw new IOException("не прочитать файл");
                        try {
                            data = readAllBytes(in);
                        } finally {
                            try { in.close(); } catch (Exception ignored) {}
                        }
                        if (data.length > 200 * 1024) {
                            byte[] small = compressPhotoForUpload(uri, data);
                            if (small != null && small != data) {
                                data = small;
                                mime = "image/jpeg";
                                if (!name.toLowerCase().endsWith(".jpg")) {
                                    int dot = name.lastIndexOf('.');
                                    name = (dot > 0 ? name.substring(0, dot) : name) + ".jpg";
                                }
                            }
                        }
                    }

                    String url;
                    if (cloud) {
                        while (base.endsWith("/")) base = base.substring(0, base.length() - 1);
                        url = base + "/api/upload?chat="
                                + java.net.URLEncoder.encode(chat == null ? "main" : chat, "UTF-8")
                                + "&name=" + java.net.URLEncoder.encode(name, "UTF-8");
                    } else {
                        url = "http://127.0.0.1" + (serverPort == 80 ? "" : ":" + serverPort)
                                + "/api/upload?chat="
                                + java.net.URLEncoder.encode(chat == null ? "main" : chat, "UTF-8")
                                + "&name=" + java.net.URLEncoder.encode(name, "UTF-8");
                    }
                    if (caption != null && caption.trim().length() > 0) {
                        url += "&caption=" + java.net.URLEncoder.encode(caption, "UTF-8");
                    }
                    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(120000);
                    c.setRequestMethod("PUT");
                    c.setDoOutput(true);
                    if (data != null) c.setFixedLengthStreamingMode(data.length);
                    else if (size > 0) c.setFixedLengthStreamingMode(size);
                    else c.setFixedLengthStreamingMode(0);
                    c.setRequestProperty("Content-Type", mime);
                    c.setRequestProperty("X-Device-Id", devId == null ? "" : devId);
                    c.setRequestProperty("X-Device-Name",
                            java.net.URLEncoder.encode(devName == null ? "" : devName, "UTF-8")
                                    .replace("+", "%20"));
                    if (cloud) {
                        if (authToken != null && authToken.length() > 0) {
                            c.setRequestProperty("Authorization", "Bearer " + authToken);
                        }
                    } else {
                        String pin = pinCode();
                        if (pin.length() > 0) c.setRequestProperty("X-Pin", pin);
                    }
                    OutputStream os = c.getOutputStream();
                    if (data != null) {
                        os.write(data);
                    } else if (size > 0) {
                        InputStream in = tmp != null
                                ? new FileInputStream(tmp)
                                : getContentResolver().openInputStream(uri);
                        if (in == null) throw new IOException("не прочитать файл");
                        try {
                            byte[] buf = new byte[65536];
                            int n;
                            while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                        } finally {
                            try { in.close(); } catch (Exception ignored) {}
                        }
                    }
                    os.close();
                    int code = c.getResponseCode();
                    ok = code >= 200 && code < 300;
                    c.disconnect();
                } catch (Throwable e) {
                    Log.w(TAG, "upload: " + e);
                } finally {
                    if (tmp != null) { try { tmp.delete(); } catch (Exception ignored) {} }
                }
                if (ok && deleteSource) deleteCameraSource(uri);
                callJs("window.onNativeUploaded(" + ok + ")");
            }
        }).start();
    }

    /** Копирует content:// в кэш потоком, чтобы узнать размер без чтения в память. */
    File copyUriToTemp(Uri uri) throws IOException {
        File f = File.createTempFile("lc-upload", ".tmp", getCacheDir());
        InputStream in = getContentResolver().openInputStream(uri);
        if (in == null) { try { f.delete(); } catch (Exception ignored) {} throw new IOException("не прочитать файл"); }
        FileOutputStream out = new FileOutputStream(f);
        try {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        } finally {
            try { in.close(); } catch (Exception ignored) {}
            try { out.close(); } catch (Exception ignored) {}
        }
        return f;
    }

    static byte[] readAllBytes(InputStream in) throws IOException {
        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream(65536);
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        return bos.toByteArray();
    }

    /** Камера пишет во временный getCacheDir()/camera.jpg — после копии его удаляем. */
    void deleteCameraSource(Uri uri) {
        try {
            File f = new File(getCacheDir(), "camera.jpg");
            if (f.isFile()) f.delete();
        } catch (Exception ignored) {
        }
        try {
            if (uri != null && UpdateProvider.AUTHORITY.equals(uri.getAuthority())) {
                getContentResolver().delete(uri, null, null);
            }
        } catch (Exception ignored) {
        }
        try {
            if (uri != null && "file".equals(uri.getScheme())) {
                File f = new File(uri.getPath());
                if (f.getAbsolutePath().startsWith(getCacheDir().getAbsolutePath())) f.delete();
            }
        } catch (Exception ignored) {
        }
    }

    /** Нативная запись голосового: WebView MediaRecorder работает не на всех прошивках. */
    boolean startVoiceRecording() {
        try {
            if (voiceRecorder != null) return true;
            if (checkSelfPermission("android.permission.RECORD_AUDIO")
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                askAudioPermission();
                toast("Разрешите доступ к микрофону");
                return false;
            }
            File f = new File(getCacheDir(), "voice-" + System.currentTimeMillis() + ".m4a");
            android.media.MediaRecorder r = Build.VERSION.SDK_INT >= 31
                    ? new android.media.MediaRecorder(this)
                    : new android.media.MediaRecorder();
            r.setAudioSource(android.media.MediaRecorder.AudioSource.MIC);
            r.setOutputFormat(android.media.MediaRecorder.OutputFormat.MPEG_4);
            r.setAudioEncoder(android.media.MediaRecorder.AudioEncoder.AAC);
            r.setAudioEncodingBitRate(64000);
            r.setAudioSamplingRate(44100);
            r.setOutputFile(f.getAbsolutePath());
            r.prepare();
            r.start();
            voiceRecorder = r;
            voiceFile = f;
            voiceStartedAt = System.currentTimeMillis();
            return true;
        } catch (Throwable t) {
            Log.w(TAG, "voice start: " + t);
            releaseVoiceRecorder();
            toast("Не удалось начать запись: " + t.getClass().getSimpleName());
            return false;
        }
    }

    void stopVoiceRecording(final String chat, final String devId, final String devName,
                            final String baseUrl, final String authToken, final String caption) {
        final android.media.MediaRecorder r = voiceRecorder;
        final File f = voiceFile;
        final long dur = System.currentTimeMillis() - voiceStartedAt;
        voiceRecorder = null;
        voiceFile = null;
        if (r == null || f == null) {
            callJs("window.onVoiceStopped(false)");
            return;
        }
        boolean stopped = false;
        try { r.stop(); stopped = true; } catch (Throwable t) { Log.w(TAG, "voice stop: " + t); }
        try { r.release(); } catch (Throwable ignored) {}
        if (!stopped || f.length() <= 0 || dur < 800) {
            try { f.delete(); } catch (Exception ignored) {}
            toast("Слишком коротко");
            callJs("window.onVoiceStopped(false)");
            return;
        }
        uploadUri(Uri.fromFile(f), chat, devId, devName, true, baseUrl, authToken,
                caption == null ? "" : caption);
        callJs("window.onVoiceStopped(true)");
    }

    String stopVoiceRecordingFile() {
        final android.media.MediaRecorder r = voiceRecorder;
        final File f = voiceFile;
        final long dur = System.currentTimeMillis() - voiceStartedAt;
        voiceRecorder = null;
        voiceFile = null;
        if (r == null || f == null) return "";
        boolean stopped = false;
        try { r.stop(); stopped = true; } catch (Throwable t) { Log.w(TAG, "voice stop file: " + t); }
        try { r.release(); } catch (Throwable ignored) {}
        if (!stopped || f.length() <= 0 || dur < 500) {
            try { f.delete(); } catch (Exception ignored) {}
            return "";
        }
        return Uri.fromFile(f).toString();
    }

    void cancelVoiceRecording() {
        releaseVoiceRecorder();
        callJs("window.onVoiceStopped(false)");
    }

    void releaseVoiceRecorder() {
        android.media.MediaRecorder r = voiceRecorder;
        File f = voiceFile;
        voiceRecorder = null;
        voiceFile = null;
        if (r != null) {
            try { r.stop(); } catch (Throwable ignored) {}
            try { r.release(); } catch (Throwable ignored) {}
        }
        if (f != null) {
            try { f.delete(); } catch (Exception ignored) {}
        }
    }

    // ---------------------------------------------------- медиа для вложений

    /** Быстрый список последних фото/видео без превью — сетка открывается сразу. */
    String mediaRecentMetaJson(int limit) {
        if (limit < 1) limit = 1;
        if (limit > 600) limit = 600;
        JSONObject root = new JSONObject();
        JSONArray media = new JSONArray();
        try {
            boolean permitted = hasMediaPermission();
            root.put("permission", permitted);
            root.put("images", canReadImages());
            root.put("videos", canReadVideos());
            root.put("imagesFull", canReadImagesFull());
            root.put("videosFull", canReadVideosFull());
            if (permitted) {
                List<MediaItem> items = recentMediaItems(limit);
                for (int i = 0; i < items.size(); i++) {
                    MediaItem it = items.get(i);
                    JSONObject o = new JSONObject();
                    o.put("uri", it.uri);
                    o.put("name", it.name == null ? "" : it.name);
                    o.put("mime", it.mime == null ? "" : it.mime);
                    o.put("date", it.date);
                    o.put("id", it.id);
                    o.put("video", it.video);
                    o.put("duration", it.duration);
                    media.put(o);
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "mediaRecentMeta: " + t);
            try { root.put("permission", false); } catch (Exception ignored) {}
        }
        try { root.put("media", media); } catch (Exception ignored) {}
        return root.toString();
    }

    /** Последние фото и видео из MediaStore в виде JSON для сетки выбора (старый путь). */
    String mediaRecentJson(int limit) {
        if (limit < 1) limit = 1;
        if (limit > 120) limit = 120;
        JSONObject root = new JSONObject();
        JSONArray media = new JSONArray();
        try {
            boolean permitted = hasMediaPermission();
            root.put("permission", permitted);
            if (permitted) {
                List<MediaItem> items = recentMediaItems(limit);
                for (int i = 0; i < items.size(); i++) {
                    MediaItem it = items.get(i);
                    JSONObject o = new JSONObject();
                    o.put("uri", it.uri);
                    o.put("name", it.name == null ? "" : it.name);
                    o.put("mime", it.mime == null ? "" : it.mime);
                    o.put("date", it.date);
                    o.put("video", it.video);
                    o.put("duration", it.duration);
                    o.put("thumb", thumbFor(it));
                    media.put(o);
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "mediaRecent: " + t);
            try { root.put("permission", false); } catch (Exception ignored) {}
        }
        try { root.put("media", media); } catch (Exception ignored) {}
        return root.toString();
    }

    /** Собирает последние медиа (фото+видео), сортирует по дате, обрезает до limit. */
    List<MediaItem> recentMediaItems(int limit) {
        List<MediaItem> items = new ArrayList<MediaItem>();
        if (canReadImages()) collectMedia(items, MediaStore.Images.Media.EXTERNAL_CONTENT_URI, false, limit);
        if (canReadVideos()) collectMedia(items, MediaStore.Video.Media.EXTERNAL_CONTENT_URI, true, limit);
        Collections.sort(items, new Comparator<MediaItem>() {
            public int compare(MediaItem a, MediaItem b) {
                if (a.date == b.date) return 0;
                return a.date > b.date ? -1 : 1;
            }
        });
        if (items.size() > limit * 2) {
            return new ArrayList<MediaItem>(items.subList(0, limit * 2));
        }
        return items;
    }

    /** Фоново генерирует превью и отдаёт их в JS по одному (window.onMediaThumb). */
    void startMediaThumbs(int limit) {
        startMediaThumbs(0, limit);
    }

    /** Превью для страницы сетки: offset..offset+limit. */
    void startMediaThumbs(int offset, int limit) {
        if (limit < 1) limit = 1;
        if (offset < 0) offset = 0;
        final List<MediaItem> items;
        try {
            List<MediaItem> all = recentMediaItems(600);
            int from = Math.min(offset, all.size());
            int to = Math.min(all.size(), from + limit);
            items = new ArrayList<MediaItem>(all.subList(from, to));
        } catch (Throwable t) {
            Log.w(TAG, "mediaThumbs: " + t);
            callJs("window.onMediaThumbsDone&&window.onMediaThumbsDone()");
            return;
        }
        final int gen;
        synchronized (mediaThumbLock) {
            // новая страница не отменяет уже идущую; сброс — только с offset 0
            gen = offset == 0 ? ++mediaThumbGen : mediaThumbGen;
        }
        if (items.isEmpty()) {
            callJs("window.onMediaThumbsDone&&window.onMediaThumbsDone()");
            return;
        }
        final java.util.concurrent.atomic.AtomicInteger left =
                new java.util.concurrent.atomic.AtomicInteger(items.size());
        for (int i = 0; i < items.size(); i++) {
            final MediaItem it = items.get(i);
            mediaThumbPool.execute(new Runnable() {
                public void run() {
                    String data = "";
                    try {
                        synchronized (mediaThumbLock) {
                            if (gen != mediaThumbGen) return;
                        }
                        data = mediaThumbFor(it, MEDIA_THUMB_SIZE);
                    } catch (Throwable t) {
                        Log.w(TAG, "mediaThumb: " + t);
                    }
                    if (data != null && !data.isEmpty()) {
                        synchronized (mediaThumbLock) {
                            if (gen != mediaThumbGen) return;
                        }
                        callJs("window.onMediaThumb&&window.onMediaThumb("
                                + JSONObject.quote(it.uri) + ","
                                + JSONObject.quote(data) + ")");
                    }
                    if (left.decrementAndGet() == 0) {
                        callJs("window.onMediaThumbsDone&&window.onMediaThumbsDone()");
                    }
                }
            });
        }
    }

    /** Превью конкретного элемента по URI: для фильтров и крупного просмотра. */
    void startMediaThumbForItem(String json, int size) {
        try {
            JSONObject o = new JSONObject(json == null ? "{}" : json);
            final MediaItem it = new MediaItem();
            it.uri = o.optString("uri", "");
            it.name = o.optString("name", "");
            it.mime = o.optString("mime", "");
            it.id = o.optLong("id", 0);
            it.date = o.optLong("date", 0);
            it.video = o.optBoolean("video", false)
                    || (it.mime != null && it.mime.startsWith("video/"));
            if (it.uri == null || it.uri.length() == 0) return;
            final int sz = size > 0 ? size : MEDIA_THUMB_SIZE;
            mediaThumbPool.execute(new Runnable() {
                public void run() {
                    String data = "";
                    try { data = mediaThumbFor(it, sz); }
                    catch (Throwable t) { Log.w(TAG, "mediaThumbUri: " + t); }
                    if (data != null && !data.isEmpty()) {
                        callJs("window.onMediaThumb&&window.onMediaThumb("
                                + JSONObject.quote(it.uri) + ","
                                + JSONObject.quote(data) + "," + sz + ")");
                    }
                }
            });
        } catch (Exception e) {
            Log.w(TAG, "mediaThumbJson: " + e);
        }
    }

    String mediaThumbFor(MediaItem it, int size) {
        String key = it.id + "_" + it.date + "_" + size;
        String mem = mediaThumbMem.get(key);
        if (mem != null && !mem.isEmpty()) return mem;
        String disk = readMediaThumbDisk(key);
        if (disk != null && !disk.isEmpty()) {
            mediaThumbMem.put(key, disk);
            return disk;
        }
        String data = thumbForSize(it, size);
        if (data != null && !data.isEmpty()) {
            mediaThumbMem.put(key, data);
            writeMediaThumbDisk(key, data);
        }
        return data == null ? "" : data;
    }

    File mediaThumbDir() {
        File d = new File(getCacheDir(), "media_thumbs");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    String readMediaThumbDisk(String key) {
        File f = new File(mediaThumbDir(), key + ".b64");
        if (!f.exists()) return null;
        try {
            byte[] b = new byte[(int) f.length()];
            FileInputStream in = new FileInputStream(f);
            try {
                int off = 0, r;
                while (off < b.length && (r = in.read(b, off, b.length - off)) > 0) off += r;
            } finally {
                try { in.close(); } catch (Exception ignored) {}
            }
            return new String(b, "UTF-8");
        } catch (Throwable t) {
            return null;
        }
    }

    void writeMediaThumbDisk(String key, String data) {
        try {
            File f = new File(mediaThumbDir(), key + ".b64");
            File tmp = new File(mediaThumbDir(), key + ".tmp");
            FileOutputStream out = new FileOutputStream(tmp);
            try { out.write(data.getBytes("UTF-8")); } finally { out.close(); }
            if (!tmp.renameTo(f)) {
                f.delete();
                tmp.renameTo(f);
            }
        } catch (Throwable ignored) {}
    }

    /** Превью заданного размера: сначала системный loadThumbnail, потом fallback. */
    String thumbForSize(MediaItem it, int size) {
        Bitmap bmp = null;
        try {
            Uri uri = Uri.parse(it.uri);
            if (Build.VERSION.SDK_INT >= 29) {
                try {
                    bmp = getContentResolver().loadThumbnail(
                            uri, new android.util.Size(size, size), null);
                } catch (Throwable ignored) {}
            }
            if (bmp == null) {
                if (it.video) {
                    try {
                        bmp = MediaStore.Video.Thumbnails.getThumbnail(
                                getContentResolver(), it.id,
                                MediaStore.Video.Thumbnails.MINI_KIND, null);
                    } catch (Throwable ignored) {}
                } else {
                    bmp = decodeSampled(uri, size * 2);
                    bmp = orientBitmap(bmp, uri);
                }
            }
            return thumbFromBitmapSize(bmp, size);
        } catch (Throwable t) {
            return "";
        }
    }

    static class MediaItem {
        String uri, name, mime;
        long date, id, duration;
        boolean video;
    }

    boolean hasMediaPermission() {
        return canReadImages() || canReadVideos();
    }

    boolean canReadImages() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission("android.permission.READ_MEDIA_IMAGES")
                    == android.content.pm.PackageManager.PERMISSION_GRANTED) return true;
            return Build.VERSION.SDK_INT >= 34
                    && checkSelfPermission("android.permission.READ_MEDIA_VISUAL_USER_SELECTED")
                    == android.content.pm.PackageManager.PERMISSION_GRANTED;
        }
        return checkSelfPermission("android.permission.READ_EXTERNAL_STORAGE")
                == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    boolean canReadVideos() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission("android.permission.READ_MEDIA_VIDEO")
                    == android.content.pm.PackageManager.PERMISSION_GRANTED) return true;
            return Build.VERSION.SDK_INT >= 34
                    && checkSelfPermission("android.permission.READ_MEDIA_VISUAL_USER_SELECTED")
                    == android.content.pm.PackageManager.PERMISSION_GRANTED;
        }
        return checkSelfPermission("android.permission.READ_EXTERNAL_STORAGE")
                == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    /** Полный доступ к фото (не только «выбранные»). */
    boolean canReadImagesFull() {
        if (Build.VERSION.SDK_INT >= 33) {
            return checkSelfPermission("android.permission.READ_MEDIA_IMAGES")
                    == android.content.pm.PackageManager.PERMISSION_GRANTED;
        }
        return checkSelfPermission("android.permission.READ_EXTERNAL_STORAGE")
                == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    /** Полный доступ к видео (не только «выбранные»). */
    boolean canReadVideosFull() {
        if (Build.VERSION.SDK_INT >= 33) {
            return checkSelfPermission("android.permission.READ_MEDIA_VIDEO")
                    == android.content.pm.PackageManager.PERMISSION_GRANTED;
        }
        return checkSelfPermission("android.permission.READ_EXTERNAL_STORAGE")
                == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    String[] mediaPermissions() {
        if (Build.VERSION.SDK_INT >= 34) {
            return new String[]{
                    "android.permission.READ_MEDIA_IMAGES",
                    "android.permission.READ_MEDIA_VIDEO",
                    "android.permission.READ_MEDIA_VISUAL_USER_SELECTED"};
        }
        if (Build.VERSION.SDK_INT >= 33) {
            return new String[]{
                    "android.permission.READ_MEDIA_IMAGES",
                    "android.permission.READ_MEDIA_VIDEO"};
        }
        return new String[]{"android.permission.READ_EXTERNAL_STORAGE"};
    }

    /** Запрос доступа к медиа; результат придёт в onRequestPermissionsResult. */
    void requestMediaPermission() {
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    if (hasMediaPermission()) {
                        callJs("window.onMediaPermission(true)");
                        return;
                    }
                    requestPermissions(mediaPermissions(), REQ_MEDIA);
                } catch (Exception e) {
                    Log.w(TAG, "media permission: " + e);
                    callJs("window.onMediaPermission(false)");
                }
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_MEDIA) {
            callJs("window.onMediaPermission(" + hasMediaPermission() + ")");
        }
    }

    void collectMedia(java.util.List<MediaItem> out, Uri table, boolean video, int limit) {
        Cursor c = null;
        try {
            java.util.List<String> cols = new java.util.ArrayList<String>();
            cols.add(MediaStore.MediaColumns._ID);
            cols.add(MediaStore.MediaColumns.DISPLAY_NAME);
            cols.add(MediaStore.MediaColumns.DATE_ADDED);
            cols.add(MediaStore.MediaColumns.MIME_TYPE);
            cols.add("datetaken");
            if (video) cols.add("duration");
            String[] proj = cols.toArray(new String[0]);
            try {
                c = getContentResolver().query(table, proj, null, null,
                        MediaStore.MediaColumns.DATE_ADDED + " DESC");
            } catch (Throwable t) {
                if (video) cols.remove("duration");
                String[] proj2 = cols.toArray(new String[0]);
                c = getContentResolver().query(table, proj2, null, null,
                        MediaStore.MediaColumns.DATE_ADDED + " DESC");
                proj = proj2;
            }
            if (c == null) return;
            int idCol = c.getColumnIndex(MediaStore.MediaColumns._ID);
            int nameCol = c.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME);
            int addedCol = c.getColumnIndex(MediaStore.MediaColumns.DATE_ADDED);
            int mimeCol = c.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE);
            int takenCol = c.getColumnIndex("datetaken");
            int durCol = video ? c.getColumnIndex("duration") : -1;
            int added = 0;
            while (c.moveToNext() && added < limit) {
                long id = idCol >= 0 ? c.getLong(idCol) : 0;
                String name = nameCol >= 0 && !c.isNull(nameCol) ? c.getString(nameCol) : null;
                long addedTs = addedCol >= 0 && !c.isNull(addedCol) ? c.getLong(addedCol) : 0;
                String mime = mimeCol >= 0 && !c.isNull(mimeCol) ? c.getString(mimeCol) : null;
                long taken = takenCol >= 0 && !c.isNull(takenCol) ? c.getLong(takenCol) : 0;
                long dur = durCol >= 0 && !c.isNull(durCol) ? c.getLong(durCol) : 0;
                long date = taken > 0 ? taken : addedTs * 1000L;
                Uri uri = android.content.ContentUris.withAppendedId(table, id);
                MediaItem it = new MediaItem();
                it.id = id;
                it.uri = uri.toString();
                it.name = name;
                it.mime = mime;
                it.date = date;
                it.duration = dur;
                it.video = video;
                out.add(it);
                added++;
            }
        } catch (Throwable t) {
            Log.w(TAG, "collectMedia: " + t);
        } finally {
            if (c != null) {
                try { c.close(); } catch (Exception ignored) {}
            }
        }
    }

    /** Маленький JPEG-превью (до 160 px по большей стороне) в data:URL. */
    String thumbFor(MediaItem it) {
        try {
            Uri uri = Uri.parse(it.uri);
            Bitmap bmp = null;
            if (it.video) {
                if (Build.VERSION.SDK_INT >= 29) {
                    try {
                        bmp = getContentResolver().loadThumbnail(
                                uri, new android.util.Size(384, 384), null);
                    } catch (Throwable ignored) {}
                }
                if (bmp == null) {
                    try {
                        bmp = MediaStore.Video.Thumbnails.getThumbnail(
                                getContentResolver(), it.id,
                                MediaStore.Video.Thumbnails.FULL_SCREEN_KIND, null);
                    } catch (Throwable ignored) {}
                }
            } else {
                bmp = decodeSampled(uri, 768);
                bmp = orientBitmap(bmp, uri);
            }
            return thumbFromBitmap(bmp);
        } catch (Throwable t) {
            return "";
        }
    }

    /** Применяет EXIF-ориентацию к фото, иначе превью в сетке повёрнуто. */
    Bitmap orientBitmap(Bitmap bmp, Uri uri) {
        if (bmp == null) return null;
        try {
            if (Build.VERSION.SDK_INT < 24) return bmp;
            int orientation = android.media.ExifInterface.ORIENTATION_NORMAL;
            java.io.InputStream in = getContentResolver().openInputStream(uri);
            if (in == null) return bmp;
            try {
                android.media.ExifInterface exif = new android.media.ExifInterface(in);
                orientation = exif.getAttributeInt(
                        android.media.ExifInterface.TAG_ORIENTATION,
                        android.media.ExifInterface.ORIENTATION_NORMAL);
            } finally {
                try { in.close(); } catch (Exception ignored) {}
            }
            if (orientation == android.media.ExifInterface.ORIENTATION_NORMAL
                    || orientation == android.media.ExifInterface.ORIENTATION_UNDEFINED) return bmp;
            android.graphics.Matrix m = new android.graphics.Matrix();
            switch (orientation) {
                case android.media.ExifInterface.ORIENTATION_ROTATE_90: m.postRotate(90); break;
                case android.media.ExifInterface.ORIENTATION_ROTATE_180: m.postRotate(180); break;
                case android.media.ExifInterface.ORIENTATION_ROTATE_270: m.postRotate(270); break;
                case android.media.ExifInterface.ORIENTATION_FLIP_HORIZONTAL: m.postScale(-1, 1); break;
                case android.media.ExifInterface.ORIENTATION_FLIP_VERTICAL: m.postScale(1, -1); break;
                case android.media.ExifInterface.ORIENTATION_TRANSPOSE:
                    m.postRotate(90); m.postScale(-1, 1); break;
                case android.media.ExifInterface.ORIENTATION_TRANSVERSE:
                    m.postRotate(270); m.postScale(-1, 1); break;
                default: return bmp;
            }
            Bitmap out = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
            if (out != bmp) bmp.recycle();
            return out;
        } catch (Throwable t) {
            return bmp;
        }
    }

    Bitmap decodeSampled(Uri uri, int maxSide) {
        try {
            BitmapFactory.Options probe = new BitmapFactory.Options();
            probe.inJustDecodeBounds = true;
            InputStream in = getContentResolver().openInputStream(uri);
            if (in == null) return null;
            try {
                BitmapFactory.decodeStream(in, null, probe);
            } finally {
                try { in.close(); } catch (Exception ignored) {}
            }
            int w = probe.outWidth, h = probe.outHeight;
            if (w <= 0 || h <= 0) return null;
            int sample = 1;
            while (Math.max(w, h) / sample > maxSide * 2) sample *= 2;
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = sample;
            in = getContentResolver().openInputStream(uri);
            if (in == null) return null;
            try {
                return BitmapFactory.decodeStream(in, null, opts);
            } finally {
                try { in.close(); } catch (Exception ignored) {}
            }
        } catch (Throwable t) {
            return null;
        }
    }

    /**
     * Сжимает фото перед отправкой: >200 КБ → до 1600 px / JPEG 78%,
     * если всё ещё >200 КБ — второй проход 1280 px / 72%.
     * При любой ошибке возвращает исходные байты.
     */
    byte[] compressPhotoForUpload(Uri uri, byte[] data) {
        if (data == null || data.length <= 200 * 1024) return data;
        Bitmap bmp = null;
        try {
            bmp = decodeSampled(uri, 1600);
            if (bmp == null) return data;
            bmp = orientBitmap(bmp, uri);
            byte[] out = encodeJpegScaled(bmp, 1600, 78);
            if (out == null) return data;
            if (out.length > 200 * 1024) {
                byte[] second = encodeJpegScaled(bmp, 1280, 72);
                if (second != null && second.length < out.length) out = second;
            }
            if (out.length >= data.length) return data;
            return out;
        } catch (Throwable t) {
            Log.w(TAG, "compressPhoto: " + t);
            return data;
        } finally {
            try { if (bmp != null) bmp.recycle(); } catch (Throwable ignored) {}
        }
    }

    /** Масштабирует и кодирует в JPEG на белом фоне (прозрачные PNG не чернеют). */
    static byte[] encodeJpegScaled(Bitmap src, int maxSide, int quality) {
        if (src == null) return null;
        Bitmap out = src;
        Bitmap white = null;
        try {
            int w = src.getWidth(), h = src.getHeight();
            if (w <= 0 || h <= 0) return null;
            int max = Math.max(w, h);
            if (max > maxSide) {
                int nw = Math.max(1, Math.round(w * (float) maxSide / max));
                int nh = Math.max(1, Math.round(h * (float) maxSide / max));
                out = Bitmap.createScaledBitmap(src, nw, nh, true);
            }
            white = Bitmap.createBitmap(out.getWidth(), out.getHeight(), Bitmap.Config.ARGB_8888);
            android.graphics.Canvas cv = new android.graphics.Canvas(white);
            cv.drawColor(android.graphics.Color.WHITE);
            cv.drawBitmap(out, 0, 0, null);
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            if (!white.compress(Bitmap.CompressFormat.JPEG, quality, bos)) return null;
            return bos.toByteArray();
        } catch (Throwable t) {
            return null;
        } finally {
            try { if (out != src) out.recycle(); } catch (Throwable ignored) {}
            try { if (white != null) white.recycle(); } catch (Throwable ignored) {}
        }
    }

    static String thumbFromBitmap(Bitmap src) {
        return thumbFromBitmapSize(src, 384);
    }

    static String thumbFromBitmapSize(Bitmap src, int maxSide) {
        if (src == null) return "";
        if (maxSide < 1) maxSide = 1;
        Bitmap out = src;
        try {
            int w = src.getWidth(), h = src.getHeight();
            int max = Math.max(w, h);
            if (max > maxSide) {
                int nw = Math.max(1, Math.round(w * (float) maxSide / max));
                int nh = Math.max(1, Math.round(h * (float) maxSide / max));
                out = Bitmap.createScaledBitmap(src, nw, nh, true);
            }
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            if (!out.compress(Bitmap.CompressFormat.JPEG, 82, bos)) return "";
            return "data:image/jpeg;base64,"
                    + Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
        } catch (Throwable t) {
            return "";
        } finally {
            try { if (out != src) out.recycle(); } catch (Throwable ignored) {}
            try { src.recycle(); } catch (Throwable ignored) {}
        }
    }

    /**
     * Загрузка набора уже выбранных медиа. baseUrl пустой — локальный сервер,
     * иначе облако. pickBase не трогаем: параметры передаются явно.
     */
    void uploadMediaTo(String urisJson, String chat, String devId, String devName,
                       String baseUrl, String authToken, String caption) {
        java.util.List<Uri> uris = new java.util.ArrayList<Uri>();
        try {
            JSONArray arr = new JSONArray(urisJson == null || urisJson.trim().length() == 0
                    ? "[]" : urisJson);
            for (int i = 0; i < arr.length(); i++) {
                String s = arr.optString(i, "");
                if (s != null && s.length() > 0) {
                    try { uris.add(Uri.parse(s)); } catch (Exception ignored) {}
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "uploadMediaTo: " + e);
        }
        String cid = chat == null || chat.length() == 0 ? "main" : chat;
        for (Uri u : uris) uploadUriTo(u, cid, devId, devName, baseUrl, authToken, caption);
    }

    /** Один файл: облако — всегда байты, локально — ссылка или копия. */
    void uploadUriTo(final Uri uri, final String chat, final String devId,
                     final String devName, final String baseUrl, final String authToken,
                     final String caption) {
        if (uri == null) {
            callJs("window.onNativeUploaded(false)");
            return;
        }
        String base = baseUrl == null ? "" : baseUrl.trim();
        boolean cloud = base.length() > 0;
        if (!cloud && linkOriginals()) {
            linkUri(uri, chat, devId, devName, caption);
        } else {
            uploadUri(uri, chat, devId, devName, false, base, authToken, caption);
        }
    }

    /**
     * Отправляет файл ссылкой на оригинал: байты не копируются, в сообщении
     * остаётся content:// URI. Если провайдер не даёт persistable-доступ —
     * откатываемся на обычную копию, чтобы не потерять отправку.
     */
    void linkUri(final Uri uri, final String chat, final String devId, final String devName,
                 final String caption) {
        if (uri == null) {
            callJs("window.onNativeUploaded(false)");
            return;
        }
        new Thread(new Runnable() {
            public void run() {
                boolean ok = false;
                try {
                    try {
                        getContentResolver().takePersistableUriPermission(
                                uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    } catch (SecurityException se) {
                        Log.w(TAG, "persistable: " + se.getMessage());
                        uploadUri(uri, chat, devId, devName, false, "", "", caption);
                        return;
                    }
                    String name = displayName(uri, "file");
                    String mime = getContentResolver().getType(uri);
                    if (mime == null || mime.length() == 0) mime = mimeByName(name);
                    long size = fileSize(uri);
                    AppCtx.chat().addLinkedFile(chat, name, size, mime, uri.toString(),
                            devName, devId, "Android " + Build.VERSION.RELEASE, caption);
                    ok = true;
                } catch (Exception e) {
                    Log.w(TAG, "link: " + e);
                }
                callJs("window.onNativeUploaded(" + ok + ")");
            }
        }).start();
    }

    /** Размер из OpenableColumns.SIZE, 0 если провайдер не сообщает. */
    long fileSize(Uri uri) {
        try {
            android.database.Cursor c = getContentResolver().query(uri,
                    new String[]{android.provider.OpenableColumns.SIZE}, null, null, null);
            if (c != null) {
                try {
                    if (c.moveToFirst() && !c.isNull(0)) return c.getLong(0);
                } finally {
                    c.close();
                }
            }
        } catch (Exception ignored) {
        }
        return 0;
    }

    static String mimeByName(String name) {
        try {
            int dot = name == null ? -1 : name.lastIndexOf('.');
            if (dot >= 0) {
                String ext = name.substring(dot + 1).toLowerCase();
                String m = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                if (m != null && m.length() > 0) return m;
            }
        } catch (Exception ignored) {
        }
        return "application/octet-stream";
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_CAMERA) {
            if (resultCode == RESULT_OK && cameraUri != null) {
                // камера всегда копируется в files/, исходник удаляем после успеха
                uploadUri(cameraUri, pickChat, pickDevId, pickDevName, true, pickBase, pickAuth, "");
            }
            pickBase = "";
            pickAuth = "";
            return;
        }
        if (requestCode == REQ_GALLERY || requestCode == REQ_LINK_FILE) {
            java.util.List<Uri> uris = new java.util.ArrayList<Uri>();
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    for (int i = 0; i < data.getClipData().getItemCount(); i++) {
                        uris.add(data.getClipData().getItemAt(i).getUri());
                    }
                } else if (data.getData() != null) {
                    uris.add(data.getData());
                }
            }
            String base = pickBase == null ? "" : pickBase;
            String auth = pickAuth == null ? "" : pickAuth;
            boolean cloud = base.length() > 0;
            // в облаке всегда копируем байты; ссылка на оригинал — только локально
            boolean link = !cloud && linkOriginals();
            for (Uri u : uris) {
                if (cloud) uploadUri(u, pickChat, pickDevId, pickDevName, false, base, auth, "");
                else if (link) linkUri(u, pickChat, pickDevId, pickDevName, "");
                else uploadUri(u, pickChat, pickDevId, pickDevName, false);
            }
            pickBase = "";
            pickAuth = "";
            return;
        }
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
            } else if (resultCode == RESULT_OK && cameraUri != null) {
                result = new Uri[]{cameraUri};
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
        public String batteryStatus() {
            try {
                android.os.PowerManager pm =
                        (android.os.PowerManager) MainActivity.this.getSystemService(POWER_SERVICE);
                if (pm == null) return "unknown";
                return pm.isIgnoringBatteryOptimizations(MainActivity.this.getPackageName())
                        ? "unrestricted" : "optimized";
            } catch (Throwable e) {
                return "unknown";
            }
        }

        @JavascriptInterface
        public void openAutoStart() {
            String[][] tries = {
                    {"com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"},
                    {"com.oplus.safecenter", "com.oplus.safecenter.permission.startup.StartupAppListActivity"},
                    {"com.coloros.oppoguardelf", "com.coloros.powermanager.fuelgaue.PowerUsageModelActivity"},
                    {"com.oplus.battery", "com.oplus.battery.ui.BatteryActivity"}
            };
            for (String[] t : tries) {
                try {
                    Intent i = new Intent();
                    i.setClassName(t[0], t[1]);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    MainActivity.this.startActivity(i);
                    return;
                } catch (Throwable ignored) {
                }
            }
            try {
                Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                i.setData(Uri.parse("package:" + MainActivity.this.getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                MainActivity.this.startActivity(i);
            } catch (Throwable ignored) {
            }
        }

        @JavascriptInterface
        public String notificationStatus() {
            try {
                boolean perm = true;
                if (Build.VERSION.SDK_INT >= 33) {
                    perm = MainActivity.this.checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                            == android.content.pm.PackageManager.PERMISSION_GRANTED;
                }
                int imp = -2;
                if (Build.VERSION.SDK_INT >= 26) {
                    android.app.NotificationManager nm = (android.app.NotificationManager)
                            MainActivity.this.getSystemService(NOTIFICATION_SERVICE);
                    android.app.NotificationChannel ch =
                            nm == null ? null : nm.getNotificationChannel("messages");
                    imp = ch == null ? -1 : ch.getImportance();
                }
                return (perm ? "granted" : "denied") + ":" + imp;
            } catch (Throwable e) {
                return "unknown";
            }
        }

        @JavascriptInterface
        public void openNotificationSettings() {
            try {
                Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                i.putExtra(Settings.EXTRA_APP_PACKAGE, MainActivity.this.getPackageName());
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                MainActivity.this.startActivity(i);
            } catch (Throwable e) {
                openBatterySettings();
            }
        }

        @JavascriptInterface
        public void testNotification() {
            try { ServerService.notifyMessage("test", "CleanLink", "Тест уведомления"); } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public void openBatterySettings() {
            String pkg = MainActivity.this.getPackageName();
            try {
                android.os.PowerManager pm =
                        (android.os.PowerManager) MainActivity.this.getSystemService(POWER_SERVICE);
                if (pm != null && !pm.isIgnoringBatteryOptimizations(pkg)) {
                    Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                    i.setData(Uri.parse("package:" + pkg));
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    MainActivity.this.startActivity(i);
                    return;
                }
            } catch (Throwable ignored) {
            }
            try {
                Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                i.setData(Uri.parse("package:" + pkg));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                MainActivity.this.startActivity(i);
            } catch (Throwable e) {
                try { MainActivity.this.startActivity(new Intent(Settings.ACTION_SETTINGS)); } catch (Throwable ignored) {}
            }
        }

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
        public boolean startVoiceRecording() {
            return MainActivity.this.startVoiceRecording();
        }

        @JavascriptInterface
        public void stopVoiceRecording(String chat, String devId, String devName,
                                       String baseUrl, String authToken, String caption) {
            MainActivity.this.stopVoiceRecording(chat, devId, devName, baseUrl, authToken, caption);
        }

        @JavascriptInterface
        public void cancelVoiceRecording() {
            MainActivity.this.cancelVoiceRecording();
        }

        @JavascriptInterface
        public String stopVoiceRecordingFile() {
            return MainActivity.this.stopVoiceRecordingFile();
        }

        @JavascriptInterface
        public void deleteVoiceFile(String uri) {
            try {
                Uri u = Uri.parse(uri);
                if ("file".equals(u.getScheme())) {
                    File f = new File(u.getPath());
                    if (f.getAbsolutePath().startsWith(getCacheDir().getAbsolutePath())) f.delete();
                }
            } catch (Exception ignored) {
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

        /** Модель телефона — для подписи сообщений и списка устройств. */
        @JavascriptInterface
        public String deviceName() {
            String model = android.os.Build.MODEL == null ? "" : android.os.Build.MODEL.trim();
            String brand = android.os.Build.BRAND == null ? "" : android.os.Build.BRAND.trim();
            if (model.length() == 0) return "Телефон";
            if (brand.length() > 0 && !model.toLowerCase().startsWith(brand.toLowerCase())) {
                String b = brand.substring(0, 1).toUpperCase() + brand.substring(1);
                return (b + " " + model).trim();
            }
            return model;
        }

        /** Короткая информация об устройстве: версия Android. */
        @JavascriptInterface
        public String deviceInfo() {
            return "Android " + android.os.Build.VERSION.RELEASE;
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

        @JavascriptInterface
        public void startHotspot() {
            MainActivity.this.startHotspot();
        }

        @JavascriptInterface
        public void setCurrentChat(String chat, String devId, String devName) {
            String cid = chat == null || chat.length() == 0 ? "main" : chat;
            prefs.edit()
                    .putString("lastChat", cid)
                    .putString("devId", devId == null ? "" : devId)
                    .putString("devName", devName == null ? "" : devName)
                    .apply();
            ServerService.setCurrentChatStatic(cid);
        }

        /**
         * Локальное уведомление о новом сообщении. Вызывается веб-частью,
         * когда вкладка скрыта (document.visibilityState === "hidden"),
         * после того как poll получил новые сообщения. Открытый чат и
         * передний план проверяются на стороне сервиса.
         */
        @JavascriptInterface
        public void notifyMessage(String chatId, String title, String text) {
            ServerService.notifyMessage(chatId, title, text);
        }

        /** Уведомление о запросе подключения: клик открывает подтверждение. */
        @JavascriptInterface
        public void notifyApproval(String name, String id) {
            ServerService.notifyApproval(name, id);
        }

        /** Видимость веб-страницы (document.visibilityState) для дедупа уведомлений. */
        @JavascriptInterface
        public void setAppForeground(boolean on) {
            ServerService.setUiVisible(on);
        }

        /** Запомнить адрес и токен загрузки для onActivityResult. */
        void rememberPick(String chat, String devId, String devName,
                          String baseUrl, String authToken) {
            pickChat = chat;
            pickDevId = devId;
            pickDevName = devName;
            pickBase = baseUrl == null ? "" : baseUrl.trim();
            pickAuth = authToken == null ? "" : authToken;
        }

        // Старые методы: локальный сервер телефона.

        @JavascriptInterface
        public void pickCamera(String chat, String devId, String devName) {
            pickCameraTo(chat, devId, devName, "", "");
        }

        @JavascriptInterface
        public void pickGallery(String chat, String devId, String devName) {
            pickGalleryTo(chat, devId, devName, "", "");
        }

        @JavascriptInterface
        public void pickFile(String chat, String devId, String devName) {
            pickFileTo(chat, devId, devName, "", "");
        }

        // Новые методы: пустой baseUrl — локальный сервер, иначе облако.

        @JavascriptInterface
        public void pickCameraTo(String chat, String devId, String devName,
                                 String baseUrl, String authToken) {
            rememberPick(chat, devId, devName, baseUrl, authToken);
            Intent i = buildCameraIntent();
            if (i == null) {
                toast("Камера недоступна");
                return;
            }
            try {
                startActivityForResult(i, REQ_CAMERA);
            } catch (Exception e) {
                toast("Камера недоступна: " + e.getMessage());
            }
        }

        @JavascriptInterface
        public void pickGalleryTo(String chat, String devId, String devName,
                                  String baseUrl, String authToken) {
            rememberPick(chat, devId, devName, baseUrl, authToken);
            try {
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("image/*");
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                        | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                startActivityForResult(i, REQ_GALLERY);
            } catch (Exception e) {
                toast("Галерея недоступна: " + e.getMessage());
            }
        }

        @JavascriptInterface
        public void pickVideo(String chat, String devId, String devName) {
            pickVideoTo(chat, devId, devName, "", "");
        }

        @JavascriptInterface
        public void pickVideoTo(String chat, String devId, String devName,
                                String baseUrl, String authToken) {
            rememberPick(chat, devId, devName, baseUrl, authToken);
            try {
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("video/*");
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                        | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                startActivityForResult(i, REQ_GALLERY);
            } catch (Exception e) {
                toast("Видео недоступны: " + e.getMessage());
            }
        }

        @JavascriptInterface
        public void pickFileTo(String chat, String devId, String devName,
                               String baseUrl, String authToken) {
            rememberPick(chat, devId, devName, baseUrl, authToken);
            try {
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                        | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                startActivityForResult(i, REQ_LINK_FILE);
            } catch (Exception e) {
                toast("Файлы недоступны: " + e.getMessage());
            }
        }

        /** Последние фото/видео для сетки выбора; limit ограничен 1..120. */
        @JavascriptInterface
        public String mediaRecent(int limit) {
            return mediaRecentJson(limit);
        }

        /** Быстрый список медиа без превью (сетка открывается сразу). */
        @JavascriptInterface
        public String mediaRecentMeta(int limit) {
            return mediaRecentMetaJson(limit);
        }

        /** Фоновая генерация превью: window.onMediaThumb(uri, dataUrl). */
        @JavascriptInterface
        public void mediaThumbsStart(int limit) {
            MainActivity.this.startMediaThumbs(limit);
        }

        /** Превью для следующей страницы сетки: offset, limit. */
        @JavascriptInterface
        public void mediaThumbsStartRange(int offset, int limit) {
            MainActivity.this.startMediaThumbs(offset, limit);
        }

        /** Превью конкретного элемента: JSON {uri,name,mime,id,date,video}, size. */
        @JavascriptInterface
        public void mediaThumbForUri(String json, int size) {
            MainActivity.this.startMediaThumbForItem(json, size);
        }

        /** Запросить доступ к медиа; ответ — window.onMediaPermission(true|false). */
        @JavascriptInterface
        public void requestMediaPermission() {
            MainActivity.this.requestMediaPermission();
        }

        /** Загрузить выбранные media URI: пустой baseUrl — локально, иначе облако. */
        @JavascriptInterface
        public void uploadMediaTo(String urisJson, String chat, String devId, String devName,
                                  String baseUrl, String authToken, String caption) {
            MainActivity.this.uploadMediaTo(urisJson, chat, devId, devName, baseUrl, authToken, caption);
        }

        /** Хранить ссылки на оригиналы (true) или копировать файлы в files/. */
        @JavascriptInterface
        public boolean getLinkOriginals() {
            return linkOriginals();
        }

        @JavascriptInterface
        public void setLinkOriginals(boolean enabled) {
            prefs.edit().putBoolean(PREF_LINK_ORIGINALS, enabled).apply();
        }

        @JavascriptInterface
        public String serverUrl() {
            return serverPort > 0 ? phoneServerUrl() : "";
        }

        @JavascriptInterface
        public String serverUrlIp() {
            return serverPort > 0 ? phoneServerIpUrl() : "";
        }

        @JavascriptInterface
        public String localServerUrl() {
            return phoneServerLocalUrl();
        }

        @JavascriptInterface
        public String getPin() {
            return pinCode();
        }

        @JavascriptInterface
        public void setPin(String p) {
            prefs.edit().putString("pin", p == null ? "" : p.trim()).apply();
            ServerService.publishNow();
        }

        @JavascriptInterface
        public void publishNow() {
            ServerService.publishNow();
        }

        /** true, если приложение запущено на телевизоре (Android TV / Google TV). */
        @JavascriptInterface
        public boolean isTv() {
            return isTvDevice();
        }

        /** true: это приложение-сервер телефона (а не клиент). */
        @JavascriptInterface
        public boolean isServerRole() {
            return true;
        }

        /** true, если активен VPN: локальный сервер в приватной сети может быть недоступен. */
        @JavascriptInterface
        public boolean isVpnActive() {
            try {
                ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
                if (cm == null) return false;
                for (Network n : cm.getAllNetworks()) {
                    NetworkCapabilities c = cm.getNetworkCapabilities(n);
                    if (c != null && c.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return true;
                }
            } catch (Exception ignored) {
            }
            return false;
        }

        /** Адрес телефона, к которому подключён телевизор (пусто — ещё не найден). */
        @JavascriptInterface
        public String tvServer() {
            return prefs.getString("server", "");
        }

        @JavascriptInterface
        public void setName(String name) {
            prefs.edit().putString("name", name == null ? "" : name).apply();
        }

        @JavascriptInterface
        public void setCloudSession(String token, String accountJson) {
            ServerService.setCloudSessionStatic(token, accountJson);
        }

        @JavascriptInterface
        public void clearCloudSession() {
            ServerService.clearCloudSessionStatic();
        }

        @JavascriptInterface
        public String getCloudSession() {
            return ServerService.cloudSessionJsonStatic();
        }

        // ---- локальный сервер: настройки сна и ручной запуск/остановка ----

        @JavascriptInterface
        public String getLocalServerSettings() {
            return ServerService.localServerSettingsJson();
        }

        @JavascriptInterface
        public void setLocalServerSettings(String json) {
            ServerService.setLocalServerSettings(json);
        }

        @JavascriptInterface
        public void startServer() {
            MainActivity.this.runOnUiThread(new Runnable() {
                public void run() {
                    MainActivity.this.startServerFromUi();
                }
            });
        }

        @JavascriptInterface
        public void stopServer() {
            ServerService.stopServerStatic();
        }

        @JavascriptInterface
        public boolean serverRunning() {
            return ServerService.running();
        }
    }

    class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                         FileChooserParams params) {
            if (pendingFiles != null) pendingFiles.onReceiveValue(null);
            pendingFiles = callback;
            cameraUri = null;
            try {
                Intent content = new Intent(Intent.ACTION_GET_CONTENT);
                content.addCategory(Intent.CATEGORY_OPENABLE);
                content.setType("*/*");
                content.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);

                Intent camera = buildCameraIntent();
                Intent chooser = Intent.createChooser(content, "Добавить файл");
                if (camera != null) {
                    chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{camera});
                }
                startActivityForResult(chooser, REQ_FILE);
                return true;
            } catch (Exception e) {
                pendingFiles = null;
                return false;
            }
        }

        @Override
        public void onPermissionRequest(final PermissionRequest request) {
            runOnUiThread(new Runnable() {
                public void run() {
                    try {
                        for (String r : request.getResources()) {
                            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) {
                                request.grant(new String[]{r});
                                return;
                            }
                        }
                        request.deny();
                    } catch (Exception e) {
                        try { request.deny(); } catch (Exception ignored) {}
                    }
                }
            });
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
