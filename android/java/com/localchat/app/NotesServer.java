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
    private final ServerHost app;

    public NotesServer(ServerHost app, int port) {
        super(port);
        this.app = app;
    }

    @Override
    public Response serve(IHTTPSession s) {
        String uri = s.getUri();
        Method m = s.getMethod();
        // локальные запросы самого телефона (WebView на 127.0.0.1)
        // клиентами не считаются и сервер «живым» не держат
        boolean local = isLocal(s);
        if (!local) {
            app.noteRemoteRequest();
            app.noteClientRequest(clientId(s), clientName(s), clientInfo(s), clientPing(s));
        }
        try {
            if (m == Method.OPTIONS) {
                Response pre = newFixedLengthResponse(Response.Status.OK, "text/plain", "");
                pre.addHeader("Access-Control-Allow-Origin", "*");
                pre.addHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
                pre.addHeader("Access-Control-Allow-Headers",
                        "Content-Type, X-Device-Id, X-Device-Name, X-Device-Info, X-Token, X-Pin, X-Client-Ping");
                pre.addHeader("Access-Control-Max-Age", "86400");
                return pre;
            }
            if (uri.equals("/") || uri.equals("/index.html")) {
                return asset("index.html", "text/html; charset=utf-8");
            }
            // установщик клиента для Android TV / Google TV (assets/client.apk)
            if (uri.equals("/app.apk")) {
                return clientApk();
            }

            // --- LAN-чаты: список и вход доступны без подтверждения устройства ---
            if (uri.equals("/api/lan/chats") && m == Method.GET) {
                return json("{\"chats\":" + app.chat().lanChatListJson() + "}", Response.Status.OK);
            }
            if (uri.equals("/api/lan/join") && m == Method.POST) {
                JSONObject in = new JSONObject(body(s));
                String cid = in.optString("id", "");
                JSONObject c = app.chat().getChat(cid);
                if (c == null || !"lan".equals(c.optString("type", "local"))) {
                    return err(Response.Status.NOT_FOUND, "чат не найден");
                }
                if (!app.chat().checkChatPassword(cid, in.optString("password", ""))) {
                    return err(Response.Status.FORBIDDEN, "неверный пароль");
                }
                String token = app.chat().ensureToken(cid);
                if (token == null) return err(Response.Status.NOT_FOUND, "чат не найден");
                JSONObject o = new JSONObject();
                o.put("token", token);
                JSONObject ch = new JSONObject();
                ch.put("id", c.optString("id"));
                ch.put("name", c.optString("name", "Чат"));
                o.put("chat", ch);
                return json(o.toString(), Response.Status.OK);
            }

            // гостевой токен: доступ только к одному чату (только API и файлы).
            // Статику отдаём без проверки токена — иначе загрузка страницы
            // «сжигает» одноразовое приглашение до первого запроса устройства.
            boolean guestPath = uri.startsWith("/api/") || uri.startsWith("/files/");
            boolean guestOk = false;
            JSONObject guest = null;
            final String guestId;
            if (guestPath) {
                String tok = s.getHeaders().get("x-token");
                if (tok == null || tok.length() == 0) tok = s.getParms().get("token");
                String tokCid = uri.startsWith("/files/") ? fileClientId(s) : clientId(s);
                JSONObject guestInfo = tok == null || tok.length() == 0
                        ? null : app.chat().chatByToken(tok, tokCid, clientName(s), clientInfo(s));
                if (guestInfo != null && "used".equals(guestInfo.optString("status"))) {
                    return err(Response.Status.FORBIDDEN, "ссылка уже использована — попросите новое приглашение");
                }
                if (guestInfo != null && "ok".equals(guestInfo.optString("status"))) guest = guestInfo;
                guestId = guest == null ? "" : guest.optString("id");
                if (guest != null) {
                    guestOk = true;
                    boolean allowed =
                            (uri.equals("/api/info") && m == Method.GET)
                            || (uri.equals("/api/chats") && m == Method.GET)
                            || (uri.equals("/api/messages") && (m == Method.GET || m == Method.POST))
                            || (uri.equals("/api/upload") && m == Method.PUT)
                            || (uri.startsWith("/files/") && m == Method.GET);
                    if (!allowed) {
                        return err(Response.Status.FORBIDDEN, "открыт доступ только к одному чату");
                    }
                }
            } else {
                guestId = "";
            }

            // --- допуск устройств вместо пароля ---
            if (uri.equals("/api/pending") || uri.equals("/api/approve")) {
                if (!local) return err(Response.Status.FORBIDDEN, "только с телефона");
                if (uri.equals("/api/pending")) {
                    return json("{\"devices\":" + app.pendingDevicesJson() + "}", Response.Status.OK);
                }
                JSONObject in = new JSONObject(body(s));
                app.approveDevice(in.optString("id", ""), in.optBoolean("allow", false));
                return json("{\"ok\":true}", Response.Status.OK);
            }
            boolean gated = (uri.startsWith("/api/") && !uri.equals("/api/info"))
                    || uri.startsWith("/files/");
            // <img>/<a download>/DownloadManager не умеют слать X-Device-Id,
            // поэтому для /files id устройства разрешено передавать в ?did=...
            String devId = uri.startsWith("/files/") ? fileClientId(s) : clientId(s);
            if (gated && !local && !guestOk && !app.deviceApproved(devId)) {
                app.requestDevice(devId, clientName(s));
                return json("{\"error\":\"approval_required\"}", Response.Status.FORBIDDEN);
            }
            // состояние прочитанного/закреплений — как и остальные /api/, только
            // для телефона или одобренного устройства (гостю не обязателен)
            if (uri.equals("/api/state")) {
                if (m == Method.GET) {
                    return json(app.chat().stateJson().toString(), Response.Status.OK);
                }
                if (m == Method.PUT) {
                    JSONObject in = new JSONObject(body(s));
                    return json(app.chat().updateState(in).toString(), Response.Status.OK);
                }
            }
            if (uri.equals("/api/cloud-session") && m == Method.GET) {
                return json(app.cloudSessionJson(), Response.Status.OK);
            }
            if (uri.equals("/api/clients") && m == Method.GET) {
                return json(app.clientsJson(), Response.Status.OK);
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
            // статические файлы веб-приложения: фоны, иконки и т.п.
            if (uri.startsWith("/bg/") || uri.startsWith("/img/") || uri.equals("/icon.svg")) {
                String path = uri.substring(1);
                int q = path.indexOf('?');
                if (q >= 0) path = path.substring(0, q);
                String low = path.toLowerCase();
                String mime = low.endsWith(".png") ? "image/png"
                        : (low.endsWith(".jpg") || low.endsWith(".jpeg")) ? "image/jpeg"
                        : low.endsWith(".webp") ? "image/webp"
                        : low.endsWith(".gif") ? "image/gif"
                        : low.endsWith(".svg") ? "image/svg+xml"
                        : "application/octet-stream";
                return asset(path, mime);
            }
            if (uri.equals("/api/info")) {
                JSONObject o = new JSONObject(app.phoneServerInfoJson());
                try {
                    if (guest != null) {
                        o.put("role", "guest");
                        JSONObject ch = new JSONObject();
                        ch.put("id", guestId);
                        ch.put("name", guest.optString("name", "Чат"));
                        o.put("chat", ch);
                        o.put("pin_required", false);
                    } else {
                        o.put("role", "host");
                    }
                    o.put("approved", local || app.deviceApproved(clientId(s)));
                } catch (Exception ignored) {
                }
                return json(o.toString(), Response.Status.OK);
            }
            if (uri.equals("/api/notes")) {
                if (m == Method.GET) return json("{\"notes\":" + app.notes().listJson() + "}", Response.Status.OK);
                if (m == Method.POST) return saveNote(null, s);
            }
            if (uri.equals("/api/notes/export")) {
                return json("{\"notes\":" + app.notes().exportJson() + "}", Response.Status.OK);
            }
            if (uri.equals("/api/notes/import") && m == Method.POST) {
                int[] r = app.notes().importJson(body(s));
                return json("{\"added\":" + r[0] + ",\"updated\":" + r[1] + ",\"skipped\":" + r[2] + "}",
                        Response.Status.OK);
            }
            if (uri.startsWith("/api/notes/")) {
                String id = URLDecoder.decode(uri.substring("/api/notes/".length()), "UTF-8");
                if (m == Method.GET) {
                    String n = app.notes().getJson(id);
                    if (n == null || n.equals("null")) return err(Response.Status.NOT_FOUND, "заметка не найдена");
                    return json(n, Response.Status.OK);
                }
                if (m == Method.PUT) return saveNote(id, s);
                if (m == Method.DELETE) {
                    app.notes().remove(id);
                    return json("{\"ok\":true}", Response.Status.OK);
                }
            }
            if (uri.equals("/api/chats")) {
                if (m == Method.GET) {
                    JSONArray arr = app.chat().chatListJson();
                    if (guest != null) {
                        JSONArray one = new JSONArray();
                        for (int i = 0; i < arr.length(); i++) {
                            JSONObject c = arr.optJSONObject(i);
                            if (c != null && guestId.equals(c.optString("id"))) one.put(c);
                        }
                        arr = one;
                    }
                    return json("{\"chats\":" + arr + "}", Response.Status.OK);
                }
                if (m == Method.POST) {
                    JSONObject in = new JSONObject(body(s));
                    JSONObject c = app.chat().addChat(in.optString("name", ""),
                            in.optString("type", ""), in.optString("password", ""));
                    return json(publicChat(c).toString(), Response.Status.OK);
                }
            }
            if (uri.startsWith("/api/chats/") && uri.endsWith("/share") && m == Method.POST) {
                String cid = URLDecoder.decode(
                        uri.substring("/api/chats/".length(), uri.length() - "/share".length()), "UTF-8");
                String token = app.chat().ensureToken(cid);
                if (token == null) return err(Response.Status.NOT_FOUND, "нет такого чата");
                JSONObject o = new JSONObject();
                o.put("token", token);
                o.put("chatId", cid);
                return json(o.toString(), Response.Status.OK);
            }
            if (uri.startsWith("/api/chats/") && uri.endsWith("/guests") && m == Method.GET) {
                String cid = URLDecoder.decode(
                        uri.substring("/api/chats/".length(), uri.length() - "/guests".length()), "UTF-8");
                return json("{\"guests\":" + app.chat().guests(cid) + "}", Response.Status.OK);
            }
            if (uri.startsWith("/api/chats/") && uri.contains("/guests/") && m == Method.DELETE) {
                String rest = uri.substring("/api/chats/".length());
                int at = rest.indexOf("/guests/");
                String cid = URLDecoder.decode(rest.substring(0, at), "UTF-8");
                String dev = URLDecoder.decode(rest.substring(at + "/guests/".length()), "UTF-8");
                if (!app.chat().removeGuest(cid, dev)) {
                    return err(Response.Status.NOT_FOUND, "гость не найден");
                }
                return json("{\"ok\":true}", Response.Status.OK);
            }
            if (uri.startsWith("/api/chats/")) {
                String cid = URLDecoder.decode(uri.substring("/api/chats/".length()), "UTF-8");
                if (m == Method.PUT) {
                    JSONObject in = new JSONObject(body(s));
                    JSONObject c = app.chat().renameChat(cid, in.optString("name", ""));
                    if (c == null) return err(Response.Status.NOT_FOUND, "нет такого чата");
                    return json(c.toString(), Response.Status.OK);
                }
                if (m == Method.DELETE) {
                    List<JSONObject> removed = app.chat().deleteChat(cid);
                    if (removed == null) return err(Response.Status.NOT_FOUND, "нет такого чата");
                    for (JSONObject msg : removed) {
                        JSONObject f = msg.optJSONObject("file");
                        if (f != null) deleteStored(f.optString("stored", ""));
                    }
                    return json("{\"ok\":true}", Response.Status.OK);
                }
            }
            if (uri.equals("/api/messages")) {
                final String chatId = guest != null ? guestId : s.getParms().get("chat");
                if (m == Method.GET) {
                    int since = intParam(s.getParms().get("since"), 0);
                    int ep = intParam(s.getParms().get("epoch"), 0);
                    long wait = (long) intParam(s.getParms().get("wait"), 20) * 1000L;
                    if (wait > 25000) wait = 25000;
                    if (wait < 0) wait = 0;
                    return json(app.chat().poll(since, ep, wait, chatId).toString(), Response.Status.OK);
                }
                if (m == Method.POST) {
                    JSONObject in = new JSONObject(body(s));
                    String text = in.optString("text", "");
                    if (text.trim().length() == 0) return err(Response.Status.BAD_REQUEST, "пустое сообщение");
                    String chat = guest != null ? guestId : in.optString("chat", chatId == null ? "main" : chatId);
                    JSONObject reply = ChatStore.sanitizeReply(in.optJSONObject("reply"));
                    JSONObject msg = app.chat().addText(chat, text, clientName(s), clientId(s),
                            clientInfo(s), reply);
                    return json(msg.toString(), Response.Status.OK);
                }
            }
            if (uri.startsWith("/api/messages/") && m == Method.DELETE) {
                int id = intParam(uri.substring("/api/messages/".length()), 0);
                JSONObject msg = app.chat().get(id);
                if (msg == null) return err(Response.Status.NOT_FOUND, "нет такого сообщения");
                app.chat().delete(id);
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
                List<JSONObject> all = app.chat().allForClear();
                app.chat().clear(chat == null || chat.length() == 0 ? null : chat);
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
                int n = app.chat().importHistory(in.optJSONArray("messages"));
                return json("{\"ok\":true,\"count\":" + n + "}", Response.Status.OK);
            }
            if (uri.startsWith("/api/messages/") && m == Method.PUT) {
                int id = intParam(uri.substring("/api/messages/".length()), 0);
                JSONObject in = new JSONObject(body(s));
                String text = in.optString("text", "");
                if (text.trim().length() == 0) return err(Response.Status.BAD_REQUEST, "пустое сообщение");
                JSONObject msg = app.chat().editMessage(id, text);
                if (msg == null) return err(Response.Status.NOT_FOUND, "сообщение не найдено");
                return json(msg.toString(), Response.Status.OK);
            }
            if (uri.equals("/api/upload") && m == Method.PUT) {
                return upload(s);
            }
            if (uri.startsWith("/files/")) {
                return serveFile(uri.substring("/files/".length()), s);
            }
            if (uri.equals("/api/open-folder")) {
                return json("{\"error\":\"только на компьютере\"}", Response.Status.NOT_IMPLEMENTED);
            }
            return err(Response.Status.NOT_FOUND, "не найдено");
        } catch (Exception e) {
            return err(Response.Status.INTERNAL_ERROR, String.valueOf(e.getMessage()));
        }
    }

    /** Чат для ответа API: без соли и хеша пароля. */
    private static JSONObject publicChat(JSONObject c) {
        JSONObject o = new JSONObject();
        try {
            o.put("id", c.optString("id"));
            o.put("name", c.optString("name", "Чат"));
            o.put("created", c.optLong("created", 0));
            o.put("type", "lan".equals(c.optString("type", "local")) ? "lan" : "local");
            o.put("locked", c.optString("pass_hash", "").length() > 0);
        } catch (Exception ignored) {
        }
        return o;
    }

    private String chatFor(IHTTPSession s) {
        String tok = s.getHeaders().get("x-token");
        if (tok == null || tok.length() == 0) tok = s.getParms().get("token");
        JSONObject g = app.chat().chatByToken(tok, clientId(s), clientName(s), clientInfo(s));
        if (g != null && "ok".equals(g.optString("status"))) return g.optString("id");
        return s.getParms().get("chat");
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

    /**
     * id устройства для /files: обычный заголовок, а если его нет (img, ссылка
     * на скачивание, DownloadManager) — параметр ?did=... из URL.
     */
    private static String fileClientId(IHTTPSession s) {
        String id = clientId(s);
        if (id.length() == 0) {
            String q = s.getParms().get("did");
            if (q != null) id = q.trim();
        }
        return id;
    }

    private static String clientInfo(IHTTPSession s) {
        String raw = s.getHeaders().get("x-device-info");
        try {
            String n = raw == null ? "" : URLDecoder.decode(raw, "UTF-8").trim();
            return n.length() > 60 ? n.substring(0, 60) : n;
        } catch (Exception e) {
            return "";
        }
    }

    /** X-Client-Ping в миллисекундах; 0, если заголовка нет или он некорректен. */
    private static int clientPing(IHTTPSession s) {
        int p = intParam(s.getHeaders().get("x-client-ping"), 0);
        return p < 0 ? 0 : p;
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
                // профили OpenVPN и конфиги Android обычно не знает
                if (ext.equals("ovpn")) return "application/x-openvpn-profile";
                if (ext.equals("conf")) return "text/plain";
                String m = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                if (m != null) return m;
            }
        } catch (Exception ignored) {
        }
        return "application/octet-stream";
    }

    /**
     * Имя файла для Content-Disposition. Старые браузеры (в т.ч. на ТВ) не понимают
     * filename*=UTF-8''… и берут имя из URL — поэтому отдаём и обычное filename="…".
     */
    private static String contentDisposition(String name, boolean inline) throws Exception {
        StringBuilder ascii = new StringBuilder();
        for (int i = 0; i < name.length(); i++) {
            char c = name.charAt(i);
            if (c >= 32 && c < 127 && c != '"' && c != '\\') ascii.append(c);
            else ascii.append('_');
        }
        String plain = ascii.toString().trim();
        if (plain.length() == 0) plain = "file";
        String encoded = java.net.URLEncoder.encode(name, "UTF-8").replace("+", "%20");
        return (inline ? "inline" : "attachment")
                + "; filename=\"" + plain + "\"; filename*=UTF-8''" + encoded;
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
        String caption = s.getParms().get("caption");
        JSONObject msg = app.chat().addFile(chatFor(s), name, size, mime, stored, clientName(s), clientId(s), clientInfo(s), caption);
        return json(msg.toString(), Response.Status.OK);
    }

    /** Установщик клиента для ТВ — лежит в assets/client.apk. */
    private Response clientApk() throws Exception {
        InputStream in = app.clientApk();
        if (in == null) return err(Response.Status.NOT_FOUND, "установщик клиента не найден");
        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        in.close();
        byte[] data = bos.toByteArray();
        Response r = newFixedLengthResponse(Response.Status.OK,
                "application/vnd.android.package-archive",
                new java.io.ByteArrayInputStream(data), data.length);
        r.addHeader("Content-Disposition", "attachment; filename=\"CleanLink-TV.apk\"");
        r.addHeader("Cache-Control", "public, max-age=3600");
        return r;
    }

    /** Запрос пришёл с самого телефона. */
    private static boolean isLocal(IHTTPSession s) {
        String ip = s.getRemoteIpAddress();
        return ip == null || ip.length() == 0
                || ip.equals("127.0.0.1") || ip.equals("::1") || ip.startsWith("127.");
    }

    private Response serveFile(String rawId, IHTTPSession s) throws Exception {
        int id = intParam(rawId.split("/")[0], 0);
        JSONObject msg = app.chat().get(id);
        if (msg == null || !"file".equals(msg.optString("kind"))) {
            return err(Response.Status.NOT_FOUND, "файл не найден");
        }
        String tok = s.getHeaders().get("x-token");
        if (tok == null || tok.length() == 0) tok = s.getParms().get("token");
        JSONObject g = app.chat().chatByToken(tok, fileClientId(s), clientName(s), clientInfo(s));
        if (g != null && "ok".equals(g.optString("status")) && !g.optString("id").equals(msg.optString("chat"))) {
            return err(Response.Status.NOT_FOUND, "файл не найден");
        }
        JSONObject f = msg.optJSONObject("file");
        String stored = f == null ? "" : f.optString("stored", "");
        String linked = f == null ? "" : f.optString("uri", "");
        if (stored.length() == 0 && linked.length() == 0) {
            return err(Response.Status.NOT_FOUND, "файл удалён");
        }
        String name = f.optString("name", "file");
        String mime = f.optString("mime", "");
        if (mime.length() == 0 || mime.startsWith("application/octet-stream")) {
            mime = guessMime(name);
        }
        boolean inline = "1".equals(s.getParms().get("inline"));
        boolean head = s.getMethod() == Method.HEAD;

        InputStream in = null;
        try {
            long total;
            if (stored.length() > 0) {
                File file = new File(app.chatFilesDir(), stored);
                if (!file.isFile()) return err(Response.Status.NOT_FOUND, "файл удалён");
                total = file.length();
                if (!head) in = new java.io.FileInputStream(file);
            } else {
                // файл-ссылка: оригинал остаётся в галерее, читаем через ContentResolver
                if (head) {
                    total = f.optLong("size", 0);
                    if (total <= 0) total = -1;
                } else {
                    in = app.openLinkedFile(linked);
                    if (in == null) return err(Response.Status.NOT_FOUND, "оригинал недоступен");
                    long meta = f.optLong("size", 0);
                    total = meta > 0 ? meta : streamSize(in);
                    if (total < 0) total = -1;
                }
            }

            String rangeHeader = s.getHeaders().get("range");
            if (rangeHeader == null || rangeHeader.trim().length() == 0 || total < 0) {
                // размер неизвестен — обычный chunked-ответ, Range не поддерживаем
                Response r;
                if (head) {
                    r = newFixedLengthResponse(Response.Status.OK, mime, emptyStream(),
                            total < 0 ? 0 : total);
                } else if (total >= 0) {
                    r = newFixedLengthResponse(Response.Status.OK, mime, buffered(in), total);
                } else {
                    r = newChunkedResponse(Response.Status.OK, mime, buffered(in));
                }
                if (total >= 0) r.addHeader("Accept-Ranges", "bytes");
                return fileResponse(r, name, inline);
            }

            long[] rng = parseRange(rangeHeader, total);
            if (rng == null) {
                closeQuietly(in);
                in = null;
                Response r = newFixedLengthResponse(Response.Status.RANGE_NOT_SATISFIABLE,
                        mime, emptyStream(), 0);
                r.addHeader("Content-Range", "bytes */" + total);
                r.addHeader("Accept-Ranges", "bytes");
                return fileResponse(r, name, inline);
            }

            long start = rng[0];
            long end = rng[1];
            long len = end - start + 1;
            if (head) {
                Response r = newFixedLengthResponse(Response.Status.PARTIAL_CONTENT,
                        mime, emptyStream(), len);
                r.addHeader("Content-Range", "bytes " + start + "-" + end + "/" + total);
                r.addHeader("Accept-Ranges", "bytes");
                return fileResponse(r, name, inline);
            }
            if (!seek(in, start)) {
                closeQuietly(in);
                in = null;
                Response r = newFixedLengthResponse(Response.Status.RANGE_NOT_SATISFIABLE,
                        mime, emptyStream(), 0);
                r.addHeader("Content-Range", "bytes */" + total);
                r.addHeader("Accept-Ranges", "bytes");
                return fileResponse(r, name, inline);
            }

            Response r = newFixedLengthResponse(Response.Status.PARTIAL_CONTENT, mime,
                    buffered(new LimitedInputStream(in, len)), len);
            r.addHeader("Content-Range", "bytes " + start + "-" + end + "/" + total);
            r.addHeader("Accept-Ranges", "bytes");
            return fileResponse(r, name, inline);
        } catch (Exception e) {
            closeQuietly(in);
            throw e;
        }
    }

    private static Response fileResponse(Response r, String name, boolean inline) throws Exception {
        r.addHeader("Content-Disposition", contentDisposition(name, inline));
        r.addHeader("X-Content-Type-Options", "nosniff");
        r.addHeader("Cache-Control", "public, max-age=31536000");
        return r;
    }

    private static InputStream emptyStream() {
        return new java.io.ByteArrayInputStream(new byte[0]);
    }

    private static InputStream buffered(InputStream in) {
        return new java.io.BufferedInputStream(in, 65536);
    }

    private static long streamSize(InputStream in) {
        try {
            if (in instanceof java.io.FileInputStream) {
                long n = ((java.io.FileInputStream) in).getChannel().size();
                if (n >= 0) return n;
            }
        } catch (Exception ignored) {
        }
        return -1;
    }

    /** Перемещение к началу куска: seek, если поток seekable, иначе skip. */
    private static boolean seek(InputStream in, long start) {
        if (start <= 0) return true;
        try {
            if (in instanceof java.io.FileInputStream) {
                ((java.io.FileInputStream) in).getChannel().position(start);
                return true;
            }
        } catch (Exception ignored) {
        }
        try {
            long left = start;
            while (left > 0) {
                long n = in.skip(left);
                if (n > 0) {
                    left -= n;
                } else if (in.read() >= 0) {
                    left--;
                } else {
                    return false;
                }
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * bytes=start-end, bytes=start-, bytes=-suffix. Несколько диапазонов
     * не поддерживаем — берём первый. null — заголовок некорректен.
     */
    private static long[] parseRange(String header, long total) {
        try {
            String h = header.trim();
            if (!h.toLowerCase(java.util.Locale.US).startsWith("bytes=")) return null;
            String spec = h.substring(6).trim();
            int comma = spec.indexOf(',');
            if (comma >= 0) spec = spec.substring(0, comma).trim();
            int dash = spec.indexOf('-');
            if (dash < 0) return null;
            String a = spec.substring(0, dash).trim();
            String b = spec.substring(dash + 1).trim();
            long start;
            long end;
            if (a.length() == 0) {
                if (b.length() == 0) return null;
                long suffix = Long.parseLong(b);
                if (suffix <= 0 || total <= 0) return null;
                start = Math.max(0, total - suffix);
                end = total - 1;
            } else {
                start = Long.parseLong(a);
                if (start < 0 || start >= total) return null;
                if (b.length() == 0) {
                    end = total - 1;
                } else {
                    end = Long.parseLong(b);
                    if (end < start) return null;
                    if (end >= total) end = total - 1;
                }
            }
            if (total <= 0 || start > end) return null;
            return new long[]{start, end};
        } catch (Exception e) {
            return null;
        }
    }

    private static void closeQuietly(InputStream in) {
        if (in == null) return;
        try {
            in.close();
        } catch (Exception ignored) {
        }
    }

    /** Не даёт отдать больше длины куска. */
    static class LimitedInputStream extends java.io.FilterInputStream {
        private long left;

        LimitedInputStream(InputStream in, long length) {
            super(in);
            left = length;
        }

        @Override
        public int read() throws java.io.IOException {
            if (left <= 0) return -1;
            int b = super.read();
            if (b >= 0) left--;
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws java.io.IOException {
            if (left <= 0) return -1;
            int n = super.read(b, off, (int) Math.min(len, left));
            if (n > 0) left -= n;
            return n;
        }

        @Override
        public long skip(long n) throws java.io.IOException {
            long k = super.skip(Math.min(n, left));
            if (k > 0) left -= k;
            return k;
        }

        @Override
        public int available() throws java.io.IOException {
            return (int) Math.min(super.available(), left);
        }
    }

    private Response saveNote(String id, IHTTPSession s) throws Exception {
        JSONObject in = new JSONObject(body(s));
        if (id != null) in.put("id", id);
        String saved = app.notes().saveJson(in.toString());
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
                in = app.assets().open(name);
            } catch (Exception e) {
                // aapt2 на Windows иногда кладёт вложенные ассеты с обратным слэшем
                in = app.assets().open(name.replace('/', '\\'));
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
