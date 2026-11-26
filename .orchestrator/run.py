#!/usr/bin/env python3
"""One tick = one builder call. Deterministic guards live here, not in a prompt.

Usage:
  python .orchestrator/run.py --preflight
  python .orchestrator/run.py --once
  python .orchestrator/run.py --loop 3
"""
import argparse
import fnmatch
import hashlib
import json
import os
import re
import shutil
import shlex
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
CLAIMS = ORCH / "claims.tsv"          # claim ledger, see verify_claims()
EYE = ORCH / "eye"                    # one answer file per EYE claim id
STAGES = ORCH / "stages"              # task:tool lines, see stage_problems()
GRADED = ORCH / "graded"              # paths whose commits make evidence stale
STAMPS = ORCH / "stamps"              # commit stamps for recordings
PAGE_LOG = ORCH / "page-log.json"
CLAUDE = shutil.which("fcc-claude.exe") or "fcc-claude.exe"
MODEL = os.environ.get("ORCH_MODEL") or "anthropic/deepseek/deepseek-flash"
LIMITS = {"small": (15, 600), "medium": (45, 1800), "large": (90, 2700),
          # A plan dispatch is a whole loop-eng run: maker, verifiers, gate. Long by design.
          "plan": (200, 5400)}
# `plan` stays retired until the operator turns regime B on. The flag is the deliberate act,
# not an accident of a queue line: see OPEN-ITEMS 8 and DECISIONS 2026-11-12.
PLAN_DISPATCH = os.environ.get("ORCH_PLAN_DISPATCH", "0").strip().lower() in ("1", "true", "yes")
PLAN_TOOLS = "Read,Edit,Write,Bash,Agent,Skill"   # `Agent`, not `Task`: measured 2026-11-25
# run-plans owns its own commits in regime B, but nothing leaves this machine unattended.
PLAN_DENY = ["Bash(git push:*)", "Bash(gh pr create:*)", "Bash(gh pr merge:*)",
             "Bash(git push --force:*)"]
PAGE_TO = os.environ.get("ORCH_PAGE_TO", "telegram")
BUDGET_USD = float(os.environ.get("ORCH_BUDGET_USD", "5.0"))
# Paths this lane owns. When non-empty the commit stages only these plus the foreman's record
# files, so a second writer's uncommitted work cannot ride into a gate that then attests to a
# tree it never tested. Also scopes the clean-tree preflight.
BUILDER_PATHS = [p.strip().rstrip("/") for p in os.environ.get("ORCH_PATHS", "").split(",") if p.strip()]
FOREMAN_FILES = ("QUEUE.md", "LOG.md", "PLAN.md", "STATUS.md", "PENDING.md", "RUN-DECISIONS.md",
                 "design/DESIGN.md", "DESIGN.md", "docs/fal-test.md", ".orchestrator/state.json",
                 ".orchestrator/report.json", ".orchestrator/plans.json",
                 ".orchestrator/claims.tsv", ".orchestrator/plan-verdict.json",
                 ".orchestrator/graded", ".orchestrator/stages", ".orchestrator/eye",
                 ".orchestrator/stamps")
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


PLAN_MAP = ORCH / "plans.json"
SESSION_MAX_TICKS = int(os.environ.get("ORCH_SESSION_TICKS", "12"))


def load_plan_map():
    """Optional {"task_id": "plan_id"} overrides; absent file means derive from the id."""
    try:
        return json.loads(PLAN_MAP.read_text(encoding="utf-8"))
    except Exception:
        return {}


def plan_of(task_id, mapping):
    """Which plan a task belongs to. Explicit map wins, else the leading letters group
    the id (b1..b10 -> "b"). Sessions are scoped to this, not to the task."""
    if task_id in mapping:
        return str(mapping[task_id])
    m = re.match(r"[A-Za-z]+", task_id)
    return m.group(0) if m else task_id


def next_task():
    for t in tasks():
        if t["box"] == " ":
            return t
    return None


PRECOND = ORCH / "preconditions"


def unmet_preconditions(task_id):
    """`.orchestrator/preconditions` holds `task_id:kind:value` lines, kind in file|dir|env.

    A task whose line is unmet is never dispatched: the alternative is a UI tick with no
    DESIGN.md (so the builder invents a design system) or a chat task whose model key was
    never pasted (so it runs its mock and still passes a green gate).
    """
    if not PRECOND.exists():
        return []
    envtxt = ""
    for f in (ROOT / ".env", ROOT / ".env.local"):
        if f.exists():
            envtxt += f.read_text(encoding="utf-8", errors="ignore")
    out = []
    for line in PRECOND.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or ":" not in line:
            continue
        tid, _, spec = line.partition(":")
        if tid.strip() != task_id:
            continue
        kind, _, val = spec.partition(":")
        val = val.strip()
        if kind == "file" and not (ROOT / val).exists():
            out.append(f"{val} is missing (needed by {task_id})")
        elif kind == "dir" and not (ROOT / val).is_dir():
            out.append(f"{val}/ is missing (needed by {task_id})")
        elif kind == "env" and not (re.search(rf"^{re.escape(val)}\s*=\s*\S", envtxt, re.M)
                                    or os.environ.get(val)):
            out.append(f"{val} is not set in .env (needed by {task_id})")
        elif kind == "skill" and not skill_loadable(val):
            out.append(f"skill `{val}` is disabled in skillOverrides (needed by {task_id})")
        elif kind == "mcp" and val not in mcp_servers():
            out.append(f"MCP server `{val}` is not configured for this user (needed by {task_id})")
    return out


def _claude_json():
    """The user-level config Claude Code reads for MCP servers. Read-only, never written here."""
    try:
        return json.loads((Path.home() / ".claude.json").read_text(encoding="utf-8"))
    except Exception:
        return {}


def skill_loadable(name):
    """A skill switched off in skillOverrides cannot be loaded by a headless builder either:
    measured 2026-11-25, `Skill(design-taste-frontend)` returns "disabled for model invocation".
    A plan that names a skill the session cannot load fails at the end, hours later, unless this
    check runs before the dispatch."""
    try:
        s = json.loads((Path.home() / ".claude" / "settings.json").read_text(encoding="utf-8"))
    except Exception:
        return True                      # no settings file: nothing is disabled
    return str((s.get("skillOverrides") or {}).get(name, "on")).lower() not in ("off", "false", "disabled")


def mcp_servers():
    names = set((_claude_json().get("mcpServers") or {}).keys())
    for f in (Path.home() / ".mcp.json", ROOT / ".mcp.json"):
        try:
            names |= set((json.loads(f.read_text(encoding="utf-8")).get("mcpServers") or {}).keys())
        except Exception:
            pass
    return names


def mark(task_id, box):
    txt = QUEUE.read_text(encoding="utf-8")
    txt = re.sub(rf"^- \[.\] {re.escape(task_id)} \|", f"- [{box}] {task_id} |", txt, flags=re.M)
    QUEUE.write_text(txt, encoding="utf-8")


