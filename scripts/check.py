"""One command that every autopilot task uses as its check: py -3.12 scripts/check.py <part>...

Parts: backend, sam, shared, web, mobile, all. Sets up .venv and node_modules when missing or out of date.
A part whose folder does not exist yet fails, so a task cannot pass by skipping its own check.
"""
import hashlib, os, pathlib, shutil, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
WIN = os.name == "nt"
PY = ROOT / ".venv" / ("Scripts/python.exe" if WIN else "bin/python")

def run(*cmd, cwd=ROOT):
    print("$", " ".join(map(str, cmd)), flush=True)
    r = subprocess.run([str(c) for c in cmd], cwd=cwd, shell=WIN and str(cmd[0]) in ("npm", "npx"))
    if r.returncode:
        sys.exit(f"FAILED ({r.returncode}): {' '.join(map(str, cmd))}")

def stamp_ok(name, files):
    h = hashlib.sha256(b"".join(p.read_bytes() for p in files if p.exists())).hexdigest()
    s = ROOT / ".venv" / f".{name}.stamp" if name == "py" else ROOT / "node_modules" / f".{name}.stamp"
    if s.exists() and s.read_text() == h:
        return True, s, h
    return False, s, h

def need(path):
    if not (ROOT / path).exists():
        sys.exit(f"FAILED: {path} does not exist yet")

def backend():
    need("backend"); need("requirements-dev.txt")
    if not PY.exists():
        run(sys.executable, "-m", "venv", ROOT / ".venv")
    ok, s, h = stamp_ok("py", [ROOT / "requirements-dev.txt"])
    if not ok:
        run(PY, "-m", "pip", "install", "-q", "-r", "requirements-dev.txt"); s.write_text(h)
    run(PY, "-m", "pytest", "-q")

def node():
    need("package.json")
    ok, s, h = stamp_ok("npm", [ROOT / "package.json", ROOT / "package-lock.json"])
    if not ok or not (ROOT / "node_modules").exists():
        run("npm", "install", "--no-audit", "--no-fund")
        (ROOT / "node_modules").mkdir(exist_ok=True); s.write_text(h)

def sam():
    need("template.yaml")
    exe = shutil.which("sam")
    if not exe:
        sys.exit("FAILED: SAM CLI is not installed or not on PATH")
    run(exe, "validate", "--lint")

def shared():
    need("packages/shared"); node(); run("npm", "run", "typecheck", "-w", "packages/shared")

def web():
    need("web"); node(); run("npm", "run", "build", "-w", "web"); run("npm", "test", "-w", "web", "--if-present")

def mobile():
    need("mobile"); node(); run("npm", "run", "typecheck", "-w", "mobile")
    run("npx", "expo", "export", "--platform", "android", "--output-dir", ROOT / ".tmp" / "expo-export", cwd=ROOT / "mobile")

PARTS = {"backend": backend, "sam": sam, "shared": shared, "web": web, "mobile": mobile}

if __name__ == "__main__":
    asked = sys.argv[1:] or ["all"]
    for part in (list(PARTS) if asked == ["all"] else asked):
        if part not in PARTS:
            sys.exit(f"unknown part {part}; use {', '.join(PARTS)} or all")
        print(f"== {part}", flush=True); PARTS[part]()
    print("ALL CHECKS PASSED:", " ".join(asked))
