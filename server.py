#!/usr/bin/env python3
"""Lane office: a tiny local, read-only status feed for the T3 Code threads.

Serves two things on 127.0.0.1 only:
  /state.json   who is working, who needs the founder, who is finished
  /             the office page (files in ./web)

It opens T3 Code's database read-only and never writes to it. Besides titles,
statuses, times and counts it sends one short line of what each lane last
said it was doing, the lane's own to-do steps and the bare name of the file it
is on, so the office can show the work in plain words. Anything shaped like a
key, token, password or email address is hidden first. It sends no commands,
no file contents and no full messages. Nothing leaves this machine.
"""
import argparse
import json
import os
import re
import sqlite3
import subprocess
import sys
import threading
import urllib.parse
import urllib.request
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
_git_cache = {}
WEB = os.path.join(HERE, "web")
DEFAULTS = {"host": "127.0.0.1", "port": 4517, "database": "~/.t3/userdata/statev2.sqlite",
            "manager": {"titles": ["Orchestrator"]}, "hideTitles": ["New thread"], "origins": [], "repos": {},
            "showText": True, "demo": False, "recentHours": 24, "maxDesks": 24, "projects": []}
CONFIG, DB, ALLOWED_ORIGINS = dict(DEFAULTS), "", set()
# What this feed needs to find in T3 Code's data. If a T3 Code update moves any of it, the office says so
# in plain words instead of going blank.
NEEDS = {
    "projection_projects": ["project_id", "title", "workspace_root", "deleted_at"],
    "orchestration_v2_projection_threads": ["thread_id", "project_id", "title", "payload_json", "deleted_at", "archived_at"],
    "orchestration_v2_projection_runs": ["thread_id", "run_id", "ordinal", "status", "requested_at", "completed_at", "payload_json"],
    "orchestration_v2_projection_runtime_requests": ["thread_id", "kind", "created_at", "status"],
    "orchestration_v2_projection_turn_items": ["turn_item_id", "thread_id", "run_id", "type", "updated_at", "payload_json"],
    "orchestration_v2_turn_item_positions": ["thread_id", "ordinal", "turn_item_id"],
    "scheduled_tasks": ["title", "enabled", "next_run_at", "last_run_at", "thread_id"],
}


class FeedProblem(Exception):
    """Something the person can act on; the words are shown on the office page."""
    def __init__(self, code, words):
        super().__init__(words)
        self.code, self.words = code, words


def configure(config):
    """One office per T3 Code data folder: run a second copy with another settings file for a second office."""
    global CONFIG, DB, ALLOWED_ORIGINS
    if config.get("demo"):                             # the made-up team uses nothing of yours: no data file, no board, no folders
        config = {key: config[key] for key in ("demo", "host", "port", "origins") if key in config}
    CONFIG = {**DEFAULTS, **config}
    DB = os.path.expanduser(CONFIG["database"])
    ALLOWED_ORIGINS = {"t3code://app", "t3code-dev://app", *CONFIG.get("origins", [])}
    _git_cache.clear()


def check_layout(db):
    missing = []
    for table, columns in NEEDS.items():
        have = {row[1] for row in db.execute("pragma table_info(%s)" % table)}
        if not have:
            missing.append(table)
        else:
            missing += ["%s.%s" % (table, column) for column in columns if column not in have]
    if missing:
        raise FeedProblem("layout", "This version of T3 Code keeps its records differently from the versions this office was "
                          "built for, so the office cannot read them yet (missing: %s). Your T3 Code is not affected."
                          % ", ".join(missing[:4]))
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
         ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml",
         ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8"}

ACTIVE = {"running", "starting", "preparing", "queued", "waiting"}
TOOL_WORDS = [
    (re.compile(r"^(Read|NotebookRead)$"), "reading files"),
    (re.compile(r"^(Edit|Write|NotebookEdit|MultiEdit)$"), "editing a file"),
    (re.compile(r"^(Grep|Glob|ToolSearch)$"), "searching"),
    (re.compile(r"^AskUserQuestion$"), "asking you a question"),
    (re.compile(r"request_secret|send_to_user"), "asking you for something"),
    (re.compile(r"t3_thread_(send|launch|configure|update)"), "briefing a lane"),
    (re.compile(r"t3_thread_|t3_pending|t3_project|orchestrator"), "checking on the lanes"),
    (re.compile(r"schedule"), "setting a timer"),
    (re.compile(r"(?i)notion"), "updating Notion"),
    (re.compile(r"(?i)websearch|webfetch|web-fetch"), "looking something up"),
    (re.compile(r"(?i)preview|html_"), "drawing a page"),
    (re.compile(r"^(Agent|Task|Workflow)$"), "briefing a helper"),
    (re.compile(r"^Skill$"), "opening a guide"),
]
ITEM_WORDS = {
    "command_execution": "running a command",
    "file_change": "editing a file",
    "reasoning": "thinking",
    "assistant_message": "writing up",
    "user_message": "reading your message",
    "compaction": "tidying its notes",
    "checkpoint": "saving a checkpoint",
    "user_input_request": "asking you a question",
    "secret_request": "asking you for something",
}


