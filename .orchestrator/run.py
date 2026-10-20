#!/usr/bin/env python3
"""One tick = one builder call. Deterministic guards live here, not in a prompt.

Usage:
  python .orchestrator/run.py --preflight
  python .orchestrator/run.py --once
  python .orchestrator/run.py --loop 3
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ORCH = ROOT / ".orchestrator"
STATE = ORCH / "state.json"
REPORT = ORCH / "report.json"
STOP = ORCH / "STOP"
LOCK = ORCH / ".lock"
LOG = ROOT / "LOG.md"
QUEUE = ROOT / "QUEUE.md"
BRIEF = ROOT / "BRIEF.md"
CLAUDE = shutil.which("fcc-claude.exe") or "fcc-claude.exe"
MODEL = os.environ.get("ORCH_MODEL") or "anthropic/deepseek/deepseek-flash"
LIMITS = {"small": (15, 600), "medium": (45, 1800), "large": (90, 2700), "plan": (120, 3600)}
BUDGET_USD = 5.0
NET_SIGS = ("enotfound", "econnreset", "econnrefused", "etimedout", "getaddrinfo",
            "fetch failed", "socket hang up", "network error", "connect timeout",
            " 429", " 502", " 503", " 504")
TASK_RE = re.compile(r"^- \[(?P<box>[ x!])\] (?P<id>\S+) \| (?P<task>.+?) \| (?P<cls>\w+) \| (?P<gate>.+)$")


# ---------- state ----------
def load_state():
    if STATE.exists():
        return json.loads(STATE.read_text(encoding="utf-8"))
    return {"session_id": None, "tick": 0, "spend_usd": 0.0, "fails": {}}


def save_state(s):
    ORCH.mkdir(exist_ok=True)
    STATE.write_text(json.dumps(s, indent=2), encoding="utf-8")


def price(inp, out, cache_read=0):
    """Flash rates only; peak is 01-04 and 06-10 UTC, Mon-Fri. Cache reads are ~50x cheaper.

    ORCH_MODEL can move the tick to Pro, which this table under-reports. Treat spend as a
    floor when the log line says pro.
    """
    now = datetime.now(timezone.utc)
    peak = now.weekday() < 5 and (1 <= now.hour < 4 or 6 <= now.hour < 10)
    inp_rate = 0.30 if peak else 0.15
    cache_rate = 0.006 if peak else 0.003
    out_rate = 1.20 if peak else 0.60
    return (inp * inp_rate + cache_read * cache_rate + out * out_rate) / 1e6


# ---------- queue ----------
def tasks():
    out = []
    for line in QUEUE.read_text(encoding="utf-8").splitlines():
        m = TASK_RE.match(line.strip())
        if m:
            out.append(m.groupdict())
    return out


def next_task():
    for t in tasks():
        if t["box"] == " ":
            return t
    return None


def mark(task_id, box):
    txt = QUEUE.read_text(encoding="utf-8")
    txt = re.sub(rf"^- \[.\] {re.escape(task_id)} \|", f"- [{box}] {task_id} |", txt, flags=re.M)
    QUEUE.write_text(txt, encoding="utf-8")


# ---------- guards ----------
def proxy_ok():
    try:
        urllib.request.urlopen("http://localhost:8082/v1/models", timeout=5)
        return True
    except urllib.error.HTTPError as e:
        return e.code in (200, 401)
    except Exception:
        return False


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, timeout=60)


def preflight(smoke=False):
    problems = []
    if STOP.exists():
        problems.append("STOP file present")
    if not proxy_ok():
        problems.append("FCC proxy not reachable on :8082 (start it with fcc-server)")
    if not shutil.which(CLAUDE):
        problems.append(f"{CLAUDE} not on PATH")
    st = git("status", "--porcelain")
    if st.returncode == 0 and st.stdout.strip():
        problems.append("working tree is dirty before the tick")
    if not tasks():
        problems.append("QUEUE.md has no tasks")
    for t in tasks():
        valid, why = gate_ok(t["gate"])
        if not valid:
            problems.append(f"{t['id']}: gate will be rejected ({why})")
    if (ROOT / "package.json").exists() and not (ROOT / "node_modules").exists():
        problems.append("node_modules missing (run npm install before the first tick)")
    est = 0.063 * 20 * 0.15 + 0.02  # 63k tokens x 20 turns, off-peak flash
    print(f"preflight: {'OK' if not problems else 'FAILED'}")
    # The app's own model, which is a different question from the builder's proxy.
    names = []
    for envf in (ROOT / ".env", ROOT / ".env.local"):
        if envf.exists():
            for line in envf.read_text(encoding="utf-8", errors="ignore").splitlines():
                if "=" in line and not line.strip().startswith("#"):
                    k = line.split("=", 1)[0].strip()
                    if line.split("=", 1)[1].strip():
                        names.append(k)
    live = [k for k in names if "KEY" in k.upper() or "TOKEN" in k.upper()]
    print(f"app model: {'key present (' + ', '.join(live) + ')' if live else 'NO key configured, mock driver only'}")
    print(f"cost: ~${est:.2f} per 20-turn tick, ${est * 3:.2f} for a long one; flash off-peak")
    st_now = load_state()
    left = [t for t in tasks() if t["box"] == " "]
    projected = st_now.get("spend_usd", 0) + est * 1.5 * len(left)
    print(f"budget: spent ${st_now.get('spend_usd', 0):.3f} of ${BUDGET_USD:.0f} cap; "
          f"{len(left)} tasks left, projected total ~${projected:.2f}")
    for p in problems:
        print(f"  - {p}")
    if smoke and not problems:
        sid = load_state().get("session_id")
        r = call_builder("Reply with exactly: OK", 1, 60)
        st = load_state()
        st["session_id"] = sid
        save_state(st)
        print(f"smoke: {r.get('status')} {r.get('detail','')[:120]}")
    return not problems


# ---------- builder ----------
def prompt_for(task, continuing=False):
    brief = BRIEF.read_text(encoding="utf-8")
    prior = read_report()
    if continuing:
        return f"""Continue TASK {task['id']} in this repository. Do not restart from scratch.

