package com.localchat.app;

import android.app.Notification;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.AssetManager;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;

/**
 * Держит мини-сервер живым, когда приложение свёрнуто или экран заблокирован.
 * Сервер, mDNS и публикация адреса живут здесь, а не в Activity.
 */
public class ServerService extends Service implements ServerHost {
    static final String TAG = "LocalChat";
    static final String CHANNEL = "lc_server";
    static final int NOTIF_ID = 4211;

    /** Канал для локальных уведомлений о сообщениях (Android 8+). */
    static final String MESSAGES_CHANNEL = "messages";
    static final int MESSAGE_NOTIF_BASE = 5100;

    /** Не чаще одного уведомления по чату за 5 с; одинаковый текст — раз в 30 с. */
    static final long NOTIFY_MIN_GAP_MS = 5000L;
    static final long NOTIFY_DEDUP_MS = 30000L;
    static final long NOTIFY_GLOBAL_GAP_MS = 1500L;

    /** Локальные чаты опрашиваем раз в 25 с, не трогая таймер авто-сна. */
    static final long LOCAL_POLL_MS = 25000L;

    /** Облачные чаты опрашиваем раз в 20 с для уведомлений. */
    static final long CLOUD_POLL_MS = 6000L;
    static final String CLOUD_BASE = "https://chat.l-chat.ru";

    static volatile ServerService INSTANCE;

    /** true, пока Activity на переднем плане — в это время сервер не усыпляем. */
    static volatile boolean appVisible = false;

    /** Видимость страницы (document.visibilityState); сбрасывается из Bridge. */
    static volatile boolean uiVisible = true;

    /** Открытый сейчас чат; нужен, чтобы не уведомлять о том, что видно на экране. */
    static volatile String currentChat = "";

    /** Состояние дедупликации уведомлений по chatId. */
    static final class NotifyState {
        long lastAt = 0;
        String key = "";
        long keyAt = 0;
    }

    static final Object notifyLock = new Object();
    static final java.util.HashMap<String, NotifyState> notifyStates =
            new java.util.HashMap<String, NotifyState>();
    static long lastAnyNotifyAt = 0;

    /** Последний увиденный id сообщения по каждому локальному чату. */
    final java.util.HashMap<String, Integer> localSeen =
            new java.util.HashMap<String, Integer>();
    Runnable localPollRun;

    /** Последний увиденный id сообщения по каждому облачному чату. */
    final java.util.HashMap<String, Long> cloudSeen =
            new java.util.HashMap<String, Long>();
    Runnable cloudPollRun;

    /** elapsedRealtime последнего запроса от НЕ-локального клиента. */
    static volatile long lastRemoteActivity = 0;

    static final long IDLE_CHECK_MS = 20000L;
    static final long NO_CLIENTS_MS = 60000L;

    /** Клиент считается онлайн, если обращался к серверу меньше 45 с назад. */
    static final long CLIENT_ONLINE_MS = 45000L;

    /**
     * Последний запрос от каждого клиента (deviceId). NanoHTTPD обслуживает
     * запросы в нескольких потоках, поэтому доступ — под synchronized(clients).
     */
    static final class ClientEntry {
        final String id;
        volatile String name = "";
        volatile String info = "";
        volatile long last = 0;
        volatile int ping = 0;

        ClientEntry(String id) {
            this.id = id;
        }
    }

    static final java.util.concurrent.ConcurrentHashMap<String, ClientEntry> clients =
            new java.util.concurrent.ConcurrentHashMap<String, ClientEntry>();

    static final String PREF_LOCAL_MODE = "local_mode";
    static final String PREF_LOCAL_MINUTES = "local_minutes";
    static final String PREF_LOCAL_STOP_NO_CLIENTS = "local_stop_no_clients";

    NotesServer server;
    MdnsResponder mdns;
    Devices devices;
    volatile int port = 0;
    SharedPreferences prefs;
    Handler pubHandler;
    Runnable pubRun;
    volatile long lastPublish = 0;
    WifiManager.WifiLock wifiLock;
    /** Держим CPU и Wi-Fi при заблокированном экране. */
    PowerManager.WakeLock wakeLock;

    Handler mainHandler;
    Runnable idleRun;
    /** Сервер сейчас поднят (порт открыт). */
    volatile boolean active = false;
    /** Идёт остановка — публикация и таймер больше не срабатывают. */
    volatile boolean stopping = false;

