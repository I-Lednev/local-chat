package com.localchat.app;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;

/**
 * Кто имеет доступ к серверу телефона. Вместо PIN — подтверждение на телефоне:
 * новое устройство попадает в «ожидающие», владелец нажимает «Да» или «Нет».
 */
class Devices {
    private final File file;
    private final JSONArray approved = new JSONArray();
    private final JSONArray pending = new JSONArray();
    /** недавно отклонённые: не спрашиваем повторно каждые пару секунд */
    private final java.util.HashMap<String, Long> denied = new java.util.HashMap<String, Long>();

    Devices(File dir) {
        file = new File(dir, "devices.json");
        load();
    }

    private synchronized void load() {
        try {
            if (!file.exists()) return;
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            FileInputStream in = new FileInputStream(file);
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            in.close();
            String text = new String(bos.toByteArray(), "UTF-8");
            JSONObject o = new JSONObject(text);
            JSONArray a = o.optJSONArray("approved");
            JSONArray p = o.optJSONArray("pending");
            for (int i = 0; a != null && i < a.length(); i++) approved.put(a.getJSONObject(i));
            for (int i = 0; p != null && i < p.length(); i++) pending.put(p.getJSONObject(i));
        } catch (Exception ignored) {
        }
    }

    private synchronized void save() {
        try {
            JSONObject o = new JSONObject();
            o.put("approved", approved);
            o.put("pending", pending);
            FileOutputStream out = new FileOutputStream(file);
            out.write(o.toString().getBytes("UTF-8"));
            out.close();
        } catch (Exception ignored) {
        }
    }

    synchronized boolean isApproved(String id) {
        if (id == null || id.length() == 0) return false;
        for (int i = 0; i < approved.length(); i++) {
            if (id.equals(approved.optJSONObject(i).optString("id"))) return true;
        }
        return false;
    }

    synchronized String approvedName(String id) {
        for (int i = 0; i < approved.length(); i++) {
            JSONObject o = approved.optJSONObject(i);
            if (id.equals(o.optString("id"))) return o.optString("name", "");
        }
        return "";
    }

    /** Регистрирует запрос; true — устройство новое (нужно спросить владельца). */
    synchronized boolean request(String id, String name) {
        if (id == null || id.length() == 0) return false;
        if (isApproved(id)) return false;
        Long blocked = denied.get(id);
        if (blocked != null && System.currentTimeMillis() - blocked < 5 * 60 * 1000L) return false;
        for (int i = 0; i < pending.length(); i++) {
            JSONObject o = pending.optJSONObject(i);
            if (id.equals(o.optString("id"))) {
                try {
                    o.put("name", name == null ? "" : name);
                    o.put("ts", System.currentTimeMillis());
                } catch (Exception ignored) {
                }
                return false;
            }
        }
        JSONObject o = new JSONObject();
        try {
            o.put("id", id);
            o.put("name", name == null ? "" : name);
            o.put("ts", System.currentTimeMillis());
        } catch (Exception ignored) {
        }
        pending.put(o);
        save();
        return true;
    }

    synchronized boolean approve(String id, boolean allow) {
        if (id == null || id.length() == 0) return false;
        String name = "";
        for (int i = pending.length() - 1; i >= 0; i--) {
            JSONObject o = pending.optJSONObject(i);
            if (id.equals(o.optString("id"))) {
                name = o.optString("name", "");
                pending.remove(i);
            }
        }
        if (allow) {
            denied.remove(id);
            if (!isApproved(id)) {
                JSONObject o = new JSONObject();
                try {
                    o.put("id", id);
                    o.put("name", name);
                    o.put("ts", System.currentTimeMillis());
                } catch (Exception ignored) {
                }
                approved.put(o);
            }
        } else {
            denied.put(id, System.currentTimeMillis());
        }
        save();
        return true;
    }

    synchronized String pendingJson() {
        return pending.toString();
    }

    synchronized int pendingCount() {
        return pending.length();
    }

    /** Одобренные устройства [{id,name,ts}] — для списка клиентов в вебе. */
    synchronized JSONArray approvedDevices() {
        JSONArray out = new JSONArray();
        for (int i = 0; i < approved.length(); i++) {
            JSONObject src = approved.optJSONObject(i);
            if (src == null) continue;
            JSONObject o = new JSONObject();
            try {
                o.put("id", src.optString("id", ""));
                o.put("name", src.optString("name", ""));
                o.put("ts", src.optLong("ts", 0));
            } catch (Exception ignored) {
            }
            out.put(o);
        }
        return out;
    }
}
