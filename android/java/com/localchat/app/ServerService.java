package com.localchat.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.AssetManager;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.util.Log;

import org.json.JSONObject;

import java.io.File;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Держит мини-сервер живым, когда приложение свёрнуто или экран заблокирован.
 * Сервер, mDNS и публикация адреса живут здесь, а не в Activity.
 */
public class ServerService extends Service implements ServerHost {
    static final String TAG = "LocalChat";
    static final String CHANNEL = "lc_server";
    static final int NOTIF_ID = 4211;

    static volatile ServerService INSTANCE;

    NotesServer server;
    MdnsResponder mdns;
    Devices devices;
    volatile int port = 0;
    SharedPreferences prefs;
    Handler pubHandler;
    Runnable pubRun;
    volatile long lastPublish = 0;
    WifiManager.WifiLock wifiLock;

    /** Порт сервера или 0, если он ещё не поднялся. */
    static int port() {
        ServerService s = INSTANCE;
        return s == null ? 0 : s.port;
    }

    static boolean running() {
        return INSTANCE != null && INSTANCE.port > 0;
    }

    /** Переопубликовать адрес (например, после смены PIN). */
    static void publishNow() {
        ServerService s = INSTANCE;
        if (s != null) s.publishAddress(true);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        INSTANCE = this;
        AppCtx.init(this);
        prefs = AppCtx.prefs();
        devices = new Devices(getFilesDir());
        startForegroundNotification();
        keepWifiAwake();
        startServer();
        startPublishing();
        if (!isTvDevice()) startDiscovery();
        Log.i(TAG, "сервис запущен, порт " + port);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && "stop".equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        return START_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        try {
            if (pubHandler != null) pubHandler.removeCallbacks(pubRun);
        } catch (Exception ignored) {
        }
        try {
            if (mdns != null) mdns.stop();
        } catch (Exception ignored) {
        }
        try {
            if (server != null) server.stop();
        } catch (Exception ignored) {
        }
        try {
            if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        } catch (Exception ignored) {
        }
        try {
            if (udp != null) udp.close();
        } catch (Exception ignored) {
        }
        INSTANCE = null;
        port = 0;
        super.onDestroy();
    }

    // ---------------------------------------------------------------- сервер

    void startServer() {
        NotesServer s = null;
        int p = 80;
        try {
            s = new NotesServer(this, p);
            s.start(fi.iki.elonen.NanoHTTPD.SOCKET_READ_TIMEOUT, false);
        } catch (Exception e) {
            p = 8080;
            try {
                s = new NotesServer(this, p);
                s.start(fi.iki.elonen.NanoHTTPD.SOCKET_READ_TIMEOUT, false);
            } catch (Exception e2) {
                Log.w(TAG, "сервер не запустился: " + e2);
                s = null;
            }
        }
        if (s == null) return;
        server = s;
        port = p;
        mdns = new MdnsResponder("localchat.local");
        mdns.start();
        updateNotification();
    }

    boolean isTvDevice() {
        try {
            if (getPackageManager().hasSystemFeature("android.software.leanback")) return true;
        } catch (Throwable ignored) {
        }
        int mode = getResources().getConfiguration().uiMode
                & android.content.res.Configuration.UI_MODE_TYPE_MASK;
        return mode == android.content.res.Configuration.UI_MODE_TYPE_TELEVISION;
    }

    /**
     * Отвечает на UDP «LOCALCHAT?» — чтобы телевизор и другие устройства
     * находили телефон в сети так же, как находят ПК.
     */
    java.net.DatagramSocket udp;

    void startDiscovery() {
        new Thread(new Runnable() {
            public void run() {
                try {
                    udp = new java.net.DatagramSocket(null);
                    udp.setReuseAddress(true);
                    udp.bind(new java.net.InetSocketAddress(8099));
                    byte[] buf = new byte[2048];
                    while (true) {
                        java.net.DatagramPacket p = new java.net.DatagramPacket(buf, buf.length);
                        try {
                            udp.receive(p);
                        } catch (Exception e) {
                            break;
                        }
                        String q = new String(p.getData(), 0, p.getLength(), "UTF-8");
                        if (!q.toUpperCase().startsWith("LOCALCHAT")) continue;
                        String src = p.getAddress().getHostAddress();
                        String mine = MdnsResponder.localIpString();
                        if (mine != null && mine.equals(src)) continue;
                        if (port <= 0) continue;
                        JSONObject o = new JSONObject();
                        o.put("app", "cleanlink");
                        String nm = prefs.getString("name", "");
                        o.put("name", nm.length() == 0 ? Build.MODEL : nm);
                        o.put("port", port);
                        byte[] out = o.toString().getBytes("UTF-8");
                        udp.send(new java.net.DatagramPacket(out, out.length, p.getAddress(), p.getPort()));
                    }
                } catch (Exception e) {
                    Log.w(TAG, "discovery: " + e);
                }
            }
        }).start();
    }

    // ------------------------------------------------------------- уведомление