# ---------- claims, EYE, pager, stages ----------
def page_once(kind, msg):
    """One message per incident. A pager that repeats is a pager that gets muted, and the run
    then looks identical to a quiet one. A failed page is recorded, never raised: stopping the
    loop because the messenger is down would lose the work as well as the notice."""
    key = hashlib.sha1(f"{kind}|{msg}".encode("utf-8")).hexdigest()[:16]
    try:
        seen = json.loads(PAGE_LOG.read_text(encoding="utf-8"))
    except Exception:
        seen = {}
    if key in seen:
        return False
    exe = shutil.which("hermes")
    ok = False
    if exe:
        try:
            r = subprocess.run([exe, "send", "--to", PAGE_TO, msg],
                               capture_output=True, text=True, timeout=30)
            ok = r.returncode == 0
        except Exception:
            ok = False
    seen[key] = {"at": datetime.now().astimezone().isoformat(timespec="seconds"), "sent": ok,
                 "msg": msg[:200]}
    PAGE_LOG.parent.mkdir(exist_ok=True)
    PAGE_LOG.write_text(json.dumps(seen, indent=1), encoding="utf-8")
    if not ok:
        note_pending("PAGER", f"could not page; message was: {msg[:200]}")
    return ok


def _norm(s):
    return re.sub(r"\s+", " ", s or "").strip().lower()