def seconds(iso):
    if not iso:
        return None
    try:
        return datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def load(text):
    try:
        return json.loads(text) if text else {}
    except ValueError:
        return {}


_git_lock = threading.Lock()


def git(cwd, *args):   # read-only questions only
    try:
        done = subprocess.run(["git", "-C", cwd, *args], capture_output=True, text=True, timeout=6)
    except (OSError, subprocess.SubprocessError):
        return None
    return done.stdout.strip() if done.returncode == 0 else None


def git_facts(root, branch, worktree):
    """Saved and unsaved work on a lane's branch. Read-only git questions, cached."""
    rule = CONFIG.get("repos", {}).get(root)
    if not rule or not branch:
        return {}
    key = (root, branch)
    now = time.time()
    with _git_lock:
        hit = _git_cache.get(key)
        if hit and now - hit[0] < 20:
            return hit[1]
    facts = {}
    ahead = git(root, "rev-list", "--count", "%s..%s" % (rule["start"], branch))
    if ahead is not None:
        facts["saved"] = int(ahead)
        merged = subprocess.run(["git", "-C", root, "merge-base", "--is-ancestor", branch, rule["mergedInto"]],
                                capture_output=True, timeout=6).returncode == 0
        facts["merged"] = bool(merged and int(ahead) > 0)
    if worktree and os.path.isdir(worktree):
        dirty = git(worktree, "status", "--porcelain")
        if dirty is not None:
            facts["unsaved"] = len([line for line in dirty.splitlines() if line.strip()])
    with _git_lock:
        _git_cache[key] = (now, facts)
    return facts


KINDS = {"running a command": "terminal", "editing a file": "edit", "reading files": "read", "searching": "read",
         "looking something up": "web", "asking you a question": "ask", "asking you for something": "ask",
         "briefing a lane": "talk", "checking on the lanes": "talk", "briefing a helper": "talk",
         "updating Notion": "notes", "writing up": "write", "tidying its notes": "tidy",
         "running the checks": "terminal", "saving its work": "terminal", "looking through the files": "read",
         "running a script": "terminal", "keeping its to-do list": "notes"}
QUIET = {"reasoning", "system_notice", "checkpoint", "user_message", "run_interrupt_request", "run_interrupt_result", "error",
         "notification", "todo_list"}
COMMANDS = [
    (re.compile(r"\b(pytest|vitest|jest|playwright|unittest|npm (run )?test|typecheck|tsc|lint|eslint|ruff|mypy|check|verify|prove)\b"), "running the checks"),
    (re.compile(r"\bgit (add|commit|merge|cherry-pick|tag)\b"), "saving its work"),
    (re.compile(r"^\s*(rg|grep|sed|cat|ls|find|wc|head|tail|git (log|diff|status|show))\b"), "looking through the files"),
    (re.compile(r"\b(python3?|node|npm run|npx|bash|sh|make)\b"), "running a script"),
]
HIDDEN = [
    re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}"),
    re.compile(r"\b\d{6,12}:[A-Za-z0-9_-]{30,}"),
    re.compile(r"\beyJ[A-Za-z0-9_-]{10,}(\.[A-Za-z0-9_-]{6,}){1,2}"),
    re.compile(r"\b(sk|pk|rk|sbp|sb_secret|sb_publishable|ghp|gho|ghs|github_pat|xox[a-z])[_-][A-Za-z0-9_-]{12,}"),
    re.compile(r"\b[a-z][a-z0-9+.-]*://[^\s/:@]+:[^\s/@]+@\S+"),
    re.compile(r"(?i)\b(pass(word|phrase)?|secret|token|api[_ -]?key|service[_ -]?role[_ -]?key)\b(\s*[:=]\s*|\s+is\s+)\S+"),
    re.compile(r"\b[A-Fa-f0-9]{40,}\b"),
    re.compile(r"\b[A-Za-z0-9+/_-]{48,}={0,2}"),
]


EMPTY_WORDS = re.compile(r"(?i)^(lane \d+[a-z]?( fix round)?( is)? (now )?(complete|finished|done)|audit complete|round \d+ is \w+|final state|"
                         r"summary( of .*)?|objective|status|result|what (was|i) (done|did)|done|built and verified.*)[.:!]*$")