    /** Порт сервера или 0, если он ещё не поднялся. */
    static int port() {
        ServerService s = INSTANCE;
        return s == null ? 0 : s.port;
    }

    static boolean running() {
        return INSTANCE != null && INSTANCE.port > 0;
    }

    /** Сервис существует (даже если сервер внутри уже остановлен). */
    static boolean serviceAlive() {
        return INSTANCE != null;
    }

    /** Переопубликовать адрес (например, после смены PIN). */
    static void publishNow() {
        ServerService s = INSTANCE;
        if (s != null) s.publishAddress(true);
    }

    /** Запрос от удалённого клиента — сбрасывает счётчик простоя. */
    static void noteRemoteActivity() {
        lastRemoteActivity = SystemClock.elapsedRealtime();
    }

    /** Веб-страница видима (document.visibilityState !== "hidden"). */
    static void setUiVisible(boolean on) {
        uiVisible = on;
    }

    /** Какой чат открыт в интерфейсе. */
    static void setCurrentChatStatic(String chatId) {
        currentChat = chatId == null ? "" : chatId;
    }

    /** Чат реально виден пользователю: приложение и вкладка на переднем плане. */
    static boolean isChatOpen(String chatId) {
        if (!appVisible || !uiVisible) return false;
        if (chatId == null || chatId.length() == 0) return false;
        if (currentChat == null || currentChat.length() == 0) return false;
        return chatId.equals(currentChat);
    }

