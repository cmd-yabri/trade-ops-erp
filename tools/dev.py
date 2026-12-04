"""Start, stop and check the local dev servers of this product, so old servers never keep running old code.

    .venv\\Scripts\\python.exe tools\\dev.py start            desktop app (database updated first)
    .venv\\Scripts\\python.exe tools\\dev.py start --phones   + fake Supabase and the two phone apps (Plus / Akeel)
    .venv\\Scripts\\python.exe tools\\dev.py start --build    rebuild the screens first (npm build + collectstatic)
    .venv\\Scripts\\python.exe tools\\dev.py stop             stop everything this product runs (by port, so also old ones)
    .venv\\Scripts\\python.exe tools\\dev.py status
    .venv\\Scripts\\python.exe tools\\dev.py restart [--phones] [--build]

Each product has its own ports and dev data folder (never a real install):
    TradeOps 8000 | TradeOps Plus 8010, phones 8081/8083, fake Supabase 54321 | Akeel 8020, phones 8082/8084, 54322
Logs: %TEMP%\\dev-<product>-*.log. After a build, press Ctrl+Shift+R in the browser (it caches the old screens).
"""
from __future__ import annotations

import argparse
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PY = ROOT / ".venv" / "Scripts" / "python.exe"
TEMP = Path(tempfile.gettempdir())
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

PRODUCTS = {  # folder name -> ports and dev data folder
    "TradeOps": {"name": "tradeops", "web": 8000, "data": "to-dev"},
    "TradeOps-Plus": {"name": "plus", "web": 8010, "data": "plus-preview", "supa": 54321, "sales": 8081, "owner": 8083},
    "Akeel-Icecream-Factory": {"name": "akeel", "web": 8020, "data": "ak-dev", "supa": 54322, "sales": 8082, "owner": 8084},
}
P = PRODUCTS.get(ROOT.name)
if P is None:
    raise SystemExit(f"unknown product folder {ROOT.name}: add it to PRODUCTS")
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "DETACHED_PROCESS", 0)


def ports() -> dict[str, int]:
    return {k: P[k] for k in ("web", "supa", "sales", "owner") if k in P}


def listening() -> dict[int, int]:
    """port -> pid of everything listening on this machine."""
    out = subprocess.run(["netstat", "-ano", "-p", "TCP"], capture_output=True, text=True).stdout
    found = {}
    for line in out.splitlines():
        parts = line.split()
        if len(parts) >= 5 and parts[3] == "LISTENING":
            try:
                found[int(parts[1].rsplit(":", 1)[1])] = int(parts[4])
            except ValueError:
                pass
    return found


def answers(port: int) -> bool:
    try:
        urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=3)
        return True
    except urllib.error.HTTPError:
        return True
    except Exception:  # noqa: BLE001
        return False


def run(cmd, cwd, env=None):
    print("  >", " ".join(str(c) for c in cmd))
    res = subprocess.run(cmd, cwd=cwd, env=env, shell=isinstance(cmd, str))
    if res.returncode:
        raise SystemExit(f"failed: {cmd}")


def spawn(label: str, cmd, cwd, env=None):
    log = TEMP / f"dev-{P['name']}-{label}.log"
    subprocess.Popen(cmd, cwd=cwd, env=env, stdout=open(log, "w", encoding="utf-8"), stderr=subprocess.STDOUT,
                     stdin=subprocess.DEVNULL, creationflags=NO_WINDOW, close_fds=True)
    return log


def stop():
    live = listening()
    for label, port in ports().items():
        pid = live.get(port)
        if pid:
            subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True)
            print(f"  stopped {label} on {port} (pid {pid})")
    time.sleep(1)
    left = [p for p in ports().values() if p in listening()]
    print("  all stopped" if not left else f"  STILL RUNNING on {left}")


def status():
    live = listening()
    for label, port in ports().items():
        state = f"running (pid {live[port]})" if port in live else "stopped"
        print(f"  {label:6} http://127.0.0.1:{port}  {state}")
    built = ROOT / "frontend" / "dist" / "index.html"
    static = ROOT / "staticfiles" / "index.html"
    if built.exists() and static.exists() and built.stat().st_mtime > static.stat().st_mtime + 5:
        print("  NOTE: the screens were built after the last collectstatic: run with --build (or collectstatic)")


def start(phones: bool, build: bool):
    if any(p in listening() for p in ports().values()):
        print("Something already runs on this product's ports: stopping it first (it may be old code).")
        stop()
    data = TEMP / P["data"] / "data"
    data.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, "TRADEOPS_DATA_DIR": str(data), "TRADEOPS_DEBUG": "1", "TRADEOPS_LICENSE_BYPASS": "1",
           "TRADEOPS_NO_SIDECAR": "1", "PYTHONIOENCODING": "utf-8"}
    if phones and "supa" in P:
        env["TRADEOPS_SYNC_WORKER"] = "1"
    if build:
        run("npm run build", ROOT / "frontend")
        if phones and "sales" in P:
            run("npm run build:mobile", ROOT / "frontend")
            run("npm run build:admin", ROOT / "frontend")
        run([str(PY), "manage.py", "collectstatic", "--noinput", "--clear"], ROOT / "backend", env)
    run([str(PY), "manage.py", "migrate", "--noinput"], ROOT / "backend", env)
    logs = [spawn("web", [str(PY), "manage.py", "runserver", f"0.0.0.0:{P['web']}", "--noreload"], ROOT / "backend", env)]
    if phones and "supa" in P:
        logs.append(spawn("supabase", [str(PY), str(ROOT / "tools" / "fake_supabase.py"), str(P["supa"])], ROOT, env))
        for label, folder in (("sales", "dist-mobile"), ("owner", "dist-admin")):
            logs.append(spawn(label, [str(PY), "-m", "http.server", str(P[label]), "--bind", "0.0.0.0"], ROOT / "frontend" / folder, env))
    end = time.time() + 40
    while time.time() < end and not answers(P["web"]):
        time.sleep(0.5)
    print()
    status()
    print(f"\n  data: {data}\n  logs: {', '.join(str(x) for x in logs)}")
    if phones and "supa" in P:
        print(f"  phones: in the app's «الهواتف والمزامنة» use Supabase http://127.0.0.1:{P['supa']}, keys sb_publishable_dev /"
              f" sb_secret_dev, sales app http://127.0.0.1:{P['sales']}, owner app http://127.0.0.1:{P['owner']}.\n"
              "  The fake Supabase forgets everything when it stops: pair the phones again after a restart.")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("command", choices=["start", "stop", "status", "restart"])
    ap.add_argument("--phones", action="store_true", help="also the fake Supabase and the phone apps")
    ap.add_argument("--build", action="store_true", help="rebuild the screens first")
    a = ap.parse_args()
    print(f"{ROOT.name}:")
    if a.command == "stop":
        stop()
    elif a.command == "status":
        status()
    else:
        if a.command == "restart":
            stop()
        start(a.phones, a.build)


if __name__ == "__main__":
    main()
