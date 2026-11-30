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
import java.util.LinkedList;
import java.util.List;

/**
 * Чат на телефоне: сообщения лежат в files/messages.json, файлы — в files/files/.
 * Телефон может быть сервером для любого браузера в сети.
 */
public class ChatStore {
    private static final String TAG = "ChatStore";
    private static final int MAX_TEXT = 20000;
    private static final int MAX_MESSAGES = 5000;

    private final File file;
    private final LinkedList<JSONObject> list = new LinkedList<JSONObject>();
    private final Object lock = new Object();
    private int seq = 0;
    private int epoch = 1;

    public ChatStore(Context ctx) {
        file = new File(ctx.getFilesDir(), "messages.json");
        load();
    }

    private void load() {
        if (!file.exists()) return;
        try {
            JSONObject root = new JSONObject(new String(readAll(file), "UTF-8"));
            seq = root.optInt("seq", 0);
            epoch = root.optInt("epoch", 1);
            JSONArray arr = root.optJSONArray("messages");
            if (arr != null) {
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject m = arr.optJSONObject(i);
                    if (m != null) list.add(m);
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

    public JSONObject addText(String text, String from, String fromId) {
        JSONObject m = new JSONObject();
        try {
            m.put("kind", "text");
            m.put("text", trim(text, MAX_TEXT));
            m.put("from", trim(from, 40));
            m.put("fromId", trim(fromId, 40));
        } catch (Exception ignored) {
        }
        synchronized (lock) {
            return addLocked(m);
        }
    }

    public JSONObject addFile(String name, long size, String mime, String stored, String from, String fromId) {
        JSONObject m = new JSONObject();
        try {
            m.put("kind", "file");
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
            return addLocked(m);
        }
    }

    /** Долгий опрос: ждём до waitMs, пока не появится новое сообщение. */
    public JSONObject poll(int since, int clientEpoch, long waitMs) throws InterruptedException {
        synchronized (lock) {
            if (clientEpoch != epoch) {
                return snapshotSince(0);        // клиент отстал — отдаём всё
            }
            if (seq <= since && waitMs > 0) {
                lock.wait(waitMs);
            }
            return snapshotSince(since);
        }
    }

    /** Сообщения новее since (since = 0 — все). */
    public JSONObject snapshotSince(int since) {
        synchronized (lock) {
            JSONObject r = new JSONObject();
            try {
                r.put("epoch", epoch);
                r.put("last", seq);
                JSONArray arr = new JSONArray();
                for (JSONObject m : list) {
                    if (m.optInt("id", 0) > since) arr.put(m);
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

    public void clear() {
        synchronized (lock) {
            list.clear();
            epoch += 1;
            writeLocked();
            lock.notifyAll();
        }
    }

    /** Импорт готовой истории (например, с компьютера): заменяет чат, сохраняя время. */
    public int importHistory(JSONArray arr) {
        synchronized (lock) {
            List<JSONObject> tmp = new ArrayList<JSONObject>();
            for (int i = 0; arr != null && i < arr.length(); i++) {
                JSONObject m = arr.optJSONObject(i);
                if (m != null && "text".equals(m.optString("kind", "text"))) tmp.add(m);
            }
            java.util.Collections.sort(tmp, new java.util.Comparator<JSONObject>() {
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
}
