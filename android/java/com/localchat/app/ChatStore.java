package com.localchat.app;

import android.content.Context;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.LinkedList;
import java.util.List;
import java.util.UUID;

/**
 * Чаты и сообщения на телефоне: files/messages.json, файлы — files/files/.
 * Телефон может быть хабом для любого браузера в сети.
 */
public class ChatStore {
    private static final String TAG = "ChatStore";
    private static final int MAX_TEXT = 20000;
    private static final int MAX_MESSAGES = 5000;
    private static final char[] HEX = "0123456789abcdef".toCharArray();

    private final File file;
    private final File stateFile;
    private final List<JSONObject> chats = new ArrayList<JSONObject>();
    private final LinkedList<JSONObject> list = new LinkedList<JSONObject>();
    private final Object lock = new Object();
    /** Прочитанное по ключу чата и закрепления; state.json рядом с messages.json. */
    private final JSONObject lastRead = new JSONObject();
    private final LinkedHashSet<String> pins = new LinkedHashSet<String>();
    /** id удалённых сообщений — чтобы клиенты убирали их без перезапуска. */
    private final LinkedHashSet<Integer> deletedIds = new LinkedHashSet<Integer>();
    private int seq = 0;
    private int epoch = 1;

    public ChatStore(Context ctx) {
        file = new File(ctx.getFilesDir(), "messages.json");
        stateFile = new File(ctx.getFilesDir(), "state.json");
        load();
        loadState();
        synchronized (lock) {
            if (chats.isEmpty()) {
                chats.add(makeChat("main", "Общий чат"));
                writeLocked();
            }
        }
    }

    private static JSONObject makeChat(String id, String name) {
        JSONObject c = new JSONObject();
        try {
            c.put("id", id);
            c.put("name", name);
            c.put("created", System.currentTimeMillis());
            c.put("type", "local");
        } catch (Exception ignored) {
        }
        return c;
    }

    /** Тип чата: всё, что не "lan", считается локальным (в т.ч. старые чаты). */
    private static String chatType(JSONObject c) {
        return "lan".equals(c.optString("type", "local")) ? "lan" : "local";
    }

    private static boolean chatLocked(JSONObject c) {
        return c.optString("pass_hash", "").length() > 0;
    }

    private static String hex(byte[] data) {
        char[] out = new char[data.length * 2];
        for (int i = 0; i < data.length; i++) {
            int v = data[i] & 0xff;
            out[i * 2] = HEX[v >>> 4];
            out[i * 2 + 1] = HEX[v & 0x0f];
        }
        return new String(out);
    }

