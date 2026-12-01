package com.localchat.app;

import fi.iki.elonen.NanoHTTPD;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.InputStream;
import java.net.URLDecoder;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Мини-сервер внутри телефона: отдаёт тот же веб-интерфейс и заметки,
 * чтобы с компьютера можно было открыть http://localchat.local
 */
public class NotesServer extends NanoHTTPD {
    private final MainActivity app;

    public NotesServer(MainActivity app, int port) {
        super(port);
        this.app = app;
    }

    @Override
    public Response serve(IHTTPSession s) {
        String uri = s.getUri();
        Method m = s.getMethod();
        try {
            if (m == Method.OPTIONS) {
                Response pre = newFixedLengthResponse(Response.Status.OK, "text/plain", "");
                pre.addHeader("Access-Control-Allow-Origin", "*");
                pre.addHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
                pre.addHeader("Access-Control-Allow-Headers",
                        "Content-Type, X-Device-Id, X-Device-Name, X-Pin");
                pre.addHeader("Access-Control-Max-Age", "86400");
                return pre;
            }
            if (uri.equals("/") || uri.equals("/index.html")) {
                return asset("index.html", "text/html; charset=utf-8");
            }
            if (uri.startsWith("/api/") && !pinOk(s)) {
                return err(Response.Status.UNAUTHORIZED, "нужен пароль");
            }
            if (uri.equals("/manifest.webmanifest")) {
                return newFixedLengthResponse(Response.Status.OK,
                        "application/manifest+json; charset=utf-8", app.phoneManifestJson());
            }
            if (uri.startsWith("/vendor/")) {
                String path = uri.substring(1);
                String mime = path.endsWith(".js")
                        ? "application/javascript; charset=utf-8"
                        : "application/octet-stream";
                return asset(path, mime);
            }
            if (uri.equals("/api/info")) {
                return json(app.phoneServerInfoJson(), Response.Status.OK);
            }
            if (uri.equals("/api/notes")) {
                if (m == Method.GET) return json("{\"notes\":" + app.notes.listJson() + "}", Response.Status.OK);
                if (m == Method.POST) return saveNote(null, s);
            }
            if (uri.equals("/api/notes/export")) {
                return json("{\"notes\":" + app.notes.exportJson() + "}", Response.Status.OK);
            }
            if (uri.equals("/api/notes/import") && m == Method.POST) {
                int[] r = app.notes.importJson(body(s));
                return json("{\"added\":" + r[0] + ",\"updated\":" + r[1] + ",\"skipped\":" + r[2] + "}",
                        Response.Status.OK);
            }
            if (uri.startsWith("/api/notes/")) {
                String id = URLDecoder.decode(uri.substring("/api/notes/".length()), "UTF-8");
                if (m == Method.GET) {
                    String n = app.notes.getJson(id);
                    if (n == null || n.equals("null")) return err(Response.Status.NOT_FOUND, "заметка не найдена");
                    return json(n, Response.Status.OK);
                }
                if (m == Method.PUT) return saveNote(id, s);
                if (m == Method.DELETE) {
                    app.notes.remove(id);
                    return json("{\"ok\":true}", Response.Status.OK);
                }
            }
            if (uri.equals("/api/chats")) {
                if (m == Method.GET) {
                    return json("{\"chats\":" + app.chat.chatListJson() + "}", Response.Status.OK);
                }
                if (m == Method.POST) {
                    JSONObject in = new JSONObject(body(s));
                    JSONObject c = app.chat.addChat(in.optString("name", ""));
                    return json(c.toString(), Response.Status.OK);
                }
            }
            if (uri.startsWith("/api/chats/")) {
                String cid = URLDecoder.decode(uri.substring("/api/chats/".length()), "UTF-8");
                if (m == Method.PUT) {
                    JSONObject in = new JSONObject(body(s));
                    JSONObject c = app.chat.renameChat(cid, in.optString("name", ""));
                    if (c == null) return err(Response.Status.NOT_FOUND, "нет такого чата");
                    return json(c.toString(), Response.Status.OK);
                }
                if (m == Method.DELETE) {
                    List<JSONObject> removed = app.chat.deleteChat(cid);
                    if (removed == null) return err(Response.Status.NOT_FOUND, "нет такого чата");
                    for (JSONObject msg : removed) {
                        JSONObject f = msg.optJSONObject("file");
                        if (f != null) deleteStored(f.optString("stored", ""));
                    }
                    return json("{\"ok\":true}", Response.Status.OK);
                }
            }
            if (uri.equals("/api/messages")) {
                final String chatId = s.getParms().get("chat");
                if (m == Method.GET) {
                    int since = intParam(s.getParms().get("since"), 0);
                    int ep = intParam(s.getParms().get("epoch"), 0);
                    long wait = (long) intParam(s.getParms().get("wait"), 20) * 1000L;
                    if (wait > 25000) wait = 25000;
                    if (wait < 0) wait = 0;
                    return json(app.chat.poll(since, ep, wait, chatId).toString(), Response.Status.OK);
                }
                if (m == Method.POST) {
                    JSONObject in = new JSONObject(body(s));
                    String text = in.optString("text", "");
                    if (text.trim().length() == 0) return err(Response.Status.BAD_REQUEST, "пустое сообщение");
                    String chat = in.optString("chat", chatId == null ? "main" : chatId);
                    JSONObject msg = app.chat.addText(chat, text, clientName(s), clientId(s));
                    return json(msg.toString(), Response.Status.OK);
                }
            }
            if (uri.startsWith("/api/messages/") && m == Method.DELETE) {
                int id = intParam(uri.substring("/api/messages/".length()), 0);
                JSONObject msg = app.chat.get(id);
                if (msg == null) return err(Response.Status.NOT_FOUND, "нет такого сообщения");
                app.chat.delete(id);
                JSONObject f = msg.optJSONObject("file");
                if (f != null) deleteStored(f.optString("stored", ""));
                return json("{\"ok\":true}", Response.Status.OK);
            }
            if (uri.equals("/api/clear") && m == Method.POST) {
                String chat = s.getParms().get("chat");
                if (chat == null || chat.length() == 0) {
                    try {
                        JSONObject in = new JSONObject(body(s));
                        chat = in.optString("chat", "");
                    } catch (Exception ignored) {
                    }
                }
                List<JSONObject> all = app.chat.allForClear();
                app.chat.clear(chat == null || chat.length() == 0 ? null : chat);
                for (JSONObject msg : all) {
                    JSONObject f = msg.optJSONObject("file");
                    if (f == null) continue;
                    if (chat == null || chat.length() == 0 || chat.equals(msg.optString("chat"))) {
                        deleteStored(f.optString("stored", ""));
                    }
                }
                return json("{\"ok\":true}", Response.Status.OK);
            }
            if (uri.equals("/api/chat/import") && m == Method.POST) {
                JSONObject in = new JSONObject(body(s));
                int n = app.chat.importHistory(in.optJSONArray("messages"));
                return json("{\"ok\":true,\"count\":" + n + "}", Response.Status.OK);
            }
            if (uri.equals("/api/upload") && m == Method.PUT) {
                return upload(s);
            }
            if (uri.startsWith("/files/")) {
                return serveFile(uri.substring("/files/".length()));
            }
            if (uri.equals("/api/open-folder")) {
                return json("{\"error\":\"только на компьютере\"}", Response.Status.NOT_IMPLEMENTED);
            }
            return err(Response.Status.NOT_FOUND, "не найдено");
        } catch (Exception e) {
            return err(Response.Status.INTERNAL_ERROR, String.valueOf(e.getMessage()));
        }
    }

