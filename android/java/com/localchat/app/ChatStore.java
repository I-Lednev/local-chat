package com.localchat.app;

import android.content.Context;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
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

    private final File file;
    private final List<JSONObject> chats = new ArrayList<JSONObject>();
    private final LinkedList<JSONObject> list = new LinkedList<JSONObject>();
    private final Object lock = new Object();
    private int seq = 0;
    private int epoch = 1;

    public ChatStore(Context ctx) {
        file = new File(ctx.getFilesDir(), "messages.json");
        load();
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
        } catch (Exception ignored) {
        }
        return c;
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

    /** Гостевой токен для доступа только к одному чату. */
    public String ensureToken(String cid) {
        synchronized (lock) {
            for (JSONObject c : chats) {
                if (cid != null && cid.equals(c.optString("id"))) {
                    String t = c.optString("token");
                    if (t == null || t.length() == 0) {
                        t = UUID.randomUUID().toString().replace("-", "").substring(0, 24);
                        try {
                            c.put("token", t);
                        } catch (Exception ignored) {
                        }
                        writeLocked();
                    }
                    return t;
                }
            }
        }
        return null;
    }

    public JSONObject chatByToken(String token) {
        if (token == null || token.length() == 0) return null;
        synchronized (lock) {
            for (JSONObject c : chats) {
                String t = c.optString("token");
                if (t.length() > 0 && t.equals(token)) return c;
            }
        }
        return null;
    }

    public JSONObject getChat(String cid) {
        synchronized (lock) {
            for (JSONObject c : chats) {
                if (cid != null && cid.equals(c.optString("id"))) return c;
            }
        }
        return null;
    }

    public JSONArray chatListJson() {
        synchronized (lock) {
            List<JSONObject> out = new ArrayList<JSONObject>();
            for (JSONObject c : chats) {
                String cid = c.optString("id");
                long last = 0;
                int count = 0;
                for (JSONObject m : list) {
                    if (cid.equals(m.optString("chat"))) {
                        count++;
                        last = Math.max(last, m.optLong("ts", 0));
                    }
                }
                try {
                    JSONObject o = new JSONObject();
                    o.put("id", cid);
                    o.put("name", c.optString("name", "Чат"));
                    o.put("created", c.optLong("created", 0));
                    o.put("last", last);
                    o.put("count", count);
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

    public JSONObject addChat(String name) {
        synchronized (lock) {
            JSONObject c = makeChat("c" + UUID.randomUUID().toString().replace("-", "").substring(0, 10),
                    trim(name, 60).length() == 0 ? "Новый чат" : trim(name, 60));
            chats.add(c);
            epoch += 1;
            writeLocked();
            lock.notifyAll();
            return c;
        }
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
                    removed.add(list.remove(i));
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

    public JSONObject addText(String chat, String text, String from, String fromId) {
        JSONObject m = new JSONObject();
        try {
            m.put("kind", "text");
            m.put("chat", chat);
            m.put("text", trim(text, MAX_TEXT));
            m.put("from", trim(from, 40));
            m.put("fromId", trim(fromId, 40));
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

    public JSONObject addFile(String chat, String name, long size, String mime, String stored,
                              String from, String fromId) {
        JSONObject m = new JSONObject();
        try {
            m.put("kind", "file");
            m.put("chat", chat);
            m.put("from", trim(from, 40));
            m.put("fromId", trim(fromId, 40));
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
                r.put("last", seq);
                JSONArray arr = new JSONArray();
                for (JSONObject m : list) {
                    if (chat.equals(m.optString("chat")) && m.optInt("id", 0) > since) arr.put(m);
                }
                r.put("messages", arr);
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
                    if (chat.equals(list.get(i).optString("chat"))) list.remove(i);
                }
            } else {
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
