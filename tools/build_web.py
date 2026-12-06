import os, json, sys, hashlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "web")
SRC = os.path.join(WEB, "src")
IDX = os.path.join(WEB, "index.html")


def read(p):
    with open(p, "r", encoding="utf-8", newline="") as f:
        return f.read()


def main():
    check = "--check" in sys.argv
    out_path = IDX
    for i, a in enumerate(sys.argv):
        if a == "--out" and i + 1 < len(sys.argv):
            out_path = sys.argv[i + 1]
    manifest = json.loads(read(os.path.join(SRC, "manifest.json")))
    template = read(os.path.join(SRC, "index.template.html"))
    styles = "".join(read(os.path.join(SRC, p)) for p in manifest.get("styles", []))
    scripts = "".join(read(os.path.join(SRC, p)) for p in manifest.get("scripts", []))
    out = template.replace("/* @styles */", styles).replace("/* @scripts */", scripts)
    old = read(IDX) if os.path.exists(IDX) else ""
    h = hashlib.sha256(out.encode("utf-8")).hexdigest()[:16]
    if check:
        ok = out == old
        print(("OK " if ok else "MISMATCH ") + h + " " + str(len(out)) + " bytes")
        return 0 if ok else 1
    if out != old:
        with open(out_path, "w", encoding="utf-8", newline="") as f:
            f.write(out)
    print("built " + h + " " + str(len(out)) + " bytes -> " + out_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