def claim_rows(task_id):
    """`.orchestrator/claims.tsv`, five tab-separated fields per line:
    task · claim id · quote · file:line · check.

    Tab-separated because a quote will contain commas and sometimes pipes, and a quote that shifts
    its own column is a ledger nobody can read. `check` is `gate`, `check:<shell>`, or `EYE`."""
    if not CLAIMS.exists():
        return []
    rows = []
    for n, line in enumerate(CLAIMS.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        parts = [p.strip() for p in line.split("\t")]
        if len(parts) < 5:
            rows.append({"error": f"claims.tsv:{n} has {len(parts)} fields, needs 5"})
            continue
        tid, cid, quote, source, check = parts[:5]
        if tid != task_id:
            continue
        rows.append({"task": tid, "id": cid, "quote": quote, "source": source,
                     "check": check, "line": n})
    return rows


def verify_claims(task_id):
    """Split the ledger into two kinds of problem, because they need different answers.

    Returns (hard, eye): `hard` is a claim that cannot be trusted (the quote is not on the line it
    cites, the check is not runnable, the check fails) and stops the tick. `eye` is a claim only a
    human can settle, and an unanswered one refuses the dispatch and pages.

    Drift is the failure this exists for. On the rumahku run a queue line said "dark map canvas"
    while DESIGN.md said `--paper`; nothing compared the words, and eight gates stayed green.
    """
    hard, eye = [], []
    for r in claim_rows(task_id):
        if "error" in r:
            hard.append(r["error"])
            continue
        m = re.match(r"^(?P<f>[^:]+):(?P<n>\d+)$", r["source"])
        if not m:
            hard.append(f"{r['id']}: source must be file:line, got {r['source']!r}")
            continue
        p = ROOT / m.group("f")
        n = int(m.group("n"))
        if not p.exists():
            hard.append(f"{r['id']}: {m.group('f')} does not exist")
            continue
        lines = p.read_text(encoding="utf-8", errors="ignore").splitlines()
        if n > len(lines):
            hard.append(f"{r['id']}: {r['source']} is past the end ({len(lines)} lines)")
            continue
        if _norm(r["quote"]) not in _norm(lines[n - 1]):
            hard.append(f"{r['id']}: quote is not on {r['source']} — "
                        f"{r['quote'][:60]!r} vs {lines[n-1].strip()[:60]!r}")
            continue
        check = r["check"].strip()
        if check.upper() == "EYE":
            ans = EYE / f"{r['id']}.md"
            if not ans.exists() or not ans.read_text(encoding="utf-8", errors="ignore").strip():
                eye.append(f"{r['id']} · {r['source']} · {r['quote'][:90]}")
        elif check.lower() == "gate":
            continue
        elif check.lower().startswith("check:"):
            cmd = check.split(":", 1)[1].strip()
            ok, why = gate_ok(cmd)
            if not ok:
                hard.append(f"{r['id']}: check rejected ({why})")
                continue
            passed, out = gate(cmd)
            if not passed:
                hard.append(f"{r['id']}: check failed: {cmd} -> {out[:120]}")
        else:
            hard.append(f"{r['id']}: check must be `gate`, `check:<cmd>` or `EYE`, got {check!r}")
    return hard, eye


SURFACE_WORDS = ("dark", "light", "palette", "colour", "color", "theme", "font", "typeface")
HEX_RE = re.compile(r"#[0-9a-fA-F]{3,8}\b")


def surface_problems(t):
    """Regime A may not carry a surface decision in its own words; it cites DESIGN.md.

    Scoped to a task-prompt tick on purpose. A plan dispatch (regime B) is a full Claude Code
    session with DESIGN.md, references and EYE gates, and there a UI plan is legitimate. Saying
    otherwise would make items 7 and 8 of OPEN-ITEMS contradict each other in one file."""
    if t["cls"] == "plan":
        return []
    text = f"{t['task']} {t['gate']}"
    if "DESIGN.md" in text:
        return []
    hits = [w for w in SURFACE_WORDS if re.search(rf"\b{w}\b", text, re.I)]
    if HEX_RE.search(text):
        hits.append("a hex colour")
    if hits:
        return [f"{t['id']}: queue line restates a surface decision ({', '.join(hits)}) — "
                f"cite DESIGN.md instead; the design lives in one file"]
    return []


def stage_problems(t):
    """A tool named for a stage must actually run, and the only place a run is provable is the
    gate: a queue line cannot attest to its own execution.

    This is a count, not a quota. It says the detector ran; it says nothing about whether the
    screen reads well, and a tick that passes on one detector run can still be ugly. The count
    exists because zero runs is distinguishable from some runs, and "some" is the most a command
    can tell you. Critique is once per plan: polish loops do not converge under a clock."""
    if not STAGES.exists():
        return []
    lines = [l.strip() for l in STAGES.read_text(encoding="utf-8").splitlines()
             if l.strip() and not l.lstrip().startswith("#")]
    mine, problems = [], []
    for l in lines:
        if ":" not in l:
            problems.append(f"stages: bad line {l!r} (want task:tool)")
            continue
        tid, _, tool = l.partition(":")
        if tid.strip() == t["id"]:
            mine.append(tool.strip())
    for tool in mine:
        if tool not in t["gate"]:
            problems.append(f"{t['id']}: stage tool `{tool}` is named for this task but does not "
                            f"run in its gate")
    if "critique" in mine:
        plan = plan_of(t["id"], load_plan_map())
        others = [l for l in lines if l.lower().endswith(":critique")
                  and not l.startswith(t["id"] + ":")
                  and plan_of(l.split(":")[0].strip(), load_plan_map()) == plan]
        if others:
            problems.append(f"{t['id']}: a second critique pass in plan `{plan}` ({others[0]}) — "
                            f"critique runs once, at the end")
    return problems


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


def parse_mcp_list(text):
    """`claude mcp list` → (ready, missing). Pure, so the parser is tested without the CLI."""
    ready, missing = [], []
    for line in (text or "").splitlines():
        line = line.strip()
        if not line or line.startswith("Checking") or ":" not in line:
            continue
        name = line.split(": ", 1)[0].strip() if ": " in line else line.split(":")[0].strip()
        if "Connected" in line or "✔" in line:
            ready.append(name)
        elif "auth" in line.lower():
            missing.append(f"{name} (needs authentication)")
        else:
            missing.append(f"{name} (not connected)")
    return ready, missing


def parse_needs(prec_text):
    """`kind:value` needs from the preconditions file, deduped: ('skill', 'gsap-core') etc."""
    out = []
    for line in (prec_text or "").splitlines():
        parts = [p.strip() for p in line.split(":")]
        if len(parts) < 3 or line.lstrip().startswith("#"):
            continue
        kind = parts[1].lower()
        if kind in ("skill", "mcp") and (kind, parts[2]) not in out:
            out.append((kind, parts[2]))
    return out


def needs_checklist(mcp_text, prec_text):
    """One line per thing this repo says it needs, OK or MISSING. Pure, so it is testable.

    This is the answer to "what should be green before we launch": the repo declares it (preconditions),
    and preflight reports each one with the fix. A need the repo does not declare cannot be invented here —
    guessing from plan prose is how a checklist becomes decoration.
    """
    ready, _ = parse_mcp_list(mcp_text)
    lines, blocked = [], []
    for kind, name in parse_needs(prec_text):
        ok = skill_loadable(name) if kind == "skill" else any(name in r for r in ready)
        lines.append(f"  {kind} {name}: {'OK' if ok else 'MISSING'}")
        if not ok:
            how = ("enable it in the Claude Code panel's skills list"
                   if kind == "skill" else "reconnect it in the Claude Code panel's MCP list")
            blocked.append(f"{kind} `{name}` is not available — {how}")
    return lines, blocked


def checkout_warning():
    """If a plan left the checkout on its own branch, say so before the next tick.

    loop-eng builds on a branch and stays there. Two plans in a row then build on each other's branch, and
    the queue and log you are reading belong to a branch, not to the repo. Cheap check, expensive to miss.
    """
    cur = git("rev-parse", "--abbrev-ref", "HEAD").stdout.strip()
    bases = {b for b in (load_state().get("plan_branch") or {}).values() if b}
    if cur and bases and cur not in bases:
        return [f"checkout is on `{cur}`, not `{', '.join(sorted(bases))}` — a plan left work there; merge it, "
                f"or check `{sorted(bases)[0]}` out before the next plan"]
    return []


def builder_report():
    """What the builder session can actually reach, before a tick spends anything.

    A preflight that only checks the proxy prints green while every MCP server needs auth and the skill
    a plan names is switched off. This is the plugin panel's information in one block: no model call,
    and every line says what to do about it. Measured 2026-11-26: `claude mcp list` reported context7
    and firecrawl as "Needs authentication" while the queue was clean.
    """
    out = []
    mcp_text = ""
    try:
        r = subprocess.run([CLAUDE, "mcp", "list"], capture_output=True, text=True, timeout=60)
        mcp_text = (r.stdout or "") + (r.stderr or "")
        ready, missing = parse_mcp_list(mcp_text)
    except Exception as e:                                   # noqa: BLE001 - report, never raise
        ready, missing = [], [f"(could not run `{CLAUDE} mcp list`: {e})"]
    out.append(f"builder MCP: {', '.join(ready) if ready else 'none connected'}")
    if missing:
        out.append(f"  needs you: {', '.join(missing)} — reconnect in the Claude Code panel; "
                   f"`claude mcp list` is the CLI view of the same state")
    try:
        s = json.loads((Path.home() / ".claude" / "settings.json").read_text(encoding="utf-8"))
    except Exception:
        s = {}
    off = [k for k, v in (s.get("skillOverrides") or {}).items()
           if str(v).lower() in ("off", "false", "disabled")]
    out.append(f"builder skills: {len(off)} switched off"
               + (f" ({', '.join(off[:6])}{', …' if len(off) > 6 else ''})" if off else ""))
    ctx = (s.get("env") or {}).get("CLAUDE_CODE_MAX_CONTEXT_TOKENS")
    out.append(f"context window: {ctx or 'default (200k)'}"
               + (" — set in settings.json env" if ctx else " — needs CLAUDE_CODE_MAX_CONTEXT_TOKENS"))
    # What this repo declares it needs, checked one by one. A need nobody declared cannot be invented here:
    # guessing from plan prose is how a checklist turns into decoration.
    prec = read(PRECOND) if PRECOND.exists() else ""
    lines, blocked = needs_checklist(mcp_text, prec)
    if lines:
        out.append("this repo declares it needs:")
        out.extend(lines)
        out.append("  verdict: " + ("READY" if not blocked else f"NOT READY — {len(blocked)} missing"))
    st = load_state()
    branch_warn = checkout_warning()
    if branch_warn:
        out.extend("  " + w for w in branch_warn)
        blocked = list(blocked) + branch_warn
    out.append(f"last plan base: {st.get('plan_branch') or '(none yet)'}")
    print("\n".join(out))
    return blocked


PREFLIGHT_STAMP = ORCH / "preflight.json"
GO = ORCH / "GO"


def queue_hash():
    return hashlib.sha256(QUEUE.read_bytes()).hexdigest() if QUEUE.exists() else ""


def _load(p):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return {}


def write_preflight_stamp(clean):
    """Only a passing preflight leaves a stamp. A stamp is what `--once` checks."""
    if not clean:
        return
    PREFLIGHT_STAMP.write_text(json.dumps({
        "queue": queue_hash(),
        "head": git("rev-parse", "--short", "HEAD").stdout.strip(),
        "at": datetime.now().astimezone().isoformat(timespec="seconds"),
    }, indent=1), encoding="utf-8")


def start_gate():
    """A tick may not start unless a clean preflight happened and the operator said go.

    Two files, both machine-checkable: `preflight.json` (written by a passing `--preflight`) and `GO`
    (written by `--go`, which a human types or asks for). A clicked answer in a chat cannot create
    either, which is the point: on 2026-11-26 a session read two clarify answers as a launch and spent
    a tick on a repo whose plan had never been confirmed.
    """
    problems, q = [], queue_hash()
    st = _load(PREFLIGHT_STAMP)
    if not st:
        problems.append("PREFLIGHT_REQUIRED: run `--preflight` first")
    elif st.get("queue") != q:
        problems.append("PREFLIGHT_STALE: QUEUE.md changed since the last preflight — run it again")
    go = _load(GO)
    if not go:
        problems.append("GO_REQUIRED: no `.orchestrator/GO` — the operator has not said go yet (`--go`)")
    elif go.get("queue") != q:
        problems.append("GO_STALE: QUEUE.md changed since go was given — re-confirm with `--go`")
    return problems


def write_go():
    st = _load(PREFLIGHT_STAMP)
    if not st:
        print("refusing: run `--preflight` first, then `--go`")
        return 1
    if st.get("queue") != queue_hash():
        print("refusing: QUEUE.md changed since the last preflight — run `--preflight` again")
        return 1
    GO.write_text(json.dumps({
        "queue": queue_hash(),
        "budget_usd": BUDGET_USD,
        "at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "by": "operator",
    }, indent=1), encoding="utf-8")
    print(f"go recorded: {GO.name} · QUEUE.md {queue_hash()[:12]} · budget ${BUDGET_USD:.2f}\n"
          f"  ticks run until STOP, FINISHED, the budget, or this file is deleted")
    return 0


def write_reviews_template():
    """One file per repo, so rigour travels with the project instead of with a shell.

    Fills a recommended set by rule, not by reading prose: `diff` and `close` on, `consequence` on only
    when the repo declares critical paths (otherwise it could never fire). Everything is printed, and
    blanking a key turns that review off, so the spending decision stays visible and reversible.
    """
    if REVIEWS.exists():
        print(f"{REVIEWS} already exists — not overwriting")
        return 0
    rec = "cmd /c claude -p --allowedTools Read --max-turns 6 --model opus"
    crit = []
    if CRITICAL.exists():
        crit = [l.strip() for l in CRITICAL.read_text(encoding="utf-8").splitlines()
                if l.strip() and not l.lstrip().startswith("#")]
    cfg = {
        "_comment": "empty string = this review is off. Commands run read-only; they must end with SHIP or FIX.",
        "diff": rec,
        "consequence": rec if crit else "",
        "close": rec,
        "critical": crit,
        "_recommended": rec,
    }
    REVIEWS.parent.mkdir(exist_ok=True)
    REVIEWS.write_text(json.dumps(cfg, indent=2), encoding="utf-8")
    print(f"wrote {REVIEWS}\n"
          f"  diff:        on  (once per finished plan)\n"
          f"  close:       on  (once, over the record)\n"
          f"  consequence: {'on  (' + str(len(crit)) + ' critical path(s) declared)' if crit else 'off (no critical paths declared; add them to `.orchestrator/critical` or the `critical` key)'}\n"
          f"  all using: {rec}\n"
          f"  blank any key to turn that review off; nothing runs, or bills, while it is empty")
    return 0


def preflight(smoke=False):
    problems = []
    if STOP.exists():
        problems.append("STOP file present")
    if not proxy_ok():
        problems.append("FCC proxy not reachable on :8082 (start it with fcc-server)")
    if not shutil.which(CLAUDE):
        problems.append(f"{CLAUDE} not on PATH")
    st = git("status", "--porcelain", "--", *(BUILDER_PATHS or ["."]))
    if st.returncode == 0 and st.stdout.strip():
        problems.append("working tree is dirty before the tick (scoped to this lane's paths)")
    if not tasks():
        problems.append("QUEUE.md has no tasks")
    for t in tasks():
        cls = t["cls"]
        if cls == "ui":
            problems.append(f"{t['id']}: UI_LANE_RETIRED — a `ui` line is refused in regime A; "
                            f"queue a UI plan as `plan` (regime B) or build it in your own session")
        if cls == "plan":
            if not PLAN_DISPATCH:
                problems.append(f"{t['id']}: class `plan` stays retired unless ORCH_PLAN_DISPATCH=1 — "
                                f"regime B is opt-in until a run proves it")
            else:
                if not plan_target(t):
                    problems.append(f"{t['id']}: plan line names no existing .md plan file")
                if not CLAIMS.exists():
                    problems.append(f"{t['id']}: no claim ledger at .orchestrator/claims.tsv — a plan "
                                    f"dispatch needs its claims mapped before it runs")
                if not claim_rows(t["id"]):
                    problems.append(f"{t['id']}: claims.tsv has no row for this plan")
        problems.extend(surface_problems(t))
        problems.extend(stage_problems(t))
        if cls == "plan" and t["gate"].strip() in ("", "-"):
            continue                      # a plan line's verdict comes from the plan, not a command
        valid, why = gate_ok(t["gate"])
        if not valid:
            problems.append(f"{t['id']}: gate will be rejected ({why})")
    paths, how = graded_paths()
    if (ROOT / "docs" / "evidence").exists() and not [p for p in paths if (ROOT / p).exists()]:
        problems.append(f"evidence freshness has no graded path to compare against ({how}: {paths})")
    # The scaffold task creates package.json and node_modules, so this check must not fire
    # before the first tick has ever passed or the loop can never start.
    started = any(t["box"] != " " for t in tasks()) or load_state().get("tick", 0) > 0
    if started and (ROOT / "package.json").exists() and not (ROOT / "node_modules").exists():
        problems.append("node_modules missing (run npm install before the next tick)")
    blocked = builder_report()
    problems.extend(blocked)
    if not REVIEWS.exists():
        print("reviews: none configured — `.orchestrator/reviews.json` absent; "
              "`--configure-reviews` writes a template (off by default)")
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
    write_preflight_stamp(not problems)
    return not problems


# ---------- builder ----------
def prompt_for(task, continuing=False, same_plan=False, plan=None):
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
    carry = ""
    if same_plan and not continuing:
        carry = (f"\nThis is not the first task in plan `{plan}`. Earlier tasks in this plan are already in\n"
                 f"this conversation: build on them, do not redo or re-derive their work.\n")
    log_tail = ""
    if LOG.exists():
        log_tail = "\n".join(LOG.read_text(encoding="utf-8").splitlines()[-12:])
    prior_txt = ""
    if prior:
        prior_txt = f"\nPrevious attempt on this repo: {prior.get('summary','')}\nNext step it recorded: {prior.get('next_step','none')}\n"
    return f"""You are the builder in an automated loop. Work only inside this repository.

{brief}

TASK {task['id']} ({task['cls']}, plan {plan}): {task['task']}
{carry}{prior_txt}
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


def call_builder(prompt, max_turns, timeout, resume=None, allowed="Read,Edit,Write,Bash", deny=None):
    # stream-json, not json: the SessionStart hook (ponytail plugin) prints to
    # stdout and corrupts the single-object format. JSONL survives a stray line.
    cmd = [CLAUDE, "-p", "--model", MODEL, "--max-turns", str(max_turns),
           "--output-format", "stream-json", "--verbose",
           "--permission-mode", "auto",
           "--allowedTools", allowed]
    # A deny rule is a rail, a sentence in a prompt is a hope. Regime B gets `git push` and the
    # `gh pr` verbs denied so nothing leaves the machine on an unattended tick.
    if deny:
        cmd += ["--disallowedTools", *deny]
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
    err_txt = json.dumps(data.get("errors") or data.get("result") or "").lower()
    hit_limit = bool(data.get("is_error")) and ("max_turns" in err_txt or "turn limit" in err_txt
                                                or "max turns" in err_txt)
    return {"status": "limit" if hit_limit else ("done" if not data.get("is_error") else "error"),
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


REVIEW_CMD = os.environ.get("ORCH_REVIEW_CMD", "").strip()   # empty = disabled, no silent spend
# A second reader for a diff that can actually break something: money, auth, data, permissions.
# Gated on blast radius, never on size — a small task touching a payment path earns it, a large docs
# task does not. Paths come from ORCH_CRITICAL or `.orchestrator/critical`, one prefix or glob per line.
CONSEQ_CMD = os.environ.get("ORCH_CONSEQ_REVIEW_CMD", "").strip()
CRITICAL = ORCH / "critical"
REVIEWS = ORCH / "reviews.json"
REVIEW_TEMPLATE = {
    "_comment": "empty string = this review is off. Commands run read-only; they must end with SHIP or FIX.",
    "diff": "",
    "consequence": "",
    "close": "",
    "critical": [],
}


def review_config():
    """`.orchestrator/reviews.json`, so a repo's rigour travels with the repo.

    Read at call time, not at import: the file is meant to be written once per project and edited
    without restarting anything. An env var, when set, still wins — that is what a one-off trial uses.
    """
    cfg = dict(REVIEW_TEMPLATE)
    try:
        cfg.update(json.loads(REVIEWS.read_text(encoding="utf-8")))
    except Exception:
        pass
    return cfg
# Spend reviews where a wrong shape is expensive, not on every plan. Empty = every plan.
REVIEW_PLANS = [p.strip() for p in os.environ.get("ORCH_REVIEW_PLANS", "").split(",") if p.strip()]


def integrity_problems(gate_ok, tasks_done, log_text, state_spend):
    """Two bookkeeping assertions, no model involved.

    A gate says the command exited 0; it says nothing about whether the record of the run
    is true. These are the failures that actually happened: verdicts missing from the log,
    and spend that does not reconcile.
    """
    problems = []
    passes = len(re.findall(r"^- \S+ · \S+ · PASS · \$", log_text, re.M))
    if gate_ok and passes < tasks_done:
        problems.append(f"{tasks_done} tasks marked done but only {passes} PASS lines in LOG")
    log_sum = sum(float(x) for x in re.findall(r"· \$([0-9.]+) ·", log_text))
    if state_spend - log_sum > 0.05:
        problems.append(f"spend does not reconcile: state ${state_spend:.3f} vs LOG ${log_sum:.3f}")
    return problems


def graded_paths():
    """Which paths can render a graded artefact.

    Order: `ORCH_GRADED`, then `.orchestrator/graded`, then every tracked top-level directory that
    is not bookkeeping. The old check hard-coded `src`, `scripts`; this repo has neither, so six
    graded screenshots were never looked at while the check fired eleven times on files no tick
    could regenerate. A path list that does not exist is not a check, it is a rubber stamp."""
    env = [p.strip() for p in os.environ.get("ORCH_GRADED", "").split(",") if p.strip()]
    if env:
        return env, "ORCH_GRADED"
    if GRADED.exists():
        got = [l.strip() for l in GRADED.read_text(encoding="utf-8").splitlines()
               if l.strip() and not l.lstrip().startswith("#")]
        return got, ".orchestrator/graded"
    skip = {"docs", ".orchestrator", "node_modules", "test-results", "tests", "test", "scripts", ".git"}
    out = sorted(p.name for p in ROOT.iterdir()
                 if p.is_dir() and p.name not in skip and not p.name.startswith("."))
    return out, "auto-detected"


def stale_artefacts():
    """Every file under docs/evidence, recursively, older than the last commit that touched a path
    that can render it. Returns (stale, notes); the notes name the compared paths so the record
    shows what the check actually looked at."""
    ed = ROOT / "docs" / "evidence"
    if not ed.exists():
        return [], []
    paths, how = graded_paths()
    live = [p for p in paths if (ROOT / p).exists()]
    if not live:
        return [], [f"freshness could not run: none of {paths or '(no paths)'} exists ({how})"]
    ts = git("log", "-1", "--format=%ct", "--", *live)
    try:
        last = int(ts.stdout.strip() or 0)
    except ValueError:
        last = 0
    if not last:
        return [], [f"freshness: no commit yet against {', '.join(live)} ({how})"]
    stale = [f.relative_to(ROOT).as_posix()
             for f in ed.rglob("*")
             if f.is_file() and not f.name.endswith(".stamp.json")
             and int(f.stat().st_mtime) < last]
    return sorted(stale), [f"freshness: compared against {', '.join(live)} ({how})"]


RECORDING_EXT = (".webm", ".mp4", ".mov", ".gif")


def stale_gate(stale, s):
    """Cap the freshness warning at two consecutive ticks per file.

    Returns (issues, stop): `issues` go into the tick's INTEGRITY line, `stop` is a one-line reason
    or empty. Pure so it can be tested: the rule that mattered on rumahku was never exercised,
    eleven identical warnings were written and none was actioned."""
    reps = s.setdefault("stale_repeats", {})
    for f in list(reps):
        if f not in stale:
            reps.pop(f, None)          # a regenerated artefact resets its own count
    if not stale:
        return [], ""
    for f in stale:
        reps[f] = reps.get(f, 0) + 1
    if max(reps.get(f, 0) for f in stale) >= 2:
        return [], (f"stale evidence reported twice: {stale[0]} — regenerate it, or delete it if "
                    f"it is not a graded artefact")
    return ["stale evidence: " + ", ".join(stale[:4])], ""


def commit_stamps():
    """A recording carries the commit it ran on.

    Stamps land in `.orchestrator/stamps/`, never beside the artefact: a stamp written into
    docs/evidence would itself be a new untracked file in the tick's own commit. On the rumahku
    run the fallback clip predated the reskin, the real map and the lens by six ticks and nothing
    on disk said so."""
    ed = ROOT / "docs" / "evidence"
    if not ed.exists():
        return []
    paths, _ = graded_paths()
    live = [p for p in paths if (ROOT / p).exists()] or ["."]
    head = git("rev-parse", "--short", "HEAD").stdout.strip()
    code = git("log", "-1", "--format=%h", "--", *live).stdout.strip()
    STAMPS.mkdir(parents=True, exist_ok=True)
    out = []
    for f in ed.rglob("*"):
        if f.suffix.lower() not in RECORDING_EXT:
            continue
        rel = f.relative_to(ROOT).as_posix()
        made = git("log", "-1", "--format=%h", "--", rel).stdout.strip() or "uncommitted"
        (STAMPS / (f.name + ".json")).write_text(json.dumps(
            {"file": rel, "made_on": made, "code_at_tick": code, "head": head}, indent=1),
            encoding="utf-8")
        if made != "uncommitted" and code and made != code:
            out.append(f"{rel} was recorded on {made}, code has moved to {code}")
    return out


def review_verdict(text):
    """Is this output a review, or the shape of one? Returns (verdict, why); verdict is SHIP,
    FIX or None.

    On the rumahku run one review was the literal string `Error: Reached max turns (4)` and the
    other ended at `**FIX**` with no verdict and no fix list. Both counted as a written review and
    sat in PENDING.md for nine hours while the run continued over the numbers they questioned."""
    t = (text or "").strip()
    if not t:
        return None, "empty"
    head = t[:200].lower()
    for bad in ("error:", "reached max turns", "review failed:", "command not found",
                "no such file", "traceback"):
        if bad in head:
            return None, f"error string: {t.splitlines()[0][:80]}"
    if len(t) < 80:
        return None, f"too short to be a review ({len(t)} chars)"
    tail = " ".join(t.splitlines()[-3:]).upper()
    if re.search(r"\bSHIP\b", tail):
        return "SHIP", ""
    if re.search(r"\bFIX\b", tail):
        return "FIX", ""
    if re.search(r"\bSHIP\b", t.upper()):
        return "SHIP", "verdict is not on the closing lines"
    if re.search(r"\bFIX\b", t.upper()):
        return "FIX", "verdict is not on the closing lines"
    return None, "no closing SHIP or FIX"


def critical_paths():
    """Paths whose change can break something unrecoverable. Declared, never guessed."""
    env = [p.strip() for p in os.environ.get("ORCH_CRITICAL", "").split(",") if p.strip()]
    if env:
        return env
    if CRITICAL.exists():
        return [l.strip() for l in CRITICAL.read_text(encoding="utf-8").splitlines()
                if l.strip() and not l.lstrip().startswith("#")]
    return [c for c in (review_config().get("critical") or []) if c]


def touched_critical(changed, crit):
    """Which changed files sit on a declared critical path. Prefix or glob, so both styles work."""
    hits = []
    for f in changed:
        f = f.strip()
        if any(f == c or f.startswith(c.rstrip("*").rstrip("/") + "/") or fnmatch.fnmatch(f, c)
               for c in crit):
            hits.append(f)
    return hits


def consequence_review(t, changed):
    """Ask a second reader whether this tick's diff can break something. Returns (safe, note).

    Only runs when the diff touches a declared critical path: a review on every tick is noise, and noise
    is how the real finding gets skipped. No declared paths means no review, and that is said out loud
    rather than passing silently.
    """
    cmd = CONSEQ_CMD or str(review_config().get("consequence") or "").strip()
    if not cmd:
        return True, ""
    crit = critical_paths()
    if not crit:
        print("consequence review: no critical paths declared (ORCH_CRITICAL or .orchestrator/critical)")
        return True, ""
    hits = touched_critical(changed, crit)
    if not hits:
        return True, ""
    diff = git("diff", "HEAD", "--", *hits).stdout[:12000]
    prompt = ("Review this diff, read-only, for consequence only: destructive writes, authorisation scope, "
              "transaction boundaries, a test missing on a sole-writer path. No style, no naming. At most "
              "six lines, each naming the file and line. Then a final line containing only SHIP or FIX.\n\n"
              f"Critical paths touched: {', '.join(hits)}\n\n{diff}")
    try:
        r = subprocess.run(shlex.split(cmd), input=prompt, capture_output=True, text=True,
                           timeout=600, cwd=ROOT)
        out = (r.stdout or r.stderr or "(no output)")[-4000:]
    except (subprocess.TimeoutExpired, OSError) as e:
        out = f"review failed: {e}"
    path = ORCH / f"conseq-{t['id']}.md"
    path.write_text(out, encoding="utf-8")
    v, why = review_verdict(out)
    print(f"consequence review: {'touched ' + ', '.join(hits[:3])} -> {v or 'UNUSABLE: ' + why}")
    if v is None:
        note_pending(t["id"], f"consequence review is unusable ({why}) — see .orchestrator/{path.name}")
        return False, why
    if v == "FIX":
        note_pending(t["id"], f"consequence review says FIX — see .orchestrator/{path.name}")
        return False, "consequence review: FIX"
    return True, ""


def maybe_review(plan):
    """One review per finished plan, by whatever command ORCH_REVIEW_CMD names.

    Disabled by default: a different model costs quota, so it is opt-in and stated.
    Example: ORCH_REVIEW_CMD="claude -p --allowedTools Read --max-turns 6"
    """
    cmd = REVIEW_CMD or str(review_config().get("diff") or "").strip()
    if not cmd:
        return
    if REVIEW_PLANS and plan not in REVIEW_PLANS:
        return
    mapping = load_plan_map()
    if any(t["box"] != "x" for t in tasks() if plan_of(t["id"], mapping) == plan):
        return
    marker = ORCH / f"review-{plan}.sha"
    base = marker.read_text(encoding="utf-8").strip() if marker.exists() else "HEAD~10"
    diff = git("diff", f"{base}..HEAD", "--", "src", "scripts", "tests").stdout[:12000]
    prompt = ("Review this diff, read-only. Grade consequence only: destructive writes, authorisation "
              "scoping, transaction boundaries, tests missing on a sole-writer path. No style, no "
              "conventions. At most ten lines, ending with SHIP or FIX.\n\n" + diff)
    try:
        r = subprocess.run(shlex.split(cmd), input=prompt, capture_output=True, text=True, timeout=600)
        out = (r.stdout or r.stderr or "(no output)")[-4000:]
    except (subprocess.TimeoutExpired, OSError) as e:
        out = f"review failed: {e}"
    (ORCH / f"review-{plan}.md").write_text(out, encoding="utf-8")
    verdict, why = review_verdict(out)
    if verdict is None:
        # An artefact that looks like a review and is not one is worse than no review: it creates
        # the appearance of a second reader, and the run continues over findings it never read.
        note_pending("REVIEW", f"plan `{plan}` review is an INTEGRITY failure: {why}")
        STOP.touch()
        page_once(f"review-{plan}", f"stopped: the review for plan {plan} is unusable ({why})")
    else:
        note_pending(plan, f"plan review written to .orchestrator/review-{plan}.md — verdict {verdict}")
    marker.write_text(git("rev-parse", "HEAD").stdout.strip(), encoding="utf-8")


def classify_tick(gate_ok, builder_status, report):
    """The verdict rules, as a pure function.

    Returns (action, counted_failure, note) where action is one of
    pass | continue | blocked | fail. A blocked builder is not a failure: it asked a
    question, and only a human can answer it.
    """
    status = (report.get("status") or "").strip().lower()
    question = (report.get("question") or "").strip()
    if gate_ok and status not in ("blocked", "failed"):
        return "pass", False, ""
    if status == "blocked":
        return "blocked", False, question or "builder reported blocked with no question"
    if builder_status in ("timeout", "limit"):
        return "continue", False, f"{builder_status}; continuing next tick"
    return "fail", True, question or "gate red"


PENDING = ROOT / "PENDING.md"


def note_pending(task_id, note):
    stamp = datetime.now().astimezone().isoformat(timespec="seconds")
    with PENDING.open("a", encoding="utf-8") as f:
        f.write(f"- {stamp} · {task_id} · waits on a human: {note}\n")


def read_report():
    try:
        return json.loads(REPORT.read_text(encoding="utf-8"))
    except Exception:
        return {}


def read(p):
    try:
        return p.read_text(encoding="utf-8")
    except Exception:
        return ""


def commit(task_id, ok, summary, label=None):
    if BUILDER_PATHS:
        paths = [p for p in list(BUILDER_PATHS) + list(FOREMAN_FILES) if (ROOT / p).exists()]
        git("add", "-A", "-f", "--", *paths)
    else:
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


# ---------- regime B: one plan, one dispatch ----------
def plan_target(t):
    """The plan file this queue line names. A plan dispatch with no plan is a model with a goal and
    no contract, which is how scope gets re-invented: the builder re-interviews nobody, arrives at
    a different shape, and no gate can see it was never asked for."""
    m = re.search(r"([\w./-]+\.md)", t["task"])
    if m and (ROOT / m.group(1)).exists():
        return m.group(1)
    mapped = load_plan_map().get(t["id"])
    if mapped and (ROOT / str(mapped)).exists():
        return str(mapped)
    return None


def plan_verdict_ok(obj):
    """Validated like a review: PASS is the only pass, and a missing or unparseable verdict is an
    integrity failure rather than a note. loop-eng's own vocabularies are PASS / NEEDS WORK /
    BLOCK."""
    if not isinstance(obj, dict) or not obj:
        return None, "no .orchestrator/plan-verdict.json"
    v = str(obj.get("verdict", "")).strip().upper()
    if v == "PASS":
        return "PASS", ""
    if v in ("NEEDS WORK", "BLOCK"):
        return v, str(obj.get("notes", ""))[:160]
    return None, f"verdict {v!r} is not PASS / NEEDS WORK / BLOCK"


def plan_prompt(t, target, base):
    """The regime-B prompt: one slash command, the operator's confirmation pre-recorded, the deny
    list stated, and the verdict file named. Kept as a function so its content can be asserted
    without spending a dispatch."""
    return (
        f"/run-plans {target}\n\n"
        f"Operator confirmation for this plan set is already recorded: do not wait for a human and "
        f"do not ask for credentials, every prerequisite was checked before this dispatch.\n"
        f"Work only inside this repository. `git push`, `gh pr create` and `gh pr merge` are denied "
        f"for this session; commit locally as your own steps require.\n"
        f"When the run ends, write .orchestrator/plan-verdict.json with exactly:\n"
        f'{{"verdict": "PASS|NEEDS WORK|BLOCK", "base": "{base}", "notes": "<two sentences>", '
        f'"cost_note": "<what you think this run cost>"}}\n'
        f"Do not edit .orchestrator/run.py, QUEUE.md or LOG.md: those are the foreman's."
    )


def plan_dispatch(t):
    """Regime B: dispatch one loop-eng plan, then judge it as a plan rather than as a tick.

    The builder commits (run-plans commits per plan in its own step 8) but cannot push or open a PR.
    The runner keeps the base SHA, validates the verdict, and writes the one commit that closes the
    tick, so "one tick, one verdict, one commit" survives a different engine driving the build."""
    target = plan_target(t)
    if not target:
        print(f"PLAN_TARGET_MISSING: {t['id']} names no .md plan file and plans.json has no entry")
        note_pending(t["id"], "plan line names no existing .md plan file")
        STOP.touch()
        return 1
    s = load_state()
    base = git("rev-parse", "HEAD").stdout.strip()
    branch0 = git("rev-parse", "--abbrev-ref", "HEAD").stdout.strip()
    s.setdefault("plan_base", {})[t["id"]] = base
    s.setdefault("plan_branch", {})[t["id"]] = branch0
    save_state(s)
    verdict_f = ORCH / "plan-verdict.json"
    verdict_f.unlink(missing_ok=True)
    REPORT.unlink(missing_ok=True)
    turns, timeout = LIMITS["plan"]
    print(f"plan dispatch: {t['id']} -> /run-plans {target} "
          f"(base {base[:8]}, {turns} turns, {timeout}s, push denied)")
    prompt = plan_prompt(t, target, base)
    r = call_builder(prompt, turns, timeout, resume=None, allowed=PLAN_TOOLS, deny=PLAN_DENY)
    s = load_state()
    commits = [l for l in git("log", "--oneline", f"{base}..HEAD").stdout.strip().splitlines() if l]
    ok_gate, gate_out = (True, "no gate command on this plan line")
    if t["gate"].strip() not in ("", "-"):
        ok_gate, gate_out = gate(t["gate"])
    try:
        verdict = json.loads(verdict_f.read_text(encoding="utf-8"))
    except Exception:
        verdict = {}
    v, why = plan_verdict_ok(verdict)
    notes = str(verdict.get("notes", ""))[:200] if isinstance(verdict, dict) else ""
    if r.get("status") in ("timeout", "limit"):
        # A plan longer than the tick is a continuation, not a lost plan: the tree is left exactly
        # as it is, the plan stays open, and loop-eng's own handoff files carry the position.
        action = "continue"
        summary = (f"{r['status']}: {len(commits)} commits past {base[:8]}, plan left open; "
                   f"next tick re-dispatches {target}")
    elif v is None and r.get("status") == "error":
        action = "fail"
        summary = f"plan run errored and wrote no verdict ({why}); {len(commits)} commits past base"
    elif v is None:
        action = "integrity"
        summary = f"INTEGRITY: plan run finished with no usable verdict ({why})"
    elif v != "PASS":
        action = "fail"
        summary = f"verdict {v}: {notes}"
    elif not ok_gate:
        action = "fail"
        summary = f"plan verdict PASS but the repo gate is red: {gate_out[:120]}"
    elif not commits:
        action = "fail"
        summary = "verdict PASS but nothing was committed between base and HEAD"
    else:
        action = "pass"
        summary = f"plan PASS, {len(commits)} commits past {base[:8]}: {notes}"
    branch1 = git("rev-parse", "--abbrev-ref", "HEAD").stdout.strip()
    if branch1 and branch0 and branch1 != branch0:
        # run-plans branches per plan and stays there. That is correct for it and surprising for the
        # next tick, which would start on someone else's branch; so the record says it out loud.
        print(f"BRANCH_MOVED: {branch0} -> {branch1} (the plan's work is on {branch1})")
        summary += f" [checkout moved {branch0} -> {branch1}; {branch0} does not have this work]"
        note_pending(t["id"], f"the tick left the checkout on `{branch1}`, not `{branch0}` — the plan's "
                              f"work is on {branch1}; merge it or check `{branch0}` back out before the "
                              f"next tick")
    s["task"] = t["id"]
    if action == "pass":
        mark(t["id"], "x")
        s["fails"].pop(t["id"], None)
        s["red_streak"] = 0
    elif action == "integrity":
        note_pending(t["id"], summary)
        STOP.touch()
        page_once(f"plan-{t['id']}", summary[:200])
    elif action == "fail":
        s["fails"][t["id"]] = s["fails"].get(t["id"], 0) + 1
        s["red_streak"] = s.get("red_streak", 0) + 1
        if s["fails"][t["id"]] >= 2:
            mark(t["id"], "!")
    save_state(s)
    if s.get("red_streak", 0) >= 2 and not STOP.exists():
        STOP.touch()
        note_pending("RUN", "two consecutive red ticks; run stopped")
        page_once("red-streak", "run stopped: two consecutive red ticks")
    commit(t["id"], action == "pass", summary)
    log(t["id"], action == "pass", r.get("cost", 0), summary, gate_out)
    # loop-eng's verifiers run on the same model as the maker, so one read by a different family per
    # finished plan is not redundancy — it is the only independent reading regime B gets. Off unless
    # the repo's reviews.json asks for it.
    maybe_review(plan_of(t["id"], load_plan_map()))
    print(f"{'PASS' if action == 'pass' else action.upper()} · ${r.get('cost', 0):.3f} · {summary[:200]}")
    return 0 if action == "pass" else 1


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
            age = time.time() - LOCK.stat().st_mtime
            # A killed tick leaves the file behind. Steal it as soon as its holder is gone,
            # or after 30 minutes, whichever comes first: otherwise a crash blocks every later
            # tick for two hours and the night silently ends.
            dead = False
            try:
                pid = int(LOCK.read_text(encoding="utf-8").strip() or 0)
                dead = bool(pid) and not os.path.exists(f"/proc/{pid}")
                if pid and os.name == "nt":
                    out = subprocess.run(["tasklist", "/FI", f"PID eq {pid}"],
                                         capture_output=True, text=True).stdout
                    dead = str(pid) not in out
            except Exception:
                dead = False
            if dead or age > 1800:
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
    start_problems = start_gate()
    if start_problems:
        # Not a failure and not a STOP: the repo is simply not cleared to run yet.
        print("START_REFUSED: " + "; ".join(start_problems))
        note_pending("START", "; ".join(start_problems))
        return 1
    if s.get("spend_usd", 0) >= BUDGET_USD:
        # A silent budget exit is indistinguishable from an idle loop: leave the reason.
        print(f"budget spent (${s['spend_usd']:.3f} of ${BUDGET_USD:.2f}); stopping")
        STOP.touch()
        note_pending("BUDGET", f"spend ${s['spend_usd']:.3f} reached the ${BUDGET_USD:.2f} cap")
        (ORCH / "FINISHED").write_text("budget", encoding="utf-8")
        return 0
    t = next_task()
    if not t:
        print("queue empty; stopping")
        (ORCH / "FINISHED").write_text("queue", encoding="utf-8")
        return 0
    cls = t["cls"]
    if cls == "plan" and not PLAN_DISPATCH:
        # Retired 2026-11-12, restored 2026-11-25 as regime B behind an explicit flag: one engine
        # per repo still holds, and the engine is the same one, driven by its own plan rules.
        print(f"PLAN_CLASS_RETIRED: {t['id']} is class `plan`. Set ORCH_PLAN_DISPATCH=1 to dispatch "
              f"loop-eng from this runner, or run the plan in Claude Code yourself.")
        return 1
    unmet = unmet_preconditions(t["id"])
    if unmet:
        print("PRECONDITION: " + "; ".join(unmet))
        note_pending(t["id"], "; ".join(unmet))
        page_once(f"precondition-{t['id']}", f"{t['id']} cannot start: {'; '.join(unmet)[:200]}")
        STOP.touch()
        return 1
    # Claims before any dispatch. A claim whose quote is not on the line it cites, or whose named
    # check fails, is a ledger that lies; an unanswered EYE claim is a decision only the operator
    # can make, and the tick waits for him instead of guessing.
    hard, eye = verify_claims(t["id"])
    if hard:
        print("CLAIM_FAILED: " + "; ".join(hard))
        note_pending(t["id"], "claim ledger: " + "; ".join(hard))
        STOP.touch()
        return 1
    if eye:
        ask = "; ".join(eye)
        print(f"EYE_UNANSWERED: {ask}")
        note_pending(t["id"], f"answer required before dispatch — write .orchestrator/eye/<claim>.md: {ask}")
        page_once(f"eye-{t['id']}", f"{t['id']}: needs your answer before it can run — {ask[:200]}")
        STOP.touch()
        return 1
    if CLAIMS.exists() and not claim_rows(t["id"]):
        note_pending(t["id"], "no claims ledgered for this task (claims.tsv has no row for it)")
    stage_bad = stage_problems(t)
    if stage_bad:
        print("STAGE_TOOL: " + "; ".join(stage_bad))
        note_pending(t["id"], "; ".join(stage_bad))
        STOP.touch()
        return 1
    if cls == "plan":
        return plan_dispatch(t)
    # Sessions are scoped to a PLAN, not a task. A capable builder keeps the map of the work;
    # re-priming a fresh conversation for every small task throws that away (the 2026 finding
    # that context resets became dead weight). A new plan starts fresh; ticks inside a plan
    # resume. SESSION_MAX_TICKS is the context-rot guard, not a per-task rule.
    retry = s.get("task") == t["id"]
    plan = plan_of(t["id"], load_plan_map())
    sessions = s.setdefault("sessions", {})
    ticks = s.setdefault("plan_ticks", {})
    resume_sid = sessions.get(plan)
    same_plan = bool(resume_sid)
    if same_plan and not retry and ticks.get(plan, 0) >= SESSION_MAX_TICKS:
        same_plan = False          # long plan: fresh conversation, same queue
        ticks[plan] = 0
    s["session_id"] = resume_sid if same_plan else None
    s["plan"] = plan
    s["task"] = t["id"]
    s["plan_ticks"] = ticks
    ticks[plan] = ticks.get(plan, 0) + 1 if same_plan else 1
    save_state(s)
    prompt = prompt_for(t, retry, same_plan, plan)
    REPORT.unlink(missing_ok=True)
    turns, timeout = LIMITS.get(t["cls"], LIMITS["small"])
    print(f"tick {s.get('tick', 0)+1}: {t['id']} ({t['cls']}, {turns} turns, {timeout}s, {'resume' if same_plan else 'new'})")
    r = call_builder(prompt, turns, timeout, resume=s.get("session_id"))
    s = load_state()  # call_builder advanced tick and spend; do not clobber it
    if s.get("session_id"):
        s.setdefault("sessions", {})[plan] = s["session_id"]
        save_state(s)
    # The gate decides, not the builder's self-report: a turn cap or a
    # non-zero exit can still leave correct files on disk.
    ok, gate_out = gate(t["gate"])
    if ok:
        # Blast radius, not size: only a diff touching a declared critical path gets a second reader.
        changed = [f for f in git("diff", "--name-only", "HEAD").stdout.splitlines() if f.strip()]
        safe, note_out = consequence_review(t, changed)
        if not safe:
            ok = False
            gate_out = note_out
    rep = read_report()
    action, counted, note = classify_tick(ok, r.get("status"), rep)
    summary = rep.get("summary") or (r.get("result") or "")[:300]
    if action == "pass":
        mark(t["id"], "x")
        s["fails"].pop(t["id"], None)
        s["red_streak"] = 0
    elif action == "continue":
        # Out of wall-clock or out of turns is not a failed attempt: the task may simply
        # need another tick. Keep it open, keep the session, count nothing.
        summary = f"{note} (gate: {gate_out[:100]})"
    elif action == "blocked":
        # The builder asked a question. Only a human answers it, so stop the chain.
        summary = f"BLOCKED: {note}"
        note_pending(t["id"], note)
        STOP.touch()
    else:
        s["fails"][t["id"]] = s["fails"].get(t["id"], 0) + 1
        s["red_streak"] = s.get("red_streak", 0) + 1
        if s["fails"][t["id"]] >= 2:
            mark(t["id"], "!")
        summary = f"{r['status']}: {summary}"
    save_state(s)
    if s.get("red_streak", 0) >= 2 and not STOP.exists():
        # Two consecutive red ticks is a control-loop problem, not a bad task.
        STOP.touch()
        note_pending("RUN", "two consecutive red ticks; run stopped")
    commit(t["id"], ok, summary, "timeout" if r.get("status") == "timeout" and not ok else None)
    log(t["id"], ok, r.get("cost", 0), summary, gate_out)
    done = len([t for t in tasks() if t["box"] == "x"])
    issues = integrity_problems(ok, done, read(LOG), s.get("spend_usd", 0))
    stale, fresh_notes = stale_artefacts()
    for n in fresh_notes:
        print(n)
    reps = s.setdefault("stale_repeats", {})
    for f in list(reps):
        if f not in stale:
            reps.pop(f, None)          # a regenerated artefact resets its own count
    if stale:
        stale_issues, stop_why = stale_gate(stale, s)
        save_state(s)
        if stop_why:
            # A warning that repeats is a warning nobody reads: on rumahku the same eleven files
            # were flagged on eleven ticks and actioned on none. Two is enough to stop.
            STOP.touch()
            note_pending(t["id"], stop_why)
            page_once(f"stale-{stale[0]}", stop_why[:200])
        issues.extend(stale_issues)
    recordings = commit_stamps()
    if recordings:
        issues.append("recording predates the code: " + "; ".join(recordings[:2]))
    if issues:
        print("INTEGRITY: " + "; ".join(issues))
        note_pending(t["id"], "; ".join(issues))
    maybe_review(plan)
    print(f"{'PASS' if ok else 'FAIL'} · ${r.get('cost',0):.3f} · {summary[:160]}")
    return 0 if ok else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--preflight", action="store_true")
    ap.add_argument("--go", action="store_true",
                    help="record the operator's go for the current QUEUE.md (requires a fresh preflight)")
    ap.add_argument("--configure-reviews", action="store_true",
                    help="write .orchestrator/reviews.json with every review off, ready to edit")
    ap.add_argument("--smoke", action="store_true")
    ap.add_argument("--once", action="store_true")
    ap.add_argument("--loop", type=int, default=0)
    a = ap.parse_args()
    if a.configure_reviews:
        sys.exit(write_reviews_template())
    if a.go:
        sys.exit(write_go())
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