    private boolean pinOk(IHTTPSession s) {
        String pin = app.pinCode();
        if (pin == null || pin.length() == 0) return true;
        String given = s.getHeaders().get("x-pin");
        if (given == null || given.length() == 0) given = s.getParms().get("pin");
        return pin.equals(given == null ? "" : given.trim());
    }

    private static int intParam(String v, int def) {
        try {
            return v == null ? def : Integer.parseInt(v.trim());
        } catch (Exception e) {
            return def;
        }
    }

    private static String clientName(IHTTPSession s) {
        String raw = s.getHeaders().get("x-device-name");
        try {
            String n = raw == null ? "" : URLDecoder.decode(raw, "UTF-8").trim();
            return n.length() == 0 ? "Устройство" : n;
        } catch (Exception e) {
            return "Устройство";
        }
    }

    private static String clientId(IHTTPSession s) {
        String raw = s.getHeaders().get("x-device-id");
        return raw == null ? "" : raw.trim();
    }

    private static String safeName(String name) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < name.length(); i++) {
            char c = name.charAt(i);
            if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')
                    || c == '.' || c == '_' || c == '-') b.append(c);
        }
        String s = b.toString();
        return s.length() > 80 ? s.substring(s.length() - 80) : s;
    }

    private static String guessMime(String name) {
        try {
            int dot = name.lastIndexOf('.');
            if (dot >= 0) {
                String ext = name.substring(dot + 1).toLowerCase();
                String m = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                if (m != null) return m;
            }
        } catch (Exception ignored) {
        }
        return "application/octet-stream";
    }

    private void deleteStored(String stored) {
        if (stored == null || stored.length() == 0) return;
        File f = new File(app.chatFilesDir(), stored);
        if (f.exists()) f.delete();
    }

    /** Приём файла: PUT с телом = содержимым файла. */
    private Response upload(IHTTPSession s) throws Exception {
        Map<String, String> files = new HashMap<String, String>();
        s.parseBody(files);
        String tmpPath = files.get("content");
        if (tmpPath == null) return err(Response.Status.BAD_REQUEST, "нет тела запроса");
        File tmp = new File(tmpPath);
        if (!tmp.exists()) return err(Response.Status.BAD_REQUEST, "пустой файл");

        String name = s.getParms().get("name");
        if (name == null || name.trim().length() == 0) name = "file";
        name = new File(name.replace('\\', '/')).getName();
        if (name.length() > 180) name = name.substring(0, 180);

        long size = tmp.length();
        String stored = java.util.UUID.randomUUID().toString().replace("-", "") + "_" + safeName(name);
        File dst = new File(app.chatFilesDir(), stored);
        if (!tmp.renameTo(dst)) {
            java.io.FileInputStream in = new java.io.FileInputStream(tmp);
            java.io.FileOutputStream out = new java.io.FileOutputStream(dst);
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            in.close();
            out.close();
            tmp.delete();
        }

        String mime = s.getHeaders().get("content-type");
        if (mime == null || mime.startsWith("application/octet-stream")) {
            mime = guessMime(name);
        }
        JSONObject msg = app.chat.addFile(s.getParms().get("chat"), name, size, mime, stored, clientName(s), clientId(s));
        return json(msg.toString(), Response.Status.OK);
    }

    private Response serveFile(String rawId) throws Exception {
        int id = intParam(rawId.split("/")[0], 0);
        JSONObject msg = app.chat.get(id);
        if (msg == null || !"file".equals(msg.optString("kind"))) {
            return err(Response.Status.NOT_FOUND, "файл не найден");
        }
        JSONObject f = msg.optJSONObject("file");
        String stored = f == null ? "" : f.optString("stored", "");
        File file = new File(app.chatFilesDir(), stored);
        if (!file.exists()) return err(Response.Status.NOT_FOUND, "файл удалён");
        String name = f.optString("name", "file");
        String mime = f.optString("mime", "application/octet-stream");
        Response r = newFixedLengthResponse(Response.Status.OK, mime,
                new java.io.FileInputStream(file), file.length());
        r.addHeader("Content-Disposition", "attachment; filename*=UTF-8''"
                + java.net.URLEncoder.encode(name, "UTF-8").replace("+", "%20"));
        r.addHeader("Cache-Control", "public, max-age=31536000");
        return r;
    }

    private Response saveNote(String id, IHTTPSession s) throws Exception {
        JSONObject in = new JSONObject(body(s));
        if (id != null) in.put("id", id);
        String saved = app.notes.saveJson(in.toString());
        if (saved == null || saved.equals("null")) {
            return err(Response.Status.BAD_REQUEST, "не удалось сохранить");
        }
        return json(saved, Response.Status.OK);
    }

    private String body(IHTTPSession s) throws Exception {
        Map<String, String> files = new HashMap<String, String>();
        s.parseBody(files);
        String data = files.get("postData");
        if (data != null) return data;
        // NanoHTTPD для PUT кладёт тело во временный файл под ключом "content"
        String contentPath = files.get("content");
        if (contentPath != null) {
            File f = new File(contentPath);
            if (f.exists()) {
                byte[] b = new byte[(int) f.length()];
                java.io.FileInputStream in = new java.io.FileInputStream(f);
                int off = 0, n;
                while (off < b.length && (n = in.read(b, off, b.length - off)) > 0) off += n;
                in.close();
                f.delete();
                return new String(b, 0, off, "UTF-8");
            }
        }
        return "";
    }

    private Response asset(String name, String mime) {
        try {
            InputStream in;
            try {
                in = app.getAssets().open(name);
            } catch (Exception e) {
                // aapt2 на Windows иногда кладёт вложенные ассеты с обратным слэшем
                in = app.getAssets().open(name.replace('/', '\\'));
            }
            return newFixedLengthResponse(Response.Status.OK, mime, in, in.available());
        } catch (Exception e) {
            return err(Response.Status.NOT_FOUND, "нет файла " + name);
        }
    }

    private Response json(String text, Response.IStatus status) {
        Response r = newFixedLengthResponse(status, "application/json; charset=utf-8", text);
        r.addHeader("Cache-Control", "no-store");
        r.addHeader("Access-Control-Allow-Origin", "*");
        return r;
    }

    private Response err(Response.IStatus status, String msg) {
        return json("{\"error\":" + JSONObject.quote(msg) + "}", status);
    }
}