def tidy(text, limit=120):
    """One short, plain line: no markdown marks, nothing secret-shaped, cut at a sentence.
    Opening lines that only say "Lane 3 is complete" are skipped for the first line with content."""
    if not text:
        return None
    first = None
    for raw in str(text).splitlines():
        line = raw.strip()
        if not line or line.startswith(("```", "|", "---")):
            continue
        line = re.sub(r"^[#>*\-\s]+|^\d+[.)]\s+", "", line)
        line = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", line)
        line = re.sub(r"[*_`]+", "", line)
        line = re.sub(r"(/[\w.@~-]+){2,}/([\w.@-]+)", r"\2", line)      # a long path becomes the file's bare name
        for pattern in HIDDEN:
            line = pattern.sub("[hidden]", line)
        line = " ".join(line.split())
        while line:
            cut = re.search(r"(?<=[a-z0-9)\]\"'])([.!?](\s|$)|:$)", line[12:])
            sentence, rest = (line[:12 + cut.start() + 1], line[12 + cut.end():]) if cut else (line, "")
            if first is None:
                first = sentence
            if not EMPTY_WORDS.match(sentence.strip()) and len(sentence.strip()) > 14:
                first = sentence
                rest = None
                break
            line = rest.strip()
        else:
            continue
        break
    if not first:
        return None
    line = first.rstrip(":").strip()
    if len(line) > limit:
        line = line[:limit - 1].rsplit(" ", 1)[0].rstrip(",;:") + "…"
    return line or None


def bare(path):
    name = os.path.basename(str(path or "").strip().rstrip("/"))
    # a real file name has an ending (".py"); a bare word such as "write" is the tool's own name, not a file
    return name if 0 < len(name) <= 48 and "." in name.strip(".") and not any(p.search(name) for p in HIDDEN) else None


def activity(item_type, payload):
    """(short words, kind of work) for one recorded step."""
    if item_type == "dynamic_tool":
        name = str(payload.get("toolName") or "")
        if re.fullmatch(r"(?i)read|notebookread", name):
            title = str(payload.get("title") or "")
            file = bare(title.split(None, 1)[1]) if " " in title and ("/" in title or "." in title) else None
            return ("reading " + file if file else "reading files"), "read"
        if re.fullmatch(r"(?i)edit|write|multiedit|notebookedit", name):
            title = str(payload.get("title") or "")
            file = bare(title.split(None, 1)[1]) if " " in title and ("/" in title or "." in title) else None
            return ("editing " + file if file else "editing a file"), "edit"
        for pattern, word in TOOL_WORDS:
            if pattern.search(name):
                return word, KINDS.get(word, "other")
        return "using a tool", "other"
    if item_type == "file_change":
        file = bare(payload.get("fileName"))
        return ("editing " + file if file else "editing a file"), "edit"
    if item_type == "command_execution":
        command = str(payload.get("input") or payload.get("title") or "")
        for pattern, word in COMMANDS:
            if pattern.search(command):
                return word, KINDS[word]
        return "running a command", "terminal"
    if item_type in ("file_search", "web_search"):
        return ("searching", "read") if item_type == "file_search" else ("looking something up", "web")
    if item_type == "subagent":
        return "briefing a helper", "talk"
    word = ITEM_WORDS.get(item_type, "working")
    return word, KINDS.get(word, "other")


def activity_word(item_type, payload):
    return activity(item_type, payload)[0]


def read_board():
    """The day's agenda, if the control thread wrote one. A plain file next to this script."""
    path = CONFIG.get("board")
    if not path:
        return None
    try:
        with open(os.path.join(HERE, path), encoding="utf-8") as handle:
            board = json.load(handle)
    except (OSError, ValueError):
        return None
    return board if board.get("date") == datetime.now().strftime("%Y-%m-%d") else None


def build_board(people):
    """Two lists for the wall: what is on for today, and what is done so far today."""
    midnight = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
    lanes = sorted((p for p in people if not p["manager"]), key=lambda p: (p["label"] or "zz", p["title"]))
    by_label = {p["label"]: p for p in lanes if p["label"]}
    written = read_board()
    agenda, achieved = [], []

    def progress(lane):
        steps = lane.get("todo") or []
        return {"done": sum(1 for s in steps if s["state"] == "done"), "total": len(steps)} if steps else None

    def current(lane):
        return next((s["text"] for s in lane.get("todo") or [] if s["state"] == "now"), None)

    if written:
        for item in written.get("agenda") or []:
            lane = by_label.get(str(item.get("lane") or "").zfill(2)) if item.get("lane") is not None else None
            agenda.append({"text": tidy(item.get("text"), 150), "lane": lane["label"] if lane else None, "id": lane["id"] if lane else None,
                           "state": "done" if item.get("done") else (lane["state"] if lane else "todo"),
                           "detail": None if item.get("done") or not lane else current(lane) or lane.get("line"),
                           "progress": progress(lane) if lane else None})
        for item in written.get("achieved") or []:
            achieved.append({"text": tidy(item.get("text"), 150), "lane": None, "id": None, "at": item.get("at"), "detail": None})
    else:
        for lane in lanes:
            ended = seconds(lane["endedAt"]) or 0
            if lane["state"] == "done" and (ended < midnight or not lane["runs"]):
                continue
            if lane["state"] == "done":
                continue                               # finished today: it is on the other board
            agenda.append({"text": lane["name"], "lane": lane["label"], "id": lane["id"], "state": lane["state"],
                           "detail": current(lane) or lane.get("line") or (lane.get("note") if lane["state"] == "working" else None),
                           "progress": progress(lane)})
    for lane in lanes:
        ended = seconds(lane["endedAt"]) or 0
        if lane["state"] == "done" and ended >= midnight:
            achieved.append({"text": lane["name"], "lane": lane["label"], "id": lane["id"], "at": lane["endedAt"],
                             "detail": lane.get("note"), "progress": progress(lane)})
        elif lane["state"] in ("working", "needs_you"):
            for step in [s for s in lane.get("todo") or [] if s["state"] == "done"][-3:]:
                achieved.append({"text": step["text"], "lane": lane["label"], "id": lane["id"], "at": None, "detail": None, "step": True})
    achieved.sort(key=lambda a: (a.get("at") is None, -(seconds(a.get("at")) or 0)))
    today = [p for p in lanes if p["state"] != "done" or (seconds(p["endedAt"]) or 0) >= midnight]
    return {"written": bool(written), "title": (written or {}).get("title"), "note": " ".join(str((written or {}).get("note") or "").split())[:240] or None, "agenda": [a for a in agenda if a["text"]],
            "achieved": [a for a in achieved if a["text"]],
            "lanesDone": sum(1 for p in today if p["state"] == "done"), "lanesToday": len(today)}