    private static String sha256Hex(String text) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return hex(md.digest(text.getBytes("UTF-8")));
        } catch (Exception e) {
            return "";
        }
    }

    private void load() {
        if (!file.exists()) return;
        try {
            JSONObject root = new JSONObject(new String(readAll(file), "UTF-8"));
            seq = root.optInt("seq", 0);
            epoch = root.optInt("epoch", 1);
            JSONArray cs = root.optJSONArray("chats");
            if (cs != null) {
                for (int i = 0; i < cs.length(); i++) {
                    JSONObject c = cs.optJSONObject(i);
                    if (c != null && c.optString("id").length() > 0) chats.add(c);
                }
            }
            JSONArray arr = root.optJSONArray("messages");
            if (arr != null) {
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject m = arr.optJSONObject(i);
                    if (m == null) continue;
                    if (m.optString("chat").length() == 0) m.put("chat", "main");
                    list.add(m);
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "messages.json: " + e.getMessage());
        }
    }

    /** Состояние читается отдельно от messages.json: его потеря не трогает историю. */
    private void loadState() {
        if (!stateFile.exists()) return;
        try {
            JSONObject root = new JSONObject(new String(readAll(stateFile), "UTF-8"));
            JSONObject lr = root.optJSONObject("lastRead");
            if (lr != null) {
                Iterator<String> it = lr.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    if (k == null || k.length() == 0) continue;
                    lastRead.put(k, Math.max(0, lr.optInt(k, 0)));
                }
            }
            JSONArray ps = root.optJSONArray("pins");
            for (int i = 0; ps != null && i < ps.length(); i++) {
                String k = ps.optString(i, "");
                if (k != null && k.length() > 0) pins.add(k);
            }
        } catch (Exception e) {
            Log.w(TAG, "state.json: " + e.getMessage());
        }
    }

    private JSONObject lastReadJsonLocked() {
        JSONObject o = new JSONObject();
        try {
            Iterator<String> it = lastRead.keys();
            while (it.hasNext()) {
                String k = it.next();
                o.put(k, Math.max(0, lastRead.optInt(k, 0)));
            }
        } catch (Exception ignored) {
        }
        return o;
    }

    /** Закрепления отдаются стабильно: отсортированы по ключу. */
    private JSONArray pinsJsonLocked() {
        List<String> sorted = new ArrayList<String>(pins);
        Collections.sort(sorted);
        JSONArray arr = new JSONArray();
        for (String k : sorted) arr.put(k);
        return arr;
    }

    private JSONObject stateLocked() {
        JSONObject o = new JSONObject();
        try {
            o.put("lastRead", lastReadJsonLocked());
            o.put("pins", pinsJsonLocked());
        } catch (Exception ignored) {
        }
        return o;
    }

    private void writeStateLocked() {
        try {
            JSONObject root = new JSONObject();
            root.put("lastRead", lastReadJsonLocked());
            root.put("pins", pinsJsonLocked());
            File tmp = new File(stateFile.getParentFile(), "state.json.tmp");
            FileOutputStream out = new FileOutputStream(tmp);
            out.write(root.toString().getBytes("UTF-8"));
            out.flush();
            out.getFD().sync();
            out.close();
            if (!tmp.renameTo(stateFile)) {
                stateFile.delete();
                tmp.renameTo(stateFile);
            }
        } catch (Exception e) {
            Log.e(TAG, "не сохранил состояние: " + e.getMessage());
        }
    }

    private void writeLocked() {
        try {
            JSONObject root = new JSONObject();
            root.put("seq", seq);
            root.put("epoch", epoch);
            JSONArray cs = new JSONArray();
            for (JSONObject c : chats) cs.put(c);
            root.put("chats", cs);
            JSONArray arr = new JSONArray();
            for (JSONObject m : list) arr.put(m);
            root.put("messages", arr);
            File tmp = new File(file.getParentFile(), "messages.json.tmp");
            FileOutputStream out = new FileOutputStream(tmp);
            out.write(root.toString().getBytes("UTF-8"));
            out.flush();
            out.getFD().sync();
            out.close();
            if (!tmp.renameTo(file)) {
                file.delete();
                tmp.renameTo(file);
            }
        } catch (Exception e) {
            Log.e(TAG, "не сохранил чат: " + e.getMessage());
        }
    }

    private static byte[] readAll(File f) throws Exception {
        FileInputStream in = new FileInputStream(f);
        ByteArrayOutputStream bos = new ByteArrayOutputStream((int) Math.max(16, f.length()));
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        in.close();
        return bos.toByteArray();
    }

    private static String trim(String s, int max) {
        if (s == null) return "";
        return s.length() > max ? s.substring(0, max) : s;
    }

    private boolean chatExists(String id) {
        for (JSONObject c : chats) {
            if (id.equals(c.optString("id"))) return true;
        }
        return false;
    }

    // --- чаты ---------------------------------------------------------

    /** Новое одноразовое приглашение в чат. */
    public String ensureToken(String cid) {
        synchronized (lock) {
            for (JSONObject c : chats) {
                if (cid != null && cid.equals(c.optString("id"))) {
                    long now = System.currentTimeMillis();
                    long ttl = 3600_000L;
                    JSONArray old = c.optJSONArray("guests");
                    JSONArray gs = new JSONArray();
                    for (int i = 0; old != null && i < old.length(); i++) {
                        JSONObject g = old.optJSONObject(i);
                        if (g == null) continue;
                        boolean revoked = g.optBoolean("revoked");
                        boolean bound = g.optString("deviceId").length() > 0;
                        if (revoked || bound || now - g.optLong("created", 0) < ttl) gs.put(g);
                    }
                    try {
                        JSONObject g = new JSONObject();
                        String tok = UUID.randomUUID().toString().replace("-", "").substring(0, 12);
                        g.put("token", tok);
                        g.put("deviceId", "");
                        g.put("name", "");
                        g.put("created", now);
                        g.put("last", 0);
                        gs.put(g);
                        c.put("guests", gs);
                        writeLocked();
                        return tok;
                    } catch (Exception e) {
                        return null;
                    }
                }
            }
        }
        return null;
    }

    /**
     * Проверяет гостевой токен и привязывает его к устройству.
     * Возвращает {id, name, status} где status = ok / used, или null.
     */
    public JSONObject chatByToken(String token, String deviceId, String deviceName, String deviceInfo) {
        if (token == null || token.length() == 0) return null;
        if (deviceId == null || deviceId.length() == 0) return null;
        synchronized (lock) {
            try {
                long now = System.currentTimeMillis();
                for (JSONObject c : chats) {
                    JSONArray gs = c.optJSONArray("guests");
                    for (int i = 0; gs != null && i < gs.length(); i++) {
                        JSONObject g = gs.optJSONObject(i);
                        if (g == null || !token.equals(g.optString("token"))) continue;
                        if (g.optBoolean("revoked")) return guestResult(c, "used");
                        String dev = g.optString("deviceId");
                        if (dev.length() == 0) {
                            g.put("deviceId", deviceId);
                            g.put("name", deviceName == null || deviceName.length() == 0 ? "Гость" : deviceName);
                            if (deviceInfo != null) g.put("info", deviceInfo);
                            g.put("last", now);
                            writeLocked();
                            return guestResult(c, "ok");
                        }
                        if (!dev.equals(deviceId)) return guestResult(c, "used");
                        g.put("last", now);
                        if (deviceName != null && deviceName.length() > 0) g.put("name", deviceName);
                        if (deviceInfo != null && deviceInfo.length() > 0) g.put("info", deviceInfo);
                        return guestResult(c, "ok");
                    }
                }
            } catch (Exception e) {
                return null;
            }
        }
        return null;
    }

    private static JSONObject guestResult(JSONObject chat, String status) {
        JSONObject o = new JSONObject();
        try {
            o.put("id", chat.optString("id"));
            o.put("name", chat.optString("name", "Чат"));
            o.put("status", status);
        } catch (Exception ignored) {
        }
        return o;
    }

    public JSONArray guests(String cid) {
        JSONArray out = new JSONArray();
        long now = System.currentTimeMillis();
        synchronized (lock) {
            for (JSONObject c : chats) {
                if (!cid.equals(c.optString("id"))) continue;
                JSONArray gs = c.optJSONArray("guests");
                for (int i = 0; gs != null && i < gs.length(); i++) {
                    JSONObject g = gs.optJSONObject(i);
                    if (g == null) continue;
                    String dev = g.optString("deviceId");
                    if (dev.length() == 0 || g.optBoolean("revoked")) continue;
                    if ("unknown".equals(dev) || "x".equals(dev)) continue;
                    try {
                        JSONObject o = new JSONObject();
                        o.put("deviceId", dev);
                        o.put("name", g.optString("name", "Гость"));
                        o.put("info", g.optString("info", ""));
                        o.put("last", g.optLong("last", 0));
                        o.put("online", now - g.optLong("last", 0) < 60000);
                        out.put(o);
                    } catch (Exception ignored) {
                    }
                }
            }
        }
        return out;
    }

    public boolean removeGuest(String cid, String deviceId) {
        synchronized (lock) {
            for (JSONObject c : chats) {
                if (!cid.equals(c.optString("id"))) continue;
                JSONArray gs = c.optJSONArray("guests");
                for (int i = 0; gs != null && i < gs.length(); i++) {
                    JSONObject g = gs.optJSONObject(i);
                    if (g != null && deviceId.equals(g.optString("deviceId"))) {
                        try {
                            g.put("revoked", true);
                            g.put("deviceId", "");
                            g.put("last", 0);
                        } catch (Exception ignored) {
                        }
                        writeLocked();
                        return true;
                    }
                }
            }
        }
        return false;
    }

    public JSONObject getChat(String cid) {
        synchronized (lock) {
            for (JSONObject c : chats) {
                if (cid != null && cid.equals(c.optString("id"))) return c;
            }
        }
        return null;
    }

    /** Редактирование текста сообщения. */
    public JSONObject editMessage(int id, String text) {
        synchronized (lock) {
            for (JSONObject m : list) {
                if (m.optInt("id", 0) != id) continue;
                try {
                    m.put("text", trim(text, MAX_TEXT));
                    m.put("edited", System.currentTimeMillis());
                    epoch += 1;
                    writeLocked();
                    lock.notifyAll();
                    return m;
                } catch (Exception e) {
                    return null;
                }
            }
        }
        return null;
    }

    /** Короткая строка последнего сообщения для списка чатов. */
    static String messagePreview(JSONObject m) {
        if (m == null) return "";
        String kind = m.optString("kind", "text");
        if ("file".equals(kind)) {
            JSONObject f = m.optJSONObject("file");
            String mime = f == null ? "" : f.optString("mime", "");
            String name = f == null ? "" : f.optString("name", "");
            String low = name.toLowerCase();
            if (mime.startsWith("image/") || low.matches(".*\\.(png|jpe?g|gif|webp|avif|bmp|heic)$")) return "фото";
            if (mime.startsWith("video/") || low.matches(".*\\.(mp4|webm|mkv|mov|3gp)$")) return "видео";
            return name.length() == 0 ? "файл" : ("файл " + name);
        }
        String t = m.optString("text", "").replaceAll("\\s+", " ").trim();
        if (t.length() == 0) return "сообщение";
        return t.length() > 80 ? (t.substring(0, 80) + "…") : t;
    }

    public JSONArray chatListJson() {
        return chatListJson(false);
    }

    /** Только LAN-чаты; поля те же, что у chatListJson. */
    public JSONArray lanChatListJson() {
        return chatListJson(true);
    }

    private JSONArray chatListJson(boolean lanOnly) {
        synchronized (lock) {
            List<JSONObject> out = new ArrayList<JSONObject>();
            for (JSONObject c : chats) {
                String type = chatType(c);
                if (lanOnly && !"lan".equals(type)) continue;
                String cid = c.optString("id");
                String key = stateKey(cid, type);
                long last = 0;
                int count = 0;
                int unread = 0;
                int lastId = 0;
                JSONObject lastMsg = null;
                boolean hasLastRead = lastRead.has(key);
                int lastReadId = hasLastRead ? Math.max(0, lastRead.optInt(key, 0)) : 0;
                for (JSONObject m : list) {
                    if (cid.equals(m.optString("chat"))) {
                        count++;
                        last = Math.max(last, m.optLong("ts", 0));
                        int mid = m.optInt("id", 0);
                        if (mid >= lastId) {
                            lastId = mid;
                            lastMsg = m;
                        }
                        // старый чат без записи в state не должен светиться непрочитанным
                        if (hasLastRead && mid > lastReadId) unread++;
                    }
                }
                try {
                    JSONObject o = new JSONObject();
                    o.put("id", cid);
                    o.put("name", c.optString("name", "Чат"));
                    o.put("created", c.optLong("created", 0));
                    o.put("last", last);
                    o.put("lastId", lastId);
                    o.put("lastText", messagePreview(lastMsg));
                    o.put("count", count);
                    o.put("type", type);
                    o.put("locked", chatLocked(c));
                    o.put("key", key);
                    o.put("unread", unread);
                    o.put("pinned", pins.contains(key));
                    out.add(o);
                } catch (Exception ignored) {
                }
            }
            Collections.sort(out, new Comparator<JSONObject>() {
                public int compare(JSONObject a, JSONObject b) {
                    long x = Math.max(a.optLong("last", 0), a.optLong("created", 0));
                    long y = Math.max(b.optLong("last", 0), b.optLong("created", 0));
                    return x == y ? 0 : (x < y ? 1 : -1);
                }
            });
            JSONArray arr = new JSONArray();
            for (JSONObject o : out) arr.put(o);
            return arr;
        }
    }

    // --- состояние прочитанного и закреплений -------------------------

    /** Ключ состояния: "phone:<id>" для локального, "lan:<id>" для LAN-чата. */
    public static String stateKey(String chatId, String type) {
        return ("lan".equals(type) ? "lan:" : "phone:") + (chatId == null ? "" : chatId);
    }

    public static String chatKey(JSONObject c) {
        return stateKey(c.optString("id", ""), chatType(c));
    }

    /** Текущее состояние {"lastRead":{...},"pins":[...]}. */
    public JSONObject stateJson() {
        synchronized (lock) {
            return stateLocked();
        }
    }

    /**
     * lastRead из body дополняет уже сохранённые отметки, pins (если передан)
     * полностью заменяет закрепления. Возвращает актуальное состояние.
     */
    public JSONObject updateState(JSONObject in) {
        synchronized (lock) {
            try {
                if (in != null) {
                    JSONObject lr = in.optJSONObject("lastRead");
                    if (lr != null) {
                        Iterator<String> it = lr.keys();
                        while (it.hasNext()) {
                            String k = it.next();
                            if (k == null || k.length() == 0) continue;
                            lastRead.put(k, Math.max(0, lr.optInt(k, 0)));
                        }
                    }
                    JSONArray ps = in.optJSONArray("pins");
                    if (ps != null) {
                        pins.clear();
                        for (int i = 0; i < ps.length(); i++) {
                            String k = ps.optString(i, "");
                            if (k != null && k.length() > 0) pins.add(k);
                        }
                    }
                }
            } catch (Exception ignored) {
            }
            writeStateLocked();
            return stateLocked();
        }
    }

    public JSONObject addChat(String name) {
        return addChat(name, "local", "");
    }

    /**
     * Новый чат. type — "local" или "lan" (иначе local). Если задан пароль,
     * сохраняются только соль и SHA-256(salt + ":" + password), не сам пароль.
     */
    public JSONObject addChat(String name, String type, String password) {
        synchronized (lock) {
            String t = "lan".equals(type) ? "lan" : "local";
            String n = trim(name, 60);
            if (n.length() == 0) n = "Новый чат";
            JSONObject c = makeChat("c" + UUID.randomUUID().toString().replace("-", "").substring(0, 10), n);
            try {
                c.put("type", t);
                if (password != null && password.length() > 0) {
                    byte[] saltBytes = new byte[16];
                    new SecureRandom().nextBytes(saltBytes);
                    String salt = hex(saltBytes);
                    c.put("pass_salt", salt);
                    c.put("pass_hash", sha256Hex(salt + ":" + password));
                }
            } catch (Exception ignored) {
            }
            chats.add(c);
            epoch += 1;
            writeLocked();
            lock.notifyAll();
            return c;
        }
    }

    /**
     * Проверка пароля LAN-чата. Незапертый чат пускает без пароля,
     * для несуществующего или не-LAN чата — всегда false.
     */
    public boolean checkChatPassword(String id, String password) {
        synchronized (lock) {
            for (JSONObject c : chats) {
                if (id == null || !id.equals(c.optString("id"))) continue;
                if (!"lan".equals(chatType(c))) return false;
                String hash = c.optString("pass_hash", "");
                if (hash.length() == 0) return true;
                String salt = c.optString("pass_salt", "");
                return hash.equals(sha256Hex(salt + ":" + (password == null ? "" : password)));
            }
        }
        return false;
    }

    public JSONObject renameChat(String id, String name) {
        synchronized (lock) {
            for (JSONObject c : chats) {
                if (id.equals(c.optString("id"))) {
                    try {
                        String n = trim(name, 60);
                        if (n.trim().length() > 0) c.put("name", n);
                    } catch (Exception ignored) {
                    }
                    epoch += 1;
                    writeLocked();
                    lock.notifyAll();
                    return c;
                }
            }
        }
        return null;
    }

    /** Удаляет чат и возвращает его сообщения (чтобы удалить файлы). */
    public List<JSONObject> deleteChat(String id) {
        synchronized (lock) {
            JSONObject chat = null;
            for (JSONObject c : chats) {
                if (id.equals(c.optString("id"))) {
                    chat = c;
                    break;
                }
            }
            if (chat == null) return null;
            chats.remove(chat);
            List<JSONObject> removed = new ArrayList<JSONObject>();
            for (int i = list.size() - 1; i >= 0; i--) {
                if (id.equals(list.get(i).optString("chat"))) {
                    JSONObject mm = list.remove(i);
                    try { deletedIds.add(mm.optInt("id", 0)); } catch (Exception ignored) {}
                    removed.add(mm);
                }
            }
            if (chats.isEmpty()) chats.add(makeChat("main", "Общий чат"));
            epoch += 1;
            writeLocked();
            lock.notifyAll();
            return removed;
        }
    }

    // --- сообщения ----------------------------------------------------

    private JSONObject addLocked(JSONObject m) {
        try {
            seq += 1;
            m.put("id", seq);
            m.put("ts", System.currentTimeMillis());
            list.add(m);
            while (list.size() > MAX_MESSAGES) list.removeFirst();
            writeLocked();
            lock.notifyAll();
            return m;
        } catch (Exception e) {
            Log.e(TAG, "add: " + e.getMessage());
            return m;
        }
    }

    public JSONObject addText(String chat, String text, String from, String fromId, String fromInfo) {
        return addText(chat, text, from, fromId, fromInfo, null);
    }

    /**
     * Текст с ответом на другое сообщение. reply (если задан) хранится
     * компактно: id, from, text (до 160 символов), kind.
     */
    public JSONObject addText(String chat, String text, String from, String fromId, String fromInfo,
                              JSONObject reply) {
        JSONObject m = new JSONObject();
        try {
            m.put("kind", "text");
            m.put("chat", chat);
            m.put("text", trim(text, MAX_TEXT));
            m.put("from", trim(from, 40));
            m.put("fromId", trim(fromId, 40));
            m.put("fromInfo", trim(fromInfo, 60));
            JSONObject r = sanitizeReply(reply);
            if (r != null) m.put("reply", r);
        } catch (Exception ignored) {
        }
        synchronized (lock) {
            if (chat == null || !chatExists(chat)) {
                try {
                    m.put("chat", "main");
                } catch (Exception ignored) {
                }
            }
            return addLocked(m);
        }
    }

    /** Цитата ответа: только безопасные поля и короткий текст. */
    public static JSONObject sanitizeReply(JSONObject reply) {
        if (reply == null) return null;
        try {
            JSONObject r = new JSONObject();
            r.put("id", reply.optInt("id", 0));
            r.put("from", trim(reply.optString("from", ""), 40));
            r.put("text", trim(reply.optString("text", ""), 160));
            r.put("kind", trim(reply.optString("kind", "text"), 20));
            return r;
        } catch (Exception e) {
            return null;
        }
    }

    public JSONObject addFile(String chat, String name, long size, String mime, String stored,
                              String from, String fromId, String fromInfo, String caption) {
        JSONObject m = new JSONObject();
        try {
            m.put("kind", "file");
            m.put("chat", chat);
            m.put("from", trim(from, 40));
            m.put("fromId", trim(fromId, 40));
            m.put("fromInfo", trim(fromInfo, 60));
            if (caption != null && caption.trim().length() > 0) {
                m.put("text", trim(caption, 4000));
            }
            JSONObject f = new JSONObject();
            f.put("name", trim(name, 180));
            f.put("size", size);
            f.put("mime", trim(mime, 120));
            f.put("stored", stored);
            m.put("file", f);
        } catch (Exception ignored) {
        }
        synchronized (lock) {
            if (chat == null || !chatExists(chat)) {
                try {
                    m.put("chat", "main");
                } catch (Exception ignored) {
                }
            }
            return addLocked(m);
        }
    }

    /**
     * Файл-ссылка на оригинал в галерее: байты не копируются, в file лежит
     * content:// URI. Отдаётся клиентам тем же /files/<id>.
     */
    public JSONObject addLinkedFile(String chat, String name, long size, String mime, String uri,
                                    String from, String fromId, String fromInfo, String caption) {
        JSONObject m = new JSONObject();
        try {
            m.put("kind", "file");
            m.put("chat", chat);
            m.put("from", trim(from, 40));
            m.put("fromId", trim(fromId, 40));
            m.put("fromInfo", trim(fromInfo, 60));
            if (caption != null && caption.trim().length() > 0) {
                m.put("text", trim(caption, 4000));
            }
            JSONObject f = new JSONObject();
            f.put("name", trim(name, 180));
            f.put("size", size);
            f.put("mime", trim(mime, 120));
            f.put("uri", uri == null ? "" : uri);
            m.put("file", f);
        } catch (Exception ignored) {
        }
        synchronized (lock) {
            if (chat == null || !chatExists(chat)) {
                try {
                    m.put("chat", "main");
                } catch (Exception ignored) {
                }
            }
            return addLocked(m);
        }
    }

    /** Долгий опрос по одному чату. */
    public JSONObject poll(int since, int clientEpoch, long waitMs, String chat) throws InterruptedException {
        if (chat == null || chat.length() == 0) chat = "main";
        synchronized (lock) {
            if (clientEpoch != epoch) {
                return snapshotSince(0, chat);
            }
            int last = 0;
            for (JSONObject m : list) {
                if (chat.equals(m.optString("chat"))) last = Math.max(last, m.optInt("id", 0));
            }
            if (last <= since && waitMs > 0) {
                lock.wait(waitMs);
            }
            return snapshotSince(since, chat);
        }
    }

    public JSONObject snapshotSince(int since, String chat) {
        if (chat == null || chat.length() == 0) chat = "main";
        synchronized (lock) {
            JSONObject r = new JSONObject();
            try {
                r.put("epoch", epoch);
                int last = since;
                JSONArray arr = new JSONArray();
                for (JSONObject m : list) {
                    if (chat.equals(m.optString("chat"))) {
                        last = Math.max(last, m.optInt("id", 0));
                        if (m.optInt("id", 0) > since) arr.put(m);
                    }
                }
                r.put("last", last);
                r.put("messages", arr);
                r.put("deleted", new JSONArray(new ArrayList<Integer>(deletedIds)));
            } catch (Exception ignored) {
            }
            return r;
        }
    }

    public JSONObject get(int id) {
        synchronized (lock) {
            for (JSONObject m : list) {
                if (m.optInt("id", 0) == id) return m;
            }
        }
        return null;
    }

    public boolean delete(int id) {
        synchronized (lock) {
            for (int i = 0; i < list.size(); i++) {
                if (list.get(i).optInt("id", 0) == id) {
                    list.remove(i);
                    deletedIds.add(id);
                    if (deletedIds.size() > 500) {
                        Iterator<Integer> it = deletedIds.iterator();
                        if (it.hasNext()) { it.next(); it.remove(); }
                    }
                    writeLocked();
                    return true;
                }
            }
        }
        return false;
    }

    /** chat == null — очистить все чаты. */
    public void clear(String chat) {
        synchronized (lock) {
            if (chat != null && chat.length() > 0) {
                for (int i = list.size() - 1; i >= 0; i--) {
                    if (chat.equals(list.get(i).optString("chat"))) {
                        JSONObject mm = list.remove(i);
                        try { deletedIds.add(mm.optInt("id", 0)); } catch (Exception ignored) {}
                    }
                }
            } else {
                for (JSONObject mm : list) {
                    try { deletedIds.add(mm.optInt("id", 0)); } catch (Exception ignored) {}
                }
                list.clear();
            }
            epoch += 1;
            writeLocked();
            lock.notifyAll();
        }
    }

    public int count() {
        synchronized (lock) {
            return list.size();
        }
    }

    public List<JSONObject> allForClear() {
        synchronized (lock) {
            return new ArrayList<JSONObject>(list);
        }
    }

    /** Импорт готовой истории (например, с компьютера) в общий чат. */
    public int importHistory(JSONArray arr) {
        synchronized (lock) {
            List<JSONObject> tmp = new ArrayList<JSONObject>();
            for (int i = 0; arr != null && i < arr.length(); i++) {
                JSONObject m = arr.optJSONObject(i);
                if (m != null && "text".equals(m.optString("kind", "text"))) tmp.add(m);
            }
            Collections.sort(tmp, new Comparator<JSONObject>() {
                public int compare(JSONObject a, JSONObject b) {
                    long x = a.optLong("ts", 0), y = b.optLong("ts", 0);
                    return x == y ? 0 : (x < y ? -1 : 1);
                }
            });
            list.clear();
            int id = 0;
            for (JSONObject m : tmp) {
                try {
                    JSONObject n = new JSONObject();
                    n.put("kind", "text");
                    n.put("chat", "main");
                    n.put("text", trim(m.optString("text", ""), MAX_TEXT));
                    n.put("from", trim(m.optString("from", ""), 40));
                    n.put("fromId", trim(m.optString("fromId", ""), 40));
                    n.put("fromInfo", trim(m.optString("fromInfo", ""), 60));
                    n.put("ts", m.optLong("ts", System.currentTimeMillis()));
                    n.put("id", ++id);
                    list.add(n);
                } catch (Exception ignored) {
                }
            }
            seq = id;
            epoch += 1;
            writeLocked();
            lock.notifyAll();
            return id;
        }
    }
}
