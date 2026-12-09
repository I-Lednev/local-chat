#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
CleanLink — обмен ссылками и файлами между устройствами в локальной сети.

Только стандартная библиотека Python 3.8+. Никаких аккаунтов и интернета:
сервер слушает порт в локальной сети, а устройства открывают его в браузере.

Запуск:  python server.py [--port 8080] [--name "ПК"] [--no-browser]
"""

import argparse
import base64
import getpass
import hashlib
import json
import mimetypes
import os
import platform
import re
import secrets
import shutil
import socket
import ssl
import subprocess
import sys
import threading
import time
import uuid
import webbrowser
from email.utils import formatdate
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, unquote, urlsplit

VERSION = "1.1"
APP_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(APP_DIR, "data")
FILES_DIR = os.path.join(DATA_DIR, "files")
LOG_PATH = os.path.join(DATA_DIR, "messages.json")
NOTES_PATH = os.path.join(DATA_DIR, "notes.json")
STATE_PATH = os.path.join(DATA_DIR, "state.json")
WEB_DIR = os.path.join(APP_DIR, "web")
CONFIG_PATH = os.path.join(APP_DIR, "config.json")
ACCOUNTS_PATH = os.path.join(DATA_DIR, "accounts.json")
BILLING_PATH = os.path.join(DATA_DIR, "billing.json")
TRAFFIC_PATH = os.path.join(DATA_DIR, "traffic.json")
HANDOFF_DIR = os.path.join(DATA_DIR, "handoff")
UI_TEMPLATES_PATH = os.path.join(DATA_DIR, "ui_templates.json")

MAX_TEXT = 20000
MAX_NOTE = 2 * 1024 * 1024
DISCOVERY_PORT = 8099
CHUNK = 256 * 1024
CLOUD_MAX_UPLOAD_MB = 300  # жёсткий потолок загрузки в облачном режиме (auth)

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
        "auth": False,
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


def _server_net_counters():
    rx = tx = 0
    try:
        with open("/proc/net/dev", "r", encoding="utf-8") as f:
            for line in f:
                if line.strip().startswith("eth0:"):
                    parts = line.split(":", 1)[1].split()
                    if len(parts) >= 9:
                        rx = int(parts[0])
                        tx = int(parts[8])
                    break
    except Exception:  # noqa: BLE001
        pass
    return rx, tx


def _server_traffic():
    rx, tx = _server_net_counters()
    month = time.strftime("%Y-%m")
    now = int(time.time())
    data = {}
    try:
        with open(TRAFFIC_PATH, "r", encoding="utf-8") as f:
            data = json.load(f) or {}
    except Exception:  # noqa: BLE001
        data = {}
    if not data or data.get("month") != month:
        # первый запуск/новый месяц: считаем от текущих счётчиков
        data = {"month": month, "rx": rx, "tx": tx,
                "last_rx": rx, "last_tx": tx, "updated": now}
    else:
        lrx = int(data.get("last_rx", rx))
        ltx = int(data.get("last_tx", tx))
        data["rx"] = int(data.get("rx", 0)) + max(0, rx - lrx)
        data["tx"] = int(data.get("tx", 0)) + max(0, tx - ltx)
        data["last_rx"] = rx
        data["last_tx"] = tx
        data["updated"] = now
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        tmp = TRAFFIC_PATH + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f)
        os.replace(tmp, TRAFFIC_PATH)
    except Exception:  # noqa: BLE001
        pass
    return data


def _server_billing():
    out = {
        "provider": "", "tariff": "", "traffic_limit_gb": 0,
        "paid_until": "", "next_payment": "", "price": "", "currency": "RUB",
    }
    try:
        with open(BILLING_PATH, "r", encoding="utf-8") as f:
            data = json.load(f) or {}
        if isinstance(data, dict):
            out.update(data)
    except Exception:  # noqa: BLE001
        pass
    return out


def _server_tls_until():
    try:
        with open(os.path.join(DATA_DIR, "tls_until.txt"), "r", encoding="utf-8") as f:
            v = f.read().strip()
            if v:
                return v
    except Exception:  # noqa: BLE001
        pass
    paths = [
        "/etc/letsencrypt/live/chat.l-chat.ru/cert.pem",
        "/etc/letsencrypt/live/l-chat.ru/cert.pem",
    ]
    for p in paths:
        if not os.path.exists(p):
            continue
        try:
            info = ssl._ssl._test_decode_cert(p)  # noqa: SLF001
            return str(info.get("notAfter") or "")
        except Exception:  # noqa: BLE001
            continue
    return ""


def _dir_size(path):
    total = 0
    try:
        for root, _dirs, files in os.walk(path):
            for name in files:
                try:
                    total += os.path.getsize(os.path.join(root, name))
                except OSError:
                    pass
    except Exception:  # noqa: BLE001
        pass
    return total


UI_LOCK = threading.Lock()


def _ui_load():
    try:
        with open(UI_TEMPLATES_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict):
            data.setdefault("next", 1)
            data.setdefault("templates", [])
            data.setdefault("active", {})
            return data
    except Exception:  # noqa: BLE001
        pass
    return {"next": 1, "templates": [], "active": {}}


def _ui_save(data):
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        tmp = UI_TEMPLATES_PATH + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False)
        os.replace(tmp, UI_TEMPLATES_PATH)
    except Exception:  # noqa: BLE001
        pass


def server_memory():
    """5.93: память сервера + процессы по RSS."""
    total = avail = swap_total = swap_used = 0
    try:
        mi = {}
        with open("/proc/meminfo", "r", encoding="utf-8") as f:
            for line in f:
                k, v = line.split(":", 1)
                mi[k] = int(v.strip().split()[0]) * 1024
        total = int(mi.get("MemTotal", 0))
        avail = int(mi.get("MemAvailable", mi.get("MemFree", 0)))
        swap_total = int(mi.get("SwapTotal", 0))
        swap_free = int(mi.get("SwapFree", 0))
        swap_used = max(0, swap_total - swap_free)
    except Exception:  # noqa: BLE001
        pass
    if not total and os.name == "nt":
        try:
            import ctypes

            class _MS(ctypes.Structure):
                _fields_ = [
                    ("dwLength", ctypes.c_ulong),
                    ("dwMemoryLoad", ctypes.c_ulong),
                    ("ullTotalPhys", ctypes.c_ulonglong),
                    ("ullAvailPhys", ctypes.c_ulonglong),
                    ("ullTotalPageFile", ctypes.c_ulonglong),
                    ("ullAvailPageFile", ctypes.c_ulonglong),
                    ("ullTotalVirtual", ctypes.c_ulonglong),
                    ("ullAvailVirtual", ctypes.c_ulonglong),
                    ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
                ]

            ms = _MS()
            ms.dwLength = ctypes.sizeof(ms)
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(ms))
            total = int(ms.ullTotalPhys)
            avail = int(ms.ullAvailPhys)
            swap_total = int(ms.ullTotalPageFile)
            swap_used = max(0, swap_total - int(ms.ullAvailPageFile))
        except Exception:  # noqa: BLE001
            pass
    used = max(0, total - avail)
    procs = []
    try:
        import psutil  # type: ignore
        for p in psutil.process_iter(["pid", "name", "memory_info"]):
            try:
                info = p.info
                rss = int((info.get("memory_info") or object()).rss or 0)
                if rss <= 0:
                    continue
                procs.append({"pid": int(info.get("pid") or 0),
                              "name": (info.get("name") or "?").strip()[:60],
                              "bytes": rss})
            except Exception:  # noqa: BLE001
                continue
    except Exception:  # noqa: BLE001
        try:
            for pid in os.listdir("/proc"):
                if not pid.isdigit():
                    continue
                try:
                    nm, rss = "?", 0
                    with open("/proc/%s/status" % pid, "r", encoding="utf-8") as f:
                        for line in f:
                            if line.startswith("Name:"):
                                nm = line.split(":", 1)[1].strip()
                            elif line.startswith("VmRSS:"):
                                rss = int(line.split()[1]) * 1024
                                break
                    if rss > 0:
                        procs.append({"pid": int(pid), "name": nm[:60], "bytes": rss})
                except Exception:  # noqa: BLE001
                    continue
        except Exception:  # noqa: BLE001
            try:
                out = subprocess.check_output(["tasklist", "/FO", "CSV", "/NH"], timeout=10)
                if isinstance(out, bytes):
                    out = out.decode("cp866", "replace")
                for line in out.splitlines():
                    parts = [p.strip('"') for p in line.split('","')]
                    if len(parts) >= 5:
                        try:
                            digits = re.sub(r"\D", "", parts[4])
                            kb = int(digits) if digits else 0
                        except Exception:  # noqa: BLE001
                            kb = 0
                        if kb > 0:
                            try:
                                pid = int(parts[1])
                            except Exception:  # noqa: BLE001
                                pid = 0
                            procs.append({"pid": pid, "name": parts[0][:60], "bytes": kb * 1024})
            except Exception:  # noqa: BLE001
                pass
    procs.sort(key=lambda x: -x["bytes"])
    top = []
    for i, p in enumerate(procs[:100]):
        pct = (p["bytes"] * 100.0 / total) if total else 0
        top.append({"pid": p["pid"], "name": p["name"],
                    "mb": round(p["bytes"] / 1048576.0, 1), "pct": round(pct, 1)})
    groups = {}
    for p in procs:
        g = groups.get(p["name"]) or {"name": p["name"], "bytes": 0, "count": 0}
        g["bytes"] += p["bytes"]
        g["count"] += 1
        groups[p["name"]] = g
    glist = sorted(groups.values(), key=lambda x: -x["bytes"])
    gtop = []
    for g in glist[:60]:
        gtop.append({"name": g["name"], "mb": round(g["bytes"] / 1048576.0, 1),
                     "pct": round((g["bytes"] * 100.0 / total) if total else 0, 1),
                     "count": g["count"]})
    return {
        "ok": True, "total": total, "used": used, "available": avail,
        "free": avail,
        "percent": round((used * 100.0 / total) if total else 0, 1),
        "swap_total": swap_total, "swap_used": swap_used,
        "processes": top, "groups": gtop,
    }


def server_status():
    du = shutil.disk_usage(DATA_DIR if os.path.isdir(DATA_DIR) else "/")
    mem = {}
    try:
        with open("/proc/meminfo", "r", encoding="utf-8") as f:
            for line in f:
                key, val = line.split(":", 1)
                mem[key] = int(val.strip().split()[0]) * 1024
    except Exception:  # noqa: BLE001
        pass
    total_mem = int(mem.get("MemTotal", 0))
    avail_mem = int(mem.get("MemAvailable", 0))
    used_mem = max(0, total_mem - avail_mem)
    swap_total = int(mem.get("SwapTotal", 0))
    swap_free = int(mem.get("SwapFree", 0))
    up = 0.0
    try:
        with open("/proc/uptime", "r", encoding="utf-8") as f:
            up = float(f.read().split()[0])
    except Exception:  # noqa: BLE001
        pass
    try:
        load = list(os.getloadavg())
    except Exception:  # noqa: BLE001
        load = [0.0, 0.0, 0.0]
    traffic = _server_traffic()
    billing = _server_billing()
    backups = 0
    try:
        bdir = os.path.join(DATA_DIR, "backups")
        backups = len([f for f in os.listdir(bdir) if f.startswith("messages-")])
    except Exception:  # noqa: BLE001
        pass
    return {
        "ok": True,
        "version": VERSION,
        "host": platform.node(),
        "now": int(time.time()),
        "uptime_sec": int(up),
        "cpu": {"count": os.cpu_count() or 1, "load": load},
        "memory": {
            "total": total_mem, "used": used_mem, "available": avail_mem,
            "swap_total": swap_total, "swap_used": max(0, swap_total - swap_free),
        },
        "disk": {
            "total": du.total, "used": du.used, "free": du.free,
            "percent": round(du.used * 100.0 / du.total, 1) if du.total else 0,
        },
        "cleanlink_size": _dir_size(APP_DIR),
        "traffic": {
            "month": traffic.get("month", time.strftime("%Y-%m")),
            "rx": int(traffic.get("rx", 0)),
            "tx": int(traffic.get("tx", 0)),
            "total": int(traffic.get("rx", 0)) + int(traffic.get("tx", 0)),
        },
        "billing": billing,
        "tls": {"until": _server_tls_until()},
        "service": "active",
        "history": {"retention": "бессрочно", "backup": "daily", "backups": backups},
    }


def compress_uploaded_photo(path, name, mime, size):
    """Страховка: фото >200 КБ пережимаем на сервере.

    1600 px / JPEG 78%, если всё ещё >200 КБ — 1280 px / 72%.
    Возвращает обновлённые (name, mime, size). При любой ошибке — как было.
    """
    try:
        low = (mime or "").lower()
        if not low.startswith("image/") or "gif" in low or "svg" in low:
            return name, mime, size
        if size <= 200 * 1024:
            return name, mime, size
        from PIL import Image, ImageOps

        with Image.open(path) as im:
            if getattr(im, "is_animated", False):
                return name, mime, size
            im = ImageOps.exif_transpose(im)
            has_alpha = im.mode in ("RGBA", "LA") or (
                im.mode == "P" and "transparency" in im.info
            )
            base = im.convert("RGBA") if has_alpha else im.convert("RGB")

            def enc(max_side, quality):
                w, h = base.size
                mx = max(w, h) or 1
                scale = min(1.0, float(max_side) / mx)
                nw = max(1, int(round(w * scale)))
                nh = max(1, int(round(h * scale)))
                out = base.resize((nw, nh), Image.LANCZOS) if scale < 1.0 else base
                if has_alpha:
                    bg = Image.new("RGB", out.size, (255, 255, 255))
                    bg.paste(out, mask=out.split()[-1])
                    out = bg
                tmp = path + ".jpgpart"
                out.save(tmp, "JPEG", quality=quality, optimize=True)
                return tmp

            tmp = enc(1600, 78)
            new_size = os.path.getsize(tmp)
            if new_size > 200 * 1024:
                tmp2 = enc(1280, 72)
                try:
                    if os.path.getsize(tmp2) < new_size:
                        os.remove(tmp)
                        tmp = tmp2
                        new_size = os.path.getsize(tmp)
                    else:
                        os.remove(tmp2)
                except OSError:
                    try:
                        os.remove(tmp2)
                    except OSError:
                        pass
            if new_size >= size:
                try:
                    os.remove(tmp)
                except OSError:
                    pass
                return name, mime, size
            os.replace(tmp, path)
            base_name = name
            dot = base_name.rfind(".")
            if dot > 0:
                base_name = base_name[:dot]
            return base_name + ".jpg", "image/jpeg", new_size
    except Exception as exc:  # noqa: BLE001
        print("[!] compress photo: %s" % exc)
        return name, mime, size


def video_poster(src):
    """Первый кадр видео -> JPEG (кэш рядом с файлом). Возвращает путь или ''."""
    dst = src + ".poster.jpg"
    try:
        if os.path.isfile(dst) and os.path.getsize(dst) > 200:
            return dst
        tmp = dst + ".part.jpg"
        cmd = [
            "ffmpeg", "-y", "-loglevel", "error",
            "-ss", "0.1", "-i", src,
            "-frames:v", "1",
            "-vf", "scale=640:-2",
            "-q:v", "4",
            tmp,
        ]
        subprocess.run(
            cmd, timeout=25, check=True,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        if os.path.isfile(tmp) and os.path.getsize(tmp) > 200:
            os.replace(tmp, dst)
            return dst
    except Exception as exc:  # noqa: BLE001
        print("[!] video poster: %s" % exc)
    for p in (dst + ".part.jpg", dst):
        try:
            if os.path.isfile(p) and os.path.getsize(p) <= 200:
                os.remove(p)
        except OSError:
            pass
    return ""


STT_PY = "/opt/cleanlink/stt-venv/bin/python"
STT_ONCE = "/opt/cleanlink/stt_once.py"
STT_MODEL = os.environ.get("CLEANLINK_STT_MODEL", "base")


def transcribe_audio(path):
    """Распознаёт русскую речь через faster-whisper (отдельный venv)."""
    if not os.path.exists(STT_PY) or not os.path.exists(STT_ONCE):
        return ""
    wav = path + ".16k.wav"
    try:
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", path,
             "-ar", "16000", "-ac", "1", wav],
            check=True, timeout=120,
        )
        r = subprocess.run(
            [STT_PY, STT_ONCE, wav, STT_MODEL],
            capture_output=True, text=True, timeout=300,
        )
        if r.returncode != 0:
            print("[!] stt:", (r.stderr or "").strip()[:300])
            return ""
        return (r.stdout or "").strip()
    except Exception as exc:  # noqa: BLE001
        print("[!] stt:", exc)
        return ""
    finally:
        try:
            os.remove(wav)
        except OSError:
            pass


def transcribe_and_post(chat, msg_id, path, name):
    """После загрузки аудио добавляет в чат текстовую расшифровку."""
    try:
        text = transcribe_audio(path)
        if not text:
            print("[!] STT: пусто для", name)
            return
        STORE.add({
            "ts": int(time.time() * 1000),
            "kind": "text",
            "chat": chat,
            "from": "Расшифровка",
            "fromId": "stt",
            "fromInfo": "",
            "text": "🎤 " + text[:MAX_TEXT],
            "meta": {"sttFor": msg_id},
            "hidden": True,
        })
        print("[%s] STT: %s" % (time.strftime("%H:%M"), text[:100]))
    except Exception as exc:  # noqa: BLE001
        print("[!] STT error:", exc)


def human_size(n):
    for unit in ("Б", "КБ", "МБ", "ГБ", "ТБ"):
        if n < 1024 or unit == "ТБ":
            return ("%d %s" % (n, unit)) if unit == "Б" else ("%.1f %s" % (n, unit))
        n /= 1024.0


def parse_byte_range(value, size):
    """Разбирает Range: bytes=start-end / start- / -suffix.

    Возвращает (start, end) включительно или None, если диапазон
    некорректный либо выходит за пределы файла (тогда отдаём 416).
    Многодиапазонный запрос сводим к первому диапазону.
    """
    if not isinstance(value, str):
        return None
    value = value.strip()
    if not value.lower().startswith("bytes="):
        return None
    spec = value[len("bytes="):].strip()
    if not spec:
        return None
    if "," in spec:
        spec = spec.split(",", 1)[0].strip()
    if "-" not in spec:
        return None
    first, last = (part.strip() for part in spec.split("-", 1))
    if not first:
        # bytes=-N — последние N байт
        if not last.isdigit():
            return None
        suffix = int(last)
        if suffix <= 0 or size <= 0:
            return None
        return max(0, size - suffix), size - 1
    if not first.isdigit():
        return None
    start = int(first)
    if start >= size:
        return None
    if not last:
        return start, size - 1
    if not last.isdigit():
        return None
    end = int(last)
    if end < start:
        return None
    return start, min(end, size - 1)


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


# ------------------------------------------------------------------ аккаунты

SESSION_TTL = 90 * 24 * 3600
LOGIN_RE = re.compile(r"^[A-Za-z0-9_.-]{3,32}$")


def _b64e(data):
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def _b64d(text):
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def hash_password(password):
    salt = secrets.token_bytes(16)
    iterations = 200_000
    digest = hashlib.pbkdf2_hmac("sha256", str(password).encode("utf-8"), salt, iterations)
    return "pbkdf2_sha256$%d$%s$%s" % (iterations, _b64e(salt), _b64e(digest))


def verify_password(password, stored):
    try:
        algo, iterations, salt, digest = str(stored).split("$")
        if algo != "pbkdf2_sha256":
            return False
        got = hashlib.pbkdf2_hmac(
            "sha256", str(password).encode("utf-8"), _b64d(salt), int(iterations)
        )
        return secrets.compare_digest(_b64e(got), digest)
    except Exception:  # noqa: BLE001
        return False


def _token_key(token):
    return hashlib.sha256(str(token).encode("utf-8")).hexdigest()


class Accounts:
    """Аккаунты, одноразовые инвайты и сессии (data/accounts.json)."""

    def __init__(self, path):
        self.path = path
        self.lock = threading.RLock()
        self.accounts = []
        self.invites = []
        self.sessions = {}
        self.devices = []
        self._load()

    def _load(self):
        try:
            with open(self.path, "r", encoding="utf-8") as f:
                data = json.load(f)
            self.accounts = data.get("accounts", []) or []
            self.invites = data.get("invites", []) or []
            self.sessions = data.get("sessions", {}) or {}
            self.devices = data.get("devices", []) or []
        except FileNotFoundError:
            pass
        except Exception as exc:  # noqa: BLE001
            print("[!] accounts.json не прочитан:", exc)
        self._prune()

    def _save(self):
        payload = {
            "accounts": self.accounts,
            "invites": self.invites,
            "sessions": self.sessions,
            "devices": self.devices,
        }
        tmp = self.path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)
        os.replace(tmp, self.path)
        try:
            os.chmod(self.path, 0o600)
        except OSError:
            pass

    def _prune(self):
        now = int(time.time())
        for key in list(self.sessions.keys()):
            if now - int(self.sessions[key].get("created", 0)) > SESSION_TTL:
                self.sessions.pop(key, None)

    @staticmethod
    def public(acc):
        if not acc:
            return None
        return {
            "id": acc.get("id"),
            "login": acc.get("login"),
            "name": acc.get("name") or acc.get("login"),
            "role": acc.get("role", "user"),
        }

    @staticmethod
    def public_device(dev):
        if not dev:
            return None
        return {
            "id": dev.get("id"),
            "name": dev.get("name", ""),
            "info": dev.get("info", ""),
            "created": int(dev.get("created", 0)),
            "last": int(dev.get("last", 0)),
        }

    def has_accounts(self):
        with self.lock:
            return bool(self.accounts)

    def by_login(self, login):
        login = str(login or "").strip().lower()
        with self.lock:
            for acc in self.accounts:
                if str(acc.get("login", "")).lower() == login:
                    return acc
        return None

    def by_id(self, aid):
        with self.lock:
            for acc in self.accounts:
                if acc.get("id") == aid:
                    return acc
        return None

    def create(self, login, password, name="", role="user"):
        login = str(login or "").strip()
        if not LOGIN_RE.match(login):
            raise ValueError("логин: 3–32 символа, латиница, цифры, точка, дефис или _")
        if len(str(password or "")) < 8:
            raise ValueError("пароль должен быть не короче 8 символов")
        with self.lock:
            if self.by_login(login):
                raise ValueError("такой логин уже занят")
            acc = {
                "id": "a" + uuid.uuid4().hex[:12],
                "login": login,
                "name": (str(name or "").strip() or login)[:40],
                "role": "admin" if role == "admin" else "user",
                "hash": hash_password(password),
                "created": int(time.time()),
            }
            self.accounts.append(acc)
            self._save()
            return acc

    def verify(self, login, password):
        acc = self.by_login(login)
        if not acc or acc.get("disabled"):
            return None
        if not verify_password(password, acc.get("hash", "")):
            return None
        return acc

    def set_password(self, aid, password):
        with self.lock:
            acc = self.by_id(aid)
            if not acc:
                return None
            if len(str(password or "")) < 8:
                raise ValueError("пароль должен быть не короче 8 символов")
            acc["hash"] = hash_password(password)
            self._save()
            return acc

    def new_session(self, aid, device=""):
        token = secrets.token_urlsafe(32)
        with self.lock:
            self.sessions[_token_key(token)] = {
                "account": aid,
                "created": int(time.time()),
                "device": str(device or ""),
            }
            self._prune()
            self._save()
        return token

    def session_detail(self, token):
        """Сессия вместе с привязкой к устройству: {account, device}."""
        if not token:
            return None
        with self.lock:
            sess = self.sessions.get(_token_key(token))
            if not sess:
                return None
            if time.time() - int(sess.get("created", 0)) > SESSION_TTL:
                self.sessions.pop(_token_key(token), None)
                self._save()
                return None
            acc = self.by_id(sess.get("account"))
            if not acc or acc.get("disabled"):
                return None
            return {"account": acc, "device": str(sess.get("device", "") or "")}

    def session(self, token):
        if not token:
            return None
        with self.lock:
            sess = self.sessions.get(_token_key(token))
            if not sess:
                return None
            if time.time() - int(sess.get("created", 0)) > SESSION_TTL:
                self.sessions.pop(_token_key(token), None)
                self._save()
                return None
            acc = self.by_id(sess.get("account"))
            if not acc or acc.get("disabled"):
                return None
            return acc

    def logout(self, token):
        if not token:
            return
        with self.lock:
            if self.sessions.pop(_token_key(token), None) is not None:
                self._save()

    # --- доверенные устройства ----------------------------------------

    def _find_device_locked(self, aid, device_id):
        if not device_id:
            return None
        for dev in self.devices:
            if dev.get("id") == device_id and dev.get("account") == aid:
                return dev
        return None

    def _new_device_id(self):
        existing = {d.get("id") for d in self.devices}
        while True:
            did = "d" + secrets.token_hex(6)
            if did not in existing:
                return did

    def create_or_update_device(self, aid, device_id, name, info):
        """Создаёт или обновляет устройство и ротирует его токен.

        Возвращает (device, plaintextToken); в записи хранится только hash.
        """
        name = str(name or "").strip()[:40]
        info = str(info or "").strip()[:120]
        token = secrets.token_urlsafe(32)
        now = int(time.time())
        with self.lock:
            dev = self._find_device_locked(aid, device_id)
            if dev is not None:
                if name:
                    dev["name"] = name
                if info:
                    dev["info"] = info
                dev["last"] = now
                dev["hash"] = _token_key(token)
            else:
                dev = {
                    "id": self._new_device_id(),
                    "account": aid,
                    "name": name or "Устройство",
                    "info": info,
                    "created": now,
                    "last": now,
                    "hash": _token_key(token),
                }
                self.devices.append(dev)
            self._save()
            return dict(dev), token

    def device_login(self, device_id, token):
        """Проверяет токен устройства и возвращает его аккаунт."""
        if not device_id or not token:
            return None
        key = _token_key(token)
        now = int(time.time())
        with self.lock:
            dev = None
            for item in self.devices:
                if item.get("id") == device_id:
                    dev = item
                    break
            if not dev:
                return None
            if not secrets.compare_digest(str(dev.get("hash", "")), key):
                return None
            acc = self.by_id(dev.get("account"))
            if not acc or acc.get("disabled"):
                return None
            dev["last"] = now
            self._save()
            return acc

    def list_devices(self, aid):
        with self.lock:
            out = [
                self.public_device(dev)
                for dev in self.devices
                if dev.get("account") == aid
            ]
        out.sort(key=lambda d: -int(d.get("last", 0)))
        return out

    def revoke_device(self, aid, device_id):
        with self.lock:
            dev = self._find_device_locked(aid, device_id)
            if dev is None:
                return False
            self.devices.remove(dev)
            for key in list(self.sessions.keys()):
                if self.sessions[key].get("device") == device_id:
                    self.sessions.pop(key, None)
            self._save()
            return True

    def revoke_all_devices(self, aid, keep_id=""):
        with self.lock:
            keep = self._find_device_locked(aid, keep_id)
            keep_id = keep.get("id") if keep else ""
            removed = []
            for dev in list(self.devices):
                if dev.get("account") != aid:
                    continue
                if keep_id and dev.get("id") == keep_id:
                    continue
                removed.append(dev.get("id"))
                self.devices.remove(dev)
            if not removed:
                return 0
            drop = set(removed)
            for key in list(self.sessions.keys()):
                if self.sessions[key].get("device") in drop:
                    self.sessions.pop(key, None)
            self._save()
            return len(removed)

    def create_invite(self, by_id, note=""):
        code = secrets.token_urlsafe(12)
        with self.lock:
            self.invites.append({
                "code": code,
                "created": int(time.time()),
                "by": by_id or "",
                "usedBy": "",
                "usedAt": 0,
                "note": str(note or "")[:80],
            })
            self._save()
            return code

    def invites_for(self, is_admin=True):
        with self.lock:
            out = []
            for inv in self.invites:
                out.append({
                    "code": inv.get("code"),
                    "created": inv.get("created", 0),
                    "used": bool(inv.get("usedBy")),
                    "usedBy": inv.get("usedBy", ""),
                    "note": inv.get("note", ""),
                })
            out.sort(key=lambda x: -int(x.get("created", 0)))
            return out

    def register(self, code, login, password, name=""):
        code = str(code or "").strip()
        with self.lock:
            inv = None
            for item in self.invites:
                if item.get("code") == code:
                    inv = item
                    break
            if not inv or inv.get("usedBy"):
                raise ValueError("приглашение не найдено или уже использовано")
            acc = self.create(login, password, name, "user")
            inv["usedBy"] = acc["id"]
            inv["usedAt"] = int(time.time())
            self._save()
            return acc

    def list_accounts(self):
        with self.lock:
            out = []
            for acc in self.accounts:
                out.append({
                    "id": acc.get("id"),
                    "login": acc.get("login"),
                    "name": acc.get("name"),
                    "role": acc.get("role", "user"),
                    "created": acc.get("created", 0),
                    "disabled": bool(acc.get("disabled")),
                })
            return out

    def set_disabled(self, aid, disabled):
        with self.lock:
            acc = self.by_id(aid)
            if not acc:
                return None
            acc["disabled"] = bool(disabled)
            self._save()
            return acc


# ------------------------------------------------------------------ хранилище


def chat_key(chat, cloud=None):
    """Ключ чата для состояния: cloud:<id> / phone:<id> / lan:<id>."""
    if cloud is None:
        cloud = bool(CFG and CFG.get("auth"))
    cid = str((chat or {}).get("id", ""))
    if cloud:
        return "cloud:" + cid
    if str((chat or {}).get("type") or "local") == "lan":
        return "lan:" + cid
    return "phone:" + cid


def message_preview(m):
    """Короткая строка последнего сообщения для списка чатов."""
    if not m:
        return ""
    kind = str(m.get("kind") or "text")
    if kind == "file":
        f = m.get("file") or {}
        mime = str(f.get("mime") or "")
        name = str(f.get("name") or "")
        low = name.lower()
        if mime.startswith("image/") or re.search(r"\.(png|jpe?g|gif|webp|avif|bmp|heic)$", low):
            return "фото"
        if mime.startswith("video/") or re.search(r"\.(mp4|webm|mkv|mov|3gp)$", low):
            return "видео"
        return ("файл " + name) if name else "файл"
    text = " ".join(str(m.get("text") or "").split())
    if not text:
        return "сообщение"
    return (text[:80] + "…") if len(text) > 80 else text


class ChatState:
    """Прочитанное и закрепления: data/state.json.

    Файл: {"version": 1, "owners": {owner: {"lastRead": {...}, "pins": [...]}}}.
    В облаке owner — id аккаунта, на ПК без auth — пустая строка (глобально).
    """

    def __init__(self):
        self.lock = threading.Lock()
        self.owners = {}
        self._load()

    @staticmethod
    def _clean_bucket(raw):
        out = {"lastRead": {}, "pins": []}
        if not isinstance(raw, dict):
            return out
        last_read = raw.get("lastRead")
        if isinstance(last_read, dict):
            for key, value in last_read.items():
                if not isinstance(key, str) or not key:
                    continue
                try:
                    mid = int(value)
                except (TypeError, ValueError):
                    continue
                if mid >= 0:
                    out["lastRead"][key] = mid
        pins = raw.get("pins")
        if isinstance(pins, list):
            seen = set()
            for key in pins:
                if isinstance(key, str) and key and key not in seen:
                    seen.add(key)
                    out["pins"].append(key)
        return out

    def _load(self):
        try:
            with open(STATE_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
        except FileNotFoundError:
            return
        except Exception as exc:  # noqa: BLE001
            print("[!] состояние прочитано не полностью:", exc)
            return
        owners = data.get("owners") if isinstance(data, dict) else None
        if not isinstance(owners, dict):
            # совместимость: плоский {owner: {...}} или сразу {lastRead, pins}
            owners = data if isinstance(data, dict) else {}
            if "lastRead" in owners or "pins" in owners:
                owners = {"": owners}
        for owner, raw in owners.items():
            if isinstance(owner, str):
                self.owners[owner] = self._clean_bucket(raw)

    def _save_locked(self):
        payload = {"version": 1, "owners": self.owners}
        tmp = STATE_PATH + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False)
        os.replace(tmp, STATE_PATH)

    def get(self, owner=""):
        with self.lock:
            bucket = self.owners.get(owner) or {"lastRead": {}, "pins": []}
            return {
                "lastRead": dict(bucket.get("lastRead") or {}),
                "pins": list(bucket.get("pins") or []),
            }

    def update(self, owner="", last_read=None, pins=None):
        """Слить lastRead и/или заменить pins. Возвращает новое состояние."""
        with self.lock:
            bucket = self.owners.get(owner)
            if bucket is None:
                bucket = {"lastRead": {}, "pins": []}
                self.owners[owner] = bucket
            if isinstance(last_read, dict):
                for key, mid in last_read.items():
                    bucket["lastRead"][key] = int(mid)
            if isinstance(pins, list):
                bucket["pins"] = list(pins)
            self._save_locked()
            return {
                "lastRead": dict(bucket["lastRead"]),
                "pins": list(bucket["pins"]),
            }


class Store:
    """Чаты и сообщения в памяти + на диске (data/messages.json)."""

    def __init__(self):
        self.cond = threading.Condition()
        self.chats = []
        self.messages = []
        self.seq = 0
        self.epoch = 1
        self.deleted = []
        os.makedirs(FILES_DIR, exist_ok=True)
        self._load()
        if not self.chats and not (CFG and CFG.get("auth")):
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

    def chat_list(self, owner=""):
        cloud = bool(CFG and CFG.get("auth"))
        state = STATE.get(owner) if STATE else {"lastRead": {}, "pins": []}
        last_read = state.get("lastRead") or {}
        pins = set(state.get("pins") or [])
        with self.cond:
            out = []
            for c in self.chats:
                if owner and c.get("owner") != owner:
                    continue
                msgs = [m for m in self.messages if m.get("chat") == c["id"]]
                vis = [m for m in msgs if not m.get("hidden")]
                last = max([int(m.get("ts", 0)) for m in vis], default=0)
                last_msg = None
                last_id = 0
                for m in vis:
                    mid = int(m.get("id", 0))
                    if mid >= last_id:
                        last_id = mid
                        last_msg = m
                key = chat_key(c, cloud)
                # нет ключа в lastRead (старый чат) — непрочитанных не показываем
                mark = last_read.get(key)
                unread = 0 if mark is None else sum(
                    1 for m in vis if int(m.get("id", 0)) > int(mark)
                )
                out.append(
                    {
                        "id": c["id"],
                        "name": c.get("name", "Чат"),
                        "created": int(c.get("created", 0)),
                        "last": last,
                        "lastId": last_id,
                        "lastText": message_preview(last_msg),
                        "count": len(vis),
                        "kind": c.get("kind", ""),
                        "type": c.get("type", ""),
                        "locked": bool(c.get("password_hash")),
                        "key": key,
                        "unread": unread,
                        "pinned": key in pins,
                    }
                )
            out.sort(key=lambda x: -(x["last"] or x["created"]))
            return out

    def get_chat(self, cid, owner=""):
        with self.cond:
            for c in self.chats:
                if c["id"] == cid and (not owner or c.get("owner") == owner):
                    return dict(c)
        return None

    def add_chat(self, name, owner="", kind="", chat_type="", password=""):
        with self.cond:
            ctype = str(chat_type or "").strip()[:10]
            if ctype not in ("local", "lan"):
                ctype = "local"
            pwd = str(password or "").strip()
            chat = {
                "id": "c" + uuid.uuid4().hex[:10],
                "name": (str(name or "").strip() or "Новый чат")[:60],
                "created": int(time.time() * 1000),
                "owner": owner or "",
                "kind": (str(kind or "").strip())[:20],
                "type": ctype,
                "password_hash": hash_password(pwd) if pwd else "",
            }
            self.chats.append(chat)
            self.epoch += 1
            self._save_locked()
            self.cond.notify_all()
            return dict(chat)

    def lan_chat_list(self):
        with self.cond:
            out = []
            for c in self.chats:
                if c.get("type") != "lan":
                    continue
                msgs = [m for m in self.messages if m.get("chat") == c["id"]]
                out.append({
                    "id": c["id"],
                    "name": c.get("name", "Локальный чат"),
                    "created": int(c.get("created", 0)),
                    "last": max([int(m.get("ts", 0)) for m in msgs], default=0),
                    "count": len(msgs),
                    "type": "lan",
                    "locked": bool(c.get("password_hash")),
                })
            out.sort(key=lambda x: -(x["last"] or x["created"]))
            return out

    def check_chat_password(self, cid, password=""):
        with self.cond:
            for c in self.chats:
                if c["id"] != cid or c.get("type") != "lan":
                    continue
                stored = c.get("password_hash", "")
                return True if not stored else verify_password(str(password or ""), stored)
        return False

    def rename_chat(self, cid, name, owner=""):
        with self.cond:
            for c in self.chats:
                if c["id"] == cid and (not owner or c.get("owner") == owner):
                    c["name"] = (str(name or "").strip() or c["name"])[:60]
                    self.epoch += 1
                    self._save_locked()
                    self.cond.notify_all()
                    return dict(c)
        return None

    def delete_chat(self, cid, owner=""):
        with self.cond:
            chat = None
            for c in list(self.chats):
                if c["id"] == cid and (not owner or c.get("owner") == owner):
                    chat = c
                    self.chats.remove(c)
                    break
            if chat is None:
                return None
            removed = [m for m in self.messages if m.get("chat") == cid]
            self.messages = [m for m in self.messages if m.get("chat") != cid]
            if not self.chats and not owner:
                self.chats = [{"id": "main", "name": "Общий чат", "created": int(time.time() * 1000)}]
            self.epoch += 1
            self._save_locked()
            self.cond.notify_all()
            return removed

    def ensure_token(self, cid, owner=""):
        """Новое одноразовое приглашение в чат."""
        with self.cond:
            for c in self.chats:
                if c["id"] == cid and (not owner or c.get("owner") == owner):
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

    def guests(self, cid, owner=""):
        now = int(time.time() * 1000)
        out = []
        with self.cond:
            for c in self.chats:
                if c["id"] != cid or (owner and c.get("owner") != owner):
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

    def remove_guest(self, cid, device_id, owner=""):
        with self.cond:
            for c in self.chats:
                if c["id"] != cid or (owner and c.get("owner") != owner):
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

    def poll(self, since, epoch, timeout, chat="main", owner=""):
        if owner and not self.get_chat(chat, owner):
            return self.epoch, []
        with self.cond:
            if epoch != self.epoch:
                return self.epoch, [m for m in self.messages if m.get("chat") == chat]
            mine = [m for m in self.messages if m.get("chat") == chat]
            if (not mine or mine[-1]["id"] <= since) and timeout > 0:
                self.cond.wait(timeout)
            return self.epoch, [m for m in self.messages if m.get("chat") == chat and m["id"] > since]

    def sync(self, since, owner=""):
        """5.90: изменения по всем чатам владельца за один запрос."""
        with self.cond:
            vis = [m for m in self.messages if not m.get("hidden")]
            last = max([int(m.get("id", 0)) for m in vis], default=0)
            out = []
            if since < last:
                allowed = None
                if owner:
                    allowed = {c["id"] for c in self.chats if c.get("owner") == owner}
                for m in vis:
                    mid = int(m.get("id", 0))
                    if mid <= since:
                        continue
                    if allowed is not None and m.get("chat") not in allowed:
                        continue
                    out.append(m)
                out.sort(key=lambda x: int(x.get("id", 0)))
                out = out[:300]
            return last, out

    def get(self, mid):
        with self.cond:
            for m in self.messages:
                if m["id"] == mid:
                    return m
        return None

    def edit_message(self, mid, text):
        with self.cond:
            for m in self.messages:
                if m["id"] != mid:
                    continue
                m["text"] = str(text or "")[:MAX_TEXT]
                m["edited"] = int(time.time() * 1000)
                self.epoch += 1
                self._save_locked()
                self.cond.notify_all()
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
                try:
                    self.deleted.append(int(found.get("id", 0)))
                    self.deleted = self.deleted[-500:]
                except Exception:
                    pass
                self._save_locked()
            return found

    def deleted_ids(self, limit=500):
        with self.cond:
            return list(self.deleted[-limit:])

    def clear(self, chat=None):
        with self.cond:
            if chat:
                old = [m for m in self.messages if m.get("chat") == chat]
                self.messages = [m for m in self.messages if m.get("chat") != chat]
            else:
                old = list(self.messages)
                self.messages = []
            try:
                self.deleted.extend(int(m.get("id", 0)) for m in old)
                self.deleted = self.deleted[-500:]
            except Exception:
                pass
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
ACCOUNTS = None
STATE = None
LOGIN_FAILS = {}
LOGIN_LOCK = threading.Lock()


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
            "Content-Type, Authorization, X-Device-Id, X-Device-Name, X-Device-Info, X-Token, X-Pin",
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

    def _client_addr(self):
        """Реальный IP за nginx (X-Real-IP доверяем только локальному прокси)."""
        if self._is_local():
            real = (self.headers.get("X-Real-IP", "") or "").strip()
            if not real:
                fwd = self.headers.get("X-Forwarded-For", "") or ""
                real = fwd.split(",")[0].strip()
            if real:
                return real[:60]
        return self.client_address[0]

    # --- аккаунты -------------------------------------------------------

    def _cookie_token(self):
        raw = self.headers.get("Cookie", "")
        if not raw:
            return ""
        try:
            cookie = SimpleCookie()
            cookie.load(raw)
            morsel = cookie.get("cl_session")
            return morsel.value if morsel else ""
        except Exception:  # noqa: BLE001
            return ""

    def _bearer_token(self):
        raw = self.headers.get("Authorization", "")
        if raw.lower().startswith("bearer "):
            return raw[7:].strip()
        return ""

    def _auth_tokens(self):
        tokens = [self._bearer_token()]
        try:
            tokens.append((parse_qs(urlsplit(self.path).query).get("atoken") or [""])[0])
        except Exception:  # noqa: BLE001
            pass
        tokens.append(self._cookie_token())
        return [token for token in tokens if token]

    def _current_account(self):
        if not CFG.get("auth") or ACCOUNTS is None:
            return None
        for token in self._auth_tokens():
            acc = ACCOUNTS.session(token)
            if acc:
                return acc
        return None

    def _current_session(self):
        """Текущая сессия: {token, account, device} или None."""
        if not CFG.get("auth") or ACCOUNTS is None:
            return None
        for token in self._auth_tokens():
            detail = ACCOUNTS.session_detail(token)
            if detail:
                return {"token": token, "account": detail["account"],
                        "device": detail.get("device", "")}
        return None

    def _account_id(self):
        acc = getattr(self, "account", None)
        return acc["id"] if acc else ""

    def _state_key_allowed(self, key, owner):
        """Ключ состояния относится к чату, доступному текущему владельцу."""
        if not isinstance(key, str) or ":" not in key:
            return False
        prefix, cid = key.split(":", 1)
        if not cid:
            return False
        if CFG.get("auth"):
            if prefix != "cloud" or not owner:
                return False
            return STORE.get_chat(cid, owner) is not None
        chat = STORE.get_chat(cid, "")
        if not chat:
            return False
        ctype = str(chat.get("type") or "local")
        if prefix == "phone":
            return ctype != "lan"
        if prefix == "lan":
            return ctype == "lan"
        return False

    def _auth_guard(self, path, method):
        self.account = None
        if not CFG.get("auth") or ACCOUNTS is None:
            return None
        if getattr(self, "guest", None):
            return None
        if path.startswith("/api/auth/"):
            return None
        if not (path.startswith("/api/") or path.startswith("/files/")):
            return None
        acc = self._current_account()
        if acc:
            self.account = acc
            return acc
        self._err(401, "нужен вход")
        return "deny"

    def _set_session_cookie(self, token):
        secure = self.headers.get("X-Forwarded-Proto", "").lower() == "https"
        value = "cl_session=%s; Path=/; HttpOnly; SameSite=Lax; Max-Age=%d" % (token, SESSION_TTL)
        if secure:
            value += "; Secure"
        self._extra_headers = getattr(self, "_extra_headers", [])
        self._extra_headers.append(("Set-Cookie", value))

    def _clear_session_cookie(self):
        self._extra_headers = getattr(self, "_extra_headers", [])
        self._extra_headers.append(
            ("Set-Cookie", "cl_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0")
        )

    def _login_response(self, acc, device=""):
        token = ACCOUNTS.new_session(acc["id"], device=device)
        self._set_session_cookie(token)
        return self._json({"ok": True, "token": token, "account": Accounts.public(acc)})

    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for name, value in getattr(self, "_extra_headers", []):
            self.send_header(name, value)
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
        elif path == "/api/sync" and method == "GET":
            allowed = True
        elif path.startswith("/api/messages/") and method == "DELETE":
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

    def _ui_ok(self):
        if CFG.get("auth"):
            acc = self._current_account()
            return bool(acc and acc.get("role") == "admin")
        return self._pin_ok()

    def _serve_handoff(self, name):
        name = os.path.basename(name or "")
        path = os.path.join(HANDOFF_DIR, name)
        if not name or not os.path.isfile(path):
            return self._err(404, "нет файла")
        try:
            size = os.path.getsize(path)
            self.send_response(200)
            self.send_header("Content-Type", "application/x-rar-compressed")
            self.send_header("Content-Length", str(size))
            self.send_header("Content-Disposition",
                             'attachment; filename="%s"' % name.replace('"', ""))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            with open(path, "rb") as f:
                while True:
                    chunk = f.read(65536)
                    if not chunk:
                        break
                    self.wfile.write(chunk)
        except Exception as exc:  # noqa: BLE001
            try:
                self._err(500, "handoff: %s" % exc)
            except Exception:  # noqa: BLE001
                pass

    def _route_get(self, head=False):
        self._extra_headers = []
        url = urlsplit(self.path)
        path = url.path
        qs = parse_qs(url.query)
        if path.startswith("/handoff/"):
            return self._serve_handoff(path[len("/handoff/"):])
        if self._guest_guard(path, "GET") == "deny":
            return
        if self._auth_guard(path, "GET") == "deny":
            return

        if path == "/api/ui-templates":
            if not self._ui_ok():
                return self._err(403, "только администратор")
            scope = (qs.get("scope") or ["web"])[0]
            with UI_LOCK:
                data = _ui_load()
            tpls = [t for t in data.get("templates", []) if t.get("scope") == scope]
            active = data.get("active", {}).get(scope, 0)
            return self._json({"templates": tpls, "active": active})

        if path == "/api/server/memory":
            if CFG.get("auth"):
                acc = self._current_account()
                if not acc or acc.get("role") != "admin":
                    return self._err(403, "только администратор")
            elif not self._pin_ok():
                return self._err(401, "нужен PIN")
            try:
                return self._json(server_memory())
            except Exception as exc:  # noqa: BLE001
                return self._err(500, "память: %s" % exc)

        if path == "/api/server-status":
            if CFG.get("auth"):
                acc = self._current_account()
                if not acc or acc.get("role") != "admin":
                    return self._err(403, "только администратор")
            elif not self._pin_ok():
                return self._err(401, "нужен PIN")
            try:
                return self._json(server_status())
            except Exception as exc:  # noqa: BLE001
                return self._err(500, "статус: %s" % exc)

        if path == "/api/auth/me":
            if not CFG.get("auth"):
                return self._json({"auth": False, "account": None})
            acc = self._current_account()
            if not acc:
                return self._err(401, "нужен вход")
            self.account = acc
            return self._json({"account": Accounts.public(acc), "auth": True})

        if path == "/api/lan/chats":
            if CFG.get("auth"):
                return self._err(404, "не найдено")
            return self._json({"chats": STORE.lan_chat_list()})

        if path == "/api/admin/invites":
            if not getattr(self, "account", None) or self.account.get("role") != "admin":
                return self._err(403, "только для администратора")
            return self._json({"invites": ACCOUNTS.invites_for()})

        if path == "/api/admin/accounts":
            if not getattr(self, "account", None) or self.account.get("role") != "admin":
                return self._err(403, "только для администратора")
            return self._json({"accounts": ACCOUNTS.list_accounts()})

        if path == "/api/devices":
            acc = getattr(self, "account", None)
            if not acc:
                return self._err(401, "нужен вход")
            cur = self._current_session()
            current_id = cur.get("device", "") if cur else ""
            devices = ACCOUNTS.list_devices(acc["id"])
            for dev in devices:
                dev["current"] = bool(current_id) and dev.get("id") == current_id
            return self._json({"devices": devices})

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
                "cloud": bool(CFG.get("auth")),
                "account": Accounts.public(getattr(self, "account", None)),
            }
            if g:
                info["role"] = "guest"
                info["chat"] = {"id": g["id"], "name": g["name"]}
            else:
                info["role"] = "host"
            return self._json(info)

        if path == "/api/sync":
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            try:
                since = int(qs.get("since", ["0"])[0] or 0)
            except ValueError:
                since = 0
            owner = self._account_id()
            g = getattr(self, "guest", None)
            if g:
                last, msgs = STORE.sync(since, "")
                msgs = [m for m in msgs if m.get("chat") == g["id"]]
                return self._json({"epoch": STORE.epoch, "last": last, "messages": msgs,
                                   "chats": [], "deleted": STORE.deleted_ids()})
            if CFG.get("auth") and not owner:
                return self._err(401, "нужен вход")
            last, msgs = STORE.sync(since, owner)
            return self._json({"epoch": STORE.epoch, "last": last, "messages": msgs,
                               "chats": STORE.chat_list(owner),
                               "deleted": STORE.deleted_ids()})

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
            owner = self._account_id()
            chat = (getattr(self, "guest", None)["id"] if getattr(self, "guest", None)
                    else (qs.get("chat") or [""])[0])
            if not chat and not CFG.get("auth"):
                chat = "main"
            if not chat:
                return self._err(400, "не указан чат")
            if owner and not STORE.get_chat(chat, owner):
                return self._err(404, "нет такого чата")
            epoch, msgs = STORE.poll(since, epoch, wait, chat, owner)
            last = max([int(m.get("id", 0)) for m in msgs], default=since)
            return self._json({"epoch": epoch, "last": last, "messages": msgs,
                               "deleted": STORE.deleted_ids()})

        if path == "/api/state":
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            owner = self._account_id()
            if CFG.get("auth") and not owner:
                return self._err(401, "нужен вход")
            return self._json(STATE.get(owner))

        if path == "/api/chats":
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            g = getattr(self, "guest", None)
            owner = self._account_id()
            chats = STORE.chat_list(owner)
            if g:
                chats = [c for c in chats if c["id"] == g["id"]]
            return self._json({"chats": chats})

        if path.startswith("/api/chats/") and path.endswith("/guests"):
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            cid = unquote(path[len("/api/chats/"):-len("/guests")])
            owner = self._account_id()
            if owner and not STORE.get_chat(cid, owner):
                return self._err(404, "нет такого чата")
            return self._json({"guests": STORE.guests(cid, owner)})

        if path == "/api/notes":
            if CFG.get("auth"):
                return self._err(403, "заметки доступны только на телефоне")
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            return self._json({"notes": NOTES.meta()})

        if path == "/api/notes/export":
            if CFG.get("auth"):
                return self._err(403, "заметки доступны только на телефоне")
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            return self._json({"notes": NOTES.export()})

        if path.startswith("/api/notes/") and len(path) > 11:
            if CFG.get("auth"):
                return self._err(403, "заметки доступны только на телефоне")
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            nid = Notes.clean_id(unquote(path[11:].split("/")[0]))
            note = NOTES.get(nid) if nid else None
            if not note:
                return self._err(404, "заметка не найдена")
            return self._json(note)

        if path == "/api/sync/ask":
            if CFG.get("auth"):
                return self._err(403, "синхронизация заметок доступна только в локальной сети")
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            return self._json(SYNC.consume())

        if path.startswith("/files/") and len(path) > 7:
            return self._serve_file(path[7:], inline=qs.get("inline", ["0"])[0] == "1", head=head, thumb=qs.get("thumb", ["0"])[0] == "1")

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

    def _serve_file(self, raw_id, inline=False, head=False, thumb=False):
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
        owner = self._account_id()
        if owner and not STORE.get_chat(msg.get("chat", ""), owner):
            return self._err(404, "файл не найден")
        info = msg.get("file") or {}
        path = os.path.join(FILES_DIR, info.get("stored", ""))
        if not info.get("stored") or not os.path.isfile(path):
            return self._err(404, "файл удалён с диска")
        name = info.get("name") or os.path.basename(path)
        ctype = info.get("mime") or "application/octet-stream"
        if thumb and ctype.startswith("image/"):
            tp = path + ".thumb.jpg"
            try:
                if not os.path.isfile(tp):
                    from PIL import Image
                    im = Image.open(path)
                    im.thumbnail((480, 480))
                    if im.mode not in ("RGB", "L"):
                        im = im.convert("RGB")
                    im.save(tp, "JPEG", quality=70, optimize=True)
                data = open(tp, "rb").read()
                self.send_response(200)
                self.send_header("Content-Type", "image/jpeg")
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "public, max-age=31536000, immutable")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.end_headers()
                if not head:
                    self.wfile.write(data)
                return
            except Exception:
                pass
        if thumb and ctype.startswith("video/"):
            tp = video_poster(path)
            if tp:
                try:
                    data = open(tp, "rb").read()
                    self.send_response(200)
                    self.send_header("Content-Type", "image/jpeg")
                    self.send_header("Content-Length", str(len(data)))
                    self.send_header("Cache-Control", "public, max-age=31536000, immutable")
                    self.send_header("X-Content-Type-Options", "nosniff")
                    self.end_headers()
                    if not head:
                        self.wfile.write(data)
                    return
                except OSError:
                    pass
        size = os.path.getsize(path)
        disp = "inline" if inline else "attachment"
        ascii_name = re.sub(r'[^A-Za-z0-9._-]', "_", name) or "file"
        cache = "public, max-age=31536000, immutable"

        # Range нужен видеоплеерам: без него браузер тянет файл целиком,
        # а seek по большому видео с ПК/облака невозможен.
        start, end = 0, size - 1
        code = 200
        range_header = self.headers.get("Range")
        if range_header:
            parsed = parse_byte_range(range_header, size)
            if parsed is None:
                self.send_response(416)
                self.send_header("Content-Range", "bytes */%d" % size)
                self.send_header("Content-Length", "0")
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                return
            start, end = parsed
            code = 206

        length = max(0, end - start + 1)
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header(
            "Content-Disposition",
            '%s; filename="%s"; filename*=UTF-8\'\'%s' % (disp, ascii_name, quote(name)),
        )
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", cache)
        if code == 206:
            self.send_header("Content-Range", "bytes %d-%d/%d" % (start, end, size))
        self.end_headers()
        if head or length <= 0:
            return
        try:
            with open(path, "rb") as f:
                f.seek(start)
                remaining = length
                while remaining > 0:
                    chunk = f.read(min(64 * 1024, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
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
        self._extra_headers = []
        path = urlsplit(self.path).path
        qs = parse_qs(urlsplit(self.path).query)
        if self._guest_guard(path, "POST") == "deny":
            return
        if self._auth_guard(path, "POST") == "deny":
            return

        if path == "/api/ui-templates":
            if not self._ui_ok():
                return self._err(403, "только администратор")
            data = self._read_json() or {}
            scope = str(data.get("scope") or "web")[:12]
            name = str(data.get("name") or "Без названия")[:80]
            values = data.get("values")
            if not isinstance(values, dict):
                values = {}
            activate = bool(data.get("activate", True))
            with UI_LOCK:
                store = _ui_load()
                tid = int(data.get("id") or 0)
                found = None
                for t in store.get("templates", []):
                    if int(t.get("id", 0)) == tid:
                        found = t
                        break
                if found:
                    found["name"] = name
                    found["values"] = values
                    found["updated"] = int(time.time() * 1000)
                else:
                    tid = int(store.get("next", 1))
                    store["next"] = tid + 1
                    found = {"id": tid, "name": name, "scope": scope,
                             "values": values, "updated": int(time.time() * 1000)}
                    store.setdefault("templates", []).append(found)
                if activate:
                    store.setdefault("active", {})[scope] = tid
                _ui_save(store)
            return self._json(found)

        if path == "/api/ui-templates/activate":
            if not self._ui_ok():
                return self._err(403, "только администратор")
            data = self._read_json() or {}
            scope = str(data.get("scope") or "web")[:12]
            tid = int(data.get("id") or 0)
            with UI_LOCK:
                store = _ui_load()
                if tid:
                    found = None
                    for t in store.get("templates", []):
                        if int(t.get("id", 0)) == tid:
                            found = t
                            break
                    if not found:
                        return self._err(404, "шаблон не найден")
                    scope = str(found.get("scope") or scope)
                    store.setdefault("active", {})[scope] = tid
                else:
                    store.setdefault("active", {}).pop(scope, None)
                _ui_save(store)
            return self._json({"ok": True, "active": tid})

        if path == "/api/lan/join":
            if CFG.get("auth"):
                return self._err(404, "не найдено")
            data = self._read_json(64 * 1024) or {}
            cid = str(data.get("id") or "").strip()
            pwd = str(data.get("password") or "")
            if not cid:
                return self._err(400, "не указан чат")
            if not STORE.check_chat_password(cid, pwd):
                return self._err(403, "неверный пароль")
            tok = STORE.ensure_token(cid, "")
            chat = STORE.get_chat(cid, "")
            if not tok or not chat:
                return self._err(404, "чат не найден")
            return self._json({"token": tok, "chat": {"id": cid, "name": chat.get("name", "Локальный чат")}})

        if path == "/api/auth/login":
            ip = self._client_addr()
            with LOGIN_LOCK:
                rec = LOGIN_FAILS.get(ip)
                if rec and rec[0] >= 5 and time.time() < rec[1]:
                    return self._err(429, "слишком много попыток, подождите 5 минут")
            data = self._read_json(64 * 1024) or {}
            acc = ACCOUNTS.verify(data.get("login", ""), data.get("password", ""))
            if not acc:
                with LOGIN_LOCK:
                    count, until = LOGIN_FAILS.get(ip, (0, 0.0))
                    if time.time() >= until:
                        count = 0
                    count += 1
                    LOGIN_FAILS[ip] = (count, time.time() + 300 if count >= 5 else until)
                return self._err(401, "неверный логин или пароль")
            with LOGIN_LOCK:
                LOGIN_FAILS.pop(ip, None)
            return self._login_response(acc)

        if path == "/api/auth/register":
            data = self._read_json(64 * 1024) or {}
            try:
                acc = ACCOUNTS.register(
                    data.get("invite", ""), data.get("login", ""),
                    data.get("password", ""), data.get("name", ""),
                )
            except ValueError as exc:
                return self._err(400, str(exc))
            STORE.add_chat("Мой чат", acc["id"])
            return self._login_response(acc)

        if path == "/api/auth/logout":
            token = self._cookie_token() or self._bearer_token()
            ACCOUNTS.logout(token)
            self._clear_session_cookie()
            return self._json({"ok": True})

        if path == "/api/auth/device-login":
            data = self._read_json(64 * 1024) or {}
            acc = ACCOUNTS.device_login(
                str(data.get("id") or ""), str(data.get("token") or "")
            )
            if not acc:
                return self._err(401, "устройство не авторизовано")
            return self._login_response(acc, device=str(data.get("id") or ""))

        if path == "/api/devices":
            acc = getattr(self, "account", None)
            if not acc:
                return self._err(401, "нужен вход")
            data = self._read_json(64 * 1024) or {}
            dev, plain = ACCOUNTS.create_or_update_device(
                acc["id"], str(data.get("id") or ""),
                data.get("name", ""), data.get("info", ""),
            )
            session = ACCOUNTS.new_session(acc["id"], device=dev["id"])
            self._set_session_cookie(session)
            return self._json({
                "ok": True,
                "device": Accounts.public_device(dev),
                "token": plain,
                "session": session,
            })

        if path == "/api/auth/password":
            acc = self._current_account()
            if not acc:
                return self._err(401, "нужен вход")
            data = self._read_json(64 * 1024) or {}
            if not ACCOUNTS.verify(acc["login"], data.get("old", "")):
                return self._err(403, "старый пароль неверен")
            try:
                ACCOUNTS.set_password(acc["id"], data.get("new", ""))
            except ValueError as exc:
                return self._err(400, str(exc))
            return self._json({"ok": True})

        if path == "/api/admin/invites":
            if not getattr(self, "account", None) or self.account.get("role") != "admin":
                return self._err(403, "только для администратора")
            data = self._read_json(64 * 1024) or {}
            code = ACCOUNTS.create_invite(self.account["id"], data.get("note", ""))
            base = str(CFG.get("public_url") or "").strip().rstrip("/")
            if not base:
                proto = self.headers.get("X-Forwarded-Proto", "http")
                base = "%s://%s" % (proto, self.headers.get("Host", "localhost"))
            return self._json({"code": code, "url": base + "/?invite=" + quote(code)})

        if path.startswith("/api/admin/accounts/"):
            if not getattr(self, "account", None) or self.account.get("role") != "admin":
                return self._err(403, "только для администратора")
            rest = path[len("/api/admin/accounts/"):]
            aid = unquote(rest.split("/")[0])
            data = self._read_json(64 * 1024) or {}
            if not ACCOUNTS.set_disabled(aid, bool(data.get("disabled"))):
                return self._err(404, "аккаунт не найден")
            return self._json({"ok": True})

        if path.startswith("/api/chats/") and path.endswith("/share"):
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            cid = unquote(path[len("/api/chats/"):-len("/share")])
            tok = STORE.ensure_token(cid, self._account_id())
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
            meta = data.get("meta")
            if isinstance(meta, dict):
                keys = ("kind", "state", "cost", "in", "out", "ms", "model",
                        "reasoning", "tools", "statusId", "title", "options")
                meta = {k: meta.get(k) for k in keys if k in meta}
                if isinstance(meta.get("reasoning"), str):
                    meta["reasoning"] = meta["reasoning"][:6000]
                if isinstance(meta.get("tools"), list):
                    meta["tools"] = [str(x)[:40] for x in meta["tools"][:20]]
                if isinstance(meta.get("options"), list):
                    meta["options"] = [str(x)[:200] for x in meta["options"][:12]]
                if isinstance(meta.get("title"), str):
                    meta["title"] = meta["title"][:200]
                if isinstance(meta.get("model"), str):
                    meta["model"] = meta["model"][:60]
            else:
                meta = None
            reply = data.get("reply")
            if isinstance(reply, dict):
                reply = {
                    "id": reply.get("id"),
                    "from": str(reply.get("from") or "")[:40],
                    "text": str(reply.get("text") or "")[:160],
                    "kind": str(reply.get("kind") or "text")[:12],
                }
            else:
                reply = None
            owner = self._account_id()
            if getattr(self, "guest", None):
                chat = self.guest["id"]
            else:
                chat = str(data.get("chat") or ("" if CFG.get("auth") else "main"))
                if not chat:
                    return self._err(400, "не указан чат")
                if not STORE.get_chat(chat, owner):
                    if CFG.get("auth"):
                        return self._err(404, "нет такого чата")
                    chat = "main"
            entry = {
                "chat": chat,
                "ts": int(time.time() * 1000),
                "kind": "text",
                "text": text,
                "from": self._client_name(),
                "fromId": self._client_id(),
                "fromInfo": self._from_info(),
            }
            if meta:
                entry["meta"] = meta
            if reply:
                entry["reply"] = reply
            msg = STORE.add(entry)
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
            owner = self._account_id()
            if owner:
                if not chat or not STORE.get_chat(chat, owner):
                    return self._err(404, "нет такого чата")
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
            chat = STORE.add_chat(
                data.get("name"), self._account_id(), str(data.get("kind") or "")[:20],
                str(data.get("type") or "")[:10], str(data.get("password") or "")
            )
            print("[%s] новый чат: %s" % (time.strftime("%H:%M"), chat["name"]))
            return self._json(chat)

        if path == "/api/open-folder":
            if CFG.get("auth"):
                return self._err(403, "недоступно в облаке")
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
            if CFG.get("auth"):
                return self._err(403, "заметки доступны только на телефоне")
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            data = self._read_json()
            if not isinstance(data, dict):
                return self._err(400, "плохой JSON")
            note = NOTES.put(data)
            print("[%s] заметка создана: %s" % (time.strftime("%H:%M"), note["title"][:60]))
            return self._json(note)

        if path == "/api/notes/import":
            if CFG.get("auth"):
                return self._err(403, "заметки доступны только на телефоне")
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
            if CFG.get("auth"):
                return self._err(403, "синхронизация заметок доступна только в локальной сети")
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
        owner = self._account_id()
        if getattr(self, "guest", None):
            chat = self.guest["id"]
        else:
            chat = (qs.get("chat") or [""])[0] or ("" if CFG.get("auth") else "main")
            if not chat:
                return self._err(400, "не указан чат")
            if not STORE.get_chat(chat, owner):
                if CFG.get("auth"):
                    return self._err(404, "нет такого чата")
                chat = "main"
        name = (qs.get("name") or [""])[0]
        try:
            name = unquote(name)
        except Exception:  # noqa: BLE001
            pass
        name = os.path.basename(name.replace("\\", "/")).strip() or "file"
        name = name[:180]
        caption = (qs.get("caption") or [""])[0]
        try:
            caption = unquote(caption)
        except Exception:  # noqa: BLE001
            pass
        caption = str(caption or "")[:MAX_TEXT]
        raw_limit_mb = int(CFG.get("max_upload_mb", 4096))
        cloud = bool(CFG.get("auth"))
        # в облаке жёсткий потолок 300 МБ; локальный сервер не ограничиваем им
        limit_mb = min(raw_limit_mb, CLOUD_MAX_UPLOAD_MB) if cloud else raw_limit_mb
        limit = limit_mb * 1024 * 1024
        length = self._body(limit)
        if length is None:
            try:
                declared = int(self.headers.get("Content-Length", "0") or 0)
            except ValueError:
                declared = 0
            if cloud and declared > limit:
                return self._err(
                    413, "в облако можно отправлять файлы до %d МБ" % limit_mb
                )
            return self._err(413, "файл пустой или больше лимита (%s МБ)" % raw_limit_mb)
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
        name, mime, length = compress_uploaded_photo(final, name, mime, length)
        msg = STORE.add(
            {
                "ts": int(time.time() * 1000),
                "kind": "file",
                "chat": chat,
                "from": self._client_name(),
                "fromId": self._client_id(),
                "fromInfo": self._from_info(),
                "text": caption,
                "file": {
                    "name": name,
                    "size": length,
                    "mime": mime,
                    "stored": stored,
                },
            }
        )
        print("[%s] %s: файл %s (%s)" % (time.strftime("%H:%M"), msg["from"], name, human_size(length)))
        if (mime or "").startswith("video/"):
            try:
                threading.Thread(target=video_poster, args=(final,), daemon=True).start()
            except Exception as exc:  # noqa: BLE001
                print("[!] poster start:", exc)
        if (mime or "").startswith("audio/"):
            try:
                threading.Thread(
                    target=transcribe_and_post,
                    args=(chat, msg.get("id"), final, name),
                    daemon=True,
                ).start()
            except Exception as exc:  # noqa: BLE001
                print("[!] stt start:", exc)
        return self._json(msg)

    # --- PUT -------------------------------------------------------------

    def _route_put(self):
        self._extra_headers = []
        path = urlsplit(self.path).path
        if self._guest_guard(path, "PUT") == "deny":
            return
        if self._auth_guard(path, "PUT") == "deny":
            return
        if path == "/api/upload":
            return self._do_upload()
        if path.startswith("/api/messages/"):
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            try:
                mid = int(unquote(path[len("/api/messages/"):].split("/")[0]))
            except ValueError:
                return self._err(400, "плохой id")
            data = self._read_json()
            if not isinstance(data, dict):
                return self._err(400, "плохой JSON")
            text = str(data.get("text") or "").strip()
            if not text:
                return self._err(400, "пустое сообщение")
            msg = STORE.edit_message(mid, text)
            if not msg:
                return self._err(404, "сообщение не найдено")
            return self._json(msg)
        if path.startswith("/api/chats/"):
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            cid = unquote(path[11:].split("/")[0])
            data = self._read_json()
            if not isinstance(data, dict):
                return self._err(400, "плохой JSON")
            chat = STORE.rename_chat(cid, data.get("name"), self._account_id())
            if not chat:
                return self._err(404, "нет такого чата")
            return self._json(chat)
        if path == "/api/state":
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            data = self._read_json(256 * 1024)
            if not isinstance(data, dict):
                return self._err(400, "плохой JSON")
            owner = self._account_id()
            if CFG.get("auth") and not owner:
                return self._err(401, "нужен вход")
            last_read = {}
            raw_read = data.get("lastRead")
            if isinstance(raw_read, dict):
                for key, value in raw_read.items():
                    if not self._state_key_allowed(key, owner):
                        continue
                    try:
                        mid = int(value)
                    except (TypeError, ValueError):
                        continue
                    if mid >= 0:
                        last_read[key] = mid
            pins = None
            raw_pins = data.get("pins")
            if isinstance(raw_pins, list):
                pins = []
                seen = set()
                for key in raw_pins:
                    if not isinstance(key, str) or key in seen:
                        continue
                    if not self._state_key_allowed(key, owner):
                        continue
                    seen.add(key)
                    pins.append(key)
            return self._json(STATE.update(owner, last_read, pins))
        if not path.startswith("/api/notes/"):
            return self._err(404, "не найдено")
        if CFG.get("auth"):
            return self._err(403, "заметки доступны только на телефоне")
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
        self._extra_headers = []
        url = urlsplit(self.path)
        path = url.path
        qs = parse_qs(url.query)
        if self._guest_guard(path, "DELETE") == "deny":
            return
        if self._auth_guard(path, "DELETE") == "deny":
            return

        if path.startswith("/api/ui-templates/"):
            if not self._ui_ok():
                return self._err(403, "только администратор")
            try:
                tid = int(path.rsplit("/", 1)[-1])
            except ValueError:
                return self._err(400, "плохой id")
            with UI_LOCK:
                store = _ui_load()
                store["templates"] = [t for t in store.get("templates", [])
                                      if int(t.get("id", 0)) != tid]
                for k in list(store.get("active", {}).keys()):
                    if int(store["active"].get(k, 0)) == tid:
                        store["active"].pop(k, None)
                _ui_save(store)
            return self._json({"ok": True})

        if path == "/api/devices":
            acc = getattr(self, "account", None)
            if not acc:
                return self._err(401, "нужен вход")
            keep = (qs.get("keep") or [""])[0]
            removed = ACCOUNTS.revoke_all_devices(acc["id"], keep)
            return self._json({"ok": True, "removed": removed})

        if path.startswith("/api/devices/"):
            acc = getattr(self, "account", None)
            if not acc:
                return self._err(401, "нужен вход")
            device_id = unquote(path[len("/api/devices/"):].split("/")[0])
            if not ACCOUNTS.revoke_device(acc["id"], device_id):
                return self._err(404, "устройство не найдено")
            return self._json({"ok": True})

        if not self._pin_ok():
            return self._err(401, "нужен PIN")

        if path.startswith("/api/chats/") and "/guests/" in path:
            if not self._pin_ok():
                return self._err(401, "нужен PIN")
            rest = path[len("/api/chats/"):]
            cid, dev = rest.split("/guests/", 1)
            owner = self._account_id()
            ok = STORE.remove_guest(unquote(cid), unquote(dev), owner)
            if not ok:
                return self._err(404, "гость не найден")
            return self._json({"ok": True})

        if path.startswith("/api/chats/"):
            cid = unquote(path[11:].split("/")[0])
            removed = STORE.delete_chat(cid, self._account_id())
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
            if CFG.get("auth"):
                return self._err(403, "заметки доступны только на телефоне")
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
        found = STORE.get(mid)
        guest = getattr(self, "guest", None)
        if guest:
            if (not found or found.get("chat") != guest["id"]
                    or found.get("fromId") != self._client_id()):
                return self._err(404, "нет такого сообщения")
        owner = self._account_id()
        if found and owner and not STORE.get_chat(found.get("chat", ""), owner):
            return self._err(404, "нет такого сообщения")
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
    global STORE, CFG, NOTES, SYNC, ACCOUNTS, STATE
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
    ap.add_argument("--create-user", default=None, metavar="LOGIN")
    ap.add_argument("--password", default=None)
    ap.add_argument("--admin", action="store_true")
    ap.add_argument("--invite", action="store_true")
    args = ap.parse_args()

    CFG = load_config()
    if args.port:
        CFG["port"] = args.port
    if args.name:
        CFG["name"] = args.name
    if args.pin is not None:
        CFG["pin"] = args.pin
    os.makedirs(DATA_DIR, exist_ok=True)
    os.makedirs(FILES_DIR, exist_ok=True)
    STATE = ChatState()
    STORE = Store()
    NOTES = Notes()
    SYNC = SyncFlag()
    ACCOUNTS = Accounts(ACCOUNTS_PATH)

    if args.create_user:
        login = args.create_user.strip()
        password = args.password
        if not password:
            password = getpass.getpass("Пароль для %s: " % login)
            again = getpass.getpass("Ещё раз: ")
            if password != again:
                print("[!] пароли не совпали")
                return 1
        try:
            acc = ACCOUNTS.create(login, password, login, "admin" if args.admin else "user")
        except ValueError as exc:
            print("[!] %s" % exc)
            return 1
        if not STORE.chat_list(acc["id"]):
            STORE.add_chat("Мой чат", acc["id"])
        print("Создан аккаунт: %s (%s), роль: %s" % (acc["login"], acc["id"], acc["role"]))
        return 0

    if args.invite:
        admin = None
        for acc in ACCOUNTS.accounts:
            if acc.get("role") == "admin":
                admin = acc
                break
        if not admin:
            print("[!] сначала создайте администратора: --create-user LOGIN --admin")
            return 1
        code = ACCOUNTS.create_invite(admin["id"])
        base = str(CFG.get("public_url") or "").strip().rstrip("/") or "http://localhost:%d" % int(CFG["port"])
        print("Инвайт: %s" % code)
        print("Ссылка: %s/?invite=%s" % (base, code))
        return 0

    if CFG.get("auth") and not ACCOUNTS.has_accounts():
        print("[!] включён режим аккаунтов, но аккаунтов нет.")
        print("    Создайте администратора: python server.py --create-user ЛОГИН --admin")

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