def choose(threads, projects, runs, pending, latest):
    """Who gets a desk. Everyone still working or waiting for an answer, the control thread, and whoever was
    active in the last hours; the rest would only crowd the room. Returns the threads kept and how many were left out."""
    now = time.time()
    hours, cap = CONFIG.get("recentHours") or 0, CONFIG.get("maxDesks") or 0
    wanted = set(CONFIG.get("projects") or [])
    managers, hidden = set(CONFIG.get("manager", {}).get("titles", [])), set(CONFIG.get("hideTitles", []))
    always, rest, older = [], [], 0
    for row in threads:
        project = projects.get(row["project_id"])
        if row["title"] in hidden or project is None or (wanted and project["title"] not in wanted):
            continue
        thread_runs = runs.get(row["thread_id"], [])
        last = thread_runs[-1] if thread_runs else None
        if last is None and row["title"] not in managers and not re.match(r"\s*Lane\s+\d", row["title"] or ""):
            continue                                   # a side thread that was never given a job
        item = latest.get(row["thread_id"])
        active = max(seconds(row["created_at"]) or 0, (seconds(item["updated_at"]) or 0) if item else 0,
                     *[seconds((last or {}).get(key)) or 0 for key in ("completed_at", "started_at", "requested_at")])
        if row["title"] in managers or pending.get(row["thread_id"]) or (last and last["status"] in ACTIVE):
            always.append(row)
        elif not hours or active >= now - hours * 3600:
            rest.append((active, row))
        else:
            older += 1
    rest.sort(key=lambda pair: -pair[0])
    room = max(0, cap - len(always)) if cap else len(rest)
    kept = always + [row for _, row in rest[:room]]
    kept.sort(key=lambda row: row["title"] or "")
    return kept, {"older": older, "extra": len(rest) - min(len(rest), room), "hours": hours, "desks": cap}


