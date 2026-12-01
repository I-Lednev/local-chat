#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
CleanLink — обмен ссылками и файлами между устройствами в локальной сети.

Только стандартная библиотека Python 3.8+. Никаких аккаунтов и интернета:
сервер слушает порт в локальной сети, а устройства открывают его в браузере.

Запуск:  python server.py [--port 8080] [--name "ПК"] [--no-browser]
"""

import argparse
import getpass
import json
import mimetypes
import os
import platform
import re
import secrets
import shutil
import socket
import subprocess
import sys
import threading
import time
import uuid
import webbrowser
from email.utils import formatdate
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, unquote, urlsplit

VERSION = "1.1"
APP_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(APP_DIR, "data")
FILES_DIR = os.path.join(DATA_DIR, "files")
LOG_PATH = os.path.join(DATA_DIR, "messages.json")
NOTES_PATH = os.path.join(DATA_DIR, "notes.json")
WEB_DIR = os.path.join(APP_DIR, "web")
CONFIG_PATH = os.path.join(APP_DIR, "config.json")

MAX_TEXT = 20000
MAX_NOTE = 2 * 1024 * 1024
DISCOVERY_PORT = 8099
CHUNK = 256 * 1024

# типы, которых нет в системной таблице Windows: иначе браузеры на ТВ
# сохраняют файл как «29.bin» вместо исходного имени с расширением
mimetypes.add_type("application/x-openvpn-profile", ".ovpn")
mimetypes.add_type("text/plain", ".conf")


# ---------------------------------------------------------------- настройки


def load_config():
    cfg = {
        "name": default_name(),
        "port": 8080,
        "pin": "",
        "max_upload_mb": 4096,
        "public_url": "",
    }
    try:
        with open(CONFIG_PATH, "r", encoding="utf-8-sig") as f:
            cfg.update(json.load(f))
    except FileNotFoundError:
        save_config(cfg)
    except Exception as exc:  # noqa: BLE001
        print("[!] config.json не прочитан:", exc)
    return cfg


def save_config(cfg):
    try:
        with open(CONFIG_PATH, "w", encoding="utf-8") as f:
            json.dump(cfg, f, ensure_ascii=False, indent=2)
    except Exception as exc:  # noqa: BLE001
        print("[!] не удалось сохранить config.json:", exc)


def default_name():
    if sys.platform.startswith("win"):
        return "ПК"
    if "android" in sys.platform.lower() or "ANDROID_ROOT" in os.environ:
        return "Телефон"
    return "Устройство"


def human_size(n):
    for unit in ("Б", "КБ", "МБ", "ГБ", "ТБ"):
        if n < 1024 or unit == "ТБ":
            return ("%d %s" % (n, unit)) if unit == "Б" else ("%.1f %s" % (n, unit))
        n /= 1024.0


def local_ips():
    ips = set()
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.settimeout(0.25)
        s.connect(("8.8.8.8", 80))
        ips.add(s.getsockname()[0])
        s.close()
    except Exception:  # noqa: BLE001
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except Exception:  # noqa: BLE001
        pass

    def rank(ip):
        if ip.startswith("192.168."):
            return 0
        if ip.startswith("10."):
            return 1
        if ip.startswith("172."):
            return 2
        return 3

    good = [ip for ip in ips if not ip.startswith(("127.", "169.254."))]
    return sorted(good, key=lambda ip: (rank(ip), ip))


# ------------------------------------------------------------------ хранилище


class Store:
    """Чаты и сообщения в памяти + на диске (data/messages.json)."""

    def __init__(self):
        self.cond = threading.Condition()
        self.chats = []
        self.messages = []
        self.seq = 0
        self.epoch = 1
        os.makedirs(FILES_DIR, exist_ok=True)
        self._load()
        if not self.chats:
            self.chats = [{"id": "main", "name": "Общий чат", "created": int(time.time() * 1000)}]
            with self.cond:
                self._save_locked()

    def _load(self):
        try:
            with open(LOG_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
            self.messages = data.get("messages", [])
            self.seq = data.get("seq", 0)
            self.epoch = data.get("epoch", 1)
            self.chats = data.get("chats", []) or []
            for m in self.messages:
                if not m.get("chat"):
                    m["chat"] = "main"
        except FileNotFoundError:
            pass
        except Exception as exc:  # noqa: BLE001
            print("[!] история не прочитана:", exc)

    def _save_locked(self):
        payload = {
            "epoch": self.epoch,
            "seq": self.seq,
            "chats": self.chats,
            "messages": self.messages,
        }
        tmp = LOG_PATH + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False)
        os.replace(tmp, LOG_PATH)

    # --- чаты ---------------------------------------------------------

    def chat_list(self):
        with self.cond:
            out = []
            for c in self.chats:
                msgs = [m for m in self.messages if m.get("chat") == c["id"]]
                last = max([int(m.get("ts", 0)) for m in msgs], default=0)
                out.append(
                    {
                        "id": c["id"],
                        "name": c.get("name", "Чат"),
                        "created": int(c.get("created", 0)),
                        "last": last,
                        "count": len(msgs),
                    }
                )
            out.sort(key=lambda x: -(x["last"] or x["created"]))
            return out

    def get_chat(self, cid):
        with self.cond:
            for c in self.chats:
                if c["id"] == cid:
                    return dict(c)
        return None

    def add_chat(self, name):
        with self.cond:
            chat = {
                "id": "c" + uuid.uuid4().hex[:10],
                "name": (str(name or "").strip() or "Новый чат")[:60],
                "created": int(time.time() * 1000),
            }
            self.chats.append(chat)
            self.epoch += 1
            self._save_locked()
            self.cond.notify_all()
            return dict(chat)

    def rename_chat(self, cid, name):
        with self.cond:
            for c in self.chats:
                if c["id"] == cid:
                    c["name"] = (str(name or "").strip() or c["name"])[:60]
                    self.epoch += 1
                    self._save_locked()
                    self.cond.notify_all()
                    return dict(c)
        return None

    def delete_chat(self, cid):
        with self.cond:
            chat = None
            for c in list(self.chats):
                if c["id"] == cid:
                    chat = c
                    self.chats.remove(c)
                    break
            if chat is None:
                return None
            removed = [m for m in self.messages if m.get("chat") == cid]
            self.messages = [m for m in self.messages if m.get("chat") != cid]
            if not self.chats:
                self.chats = [{"id": "main", "name": "Общий чат", "created": int(time.time() * 1000)}]
            self.epoch += 1
            self._save_locked()
            self.cond.notify_all()
            return removed

    def ensure_token(self, cid):
        """Новое одноразовое приглашение в чат."""
        with self.cond:
            for c in self.chats:
                if c["id"] == cid:
                    now = int(time.time() * 1000)
                    ttl = 3_600_000
                    guests = [
                        g for g in c.get("guests", [])
                        if (g.get("revoked") or g.get("deviceId")
                            or now - int(g.get("created", 0)) < ttl)
                        and g.get("deviceId") not in ("unknown", "x")
                    ]
                    tok = secrets.token_urlsafe(9)
                    guests.append({
                        "token": tok,
                        "deviceId": "",
                        "name": "",
                        "created": now,
                        "last": 0,
                    })
                    c["guests"] = guests
                    self._save_locked()
                    return tok
        return None

    def chat_by_token(self, token, device_id="", device_name="", device_info=""):
        """Возвращает (chat, status): status = ok / used / None."""
        if not token or not device_id:
            return None, None
        with self.cond:
            now = int(time.time() * 1000)
            for c in self.chats:
                for g in c.get("guests", []):
                    if not secrets.compare_digest(str(g.get("token", "")), str(token)):
                        continue
                    if g.get("revoked"):
                        return None, "used"
                    if not g.get("deviceId"):
                        g["deviceId"] = device_id
                        g["name"] = device_name or "Гость"
                        g["info"] = device_info
                        g["last"] = now
                        self._save_locked()
                        return {"id": c["id"], "name": c.get("name", "Чат")}, "ok"
                    if g.get("deviceId") != device_id:
                        return None, "used"
                    g["last"] = now
                    if device_name:
                        g["name"] = device_name
                    if device_info:
                        g["info"] = device_info
                    return {"id": c["id"], "name": c.get("name", "Чат")}, "ok"
        return None, None

    def guests(self, cid):
        now = int(time.time() * 1000)
        out = []
        with self.cond:
            for c in self.chats:
                if c["id"] != cid:
                    continue
                for g in c.get("guests", []):
                    if not g.get("deviceId") or g.get("deviceId") in ("unknown", "x"):
                        continue
                    out.append({
                        "deviceId": g["deviceId"],
                        "name": g.get("name") or "Гость",
                        "info": g.get("info") or "",
                        "last": int(g.get("last", 0)),
                        "online": now - int(g.get("last", 0)) < 60000,
                    })
        out.sort(key=lambda x: -x["last"])
        return out

    def remove_guest(self, cid, device_id):
        with self.cond:
            for c in self.chats:
                if c["id"] != cid:
                    continue
                for g in c.get("guests", []):
                    if g.get("deviceId") == device_id:
                        g["revoked"] = True
                        g["deviceId"] = ""
                        g["last"] = 0
                        self._save_locked()
                        return True
        return False

    # --- сообщения ----------------------------------------------------

    def add(self, msg):
        with self.cond:
            if not msg.get("chat"):
                msg["chat"] = "main"
            self.seq += 1
            msg["id"] = self.seq
            self.messages.append(msg)
            self._save_locked()
            self.cond.notify_all()
            return msg

    def poll(self, since, epoch, timeout, chat="main"):
        with self.cond:
            if epoch != self.epoch:
                return self.epoch, [m for m in self.messages if m.get("chat") == chat]
            mine = [m for m in self.messages if m.get("chat") == chat]
            if (not mine or mine[-1]["id"] <= since) and timeout > 0:
                self.cond.wait(timeout)
            return self.epoch, [m for m in self.messages if m.get("chat") == chat and m["id"] > since]

    def get(self, mid):
        with self.cond:
            for m in self.messages:
                if m["id"] == mid:
                    return m
        return None

    def delete(self, mid):
        with self.cond:
            found = None
            for m in list(self.messages):
                if m["id"] == mid:
                    found = m
                    self.messages.remove(m)
                    break
            if found:
                self._save_locked()
            return found

    def clear(self, chat=None):
        with self.cond:
            if chat:
                old = [m for m in self.messages if m.get("chat") == chat]
                self.messages = [m for m in self.messages if m.get("chat") != chat]
            else:
                old = list(self.messages)
                self.messages = []
            self.epoch += 1
            self._save_locked()
            self.cond.notify_all()
            return old


class Notes:
    """Заметки: один JSON-файл, поэтому список читается мгновенно."""

    def __init__(self):
        self.lock = threading.Lock()
        self.items = {}
        self._load()

    def _load(self):
        try:
            with open(NOTES_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
            for n in data.get("notes", []):
                if isinstance(n, dict) and n.get("id"):
                    self.items[str(n["id"])] = n
        except FileNotFoundError:
            pass
        except Exception as exc:  # noqa: BLE001
            print("[!] заметки не прочитаны:", exc)

    def _save_locked(self):
        tmp = NOTES_PATH + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump({"notes": list(self.items.values())}, f, ensure_ascii=False)
        os.replace(tmp, NOTES_PATH)

    @staticmethod
    def clean_id(nid):
        return re.sub(r"[^A-Za-z0-9_-]", "", str(nid or ""))[:64]

    def meta(self):
        with self.lock:
            rows = [
                {
                    "id": n["id"],
                    "title": n.get("title", ""),
                    "updated": int(n.get("updated", 0)),
                    "size": len(n.get("body", "")),
                    "snippet": re.sub(r"\s+", " ", n.get("body", "")).strip()[:140],
                }
                for n in self.items.values()
            ]
        rows.sort(key=lambda r: -r["updated"])
        return rows

    def get(self, nid):
        with self.lock:
            n = self.items.get(nid)
            return dict(n) if n else None

    def put(self, note, nid=None):
        now = int(time.time() * 1000)
        with self.lock:
            key = Notes.clean_id(nid) or Notes.clean_id(note.get("id")) or uuid.uuid4().hex
            old = self.items.get(key) or {}
            item = {
                "id": key,
                "title": str(note.get("title", ""))[:200],
                "body": str(note.get("body", ""))[:MAX_NOTE],
                "created": int(old.get("created") or note.get("created") or now),
                "updated": int(note.get("updated") or now),
            }
            self.items[key] = item
            self._save_locked()
            return dict(item)

    def delete(self, nid):
        with self.lock:
            n = self.items.pop(nid, None)
            if n:
                self._save_locked()
            return n

    def export(self):
        with self.lock:
            return [dict(n) for n in self.items.values()]

    def import_many(self, notes):
        added = updated = skipped = 0
        now = int(time.time() * 1000)
        with self.lock:
            for raw in notes:
                if not isinstance(raw, dict):
                    skipped += 1
                    continue
                key = Notes.clean_id(raw.get("id")) or uuid.uuid4().hex
                upd = int(raw.get("updated") or now)
                old = self.items.get(key)
                if old is None:
                    self.items[key] = {
                        "id": key,
                        "title": str(raw.get("title", ""))[:200],
                        "body": str(raw.get("body", ""))[:MAX_NOTE],
                        "created": int(raw.get("created") or upd),
                        "updated": upd,
                    }
                    added += 1
                elif upd > int(old.get("updated") or 0):
                    old["title"] = str(raw.get("title", ""))[:200]
                    old["body"] = str(raw.get("body", ""))[:MAX_NOTE]
                    old["updated"] = upd
                    updated += 1
                else:
                    skipped += 1
            if added or updated:
                self._save_locked()
        return {"added": added, "updated": updated, "skipped": skipped}


class SyncFlag:
    """Одноразовый запрос «пришли заметки» от ПК к телефону."""

    def __init__(self):
        self.lock = threading.Lock()
        self.asked_at = 0

    def ask(self):
        with self.lock:
            self.asked_at = int(time.time() * 1000)
            return self.asked_at

    def consume(self):
        with self.lock:
            ts = self.asked_at
            self.asked_at = 0
            return {"pending": bool(ts), "askedAt": ts}


STORE = None
CFG = None
NOTES = None
SYNC = None


# -------------------------------------------------------------------- сервер


class Handler(BaseHTTPRequestHandler):
    server_version = "LocalChat/" + VERSION
    protocol_version = "HTTP/1.1"

    # --- служебное -------------------------------------------------------

    def end_headers(self):
        # CORS нужен приложению на Android: страница грузится из assets,
        # а запросы идут на этот сервер (другой origin).
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header(
            "Access-Control-Allow-Headers",
            "Content-Type, X-Device-Id, X-Device-Name, X-Device-Info, X-Token, X-Pin",
        )
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Max-Age", "86400")
        BaseHTTPRequestHandler.end_headers(self)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def log_message(self, fmt, *args):
        if self.command in ("POST", "DELETE", "PUT"):
            sys.stdout.write("[%s] %s %s\n" % (time.strftime("%H:%M:%S"), self.command, self.path))
            sys.stdout.flush()

    def _origin_ok(self):
        return True

    def _pin_ok(self):
        # PIN включается только если задан в config.json (например, облачный
        # сервер в интернете). Гостю с одноразовой ссылкой пароль не нужен.
        if getattr(self, "guest", None):
            return True
        pin = str(CFG.get("pin") or "")
        if not pin:
            return True
        given = self.headers.get("X-Pin", "")
        if not given:
            given = (parse_qs(urlsplit(self.path).query).get("pin") or [""])[0]
        return secrets.compare_digest(given.strip(), pin)

    def _client_name(self):
        raw = self.headers.get("X-Device-Name", "")
        try:
            return unquote(raw).strip()[:40] or "Устройство"
        except Exception:  # noqa: BLE001
            return "Устройство"

    def _client_id(self):
        return (self.headers.get("X-Device-Id", "") or "")[:40]

    def _client_info(self):
        """Короткое описание устройства: ОС, модель, браузер."""
        raw = self.headers.get("X-Device-Info", "")
        try:
            return unquote(raw).strip()[:60]
        except Exception:  # noqa: BLE001
            return ""

    def _host_user(self):
        if not sys.platform.startswith("win"):
            return ""
        try:
            return getpass.getuser()[:40]
        except Exception:  # noqa: BLE001
            return ""

    def _from_info(self):
        """Подпись устройства: на самом ПК — имя пользователя Windows."""
        info = self._client_info()
        if self._is_local() and sys.platform.startswith("win"):
            user = self._host_user()
            if user:
                return (user + (" · " + info if info else ""))[:60]
        return info

    def _is_local(self):
        host = self.client_address[0]
        return host in ("127.0.0.1", "::1") or host == self.connection.getsockname()[0]

    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self._write(body)

    def _err(self, code, msg):
        self._json({"error": msg}, code)

    def _write(self, data):
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    # --- маршруты --------------------------------------------------------

    def do_GET(self):
        try:
            self._route_get()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass
        except Exception as exc:  # noqa: BLE001
            print("[!] GET", self.path, "->", exc)
            try:
                self._err(500, "внутренняя ошибка")
            except Exception:  # noqa: BLE001
                pass

    def do_HEAD(self):
        try:
            self._route_get(head=True)
        except Exception:  # noqa: BLE001
            pass

    def do_POST(self):
        try:
            self._route_post()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass
        except Exception as exc:  # noqa: BLE001
            print("[!] POST", self.path, "->", exc)
            try:
                self._err(500, "внутренняя ошибка")
            except Exception:  # noqa: BLE001
                pass

    def do_DELETE(self):
        try:
            self._route_delete()
        except Exception as exc:  # noqa: BLE001
            print("[!] DELETE", self.path, "->", exc)

    def do_PUT(self):
        try:
            self._route_put()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass
        except Exception as exc:  # noqa: BLE001
            print("[!] PUT", self.path, "->", exc)
            try:
                self._err(500, "внутренняя ошибка")
            except Exception:  # noqa: BLE001
                pass

    def _read_json(self, limit=MAX_NOTE + 65536):
        try:
            length = int(self.headers.get("Content-Length", "0") or 0)
        except ValueError:
            return None
        if length <= 0 or length > limit:
            return None
        try:
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:  # noqa: BLE001
            return None

    # --- GET -------------------------------------------------------------

    def _guest_chat(self):
        tok = self.headers.get("X-Token", "")
        if not tok:
            try:
                tok = (parse_qs(urlsplit(self.path).query).get("token") or [""])[0]
            except Exception:  # noqa: BLE001
                tok = ""
        if not tok:
            return None, None
        return STORE.chat_by_token(tok, self._client_id(), self._client_name(), self._client_info())

    def _guest_guard(self, path, method):
        """Гость с токеном видит только свой чат."""
        # статику (html/js/css) отдаём без проверки токена:
        # иначе первый же GET /?token=… «сжигает» приглашение, ещё до запросов от устройства
        if not (path.startswith("/api/") or path.startswith("/files/")):
            self.guest = None
            return None
        g, status = self._guest_chat()
        self.guest = g
        if status == "used":
            self._err(403, "ссылка уже использована — попросите новое приглашение")
            self.guest = "deny"
            return "deny"
        if not g:
            return None
        allowed = False
        if path == "/api/info" and method == "GET":
            allowed = True
        elif path == "/api/chats" and method == "GET":
            allowed = True
        elif path == "/api/messages" and method in ("GET", "POST"):
            allowed = True
        elif path == "/api/upload" and method in ("PUT", "POST"):
            allowed = True
        elif path.startswith("/files/") and method in ("GET", "HEAD"):
            allowed = True
        if not allowed:
            self._err(403, "открыт доступ только к одному чату")
            self.guest = "deny"
            return "deny"
        return g

    def _route_get(self, head=False):
        url = urlsplit(self.path)
        path = url.path
        qs = parse_qs(url.query)
        if self._guest_guard(path, "GET") == "deny":
            return

        if path == "/api/info":
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            port = CFG["port"]
            ips = local_ips()
            public = str(CFG.get("public_url") or "").strip().rstrip("/")
            g = getattr(self, "guest", None)
            info = {
                "app": "CleanLink",
                "version": VERSION,
                "name": CFG["name"],
                "port": port,
                "urls": [public] if public else ["http://%s:%d" % (ip, port) for ip in ips],
                "pin_required": False if g else bool(CFG.get("pin")),
                "files_dir": FILES_DIR,
                "can_open_folder": sys.platform.startswith("win") and self._is_local(),
                "host_os": sys.platform,
                "user": self._host_user(),
                "host": platform.node()[:60],
                "max_upload_mb": CFG.get("max_upload_mb", 4096),
            }
            if g:
                info["role"] = "guest"
                info["chat"] = {"id": g["id"], "name": g["name"]}
            else:
                info["role"] = "host"
            return self._json(info)

        if path == "/api/messages":
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            try:
                since = int(qs.get("since", ["0"])[0] or 0)
            except ValueError:
                since = 0
            try:
                epoch = int(qs.get("epoch", ["0"])[0] or 0)
            except ValueError:
                epoch = 0
            try:
                wait = float(qs.get("wait", ["20"])[0] or 0)
            except ValueError:
                wait = 20
            wait = max(0.0, min(wait, 30.0))
            epoch, msgs = STORE.poll(
                since, epoch, wait,
                getattr(self, "guest", None)["id"] if getattr(self, "guest", None)
                else (qs.get("chat") or ["main"])[0],
            )
            return self._json({"epoch": epoch, "last": STORE.seq, "messages": msgs})

        if path == "/api/chats":
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            g = getattr(self, "guest", None)
            chats = STORE.chat_list()
            if g:
                chats = [c for c in chats if c["id"] == g["id"]]
            return self._json({"chats": chats})

        if path.startswith("/api/chats/") and path.endswith("/guests"):
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            cid = unquote(path[len("/api/chats/"):-len("/guests")])
            return self._json({"guests": STORE.guests(cid)})

        if path == "/api/notes":
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            return self._json({"notes": NOTES.meta()})

        if path == "/api/notes/export":
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            return self._json({"notes": NOTES.export()})

        if path.startswith("/api/notes/") and len(path) > 11:
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            nid = Notes.clean_id(unquote(path[11:].split("/")[0]))
            note = NOTES.get(nid) if nid else None
            if not note:
                return self._err(404, "заметка не найдена")
            return self._json(note)

        if path == "/api/sync/ask":
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            return self._json(SYNC.consume())

        if path.startswith("/files/") and len(path) > 7:
            return self._serve_file(path[7:], inline=qs.get("inline", ["0"])[0] == "1", head=head)

        if path == "/manifest.webmanifest":
            return self._serve_manifest()

        # установщик для Android TV / Google TV — тот же APK, что в android\
        if path == "/app.apk":
            return self._serve_apk(head=head)

        if path == "/":
            return self._serve_static("index.html", head=head)

        return self._serve_static(path.lstrip("/"), head=head)

    def _serve_static(self, rel, head=False):
        rel = rel.replace("\\", "/")
        if rel in ("", "."):
            rel = "index.html"
        parts = [p for p in rel.split("/") if p not in ("", ".", "..")]
        if not parts:
            return self._err(404, "не найдено")
        full = os.path.join(WEB_DIR, *parts)
        if not os.path.isfile(full):
            full_idx = os.path.join(WEB_DIR, *parts, "index.html")
            if os.path.isfile(full_idx):
                full = full_idx
            else:
                return self._err(404, "не найдено")
        ext = os.path.splitext(full)[1].lower()
        if ext in (".html", ".js", ".css", ".webmanifest"):
            cache = "no-store"
        else:
            cache = "public, max-age=86400"
        try:
            ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
            if ext == ".html":
                ctype = "text/html; charset=utf-8"
            elif ext in (".js", ".css", ".svg"):
                ctype += "; charset=utf-8" if ext != ".svg" else ""
            with open(full, "rb") as f:
                data = f.read()
        except OSError as exc:
            return self._err(500, str(exc))
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", cache)
        self.end_headers()
        if not head:
            self._write(data)

    def _serve_apk(self, head=False):
        """Отдаёт клиент для телевизора (android-client\\CleanLink-TV.apk)."""
        path = os.path.join(APP_DIR, "android-client", "CleanLink-TV.apk")
        if not os.path.isfile(path):
            path = os.path.join(APP_DIR, "android", "localchat.apk")
        if not os.path.isfile(path):
            return self._err(404, "установщик не найден (соберите android-client)")
        size = os.path.getsize(path)
        self.send_response(200)
        self.send_header("Content-Type", "application/vnd.android.package-archive")
        self.send_header("Content-Length", str(size))
        self.send_header("Content-Disposition", 'attachment; filename="CleanLink-TV.apk"')
        self.send_header("Cache-Control", "public, max-age=3600")
        self.end_headers()
        if head:
            return
        try:
            with open(path, "rb") as f:
                shutil.copyfileobj(f, self.wfile, CHUNK)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    def _serve_manifest(self):
        port = CFG["port"]
        ips = local_ips()
        payload = {
            "name": "CleanLink",
            "short_name": "Чат",
            "description": "Обмен ссылками и файлами по локальной сети",
            "start_url": "./",
            "scope": "./",
            "display": "standalone",
            "background_color": "#0b0f14",
            "theme_color": "#0b0f14",
            "icons": [
                {
                    "src": "data:image/svg+xml," + quote(ICON_SVG),
                    "sizes": "any",
                    "type": "image/svg+xml",
                    "purpose": "any",
                }
            ],
        }
        if ips:
            payload["id"] = "http://%s:%d/" % (ips[0], port)
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/manifest+json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self._write(body)

    def _serve_file(self, raw_id, inline=False, head=False):
        try:
            mid = int(raw_id.split("/")[0].split("?")[0])
        except ValueError:
            return self._err(404, "файл не найден")
        msg = STORE.get(mid)
        if not msg or msg.get("kind") != "file":
            return self._err(404, "файл не найден")
        g = getattr(self, "guest", None)
        if g and msg.get("chat") != g["id"]:
            return self._err(404, "файл не найден")
        info = msg.get("file") or {}
        path = os.path.join(FILES_DIR, info.get("stored", ""))
        if not info.get("stored") or not os.path.isfile(path):
            return self._err(404, "файл удалён с диска")
        name = info.get("name") or os.path.basename(path)
        ctype = info.get("mime") or "application/octet-stream"
        size = os.path.getsize(path)
        disp = "inline" if inline else "attachment"
        ascii_name = re.sub(r'[^A-Za-z0-9._-]', "_", name) or "file"
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(size))
        self.send_header(
            "Content-Disposition",
            '%s; filename="%s"; filename*=UTF-8\'\'%s' % (disp, ascii_name, quote(name)),
        )
        self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        self.end_headers()
        if head:
            return
        try:
            with open(path, "rb") as f:
                shutil.copyfileobj(f, self.wfile, CHUNK)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    # --- POST ------------------------------------------------------------

    def _body(self, limit):
        try:
            length = int(self.headers.get("Content-Length", "0") or 0)
        except ValueError:
            return None
        if length <= 0 or length > limit:
            return None
        return length

    def _route_post(self):
        path = urlsplit(self.path).path
        qs = parse_qs(urlsplit(self.path).query)
        if self._guest_guard(path, "POST") == "deny":
            return

        if path.startswith("/api/chats/") and path.endswith("/share"):
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            cid = unquote(path[len("/api/chats/"):-len("/share")])
            tok = STORE.ensure_token(cid)
            if not tok:
                return self._err(404, "нет такого чата")
            return self._json({"token": tok, "chatId": cid})

        if path == "/api/messages":
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            length = self._body(1 << 20)
            if length is None:
                return self._err(413, "слишком большое сообщение")
            try:
                data = json.loads(self.rfile.read(length).decode("utf-8"))
            except Exception:  # noqa: BLE001
                return self._err(400, "плохой JSON")
            text = str(data.get("text", ""))[:MAX_TEXT]
            if not text.strip():
                return self._err(400, "пустое сообщение")
            chat = getattr(self, "guest", None)["id"] if getattr(self, "guest", None) else str(data.get("chat") or "main")
            if not STORE.get_chat(chat):
                chat = "main"
            msg = STORE.add(
                {
                    "chat": chat,
                    "ts": int(time.time() * 1000),
                    "kind": "text",
                    "text": text,
                    "from": self._client_name(),
                    "fromId": self._client_id(),
                    "fromInfo": self._from_info(),
                }
            )
            print("[%s] %s: %s" % (time.strftime("%H:%M"), msg["from"], text.replace("\n", " ")[:80]))
            return self._json(msg)

        if path == "/api/upload":
            return self._do_upload()

        if path == "/api/clear":
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            chat = (qs.get("chat") or [""])[0]
            if not chat:
                try:
                    body = self._read_json() or {}
                except Exception:  # noqa: BLE001
                    body = {}
                chat = str(body.get("chat") or "")
            old = STORE.clear(chat or None)
            for m in old:
                if m.get("kind") == "file":
                    try:
                        os.remove(os.path.join(FILES_DIR, (m.get("file") or {}).get("stored", "")))
                    except OSError:
                        pass
            print("[%s] очищено: %s" % (time.strftime("%H:%M"), chat or "всё"))
            return self._json({"ok": True})

        if path == "/api/chats":
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            data = self._read_json()
            if not isinstance(data, dict):
                return self._err(400, "плохой JSON")
            chat = STORE.add_chat(data.get("name"))
            print("[%s] новый чат: %s" % (time.strftime("%H:%M"), chat["name"]))
            return self._json(chat)

        if path == "/api/open-folder":
            if not self._is_local():
                return self._err(403, "только с сервера")
            target = (qs.get("which") or ["files"])[0]
            folder = DATA_DIR if target == "data" else FILES_DIR
            try:
                open_folder(folder)
                return self._json({"ok": True, "path": folder})
            except Exception as exc:  # noqa: BLE001
                return self._err(500, str(exc))

        if path == "/api/notes":
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            data = self._read_json()
            if not isinstance(data, dict):
                return self._err(400, "плохой JSON")
            note = NOTES.put(data)
            print("[%s] заметка создана: %s" % (time.strftime("%H:%M"), note["title"][:60]))
            return self._json(note)

        if path == "/api/notes/import":
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            data = self._read_json(limit=64 * 1024 * 1024)
            if not isinstance(data, dict) or not isinstance(data.get("notes"), list):
                return self._err(400, "плохой JSON")
            res = NOTES.import_many(data["notes"][:5000])
            print(
                "[%s] импорт заметок: +%d, обновлено %d, пропущено %d"
                % (time.strftime("%H:%M"), res["added"], res["updated"], res["skipped"])
            )
            return self._json(res)

        if path == "/api/sync/ask":
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            SYNC.ask()
            print("[%s] запрошены заметки с телефона" % time.strftime("%H:%M"))
            return self._json({"ok": True})

        return self._err(404, "не найдено")

    def _do_upload(self):
        """Приём файла: тело запроса = файл (POST или PUT)."""
        if not self._pin_ok():
            return self._err(401, "нужен PIN")
        qs = parse_qs(urlsplit(self.path).query)
        name = (qs.get("name") or [""])[0]
        try:
            name = unquote(name)
        except Exception:  # noqa: BLE001
            pass
        name = os.path.basename(name.replace("\\", "/")).strip() or "file"
        name = name[:180]
        limit = int(CFG.get("max_upload_mb", 4096)) * 1024 * 1024
        length = self._body(limit)
        if length is None:
            return self._err(413, "файл пустой или больше лимита (%s МБ)" % CFG.get("max_upload_mb"))
        try:
            free = shutil.disk_usage(FILES_DIR).free
        except OSError:
            free = limit
        if free < length * 1.05:
            return self._err(507, "на диске сервера нет места")
        stored = uuid.uuid4().hex + "_" + re.sub(r"[^A-Za-z0-9._-]", "_", name)[-80:]
        final = os.path.join(FILES_DIR, stored)
        tmp = final + ".part"
        os.makedirs(FILES_DIR, exist_ok=True)
        left = length
        try:
            with open(tmp, "wb") as f:
                while left > 0:
                    chunk = self.rfile.read(min(CHUNK, left))
                    if not chunk:
                        break
                    f.write(chunk)
                    left -= len(chunk)
            if left:
                raise IOError("клиент оборвал передачу")
            os.replace(tmp, final)
        except Exception as exc:  # noqa: BLE001
            for p in (tmp, final):
                try:
                    os.remove(p)
                except OSError:
                    pass
            print("[!] загрузка не удалась:", exc)
            return self._err(400, "передача прервана")
        mime = self.headers.get("Content-Type") or mimetypes.guess_type(name)[0] or "application/octet-stream"
        if mime.startswith("application/octet-stream"):
            mime = mimetypes.guess_type(name)[0] or mime
        msg = STORE.add(
            {
                "ts": int(time.time() * 1000),
                "kind": "file",
                "chat": getattr(self, "guest", None)["id"] if getattr(self, "guest", None)
                else (parse_qs(urlsplit(self.path).query).get("chat") or ["main"])[0],
                "from": self._client_name(),
                "fromId": self._client_id(),
                "fromInfo": self._from_info(),
                "file": {
                    "name": name,
                    "size": length,
                    "mime": mime,
                    "stored": stored,
                },
            }
        )
        print("[%s] %s: файл %s (%s)" % (time.strftime("%H:%M"), msg["from"], name, human_size(length)))
        return self._json(msg)

    # --- PUT -------------------------------------------------------------

    def _route_put(self):
        path = urlsplit(self.path).path
        if self._guest_guard(path, "PUT") == "deny":
            return
        if path == "/api/upload":
            return self._do_upload()
        if path.startswith("/api/chats/"):
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            cid = unquote(path[11:].split("/")[0])
            data = self._read_json()
            if not isinstance(data, dict):
                return self._err(400, "плохой JSON")
            chat = STORE.rename_chat(cid, data.get("name"))
            if not chat:
                return self._err(404, "нет такого чата")
            return self._json(chat)
        if not path.startswith("/api/notes/"):
            return self._err(404, "не найдено")
        if not self._pin_ok():
            return self._err(401, "нужен PIN")
        nid = Notes.clean_id(unquote(path[11:].split("/")[0]))
        if not nid:
            return self._err(400, "плохой id")
        data = self._read_json()
        if not isinstance(data, dict):
            return self._err(400, "плохой JSON")
        note = NOTES.put(data, nid)
        return self._json(note)

    # --- DELETE ----------------------------------------------------------

    def _route_delete(self):
        path = urlsplit(self.path).path
        if self._guest_guard(path, "DELETE") == "deny":
            return
        if not self._pin_ok():
            return self._err(401, "нужен PIN")

        if path.startswith("/api/chats/") and "/guests/" in path:
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            rest = path[len("/api/chats/"):]
            cid, dev = rest.split("/guests/", 1)
            ok = STORE.remove_guest(unquote(cid), unquote(dev))
            if not ok:
                return self._err(404, "гость не найден")
            return self._json({"ok": True})

        if path.startswith("/api/chats/"):
            cid = unquote(path[11:].split("/")[0])
            removed = STORE.delete_chat(cid)
            if removed is None:
                return self._err(404, "нет такого чата")
            for m in removed:
                if m.get("kind") == "file":
                    try:
                        os.remove(os.path.join(FILES_DIR, (m.get("file") or {}).get("stored", "")))
                    except OSError:
                        pass
            return self._json({"ok": True})

        if path.startswith("/api/notes/"):
            nid = Notes.clean_id(unquote(path[11:].split("/")[0]))
            note = NOTES.delete(nid) if nid else None
            if not note:
                return self._err(404, "нет такой заметки")
            return self._json({"ok": True})

        if not path.startswith("/api/messages/"):
            return self._err(404, "не найдено")
        try:
            mid = int(path.rsplit("/", 1)[1])
        except ValueError:
            return self._err(400, "плохой id")
        msg = STORE.delete(mid)
        if not msg:
            return self._err(404, "нет такого сообщения")
        if msg.get("kind") == "file":
            try:
                os.remove(os.path.join(FILES_DIR, (msg.get("file") or {}).get("stored", "")))
            except OSError:
                pass
        return self._json({"ok": True})


ICON_SVG = (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">'
    '<rect width="512" height="512" rx="112" fill="#0b0f14"/>'
    '<path d="M256 96c-88 0-160 60-160 134 0 42 24 79 62 104l-14 66 74-40c12 3 25 4 38 4 88 0 160-60 160-134S344 96 256 96z" fill="#4c9aff"/>'
    '<circle cx="196" cy="230" r="18" fill="#0b0f14"/><circle cx="256" cy="230" r="18" fill="#0b0f14"/><circle cx="316" cy="230" r="18" fill="#0b0f14"/></svg>'
)


def open_folder(path):
    if sys.platform.startswith("win"):
        os.startfile(path)  # noqa: S606
    elif sys.platform == "darwin":
        subprocess.Popen(["open", path])
    else:
        subprocess.Popen(["xdg-open", path])


# --------------------------------------------------------------------- main


def start_discovery():
    """Отвечает приложению на телефоне: «я тут, порт такой-то»."""

    def run():
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            s.bind(("0.0.0.0", DISCOVERY_PORT))
        except Exception as exc:  # noqa: BLE001
            print("[!] автопоиск в сети выключен:", exc)
            return
        while True:
            try:
                data, addr = s.recvfrom(2048)
            except Exception:  # noqa: BLE001
                time.sleep(0.5)
                continue
            if data[:9].upper() != b"LOCALCHAT":
                continue
            payload = json.dumps(
                {
                    "app": "localchat",
                    "name": CFG["name"],
                    "port": int(CFG["port"]),
                    "version": VERSION,
                },
                ensure_ascii=False,
            ).encode("utf-8")
            try:
                s.sendto(payload, addr)
            except Exception:  # noqa: BLE001
                pass

    threading.Thread(target=run, daemon=True).start()


def banner(urls, port):
    line = "-" * 52
    print("")
    print("  +" + line + "+")
    print("  |  CleanLink " + VERSION + "  сервер запущен")
    print("  +" + line + "+")
    print("     На этом устройстве:  http://localhost:%d" % port)
    for ip in urls:
        print("     Для телефона:        http://%s:%d" % (ip, port))
    print("     Файлы лежат в:       %s" % FILES_DIR)
    print("  +" + line + "+")
    print("")
    print("  Не закрывайте это окно, пока пользуетесь чатом.")
    print("  Остановить: Ctrl+C или закройте окно.")
    print("")


def setup_streams():
    """Под pythonw.exe стандартные потоки = None: направляем их в файл лога."""
    if sys.stdout is not None and sys.stderr is not None:
        return
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        log_path = os.path.join(DATA_DIR, "server.log")
        try:
            if os.path.exists(log_path) and os.path.getsize(log_path) > 1_000_000:
                os.replace(log_path, log_path + ".1")
        except OSError:
            pass
        stream = open(log_path, "a", encoding="utf-8", buffering=1)
    except Exception:  # noqa: BLE001
        return
    if sys.stdout is None:
        sys.stdout = stream
    if sys.stderr is None:
        sys.stderr = stream


def wait_enter():
    if sys.stdin is None:
        return
    try:
        input("Нажмите Enter, чтобы выйти...")
    except Exception:  # noqa: BLE001
        pass


def main():
    global STORE, CFG, NOTES, SYNC
    setup_streams()
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(errors="replace")
        except Exception:  # noqa: BLE001
            pass
    ap = argparse.ArgumentParser(description="CleanLink — сервер в локальной сети")
    ap.add_argument("--port", type=int, default=None)
    ap.add_argument("--name", default=None)
    ap.add_argument("--pin", default=None)
    ap.add_argument("--host", default="0.0.0.0")
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args()

    CFG = load_config()
    if args.port:
        CFG["port"] = args.port
    if args.name:
        CFG["name"] = args.name
    if args.pin is not None:
        CFG["pin"] = args.pin
    os.makedirs(FILES_DIR, exist_ok=True)
    STORE = Store()
    NOTES = Notes()
    SYNC = SyncFlag()

    port = int(CFG["port"])
    try:
        httpd = ThreadingHTTPServer((args.host, port), Handler)
    except OSError as exc:
        print("[!] Не удалось занять порт %d: %s" % (port, exc))
        print("    Возможно, программа уже запущена. Откройте http://localhost:%d" % port)
        wait_enter()
        return 1

    httpd.daemon_threads = True
    urls = local_ips()
    banner(urls, port)
    start_discovery()

    if not args.no_browser:
        def go():
            time.sleep(0.7)
            try:
                webbrowser.open("http://localhost:%d" % port)
            except Exception:  # noqa: BLE001
                pass

        threading.Thread(target=go, daemon=True).start()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n  Остановлено. Пока!")
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
