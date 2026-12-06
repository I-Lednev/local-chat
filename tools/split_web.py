import os, json, hashlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "web")
SRC = os.path.join(WEB, "src")
IDX = os.path.join(WEB, "index.html")

text = open(IDX, "r", encoding="utf-8", newline="").read()

# ---- main style block ----
s0 = text.find("<style>")
s1 = text.find("</style>", s0)
assert s0 >= 0 and s1 > s0, "main style not found"
css = text[s0 + len("<style>"):s1]

# split CSS by line ranges (0-based indices into css.splitlines)
css_lines = css.splitlines(keepends=True)
starts = [0, 17, 49, 53, 309, 393, 452, 591, 870, 1257, 1386, 1521]
starts = sorted(set(i for i in starts if 0 <= i < len(css_lines)))
starts[0] = 0
bounds = starts + [len(css_lines)]
style_names = ["base.css", "layout.css", "views.css", "chat.css", "composer.css",
               "notes.css", "overlays.css", "settings.css", "admin.css",
               "devices.css", "tv.css", "ui-editor.css"]
css_chunks = []
for i in range(len(bounds) - 1):
    chunk = "".join(css_lines[bounds[i]:bounds[i + 1]])
    css_chunks.append(chunk)
assert "".join(css_chunks) == css, "css split mismatch"
assert len(css_chunks) == len(style_names), "css chunk count mismatch"

# ---- main script block ----
vendor = text.find('<script src="./vendor/qrcode.js"></script>')
assert vendor >= 0, "vendor script not found"
j0 = text.find("<script>", vendor + 10)
assert j0 >= 0, "main script not found"
j1 = text.find("</script>", j0)
assert j1 > j0, "main script end not found"
js = text[j0 + len("<script>"):j1]

ui_start = js.find("/* ---------- конструктор UI ---------- */")
if ui_start < 0:
    ui_start = js.find("/* ---------- конструктор UI")
ui_end = js.find("function hideSettingsPanels(except){")
assert ui_start > 0 and ui_end > ui_start, "ui editor bounds not found"
js_chunks = [js[:ui_start], js[ui_start:ui_end], js[ui_end:]]
assert "".join(js_chunks) == js, "js split mismatch"
script_names = ["main-a.js", "ui-editor.js", "main-b.js"]

# ---- template ----
template = text[:s0 + len("<style>")] + "/* @styles */" + text[s1:]
t0 = template.find("<script>", template.find('<script src="./vendor/qrcode.js"></script>') + 10)
t1 = template.find("</script>", t0)
template = template[:t0 + len("<script>")] + "/* @scripts */" + template[t1:]

generated = template.replace("/* @styles */", "".join(css_chunks)).replace("/* @scripts */", "".join(js_chunks))
assert generated == text, "roundtrip mismatch"

os.makedirs(os.path.join(SRC, "styles"), exist_ok=True)
os.makedirs(os.path.join(SRC, "js"), exist_ok=True)
for name, chunk in zip(style_names, css_chunks):
    open(os.path.join(SRC, "styles", name), "w", encoding="utf-8", newline="").write(chunk)
for name, chunk in zip(script_names, js_chunks):
    open(os.path.join(SRC, "js", name), "w", encoding="utf-8", newline="").write(chunk)
open(os.path.join(SRC, "index.template.html"), "w", encoding="utf-8", newline="").write(template)
manifest = {
    "styles": ["styles/" + n for n in style_names],
    "scripts": ["js/" + n for n in script_names]
}
open(os.path.join(SRC, "manifest.json"), "w", encoding="utf-8", newline="").write(
    json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
print("split ok", len(css_chunks), "styles", len(js_chunks), "scripts")
print("sha", hashlib.sha256(text.encode("utf-8")).hexdigest()[:16])