def build_state():
    if CONFIG.get("demo"):
        return demo_state()
    if not os.path.isfile(DB):
        raise FeedProblem("no_database", "T3 Code's data was not found at %s. Set \"database\" in the office settings file, "
                          "or start T3 Code once so it creates it." % CONFIG["database"])
    db = sqlite3.connect("file:" + DB + "?mode=ro", uri=True, timeout=2)
    db.row_factory = sqlite3.Row
    try:
        check_layout(db)
        projects = {row["project_id"]: dict(row) for row in db.execute(
            "select project_id, title, workspace_root from projection_projects where deleted_at is null")}
        threads = db.execute(
            "select thread_id, project_id, title, created_at, payload_json from orchestration_v2_projection_threads "
            "where deleted_at is null and archived_at is null order by title").fetchall()
        runs = {}
        for row in db.execute(
                "select thread_id, ordinal, status, requested_at, completed_at, "
                "json_extract(payload_json,'$.startedAt') as started_at from orchestration_v2_projection_runs "
                "order by thread_id, ordinal"):
            runs.setdefault(row["thread_id"], []).append(dict(row))
        pending = {}
        for row in db.execute(
                "select thread_id, kind, created_at from orchestration_v2_projection_runtime_requests "
                "where status = 'pending' order by created_at"):
            pending.setdefault(row["thread_id"], []).append(dict(row))
        latest = {}
        for row in db.execute(
                "select i.thread_id, i.type, i.status, i.updated_at, i.payload_json "
                "from orchestration_v2_projection_turn_items i join ("
                "  select thread_id, max(ordinal) as ordinal from orchestration_v2_turn_item_positions group by thread_id"
                ") p on p.thread_id = i.thread_id "
                "join orchestration_v2_turn_item_positions q on q.thread_id = p.thread_id and q.ordinal = p.ordinal "
                "and q.turn_item_id = i.turn_item_id"):
            latest[row["thread_id"]] = dict(row)
        threads, not_shown = choose(threads, projects, runs, pending, latest)
        errors = {}
        for row in db.execute(
                "select thread_id, json_extract(payload_json,'$.failure.class') as class, "
                "json_extract(payload_json,'$.failure.resetAt') as reset_at, max(updated_at) as at "
                "from orchestration_v2_projection_turn_items where type = 'error' group by thread_id"):
            errors[row["thread_id"]] = dict(row)
        history, tallies, notes, lines, todos = {}, {}, {}, {}, {}
        for row in threads:
            recent, first = [], True
            for item in db.execute(
                    "select i.type, i.updated_at, json_extract(i.payload_json,'$.toolName') as tool, "
                    "json_extract(i.payload_json,'$.title') as title, json_extract(i.payload_json,'$.fileName') as file, "
                    "json_extract(i.payload_json,'$.description') as description, "
                    "case when i.type = 'command_execution' then substr(json_extract(i.payload_json,'$.input'),1,200) end as input, "
                    "case when i.type = 'assistant_message' then substr(json_extract(i.payload_json,'$.text'),1,600) end as text "
                    "from orchestration_v2_turn_item_positions p join orchestration_v2_projection_turn_items i "
                    "on i.turn_item_id = p.turn_item_id where p.thread_id = ? order by p.ordinal desc limit 60",
                    (row["thread_id"],)):
                if item["type"] == "assistant_message" and row["thread_id"] not in notes:
                    notes[row["thread_id"]] = tidy(item["text"])       # the lane's own latest words, one line
                if item["type"] in QUIET:
                    continue
                if first and item["type"] == "command_execution":
                    lines[row["thread_id"]] = tidy(item["description"], 90)   # its own plain-words label for this step
                first = False
                word, kind = activity(item["type"], {"toolName": item["tool"], "title": item["title"],
                                                     "fileName": item["file"], "input": item["input"]})
                if recent and recent[-1]["word"] == word:
                    recent[-1]["times"] += 1
                    continue
                if len(recent) == 8:
                    if row["thread_id"] in notes:
                        break
                    continue
                recent.append({"at": item["updated_at"], "word": word, "kind": kind, "times": 1})
            history[row["thread_id"]] = recent
        for row in db.execute("select thread_id, run_id, payload_json from orchestration_v2_projection_turn_items "
                              "where type = 'todo_list' order by updated_at"):
            steps = []
            for step in load(row["payload_json"]).get("steps") or []:
                text = tidy(step.get("text"), 110)
                if text:
                    steps.append({"text": text, "state": {"completed": "done", "running": "now", "in_progress": "now"}.get(step.get("status"), "todo")})
            todos[row["thread_id"]] = (row["run_id"], steps[:40])       # the newest list wins
        for row in db.execute(
                "select thread_id, run_id, "
                "sum(type in ('command_execution','dynamic_tool','file_change')) as steps, "
                "sum(type = 'file_change') as edits from orchestration_v2_projection_turn_items group by thread_id, run_id"):
            tallies[(row["thread_id"], row["run_id"])] = (row["steps"] or 0, row["edits"] or 0)
        run_ids = {}
        for row in db.execute("select thread_id, run_id, ordinal from orchestration_v2_projection_runs order by ordinal"):
            run_ids[row["thread_id"]] = row["run_id"]
        timers = [dict(row) for row in db.execute(
            "select title, enabled, next_run_at, last_run_at, thread_id from scheduled_tasks order by title")]
    finally:
        db.close()

    now = time.time()
    words = bool(CONFIG.get("showText", True))           # false: names, states and counts only
    if not words:
        for recent in history.values():
            for entry in recent:
                entry["word"] = re.sub(r"^(editing|reading) \S+\.\S+$", lambda m: m.group(1) + (" a file" if m.group(1) == "editing" else " files"), entry["word"])
    manager_titles = set(CONFIG.get("manager", {}).get("titles", []))
    hidden = set(CONFIG.get("hideTitles", []))
    people = []
    for row in threads:
        if row["title"] in hidden:
            continue
        payload = load(row["payload_json"])
        project = projects.get(row["project_id"])
        if project is None:
            continue
        thread_runs = runs.get(row["thread_id"], [])
        last = thread_runs[-1] if thread_runs else None
        waiting = pending.get(row["thread_id"], [])
        worked = 0.0
        for run in thread_runs:
            start = seconds(run["started_at"]) or seconds(run["requested_at"])
            end = seconds(run["completed_at"]) or (now if run["status"] in ACTIVE else None)
            if start and end and end > start:
                worked += end - start
        if last is None:
            state = "new"
        elif waiting:
            state = "needs_you"
        elif last["status"] in ACTIVE:
            state = "working"
        elif last["status"] == "failed":
            state = "cut_off"
        elif last["status"] in ("interrupted", "cancelled", "rolled_back"):
            state = "stopped"
        else:
            state = "done"
        item = latest.get(row["thread_id"])
        doing, kind = None, None
        if state == "working" and item:
            doing, kind = activity(item["type"], load(item["payload_json"]))
            if not words:
                doing = re.sub(r"^(editing|reading) \S+\.\S+$", lambda m: m.group(1) + (" a file" if m.group(1) == "editing" else " files"), doing)
        error = errors.get(row["thread_id"]) if state == "cut_off" else None
        todo = todos.get(row["thread_id"])               # only the list of the job it is on now; an old list would mislead
        todo = todo[1] if todo and state in ("working", "needs_you") and todo[0] == run_ids.get(row["thread_id"]) else None
        number = re.match(r"\s*Lane\s+(\d+)([a-z]?)\b", row["title"] or "")
        if number is None and state == "new" and row["title"] not in manager_titles:
            continue                                   # a side thread that was never given a job is not a lane
        short = re.sub(r"^\s*Lane\s+\d+[a-z]?\s*[·:\-]\s*", "", row["title"] or "")
        short = re.sub(r"\s*\(.*\)\s*$", "", short)
        facts = git_facts(project["workspace_root"], payload.get("branch"), payload.get("worktreePath"))
        people.append({
            "id": row["thread_id"],
            "projectId": row["project_id"],
            "title": row["title"],
            "name": short or row["title"],
            "number": int(number.group(1)) if number else None,
            "label": ("%02d%s" % (int(number.group(1)), number.group(2))) if number else None,
            "manager": row["title"] in manager_titles,
            "state": state,
            "doing": doing,
            "kind": kind,
            "line": lines.get(row["thread_id"]) if state == "working" and words else None,
            "note": notes.get(row["thread_id"]) if words else None,
            "todo": todo if words else None,
            "questions": len(waiting),
            "waitingSince": waiting[0]["created_at"] if waiting else None,
            "reason": (error or {}).get("class"),
            "resetAt": (error or {}).get("reset_at"),
            "since": (last or {}).get("started_at") or (last or {}).get("requested_at"),
            "endedAt": (last or {}).get("completed_at"),
            "lastActivityAt": item["updated_at"] if item else None,
            "runs": len(thread_runs),
            "steps": tallies.get((row["thread_id"], run_ids.get(row["thread_id"])), (0, 0))[0],
            "edits": tallies.get((row["thread_id"], run_ids.get(row["thread_id"])), (0, 0))[1],
            "history": history.get(row["thread_id"], []),
            "workedSeconds": round(worked),
            "model": (payload.get("modelSelection") or {}).get("model"),
            "branch": payload.get("branch"),
            **facts,
        })
    used = {person["projectId"] for person in people}
    resets = [seconds(e.get("reset_at")) for e in errors.values() if e.get("class") == "usage_limit"]
    resets = [r for r in resets if r and r > now]
    limit_until = datetime.fromtimestamp(max(resets), timezone.utc).isoformat().replace("+00:00", "Z") if resets else None
    try:
        with open(os.path.join(os.path.dirname(DB), "environment-id"), encoding="utf-8") as handle:
            environment_id = handle.read().strip()
    except OSError:
        environment_id = None
    return {
        "board": build_board(people),
        "notShown": not_shown,
        "frontend": dict(_frontend),
        "environmentId": environment_id,
        "usageLimitUntil": limit_until,
        "generatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "projects": [{"id": pid, "title": project["title"]} for pid, project in projects.items() if pid in used],
        "people": people,
        "timers": [{"title": t["title"], "enabled": bool(t["enabled"]), "nextRunAt": t["next_run_at"],
                    "lastRunAt": t["last_run_at"], "threadId": t["thread_id"]} for t in timers],
    }


