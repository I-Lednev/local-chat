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
import java.util.List;
import java.util.UUID;

/**
 * Заметки на телефоне: один JSON-файл в приватной папке приложения.
 * Список отдаётся без тел заметок, поэтому список открывается мгновенно.
 */
public class NotesStore {
    private static final String TAG = "NotesStore";
    private static final int MAX_BODY = 2 * 1024 * 1024;

    private final File file;
    private final JSONArray items = new JSONArray();
    private final Object lock = new Object();

    public NotesStore(Context ctx) {
        file = new File(ctx.getFilesDir(), "notes.json");
        load();
    }

    private void load() {
        if (!file.exists()) return;
        try {
            byte[] data = readAll(file);
            JSONObject root = new JSONObject(new String(data, "UTF-8"));
            JSONArray arr = root.optJSONArray("notes");
            if (arr != null) {
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject n = arr.optJSONObject(i);
                    if (n != null && n.optString("id").length() > 0) items.put(n);
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "notes.json повреждён: " + e.getMessage());
        }
    }

    private void write() {
        try {
            JSONObject root = new JSONObject();
            root.put("notes", items);
            File tmp = new File(file.getParentFile(), "notes.json.tmp");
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
            Log.e(TAG, "не удалось сохранить заметки: " + e.getMessage());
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

    private static String snippet(String body) {
        String s = body == null ? "" : body.replaceAll("\\s+", " ").trim();
        return s.length() > 140 ? s.substring(0, 140) : s;
    }

    private static String trim(String s, int max) {
        if (s == null) return "";
        return s.length() > max ? s.substring(0, max) : s;
    }

    private static String cleanId(String s) {
        if (s == null) return "";
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < s.length() && b.length() < 64; i++) {
            char c = s.charAt(i);
            if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')
                    || c == '_' || c == '-') b.append(c);
        }
        return b.toString();
    }

    public String listJson() {
        synchronized (lock) {
            List<JSONObject> list = new ArrayList<JSONObject>();
            for (int i = 0; i < items.length(); i++) {
                JSONObject n = items.optJSONObject(i);
                if (n != null) list.add(n);
            }
            Collections.sort(list, new Comparator<JSONObject>() {
                public int compare(JSONObject a, JSONObject b) {
                    long x = a.optLong("updated"), y = b.optLong("updated");
                    return x == y ? 0 : (x < y ? 1 : -1);
                }
            });
            try {
                JSONArray out = new JSONArray();
                for (JSONObject n : list) {
                    String body = n.optString("body");
                    JSONObject m = new JSONObject();
                    m.put("id", n.optString("id"));
                    m.put("title", n.optString("title"));
                    m.put("updated", n.optLong("updated"));
                    m.put("size", body.length());
                    m.put("snippet", snippet(body));
                    out.put(m);
                }
                return out.toString();
            } catch (Exception e) {
                return "[]";
            }
        }
    }

    public String getJson(String id) {
        String key = cleanId(id);
        synchronized (lock) {
            JSONObject n = find(key);
            return n == null ? "null" : n.toString();
        }
    }

    private JSONObject find(String id) {
        for (int i = 0; i < items.length(); i++) {
            JSONObject n = items.optJSONObject(i);
            if (n != null && id.equals(n.optString("id"))) return n;
        }
        return null;
    }

    public String saveJson(String json) {
        try {
            JSONObject in = new JSONObject(json);
            String id = cleanId(in.optString("id"));
            if (id.length() == 0) id = UUID.randomUUID().toString().replace("-", "");
            long now = System.currentTimeMillis();
            synchronized (lock) {
                JSONObject n = find(id);
                boolean isNew = n == null;
                if (isNew) n = new JSONObject();
                n.put("id", id);
                n.put("title", trim(in.optString("title"), 200));
                n.put("body", trim(in.optString("body"), MAX_BODY));
                long created = in.optLong("created", 0);
                if (created <= 0) created = n.has("created") ? n.optLong("created", now) : now;
                n.put("created", created);
                long updated = in.optLong("updated", 0);
                n.put("updated", updated > 0 ? updated : now);
                if (isNew) items.put(n);
                write();
                return n.toString();
            }
        } catch (Exception e) {
            Log.e(TAG, "saveJson: " + e.getMessage());
            return "null";
        }
    }

    public void remove(String id) {
        String key = cleanId(id);
        synchronized (lock) {
            for (int i = 0; i < items.length(); i++) {
                JSONObject n = items.optJSONObject(i);
                if (n != null && key.equals(n.optString("id"))) {
                    items.remove(i);
                    write();
                    return;
                }
            }
        }
    }

    public int[] importJson(String json) {
        int added = 0, updated = 0, skipped = 0;
        try {
            JSONObject in = new JSONObject(json);
            JSONArray arr = in.optJSONArray("notes");
            if (arr == null) return new int[]{0, 0, 0};
            synchronized (lock) {
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject raw = arr.optJSONObject(i);
                    if (raw == null) {
                        skipped++;
                        continue;
                    }
                    String id = cleanId(raw.optString("id"));
                    if (id.length() == 0) id = UUID.randomUUID().toString().replace("-", "");
                    long upd = raw.optLong("updated", System.currentTimeMillis());
                    JSONObject old = find(id);
                    if (old == null) {
                        JSONObject n = new JSONObject();
                        n.put("id", id);
                        n.put("title", trim(raw.optString("title"), 200));
                        n.put("body", trim(raw.optString("body"), MAX_BODY));
                        n.put("created", raw.optLong("created", upd));
                        n.put("updated", upd);
                        items.put(n);
                        added++;
                    } else if (upd > old.optLong("updated", 0)) {
                        old.put("title", trim(raw.optString("title"), 200));
                        old.put("body", trim(raw.optString("body"), MAX_BODY));
                        old.put("updated", upd);
                        updated++;
                    } else {
                        skipped++;
                    }
                }
                if (added + updated > 0) write();
            }
        } catch (Exception e) {
            Log.e(TAG, "importJson: " + e.getMessage());
        }
        return new int[]{added, updated, skipped};
    }

    public String exportJson() {
        synchronized (lock) {
            JSONArray out = new JSONArray();
            for (int i = 0; i < items.length(); i++) {
                JSONObject n = items.optJSONObject(i);
                if (n != null) out.put(n);
            }
            return out.toString();
        }
    }

    public int count() {
        synchronized (lock) { return items.length(); }
    }
}