Previous attempt: {prior.get('summary', '(none recorded)')}
Next step it recorded: {prior.get('next_step', '(none)')}
Gate: {task['gate']}

Finish the task. Do not run git commit or push. Update .orchestrator/report.json
{{"status": "done|blocked|failed", "summary": "...", "next_step": "...", "question": "", "files": [...], "tests": "..."}}.
"""
    log_tail = ""
    if LOG.exists():
        log_tail = "\n".join(LOG.read_text(encoding="utf-8").splitlines()[-12:])
    prior_txt = ""
    if prior:
        prior_txt = f"\nPrevious attempt on this repo: {prior.get('summary','')}\nNext step it recorded: {prior.get('next_step','none')}\n"
    if task["cls"] == "plan":
        return f"""You are the builder in an automated loop. Work only inside this repository.

{brief}

PLAN SECTION {task['id']}: {task['task']}
Read PLAN-{task['id']}.md and carry that section out end to end. If this harness offers a
/run-plans command, you may use it inside this call; otherwise execute the steps yourself.
Do not work outside that section, and do not run git commit or push.

Finish by updating .orchestrator/report.json
{{"status": "done|blocked|failed", "summary": "...", "next_step": "...", "question": "", "files": [...], "tests": "..."}}.
The gate command for this task is: {task['gate']}
"""
    return f"""You are the builder in an automated loop. Work only inside this repository.

{brief}

TASK {task['id']} ({task['cls']}): {task['task']}
{prior_txt}
Recent log (newest last):
{log_tail}

RULES
- Edit files directly. Do not run git commit, git push, or anything outside this repo.
- Do not ask for confirmation; decide and proceed.
- Keep the change minimal and coherent with the existing code.
- Before you finish, write .orchestrator/report.json with exactly:
  {{"status": "done|blocked|failed", "summary": "<2 sentences>", "next_step": "<one line, or empty if done>", "question": "", "files": ["..."], "tests": "<what you ran>"}}