_state = {"at": 0.0, "body": b"{}"}
_seen = {}
_state_lock = threading.Lock()


def state_body():
    with _state_lock:
        if time.time() - _state["at"] > 1.5:
            try:
                _state["body"] = json.dumps(build_state()).encode()
            except FeedProblem as problem:  # the page shows these words instead of going blank
                _state["body"] = json.dumps({"error": problem.code, "message": problem.words, "people": [], "projects": [],
                                             "timers": []}).encode()
            except Exception as error:
                _state["body"] = json.dumps({"error": type(error).__name__, "people": [], "projects": [], "timers": [],
                                             "message": "The office could not read T3 Code's records just now (%s). "
                                                        "It will try again by itself." % type(error).__name__}).encode()
            _state["at"] = time.time()
        return _state["body"]


class Handler(BaseHTTPRequestHandler):
    server_version = "LaneOffice/1"

    def log_message(self, *args):
        pass

    def reply(self, status, body, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        origin = self.headers.get("Origin")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_GET(self):
        # Only answer when asked for by this machine's own address, so another
        # website cannot reach this through a made-up host name.
        host = (self.headers.get("Host") or "").split(":")[0]
        if host not in ("127.0.0.1", "localhost"):
            return self.reply(403, b"forbidden", "text/plain")
        path = self.path.split("?")[0]
        if path == "/state.json":
            # Remember who asked last, so it is easy to check that T3 Code itself is connected.
            agent = self.headers.get("User-Agent") or ""
            app = "T3 Code" if "t3code" in agent.lower() or "Electron" in agent else "a browser"
            asker = (self.headers.get("Origin") or "the office page") + " in " + app
            _seen[asker] = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
            where = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("where", [""])[0]
            if where:
                _seen["add-on"] = re.sub(r"[^\w ,.@-]", "", where)[:120]
            return self.reply(200, state_body(), "application/json")
        if path == "/seen.json":
            return self.reply(200, json.dumps(_seen).encode(), "application/json")
        if path == "/":
            path = "/index.html"
        target = os.path.realpath(os.path.join(WEB, path.lstrip("/")))
        if not target.startswith(os.path.realpath(WEB) + os.sep) or not os.path.isfile(target):
            return self.reply(404, b"not found", "text/plain")
        with open(target, "rb") as handle:
            body = handle.read()
        return self.reply(200, body, TYPES.get(os.path.splitext(target)[1], "application/octet-stream"))

    do_HEAD = do_GET

    def do_OPTIONS(self):
        # The T3 Code window asks permission before reading a local address.
        self.send_response(204)
        origin = self.headers.get("Origin")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Methods", "GET")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Vary", "Origin")
        self.send_header("Content-Length", "0")
        self.end_headers()