    void startForegroundNotification() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm != null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Сервер чата",
                    NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("Сервер работает, пока чат доступен другим устройствам");
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        startForeground(NOTIF_ID, buildNotification());
    }

    void updateNotification() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID, buildNotification());
        } catch (Exception ignored) {
        }
    }

    Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open,
                Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);

        String text = port > 0
                ? "Доступен на " + phoneServerUrl()
                : "Запускаю сервер…";

        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL)
                : new Notification.Builder(this);
        b.setContentTitle("CleanLink работает")
                .setContentText(text)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setOngoing(true)
                .setShowWhen(false)
                .setContentIntent(pi);
        if (Build.VERSION.SDK_INT >= 21) b.setCategory(Notification.CATEGORY_SERVICE);
        return b.build();
    }

    /** Уведомление «устройство просит доступ» — чтобы не пропустить, когда приложение закрыто. */
    void notifyNewDevice(String name) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm == null) return;
            String chId = CHANNEL + "_alerts";
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(chId, "Запросы доступа",
                        NotificationManager.IMPORTANCE_HIGH);
                ch.setDescription("Новое устройство хочет подключиться к чату");
                nm.createNotificationChannel(ch);
            }
            Intent open = new Intent(this, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent pi = PendingIntent.getActivity(this, 0, open,
                    Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            String who = name == null || name.length() == 0 ? "Новое устройство" : name;
            Notification.Builder b = Build.VERSION.SDK_INT >= 26
                    ? new Notification.Builder(this, chId)
                    : new Notification.Builder(this);
            b.setContentTitle("Запрос доступа")
                    .setContentText(who + " хочет подключиться к чату")
                    .setSmallIcon(R.mipmap.ic_launcher)
                    .setAutoCancel(true)
                    .setContentIntent(pi);
            nm.notify(NOTIF_ID + 1, b.build());
        } catch (Exception ignored) {
        }
    }

    void keepWifiAwake() {
        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
            if (wm != null) {
                wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL, "cleanlink:wifi");
                wifiLock.setReferenceCounted(false);
                wifiLock.acquire();
            }
        } catch (Throwable ignored) {
        }
    }

    // -------------------------------------------------------------- публикация

    void startPublishing() {
        pubHandler = new Handler();
        pubRun = new Runnable() {
            public void run() {
                publishAddress(false);
                if (pubHandler != null) pubHandler.postDelayed(this, 5 * 60 * 1000);
            }
        };
        pubHandler.postDelayed(pubRun, 3000);
    }

    void publishAddress(boolean force) {
        if (!prefs.getBoolean("publish", true)) return;
        if (port <= 0) return;
        long now = System.currentTimeMillis();
        if (!force && now - lastPublish < 60000) return;
        final String topic = ntfyTopic();
        final String ip = MdnsResponder.localIpString();
        if (topic == null || topic.length() == 0 || ip == null) return;
        lastPublish = now;
        final int p = port;
        new Thread(new Runnable() {
            public void run() {
                try {
                    JSONObject o = new JSONObject();
                    o.put("ip", ip);
                    o.put("port", p);
                    String nm = prefs.getString("name", "");
                    o.put("name", nm.length() == 0 ? android.os.Build.MODEL : nm);
                    String pin = pinCode();
                    o.put("pinHash", pin.length() == 0 ? "" : sha256hex(pin));
                    o.put("ts", System.currentTimeMillis());
                    byte[] body = o.toString().getBytes("UTF-8");
                    HttpURLConnection c = (HttpURLConnection) new URL("https://ntfy.sh/" + topic).openConnection();
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(15000);
                    c.setRequestMethod("POST");
                    c.setDoOutput(true);
                    c.setFixedLengthStreamingMode(body.length);
                    c.setRequestProperty("Content-Type", "text/plain; charset=utf-8");
                    OutputStream os = c.getOutputStream();
                    os.write(body);
                    os.close();
                    c.getResponseCode();
                    c.disconnect();
                } catch (Exception e) {
                    Log.w(TAG, "publish: " + e);
                }
            }
        }).start();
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

    String phoneServerUrl() {
        return "http://localchat.local" + (port == 80 ? "" : ":" + port);
    }

    // ------------------------------------------------------------ ServerHost

    @Override
    public ChatStore chat() {
        return AppCtx.chat();
    }

    @Override
    public NotesStore notes() {
        return AppCtx.notes();
    }

    @Override
    public String pinCode() {
        return prefs.getString("pin", "");
    }

    @Override
    public File chatFilesDir() {
        File d = new File(getFilesDir(), "files");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    @Override
    public AssetManager assets() {
        return getAssets();
    }

    @Override
    public java.io.InputStream clientApk() {
        try {
            return getAssets().open("client.apk");
        } catch (Exception e) {
            return null;
        }
    }

    @Override
    public boolean deviceApproved(String id) {
        return devices != null && devices.isApproved(id);
    }

    @Override
    public boolean requestDevice(String id, String name) {
        if (devices == null) return false;
        boolean fresh = devices.request(id, name);
        if (fresh) notifyNewDevice(name);
        return fresh;
    }

    @Override
    public String pendingDevicesJson() {
        return devices == null ? "[]" : devices.pendingJson();
    }

    @Override
    public boolean approveDevice(String id, boolean allow) {
        return devices != null && devices.approve(id, allow);
    }

    // ------------------------------------------------------- облачная сессия

    static final String PREF_CLOUD_TOKEN = "cloud_token";
    static final String PREF_CLOUD_ACCOUNT = "cloud_account";

    @Override
    public String cloudSessionJson() {
        return cloudSessionJsonStatic();
    }

    @Override
    public void setCloudSession(String token, String accountJson) {
        setCloudSessionStatic(token, accountJson);
    }

    @Override
    public void clearCloudSession() {
        clearCloudSessionStatic();
    }

    // статические помощники: Activity обращается к сервису

    static boolean isApprovedDevice(String id) {
        ServerService s = INSTANCE;
        return s != null && s.devices != null && s.devices.isApproved(id);
    }

    static String pendingDevices() {
        ServerService s = INSTANCE;
        return s == null || s.devices == null ? "[]" : s.devices.pendingJson();
    }

    static boolean approveDeviceStatic(String id, boolean allow) {
        ServerService s = INSTANCE;
        return s != null && s.devices != null && s.devices.approve(id, allow);
    }

    /** Сохранить облачную сессию. Пустой token или accountJson удаляет сессию. */
    static void setCloudSessionStatic(String token, String accountJson) {
        SharedPreferences p = AppCtx.prefs();
        if (p == null) return;
        if (token == null || token.length() == 0
                || accountJson == null || accountJson.length() == 0) {
            p.edit()
                    .remove(PREF_CLOUD_TOKEN)
                    .remove(PREF_CLOUD_ACCOUNT)
                    .apply();
            return;
        }
        p.edit()
                .putString(PREF_CLOUD_TOKEN, token)
                .putString(PREF_CLOUD_ACCOUNT, accountJson)
                .apply();
    }

    static void clearCloudSessionStatic() {
        SharedPreferences p = AppCtx.prefs();
        if (p == null) return;
        p.edit()
                .remove(PREF_CLOUD_TOKEN)
                .remove(PREF_CLOUD_ACCOUNT)
                .apply();
    }

    /** {"token":"...","account":<object|null>}; токен не логируется. */
    static String cloudSessionJsonStatic() {
        String token = "";
        Object account = null;
        try {
            SharedPreferences p = AppCtx.prefs();
            if (p != null) {
                token = p.getString(PREF_CLOUD_TOKEN, "");
                if (token == null) token = "";
                String raw = p.getString(PREF_CLOUD_ACCOUNT, "");
                if (raw != null && raw.trim().length() > 0) {
                    account = new org.json.JSONTokener(raw).nextValue();
                }
            }
        } catch (Exception e) {
            account = null;
        }
        try {
            JSONObject o = new JSONObject();
            o.put("token", token);
            if (account == null || account == JSONObject.NULL) {
                o.put("account", JSONObject.NULL);
            } else {
                o.put("account", account);
            }
            return o.toString();
        } catch (Exception e) {
            return "{\"token\":\"\",\"account\":null}";
        }
    }

    @Override
    public String phoneManifestJson() {
        return "{\"name\":\"CleanLink\",\"short_name\":\"Заметки\",\"start_url\":\"./\","
                + "\"display\":\"standalone\",\"background_color\":\"#0b0f14\","
                + "\"theme_color\":\"#0b0f14\",\"icons\":[]}";
    }

    @Override
    public String phoneServerInfoJson() {
        try {
            JSONObject o = new JSONObject();
            o.put("app", "CleanLink");
            o.put("version", versionName());
            String nm = prefs.getString("name", "");
            if (nm.length() == 0) nm = Build.MODEL;
            o.put("name", nm);
            o.put("port", port);
            org.json.JSONArray urls = new org.json.JSONArray();
            String ip = MdnsResponder.localIpString();
            if (ip != null) urls.put("http://" + ip + (port == 80 ? "" : ":" + port));
            urls.put(phoneServerUrl());
            o.put("urls", urls);
            o.put("pin_required", pinCode().length() > 0);
            o.put("files_dir", "");
            o.put("can_open_folder", false);
            o.put("host_os", "android");
            o.put("role", "phone");
            o.put("device", "Android " + Build.VERSION.RELEASE);
            o.put("notes", AppCtx.notes().count());
            o.put("apk", port > 0 ? ("http://" + (ip == null ? "127.0.0.1" : ip)
                    + (port == 80 ? "" : ":" + port) + "/app.apk") : null);
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    String versionName() {
        try {
            android.content.pm.PackageInfo pi = getPackageManager()
                    .getPackageInfo(getPackageName(), 0);
            return pi.versionName;
        } catch (Exception e) {
            return "";
        }
    }
}
