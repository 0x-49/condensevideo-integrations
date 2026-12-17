import json, pathlib, py_compile, subprocess, sys
root=pathlib.Path(__file__).resolve().parent.parent
fails=[]
for p in root.rglob("*.py"):
    try: py_compile.compile(p,doraise=True)
    except Exception as e: fails.append(f"py {p}: {e}")
for p in list(root.rglob("*.json")):
    try: json.loads(p.read_text())
    except Exception as e: fails.append(f"json {p}: {e}")
for p in list(root.rglob("*.mjs"))+[root/"mcp/index.js"]:
    r=subprocess.run(["node","--check",str(p)],capture_output=True,text=True)
    if r.returncode: fails.append(f"js {p}: {r.stderr[:200]}")
for p in root.rglob("*.sh"):
    r=subprocess.run(["bash","-n",str(p)],capture_output=True,text=True)
    if r.returncode: fails.append(f"sh {p}: {r.stderr[:200]}")
# live no-key
sys.path.insert(0,str(root/"sdks/python"))
from condensevideo import CondenseVideo
c=CondenseVideo(api_key="")
h=c.health(); assert h.get("ok"), h
cap=c.capabilities("compress-mp4"); assert cap["capability"]["runtime_status"]=="runnable", cap
est=c.estimate_credits(duration_seconds=600,height=1080)
print("health",h,"capability runnable","estimate10min1080",est)
# secret scan
import re
for p in root.rglob("*"):
    if p.is_file() and p.suffix in {".md",".py",".js",".mjs",".json",".yaml",".yml",".sh"}:
        t=p.read_text(errors="ignore")
        for m in re.findall(r"cv_live_[A-Za-z0-9_-]{8,}",t):
            if "REPLACE" not in m and "example" not in m: fails.append(f"secret-like {p} {m[:12]}")
print("FAILS",fails)
sys.exit(1 if fails else 0)