    /** Канал "messages": высокий приоритет, звук и вибрация (Android 8+). */
    static void ensureMessagesChannel(Context ctx) {
        if (ctx == null || Build.VERSION.SDK_INT < 26) return;
        try {
            NotificationManager nm =
                    (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel ch = new NotificationChannel(MESSAGES_CHANNEL, "Сообщения",
                    NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Новые сообщения в чатах CleanLink");
            ch.enableVibration(true);
            ch.setVibrationPattern(new long[]{0, 250, 150, 250});
            ch.setShowBadge(true);
            nm.createNotificationChannel(ch);
        } catch (Throwable t) {
            Log.w(TAG, "channel messages: " + t);
        }
    }

    /**
     * Локальное уведомление о новом сообщении. Вызывается из Bridge (веб-часть,
     * когда вкладка скрыта) либо из опроса локальных чатов. Не показывает
     * уведомление для открытого чата и дубли подряд.
     */
    static void notifyMessage(String chatId, String title, String text) {
        String cid = chatId == null || chatId.trim().length() == 0 ? "main" : chatId.trim();
        if (isChatOpen(cid)) return;

        String t = title == null ? "" : title.trim();
        String body = text == null ? "" : text.trim();
        if (t.length() == 0) t = "CleanLink";
        if (body.length() == 0) body = "Новое сообщение";
        if (body.length() > 300) body = body.substring(0, 300) + "…";

        Context ctx = AppCtx.context();
        if (ctx == null) return;
        try {
            if (Build.VERSION.SDK_INT >= 33
                    && ctx.checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
        } catch (Throwable ignored) {
        }

        long now = System.currentTimeMillis();
        String key = cid + "\u0000" + t + "\u0000" + body;
        synchronized (notifyLock) {
            NotifyState st = notifyStates.get(cid);
            if (st == null) {
                st = new NotifyState();
                notifyStates.put(cid, st);
            }
            // одинаковый текст не повторяем 30 с, любой другой — не чаще 5 с на чат
            if (key.equals(st.key) && now - st.keyAt < NOTIFY_DEDUP_MS) return;
            if (now - st.lastAt < NOTIFY_MIN_GAP_MS) return;
            // и не больше одного уведомления за 1.5 с суммарно по всем чатам
            if (now - lastAnyNotifyAt < NOTIFY_GLOBAL_GAP_MS) return;
            st.lastAt = now;
            st.key = key;
            st.keyAt = now;
            lastAnyNotifyAt = now;
        }

        try {
            ensureMessagesChannel(ctx);
            NotificationManager nm =
                    (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;

            Intent open = new Intent(ctx, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            open.putExtra("chat", cid);
            open.putExtra("route", "chat:" + cid);
            int req = MESSAGE_NOTIF_BASE + (cid.hashCode() & 0x3fff);
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 23) piFlags |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getActivity(ctx, req, open, piFlags);

            Notification.Builder b = Build.VERSION.SDK_INT >= 26
                    ? new Notification.Builder(ctx, MESSAGES_CHANNEL)
                    : new Notification.Builder(ctx);
            b.setContentTitle(t)
                    .setContentText(body)
                    .setSmallIcon(R.mipmap.ic_launcher)
                    .setAutoCancel(true)
                    .setContentIntent(pi);
            if (Build.VERSION.SDK_INT >= 21) b.setCategory(Notification.CATEGORY_MESSAGE);
            if (Build.VERSION.SDK_INT < 26) {
                b.setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE);
            }
            nm.notify(MESSAGE_NOTIF_BASE + (cid.hashCode() & 0x3fff), b.build());
        } catch (Throwable e) {
            Log.w(TAG, "notifyMessage: " + e);
        }
    }

    /** Уведомление о запросе подключения: клик открывает полноэкранное подтверждение. */
    static void notifyApproval(String name, String id) {
        Context ctx = AppCtx.context();
        if (ctx == null) return;
        try {
            if (Build.VERSION.SDK_INT >= 33
                    && ctx.checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
        } catch (Throwable ignored) {
        }
        try {
            ensureMessagesChannel(ctx);
            NotificationManager nm =
                    (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            Intent open = new Intent(ctx, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            open.putExtra("route", "approval");
            int req = 7000 + (id == null ? 0 : (id.hashCode() & 0x3fff));
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 23) piFlags |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getActivity(ctx, req, open, piFlags);
            String n = name == null || name.trim().length() == 0 ? "Устройство" : name.trim();
            Notification.Builder b = Build.VERSION.SDK_INT >= 26
                    ? new Notification.Builder(ctx, MESSAGES_CHANNEL)
                    : new Notification.Builder(ctx);
            b.setContentTitle("Запрос на подключение")
                    .setContentText("«" + n + "» просит доступ к чатам")
                    .setSmallIcon(R.mipmap.ic_launcher)
                    .setAutoCancel(true)
                    .setContentIntent(pi);
            if (Build.VERSION.SDK_INT >= 21) b.setCategory(Notification.CATEGORY_SOCIAL);
            if (Build.VERSION.SDK_INT < 26) {
                b.setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE);
            }
            nm.notify(req, b.build());
        } catch (Throwable e) {
            Log.w(TAG, "notifyApproval: " + e);
        }
    }

    /** Запустить сервер, если он остановлен (из Activity или по возвращении в foreground). */
    static void startServerIfNeeded() {
        final ServerService s = INSTANCE;
        if (s != null) {
            Runnable r = new Runnable() {
                public void run() {
                    s.ensureStarted();
                }
            };
            Handler h = s.mainHandler;
            if (h == null) s.ensureStarted();
            else if (Looper.myLooper() == h.getLooper()) s.ensureStarted();
            else h.post(r);
            return;
        }
        Context c = AppCtx.context();
        if (c == null) return;
        Intent i = new Intent(c, ServerService.class);
        try {
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
            else c.startService(i);
        } catch (Exception e) {
            Log.w(TAG, "startServerIfNeeded: " + e);
        }
    }

    /** Остановить сервер сейчас (из UI или таймера). */
    static void stopServerStatic() {
        final ServerService s = INSTANCE;
        if (s == null) return;
        Runnable r = new Runnable() {
            public void run() {
                s.stopServerInternal();
            }
        };
        Handler h = s.mainHandler;
        if (h == null) s.stopServerInternal();
        else if (Looper.myLooper() == h.getLooper()) s.stopServerInternal();
        else h.post(r);
    }

    /** Текущие настройки локального сервера в виде JSON. */
    static String localServerSettingsJson() {
        String mode = "timer";
        int minutes = 10;
        boolean stopNoClients = false;
        try {
            SharedPreferences p = AppCtx.prefs();
            if (p != null) {
                mode = p.getString(PREF_LOCAL_MODE, "timer");
                minutes = p.getInt(PREF_LOCAL_MINUTES, 10);
                stopNoClients = p.getBoolean(PREF_LOCAL_STOP_NO_CLIENTS, false);
            }
        } catch (Exception ignored) {
        }
        if (!"always".equals(mode)) mode = "timer";
        if (minutes < 1) minutes = 1;
        if (minutes > 1440) minutes = 1440;
        try {
            JSONObject o = new JSONObject();
            o.put("mode", mode);
            o.put("minutes", minutes);
            o.put("stopNoClients", stopNoClients);
            return o.toString();
        } catch (Exception e) {
            return "{\"mode\":\"timer\",\"minutes\":10,\"stopNoClients\":false}";
        }
    }

    /** Сохранить настройки и перезапустить отсчёт простоя. */
    static void setLocalServerSettings(String json) {
        try {
            JSONObject o = new JSONObject(json == null ? "{}" : json);
            String mode = o.optString("mode", "timer");
            if (!"always".equals(mode)) mode = "timer";
            int minutes = o.optInt("minutes", 10);
            if (minutes < 1) minutes = 1;
            if (minutes > 1440) minutes = 1440;
            boolean stopNoClients = o.optBoolean("stopNoClients", false);
            SharedPreferences p = AppCtx.prefs();
            if (p != null) {
                p.edit()
                        .putString(PREF_LOCAL_MODE, mode)
                        .putInt(PREF_LOCAL_MINUTES, minutes)
                        .putBoolean(PREF_LOCAL_STOP_NO_CLIENTS, stopNoClients)
                        .apply();
            }
        } catch (Exception e) {
            Log.w(TAG, "setLocalServerSettings: " + e);
        }
        // новые настройки считаем с текущего момента
        noteRemoteActivity();
        ServerService s = INSTANCE;
        if (s != null) {
            Handler h = s.mainHandler;
            if (h != null) {
                h.post(new Runnable() {
                    public void run() {
                        ServerService x = INSTANCE;
                        if (x != null) x.startIdleWatch();
                    }
                });
            }
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        INSTANCE = this;
        AppCtx.init(this);
        prefs = AppCtx.prefs();
        mainHandler = new Handler(Looper.getMainLooper());
        devices = new Devices(getFilesDir());
        ensureMessagesChannel(this);
        startForegroundNotification();
        startServer();
        startPublishing();
        if (!isTvDevice()) startDiscovery();
        active = port > 0;
        startIdleWatch();
        startLocalPolling();
        startCloudPolling();
        Log.i(TAG, "сервис запущен, порт " + port);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && "stop".equals(intent.getAction())) {
            stopServerInternal();
            return START_NOT_STICKY;
        }
        if (intent != null && "poll".equals(intent.getAction())) {
            try { pollCloudMessages(); } catch (Throwable ignored) {}
        }
        scheduleExactPoll();
        return START_STICKY;
    }

    /** 5.97.3: будильник-сторож — поднимает сервис, даже если система усыпила. */
    void scheduleExactPoll() {
        try {
            AlarmManager am = (AlarmManager) getSystemService(ALARM_SERVICE);
            if (am == null) return;
            Intent i = new Intent(this, ServerService.class);
            i.setAction("poll");
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getService(this, 7311, i, flags);
            long at = System.currentTimeMillis() + 60000L;
            if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            } else if (Build.VERSION.SDK_INT >= 23) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            } else {
                am.setExact(AlarmManager.RTC_WAKEUP, at, pi);
            }
        } catch (Throwable e) {
            Log.w(TAG, "alarm: " + e);
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        active = false;
        stopping = true;
        try {
            if (mainHandler != null && idleRun != null) mainHandler.removeCallbacks(idleRun);
        } catch (Exception ignored) {
        }
        try {
            if (mainHandler != null && localPollRun != null) mainHandler.removeCallbacks(localPollRun);
        } catch (Exception ignored) {
        }
        try {
            if (mainHandler != null && cloudPollRun != null) mainHandler.removeCallbacks(cloudPollRun);
        } catch (Exception ignored) {
        }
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
        releaseLocks();
        try {
            if (udp != null) udp.close();
        } catch (Exception ignored) {
        }
        udp = null;
        server = null;
        mdns = null;
        INSTANCE = null;
        port = 0;
        clients.clear();
        super.onDestroy();
    }

    // ------------------------------------------------------- сон без клиентов

    void startIdleWatch() {
        if (mainHandler == null) return;
        if (idleRun == null) {
            idleRun = new Runnable() {
                public void run() {
                    try {
                        checkIdle();
                    } catch (Exception e) {
                        Log.w(TAG, "idle: " + e);
                    }
                    if (mainHandler != null && !stopping) {
                        mainHandler.postDelayed(this, IDLE_CHECK_MS);
                    }
                }
            };
        }
        mainHandler.removeCallbacks(idleRun);
        mainHandler.postDelayed(idleRun, IDLE_CHECK_MS);
    }

    /**
     * Проверка простоя. Работает только когда приложение не на переднем плане:
     * в foreground сервер не останавливаем, чтобы не ломать UI.
     */
    void checkIdle() {
        if (!active || stopping || appVisible) return;
        SharedPreferences p = prefs != null ? prefs : AppCtx.prefs();
        boolean stopNoClients = p != null && p.getBoolean(PREF_LOCAL_STOP_NO_CLIENTS, false);
        String mode = p == null ? "timer" : p.getString(PREF_LOCAL_MODE, "timer");
        int minutes = p == null ? 10 : p.getInt(PREF_LOCAL_MINUTES, 10);
        if (minutes < 1) minutes = 1;
        if (minutes > 1440) minutes = 1440;
        long idle = SystemClock.elapsedRealtime() - lastRemoteActivity;
        if (stopNoClients && idle > NO_CLIENTS_MS) {
            Log.i(TAG, "нет клиентов " + (idle / 1000) + " с — останавливаю сервер");
            stopServerInternal();
            return;
        }
        if ("timer".equals(mode) && idle > minutes * 60000L) {
            Log.i(TAG, "простой " + (idle / 60000) + " мин — останавливаю сервер");
            stopServerInternal();
        }
    }

    // ------------------------------------------- уведомления о локальных чатах

    /**
     * Лёгкий опрос локальных чатов: раз в 25 с читает ChatStore и показывает
     * уведомление о новых чужих сообщениях, когда интерфейс не на переднем
     * плане. Таймер авто-сна не сбрасывает и сервер не будит.
     */
    void startLocalPolling() {
        if (mainHandler == null) return;
        if (localPollRun == null) {
            localPollRun = new Runnable() {
                public void run() {
                    try {
                        pollLocalMessages();
                    } catch (Exception e) {
                        Log.w(TAG, "local poll: " + e);
                    }
                    if (mainHandler != null && !stopping) {
                        mainHandler.postDelayed(this, LOCAL_POLL_MS);
                    }
                }
            };
        }
        mainHandler.removeCallbacks(localPollRun);
        mainHandler.postDelayed(localPollRun, LOCAL_POLL_MS);
    }

    void pollLocalMessages() {
        final ChatStore cs = AppCtx.chat();
        if (cs == null) return;
        new Thread(new Runnable() {
            public void run() {
                try {
                    pollLocalMessagesWorker(cs);
                } catch (Exception e) {
                    Log.w(TAG, "local poll worker: " + e);
                }
            }
        }).start();
    }

    void pollLocalMessagesWorker(ChatStore cs) {
        JSONArray chats = cs.chatListJson();
        SharedPreferences p = prefs != null ? prefs : AppCtx.prefs();
        String ownId = p == null ? "" : p.getString("devId", "");
        String ownName = p == null ? "" : p.getString("name", "");
        java.util.HashSet<String> live = new java.util.HashSet<String>();
        for (int i = 0; i < chats.length(); i++) {
            JSONObject c = chats.optJSONObject(i);
            if (c == null) continue;
            String cid = c.optString("id", "");
            if (cid.length() == 0) continue;
            live.add(cid);
            String name = c.optString("name", "Чат");

            boolean known;
            int prev;
            synchronized (localSeen) {
                known = localSeen.containsKey(cid);
                Integer seen = localSeen.get(cid);
                prev = seen == null ? 0 : seen.intValue();
            }

            JSONObject snap = cs.snapshotSince(prev, cid);
            int last = snap.optInt("last", prev);
            JSONArray arr = snap.optJSONArray("messages");
            String notifyText = null;
            if (known && arr != null) {
                for (int j = 0; j < arr.length(); j++) {
                    JSONObject m = arr.optJSONObject(j);
                    if (m == null) continue;
                    String fromId = m.optString("fromId", "");
                    String from = m.optString("from", "");
                    boolean own = (ownId.length() > 0 && ownId.equals(fromId))
                            || (ownName.length() > 0 && ownName.equals(from));
                    if (own) continue;
                    notifyText = messageSummary(m);
                }
            }
            synchronized (localSeen) {
                localSeen.put(cid, last);
            }
            if (notifyText != null) notifyMessage(cid, name, notifyText);
        }
        synchronized (localSeen) {
            localSeen.keySet().retainAll(live);
        }
    }

    // ------------------------------------------------ облачные уведомления

    void startCloudPolling() {
        if (mainHandler == null) return;
        try { acquireLocks(); } catch (Throwable ignored) {}
        try { scheduleExactPoll(); } catch (Throwable ignored) {}
        if (cloudPollRun == null) {
            cloudPollRun = new Runnable() {
                public void run() {
                    try {
                        pollCloudMessages();
                    } catch (Exception e) {
                        Log.w(TAG, "cloud poll: " + e);
                    }
                    try { mainHandler.postDelayed(this, CLOUD_POLL_MS); } catch (Exception ignored) {}
                }
            };
        }
        try {
            mainHandler.removeCallbacks(cloudPollRun);
            mainHandler.postDelayed(cloudPollRun, 500L);
        } catch (Exception ignored) {}
    }

    void pollCloudMessages() {
        SharedPreferences p = prefs != null ? prefs : AppCtx.prefs();
        if (p == null) return;
        final String token = p.getString(PREF_CLOUD_TOKEN, "");
        if (token == null || token.length() == 0) return;
        new Thread(new Runnable() {
            public void run() {
                try {
                    pollCloudMessagesWorker(token);
                } catch (Exception e) {
                    Log.w(TAG, "cloud poll worker: " + e);
                }
            }
        }).start();
    }

    void pollCloudMessagesWorker(String token) {
        JSONObject list = cloudGetJson(CLOUD_BASE + "/api/chats", token);
        JSONArray chats = list == null ? null : list.optJSONArray("chats");
        if (chats == null) return;
        SharedPreferences p = prefs != null ? prefs : AppCtx.prefs();
        String ownId = p == null ? "" : p.getString("devId", "");
        String ownName = p == null ? "" : p.getString("name", "");
        final int epoch = p == null ? 0 : p.getInt("cloudEpoch", 0);
        java.util.HashSet<String> live = new java.util.HashSet<String>();
        for (int i = 0; i < chats.length(); i++) {
            JSONObject c = chats.optJSONObject(i);
            if (c == null) continue;
            String cid = c.optString("id", "");
            if (cid.length() == 0) continue;
            live.add(cid);
            String name = c.optString("name", "Чат");
            long last = c.optLong("lastId", 0);
            long lastTs = c.optLong("last", 0);
            long prev;
            boolean known;
            synchronized (cloudSeen) {
                known = cloudSeen.containsKey(cid);
                Long v = cloudSeen.get(cid);
                prev = v == null ? 0 : v.longValue();
            }
            // первый проход — только запоминаем, без уведомлений
            if (!known) {
                boolean fresh = last > 0 && lastTs > 0
                        && (System.currentTimeMillis() - lastTs) < 5 * 60 * 1000L;
                if (!fresh) {
                    synchronized (cloudSeen) { cloudSeen.put(cid, last); }
                    continue;
                }
                prev = Math.max(0, last - 1);
            }
            if (last <= prev) continue;
            String notifyText = null;
            long newLast = last;
            try {
                String url = CLOUD_BASE + "/api/messages?chat="
                        + URLEncoder.encode(cid, "UTF-8") + "&since=" + prev
                        + "&epoch=" + epoch + "&wait=0";
                JSONObject snap = cloudGetJson(url, token);
                if (snap != null) {
                    int ep = snap.optInt("epoch", epoch);
                    if (ep > 0 && ep != epoch && p != null) {
                        p.edit().putInt("cloudEpoch", ep).apply();
                    }
                    JSONArray arr = snap.optJSONArray("messages");
                    if (arr != null) {
                        for (int k = 0; k < arr.length(); k++) {
                            JSONObject m = arr.optJSONObject(k);
                            if (m == null) continue;
                            String fromId = m.optString("fromId", "");
                            String from = m.optString("from", "");
                            boolean own = (ownId.length() > 0 && ownId.equals(fromId))
                                    || (ownName.length() > 0 && ownName.equals(from));
                            if (own) continue;
                            notifyText = messageSummary(m);
                        }
                    }
                    long nl = snap.optLong("last", last);
                    if (nl > newLast) newLast = nl;
                }
            } catch (Exception ignored) {}
            synchronized (cloudSeen) { cloudSeen.put(cid, newLast); }
            if (notifyText != null) notifyMessage(cid, name, notifyText);
        }
        synchronized (cloudSeen) { cloudSeen.keySet().retainAll(live); }
    }

    /** GET JSON с Bearer-токеном (облако). */
    static JSONObject cloudGetJson(String url, String token) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(12000);
            c.setRequestProperty("Authorization", "Bearer " + token);
            c.setRequestProperty("Accept", "application/json");
            int code = c.getResponseCode();
            if (code < 200 || code >= 300) return null;
            InputStream in = c.getInputStream();
            BufferedReader r = new BufferedReader(new InputStreamReader(in, "UTF-8"));
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = r.readLine()) != null) sb.append(line);
            r.close();
            return new JSONObject(sb.toString());
        } catch (Throwable t) {
            return null;
        } finally {
            if (c != null) try { c.disconnect(); } catch (Exception ignored) {}
        }
    }

    static String messageSummary(JSONObject m) {
        try {
            String kind = m.optString("kind", "text");
            if ("file".equals(kind)) {
                JSONObject f = m.optJSONObject("file");
                String n = f == null ? "" : f.optString("name", "");
                return n.length() == 0 ? "Файл" : "Файл: " + n;
            }
            String s = m.optString("text", "").trim();
            if (s.length() == 0) return "Новое сообщение";
            if (s.length() > 300) s = s.substring(0, 300) + "…";
            return s;
        } catch (Exception e) {
            return "Новое сообщение";
        }
    }

    /** Поднять сервер в уже существующем сервисе (после авто-остановки). */
    void ensureStarted() {
        if (active && port > 0) {
            stopping = false;
            noteRemoteActivity();
            return;
        }
        stopping = false;
        active = false;
        startForegroundNotification();
        startServer();
        startPublishing();
        if (udp == null && !isTvDevice()) startDiscovery();
        active = port > 0;
        noteRemoteActivity();
        startIdleWatch();
        startLocalPolling();
        Log.i(TAG, "сервер снова запущен, порт " + port);
    }

    /**
     * Полная остановка: NanoHTTPD, mDNS, discovery, уведомление и сам сервис.
     * Вызывается с main-потока.
     */
    void stopServerInternal() {
        if (stopping) return;
        stopping = true;
        active = false;
        try {
            if (mainHandler != null && idleRun != null) mainHandler.removeCallbacks(idleRun);
        } catch (Exception ignored) {
        }
        try {
            if (mainHandler != null && localPollRun != null) mainHandler.removeCallbacks(localPollRun);
        } catch (Exception ignored) {
        }
        try {
            if (pubHandler != null) pubHandler.removeCallbacks(pubRun);
        } catch (Exception ignored) {
        }
        try {
            if (server != null) server.stop();
        } catch (Exception ignored) {
        }
        try {
            if (mdns != null) mdns.stop();
        } catch (Exception ignored) {
        }
        try {
            if (udp != null) udp.close();
        } catch (Exception ignored) {
        }
        releaseLocks();
        server = null;
        mdns = null;
        udp = null;
        port = 0;
        clients.clear();
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(NOTIF_ID);
        } catch (Exception ignored) {
        }
        try {
            stopForeground(true);
        } catch (Exception ignored) {
        }
        Log.i(TAG, "сервер остановлен без клиентов");
        stopSelf();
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
        stopping = false;
        noteRemoteActivity();
        acquireLocks();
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

    /**
     * Partial WakeLock + WifiLock: сервер и Wi-Fi продолжают работать,
     * когда экран заблокирован. Ссылок не считаем — acquire/release парные.
     */
    void acquireLocks() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "cleanlink:server");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire();
        } catch (Throwable t) {
            Log.w(TAG, "wakeLock: " + t);
        }
        try {
            if (wifiLock == null) {
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
                if (wm != null) {
                    try {
                        wifiLock = wm.createWifiLock(
                                WifiManager.WIFI_MODE_FULL_HIGH_PERF, "cleanlink:wifi");
                    } catch (Throwable t) {
                        wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL, "cleanlink:wifi");
                    }
                    wifiLock.setReferenceCounted(false);
                }
            }
            if (wifiLock != null && !wifiLock.isHeld()) wifiLock.acquire();
        } catch (Throwable t) {
            Log.w(TAG, "wifiLock: " + t);
        }
    }

    void releaseLocks() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Throwable ignored) {
        }
        try {
            if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        } catch (Throwable ignored) {
        }
    }

    // -------------------------------------------------------------- публикация

    void startPublishing() {
        if (pubHandler != null && pubRun != null) pubHandler.removeCallbacks(pubRun);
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
        if (stopping) return;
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
    public java.io.InputStream openLinkedFile(String uri) {
        if (uri == null || uri.length() == 0) return null;
        android.net.Uri u;
        try {
            u = android.net.Uri.parse(uri);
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

    @Override
    public void noteRemoteRequest() {
        noteRemoteActivity();
    }

    @Override
    public void noteClientRequest(String id, String name, String info, int ping) {
        noteClientRequestStatic(id, name, info, ping);
    }

    @Override
    public String clientsJson() {
        return clientsJsonStatic();
    }

    /** Обновить карту клиентов (вызывается из потоков NanoHTTPD). */
    static void noteClientRequestStatic(String id, String name, String info, int ping) {
        if (id == null) return;
        id = id.trim();
        if (id.length() == 0) return;
        if (ping < 0) ping = 0;
        synchronized (clients) {
            ClientEntry e = clients.get(id);
            if (e == null) {
                e = new ClientEntry(id);
                clients.put(id, e);
            }
            if (name != null && name.length() > 0) e.name = name;
            if (info != null) e.info = info;
            e.ping = ping;
            e.last = System.currentTimeMillis();
        }
    }

    /**
     * Список клиентов: одобренные устройства (даже без запросов) + все, кто
     * реально обращался к серверу. Телефон/локальные запросы сюда не попадают.
     */
    static String clientsJsonStatic() {
        ServerService s = INSTANCE;
        String name = "";
        try {
            SharedPreferences p = AppCtx.prefs();
            if (p != null) name = p.getString("name", "");
        } catch (Exception ignored) {
        }
        if (name == null) name = "";
        if (name.length() == 0) name = Build.MODEL;
        return clientsJsonFor(s == null ? null : s.devices, name,
                s == null ? "" : s.versionName());
    }

    /** Сборка ответа /api/clients (вынесено для проверки без Android). */
    static String clientsJsonFor(Devices devices, String serverName, String serverVersion) {
        try {
            long now = System.currentTimeMillis();
            JSONArray arr = new JSONArray();
            java.util.HashSet<String> seen = new java.util.HashSet<String>();
            if (devices != null) {
                JSONArray approved = devices.approvedDevices();
                for (int i = 0; i < approved.length(); i++) {
                    JSONObject d = approved.optJSONObject(i);
                    if (d == null) continue;
                    String id = d.optString("id", "").trim();
                    if (id.length() == 0 || seen.contains(id)) continue;
                    seen.add(id);
                    arr.put(clientJson(id, d.optString("name", ""), clients.get(id), now));
                }
            }
            // runtime-клиенты, которых нет среди одобренных (ещё не подтверждены)
            for (ClientEntry e : clients.values()) {
                if (e == null || e.id == null || e.id.length() == 0) continue;
                if (seen.contains(e.id)) continue;
                seen.add(e.id);
                arr.put(clientJson(e.id, "", e, now));
            }
            int pending = devices == null ? 0 : devices.pendingCount();
            JSONObject srv = new JSONObject();
            srv.put("name", serverName == null ? "" : serverName);
            srv.put("version", serverVersion == null ? "" : serverVersion);
            JSONObject o = new JSONObject();
            o.put("clients", arr);
            o.put("pending", pending);
            o.put("server", srv);
            return o.toString();
        } catch (Exception e) {
            return "{\"clients\":[],\"pending\":0,\"server\":{\"name\":\"CleanLink\",\"version\":\"\"}}";
        }
    }

    private static JSONObject clientJson(String id, String fallbackName, ClientEntry e, long now)
            throws Exception {
        JSONObject o = new JSONObject();
        o.put("id", id);
        String name = e != null && e.name != null && e.name.length() > 0
                ? e.name : (fallbackName == null ? "" : fallbackName);
        o.put("name", name);
        o.put("info", e == null || e.info == null ? "" : e.info);
        long last = e == null ? 0 : e.last;
        o.put("last", last);
        o.put("online", last > 0 && now - last < CLIENT_ONLINE_MS);
        o.put("ping", e == null ? 0 : e.ping);
        return o;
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