- The gate command for this task is: {task['gate']}
"""


def call_builder(prompt, max_turns, timeout, resume=None):
    # stream-json, not json: the SessionStart hook (ponytail plugin) prints to
    # stdout and corrupts the single-object format. JSONL survives a stray line.
    cmd = [CLAUDE, "-p", "--model", MODEL, "--max-turns", str(max_turns),
           "--output-format", "stream-json", "--verbose", "--dangerously-skip-permissions"]
    if resume:
        cmd += ["--resume", resume]
    # Prompt goes on stdin: a multi-line positional gets mangled by the launcher,
    # which also silently breaks --resume (it returns prose instead of JSON).
    try:
        r = subprocess.run(cmd, cwd=ROOT, input=prompt, capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        return {"status": "timeout", "detail": f"builder exceeded {timeout}s; state UNKNOWN"}
    raw = r.stdout.splitlines()
    data = None
    for line in reversed(raw):
        if '"type":"result"' in line:
            try:
                data = json.loads(line)
                break
            except json.JSONDecodeError:
                continue
    if not data:
        combined = (r.stdout + r.stderr).lower()
        if any(sig in combined for sig in NET_SIGS):
            # A dropped connection is not a failed attempt: the task never got a fair try.
            return {"status": "timeout", "detail": "network error; continuing next tick"}
        st = load_state()
        st["last_error"] = {"rc": r.returncode, "len": len(r.stdout), "head": r.stdout[:120], "tail": (r.stdout + r.stderr)[-200:]}
        save_state(st)
        return {"status": "error", "detail": (r.stdout + r.stderr)[-400:]}
    s = load_state()
    if data.get("session_id"):
        s["session_id"] = data["session_id"]
    u = data.get("usage", {})
    cost = price(u.get("input_tokens", 0), u.get("output_tokens", 0),
                 u.get("cache_read_input_tokens", 0))
    s["spend_usd"] = round(s.get("spend_usd", 0) + cost, 4)
    s["tick"] = s.get("tick", 0) + 1
    save_state(s)
    return {"status": "done" if not data.get("is_error") else "error",
            "result": data.get("result", ""), "cost": cost,
            "usage": u, "detail": data.get("result", "")}


GATE_ALLOWED = ("node ", "npm ", "npx ", "python ", "pytest", "test ", "grep ", "git diff", "git status")
GATE_FORBIDDEN = (">", "<", "`", "$(", ";", "|", "\n")
GATE_TIMEOUT = 600


def gate_ok(cmd):
    """QUEUE.md is writable by the builder, so a gate is a command-injection path.

    Every `&&` segment must start with an allowed prefix and the line may carry no
    redirection, subshell, pipe or separator that could smuggle a second command in.
    """
    bad = [b for b in GATE_FORBIDDEN if b in cmd]
    if bad:
        return False, f"forbidden metacharacter {bad[0]!r}"
    for seg in cmd.split("&&"):
        if not seg.strip().startswith(GATE_ALLOWED):
            return False, f"segment not allowed: {seg.strip()[:40]}"
    return True, ""


def gate(cmd):
    valid, why = gate_ok(cmd)
    if not valid:
        return False, f"gate rejected: {why}"
    try:
        r = subprocess.run(cmd, cwd=ROOT, shell=True, capture_output=True, text=True, timeout=GATE_TIMEOUT)
    except subprocess.TimeoutExpired:
        return False, f"gate exceeded {GATE_TIMEOUT}s"
    return r.returncode == 0, (r.stdout + r.stderr).strip()[-300:]


def read_report():
    try:
        return json.loads(REPORT.read_text(encoding="utf-8"))
    except Exception:
        return {}


def commit(task_id, ok, summary, label=None):
    git("add", "-A")
    state_word = label or ("gate pass" if ok else "gate fail")
    msg = f"tick {load_state()['tick']} · {task_id} · {state_word}"
    git("commit", "-m", msg, "-m", summary[:800])


def log(task_id, ok, cost, summary, gate_out):
    stamp = datetime.now().astimezone().isoformat(timespec="seconds")
    line = f"- {stamp} · {task_id} · {'PASS' if ok else 'FAIL'} · ${cost:.3f} · {summary.replace(chr(10), ' ')[:200]}"
    if not LOG.exists():
        LOG.write_text("# LOG\n\n", encoding="utf-8")
    with LOG.open("a", encoding="utf-8") as f:
        f.write(line + "\n")
    if not ok:
        with LOG.open("a", encoding="utf-8") as f:
            f.write(f"  gate: {gate_out.replace(chr(10), ' ')[:300]}\n")


# ---------- tick ----------
def acquire_lock():
    """One builder per repo. A stale lock (older than the longest timeout) is stolen."""
    try:
        fd = os.open(LOCK, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        os.write(fd, str(os.getpid()).encode())
        os.close(fd)
        return True
    except FileExistsError:
        try:
            if time.time() - LOCK.stat().st_mtime > 7200:
                LOCK.unlink(missing_ok=True)
                return acquire_lock()
        except OSError:
            pass
        return False


def tick():
    if not acquire_lock():
        print("another tick is already running; skipping")
        return 0
    try:
        return _tick()
    finally:
        LOCK.unlink(missing_ok=True)


def _tick():
    s = load_state()
    if STOP.exists():
        print("STOP present; nothing to do")
        return 0
    if s.get("spend_usd", 0) >= BUDGET_USD:
        print(f"budget spent ({s['spend_usd']}); stopping")
        return 0
    t = next_task()
    if not t:
        print("queue empty; stopping")
        return 0
    continuing = s.get("task") == t["id"]
    if not continuing:
        s["task"] = t["id"]
        s["session_id"] = None
        save_state(s)
    prompt = prompt_for(t, continuing)
    REPORT.unlink(missing_ok=True)
    turns, timeout = LIMITS.get(t["cls"], LIMITS["small"])
    print(f"tick {s.get('tick', 0)+1}: {t['id']} ({t['cls']}, {turns} turns, {timeout}s, {'resume' if continuing else 'new'})")
    r = call_builder(prompt, turns, timeout, resume=s.get("session_id"))
    s = load_state()  # call_builder advanced tick and spend; do not clobber it
    # The gate decides, not the builder's self-report: a turn cap or a
    # non-zero exit can still leave correct files on disk.
    ok, gate_out = gate(t["gate"])
    rep = read_report()
    summary = rep.get("summary") or (r.get("result") or "")[:300]
    if ok:
        mark(t["id"], "x")
        s["fails"].pop(t["id"], None)
    elif r.get("status") == "timeout":
        # A tick that ran out of wall-clock is not a failed attempt: the task may
        # simply need more ticks. Keep it open, keep the session, count nothing.
        summary = f"timeout after {timeout}s; continuing next tick (gate: {gate_out[:100]})"
    else:
        s["fails"][t["id"]] = s["fails"].get(t["id"], 0) + 1
        if s["fails"][t["id"]] >= 2:
            mark(t["id"], "!")
        summary = f"{r['status']}: {summary}"
    save_state(s)
    commit(t["id"], ok, summary, "timeout" if r.get("status") == "timeout" and not ok else None)
    log(t["id"], ok, r.get("cost", 0), summary, gate_out)
    print(f"{'PASS' if ok else 'FAIL'} · ${r.get('cost',0):.3f} · {summary[:160]}")
    return 0 if ok else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--preflight", action="store_true")
    ap.add_argument("--smoke", action="store_true")
    ap.add_argument("--once", action="store_true")
    ap.add_argument("--loop", type=int, default=0)
    a = ap.parse_args()
    if a.preflight:
        sys.exit(0 if preflight(a.smoke) else 1)
    if a.once:
        sys.exit(tick())
    if a.loop:
        for _ in range(a.loop):
            if tick() != 0:
                break
        sys.exit(0)
    ap.print_help()


if __name__ == "__main__":
    main()
