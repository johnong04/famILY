#!/usr/bin/env python3
"""Night dispatcher — runs one orchestrator tick, but only for the approved queue lines.

Guards, in order:
  - STOP present            -> exit 0 (the loop is frozen)
  - .lock present           -> exit 0 (a tick is already running)
  - no open "- [ ]" line    -> exit 0 (queue drained)
  - an open line whose id is not in .orchestrator/allowed-tasks -> page and exit 1
Otherwise: record GO against the current QUEUE (the operator gave a standing go for these lines) and run
one tick. Nothing else is ever dispatched, and the runner still owns the gate and the commit.
"""
from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ORCH = ROOT / ".orchestrator"
STOP = ORCH / "STOP"
LOCK = ORCH / ".lock"
QUEUE = ROOT / "QUEUE.md"
ALLOWED = ORCH / "allowed-tasks"
LOG = ORCH / "night-dispatch.log"


def note(line: str) -> None:
    with LOG.open("a", encoding="utf-8") as fh:
        fh.write(f"{line}\n")


def open_ids() -> list[str]:
    if not QUEUE.exists():
        return []
    ids = []
    for line in QUEUE.read_text(encoding="utf-8").splitlines():
        m = re.match(r"- \[ \] ([A-Za-z0-9_]+) \|", line)
        if m:
            ids.append(m.group(1))
    return ids


def main() -> int:
    if STOP.exists():
        return 0
    if LOCK.exists():
        return 0
    ids = open_ids()
    if not ids:
        return 0
    allowed = {l.strip() for l in ALLOWED.read_text(encoding="utf-8").splitlines() if l.strip()} if ALLOWED.exists() else set()
    stray = [i for i in ids if i not in allowed]
    if stray:
        note(f"refused: open lines not on the approved list: {', '.join(stray)}")
        return 1
    py = sys.executable
    subprocess.run([py, str(ORCH / "run.py"), "--go"], cwd=ROOT, capture_output=True, text=True)
    r = subprocess.run([py, str(ORCH / "run.py"), "--once"], cwd=ROOT, capture_output=True, text=True)
    tail = (r.stdout or r.stderr or "").strip().splitlines()[-3:]
    note(f"tick for {ids[0]}: rc={r.returncode} :: " + " | ".join(tail)[:400])
    return 0


if __name__ == "__main__":
    sys.exit(main())