# ---- a made-up team, so the office can be tried without T3 Code and shown without anyone's real work
def demo_state():
    now = time.time()
    at = lambda minutes: datetime.fromtimestamp(now - minutes * 60, timezone.utc).isoformat().replace("+00:00", "Z")
    project = "demo-project"

    def lane(number, name, state, **more):
        return {"id": "demo-%02d" % number, "projectId": project, "title": "Lane %d: %s" % (number, name), "name": name,
                "number": number, "label": "%02d" % number, "manager": False, "state": state, "doing": None, "kind": None,
                "line": None, "note": None, "todo": None, "questions": 0, "waitingSince": None, "reason": None, "resetAt": None,
                "since": at(40), "endedAt": at(30) if state == "done" else None, "lastActivityAt": at(1), "runs": 1,
                "steps": 20 + number * 3, "edits": 4 + number, "history": [
                    {"at": at(2), "word": "running the checks", "kind": "terminal", "times": 1},
                    {"at": at(6), "word": "editing a file", "kind": "edit", "times": 3},
                    {"at": at(11), "word": "reading files", "kind": "read", "times": 2}],
                "workedSeconds": 1500 + number * 240, "model": "claude-opus-5-5", "branch": None, **more}

    steps = lambda texts, done: [{"text": t, "state": "done" if i < done else "now" if i == done else "todo"} for i, t in enumerate(texts)]
    people = [
        {**lane(0, "Orchestrator", "working", doing="checking on the lanes", kind="talk", line="Check on every lane and start the next one",
                note="Three lanes are finished and two are waiting for an answer.", since=at(4)),
         "id": "demo-control", "title": "Orchestrator", "number": None, "label": None, "manager": True},
        lane(1, "Sign-in screens", "done", note="Sign-in, sign-up and the forgotten-password screen are built and the checks pass.", endedAt=at(150)),
        lane(2, "Search", "working", doing="editing search-box.tsx", kind="edit", since=at(12),
             note="Adding the search box so a book can be found by its title.",
             todo=steps(["Read the catalogue screen", "Add the search box above the list", "Filter the list as the reader types",
                         "Empty state when nothing matches", "Run the checks"], 2)),
        lane(3, "Checkout", "working", doing="looking something up", kind="web", since=at(3), note="Checking how the payment page should round totals."),
        lane(4, "Email receipts", "working", doing="thinking", kind="other", since=at(52),
             note="Working out which emails need the new footer before any of them is changed."),
        lane(5, "Order history", "needs_you", questions=3, waitingSince=at(15)),
        lane(6, "Page transitions", "working", doing="running the checks", kind="terminal", since=at(12),
             line="Run the tests for the nine page transitions"),
        lane(7, "Help pages", "needs_you", questions=1, waitingSince=at(3)),
        lane(8, "Bug sweep", "done", note="All seven reported bugs are fixed and saved, and the checks pass.", endedAt=at(95)),
        lane(9, "Sales numbers", "stopped", endedAt=at(400)),
        lane(10, "Design review", "done", note="Five drafts of the book page are drawn and placed beside the reference pictures.", endedAt=at(45)),
        lane(11, "Combine and check", "new", runs=0, endedAt=None),
    ]
    return {"board": build_board(people), "frontend": {}, "environmentId": "demo", "usageLimitUntil": None, "demo": True,
            "generatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "projects": [{"id": project, "title": "Bookshop"}], "people": people,
            "timers": [{"title": "Lane check-in", "enabled": True, "nextRunAt": at(-18), "lastRunAt": at(12), "threadId": "demo-control"}]}


# ---- keep the T3 Code add-on folder in step with the installed app
_frontend = {}


def watch_frontend():
    """After a T3 Code update the copied screen in ./frontend is out of date. Rebuild it, and say so if that fails."""
    builder = os.path.join(HERE, "build-frontend.py")
    while True:
        try:
            status = json.loads(subprocess.run([sys.executable, builder, "--status"], capture_output=True, text=True, timeout=30).stdout or "{}")
            if status.get("built") and status.get("installed") and status["built"] != status["installed"]:
                done = subprocess.run([sys.executable, builder], capture_output=True, text=True, timeout=300)
                status = json.loads(subprocess.run([sys.executable, builder, "--status"], capture_output=True, text=True, timeout=30).stdout or "{}")
                status["rebuilt"] = done.returncode == 0
            _frontend.clear()
            _frontend.update({k: status.get(k) for k in ("installed", "built", "rebuilt") if status.get(k) is not None})
            _frontend["stale"] = bool(status.get("built") and status.get("installed") and status["built"] != status["installed"])
        except Exception:
            pass
        time.sleep(60)


def self_check(config_path, port):
    """Plain answers to "why is my office empty?". Changes nothing."""
    ok = True

    def say(good, words):
        nonlocal ok
        ok = ok and good
        print(("ok    " if good else "FIX   ") + words)
    say(True, "settings: %s" % (config_path if os.path.isfile(config_path) else "none found, using the defaults"))
    if CONFIG.get("demo"):
        say(True, "demo team: no T3 Code data is read")
    else:
        say(os.path.isfile(DB), "T3 Code's data file: %s" % DB)
        if os.path.isfile(DB):
            try:
                state = build_state()
                lanes = [p for p in state["people"] if not p["manager"]]
                say(True, "records readable: %d lanes, %d control thread(s), %d project(s)"
                    % (len(lanes), len(state["people"]) - len(lanes), len(state["projects"])))
            except FeedProblem as problem:
                say(False, problem.words)
            except Exception as error:
                say(False, "could not read the records (%s)" % type(error).__name__)
    try:
        with urllib.request.urlopen("http://127.0.0.1:%s/seen.json" % port, timeout=3) as reply:
            seen = json.load(reply)
        say(True, "the feed is running on port %s" % port)
        for who, when in seen.items():
            print("      seen: %s: %s" % (who, when))
        if not seen:
            print("      nothing has opened the office since the feed started")
    except Exception:
        say(False, "the feed is not running on port %s (start it with: python3 server.py)" % port)
    try:
        status = json.loads(subprocess.run([sys.executable, os.path.join(HERE, "build-frontend.py"), "--status"],
                                           capture_output=True, text=True, timeout=30).stdout or "{}")
        if not status.get("installed"):
            print("      T3 Code desktop app: not found (fine if you only use T3 Code in a browser tab)")
        elif not status.get("built"):
            print("      add-on folder: not built yet (run: python3 build-frontend.py)")
        else:
            say(status["built"] == status["installed"], "add-on folder built for T3 Code %s, installed is %s" % (status["built"], status["installed"]))
    except Exception:
        pass
    return 0 if ok else 1


def main():
    parser = argparse.ArgumentParser(description="Lane office: a local, read-only office view of your T3 Code threads.")
    parser.add_argument("config", nargs="?", default=os.path.join(HERE, "office.config.json"), help="settings file (default: office.config.json)")
    parser.add_argument("--demo", action="store_true", help="show a made-up team instead of reading T3 Code")
    parser.add_argument("--port", type=int, help="port to listen on (overrides the settings file)")
    parser.add_argument("--check", action="store_true", help="say what is and is not working, then exit")
    args = parser.parse_args()
    config = {}
    if os.path.isfile(args.config):
        with open(args.config, encoding="utf-8") as handle:
            config = json.load(handle)
    elif not args.demo and args.config != os.path.join(HERE, "office.config.json"):
        sys.exit("settings file not found: %s" % args.config)
    if args.demo:
        config["demo"] = True
    if args.port:
        config["port"] = args.port
    configure(config)
    if args.check:
        sys.exit(self_check(args.config, CONFIG["port"]))
    if CONFIG["host"] not in ("127.0.0.1", "localhost", "::1"):
        sys.exit("refusing to listen on %s: this feed is for this computer only" % CONFIG["host"])
    if not CONFIG.get("demo") and CONFIG.get("watchFrontend", True) and os.path.isdir(os.path.join(HERE, "frontend")):
        threading.Thread(target=watch_frontend, daemon=True).start()
    server = ThreadingHTTPServer((CONFIG["host"], int(CONFIG["port"])), Handler)
    server.daemon_threads = True
    print("lane office on http://%s:%s%s" % (CONFIG["host"], CONFIG["port"], " (demo team)" if CONFIG.get("demo") else ""), flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
