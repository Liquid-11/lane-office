"""The feed against a small made-up T3 Code data file. Nothing real is read and nothing is sent anywhere.
   Run:  python3 tests/test_feed.py"""
import json, os, sqlite3, sys, tempfile, time
from datetime import datetime, timezone
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")); sys.dont_write_bytecode = True
import server

T = tempfile.mkdtemp(); DB = os.path.join(T, "statev2.sqlite"); bad = 0
def check(name, ok):
    global bad; bad += not ok; print("ok  " if ok else "FAIL", name)
at = lambda minutes: datetime.fromtimestamp(time.time() - minutes * 60, timezone.utc).isoformat().replace("+00:00", "Z")

db = sqlite3.connect(DB)
db.executescript("""
create table projection_projects (project_id, title, workspace_root, deleted_at);
create table orchestration_v2_projection_threads (thread_id, project_id, title, created_at, payload_json, deleted_at, archived_at);
create table orchestration_v2_projection_runs (thread_id, run_id, ordinal, status, requested_at, completed_at, payload_json);
create table orchestration_v2_projection_runtime_requests (thread_id, kind, created_at, status);
create table orchestration_v2_projection_turn_items (turn_item_id, thread_id, run_id, type, status, updated_at, payload_json);
create table orchestration_v2_turn_item_positions (thread_id, ordinal, turn_item_id);
create table scheduled_tasks (title, enabled, next_run_at, last_run_at, thread_id);
""")
db.execute("insert into projection_projects values ('p1', 'Bookshop', '/nowhere', null)")
items = 0
def thread(tid, title, status, parts, pending=0, ended=None, age=0):
    global items
    db.execute("insert into orchestration_v2_projection_threads values (?, 'p1', ?, ?, '{}', null, null)", (tid, title, at(age + 90)))
    if status:
        db.execute("insert into orchestration_v2_projection_runs values (?, ?, 1, ?, ?, ?, ?)",
                   (tid, "run-" + tid, status, at(age + 60), ended, json.dumps({"startedAt": at(age + 60)})))
    for kind, payload in parts:
        items += 1
        db.execute("insert into orchestration_v2_projection_turn_items values (?, ?, ?, ?, 'completed', ?, ?)",
                   ("i%d" % items, tid, "run-" + tid, kind, at(age + 1), json.dumps(payload)))
        db.execute("insert into orchestration_v2_turn_item_positions values (?, ?, ?)", (tid, items, "i%d" % items))
    for _ in range(pending):
        db.execute("insert into orchestration_v2_projection_runtime_requests values (?, 'user_input', ?, 'pending')", (tid, at(5)))
thread("t0", "Orchestrator", "completed", [("assistant_message", {"text": "Two lanes are running."})], ended=at(3))
thread("t1", "Lane 1: Search", "running", [
    ("assistant_message", {"text": "## Plan\n\nAdding the search box. My key is sk-abcdefghijklmnop1234 and mail me at someone@example.com."}),
    ("todo_list", {"steps": [{"text": "Read the screen", "status": "completed"}, {"text": "Add the box", "status": "running"}, {"text": "Run checks", "status": "pending"}]}),
    ("file_change", {"fileName": "/home/someone/app/src/search-box.tsx"}),
    ("command_execution", {"input": "npm run test", "description": "Run the tests for the search box"})])
thread("t2", "Lane 2 · Checkout (payments)", "completed", [("assistant_message", {"text": "Lane 2 is complete. Final state:\n\n- **Totals** now round the same way on every page."})], ended=at(20))
thread("t3", "Lane 3: Help pages", "running", [("assistant_message", {"text": "Which wording do you prefer?"})], pending=2)
thread("t4", "Lane 5b: Second batch", "failed", [])
thread("t7", "Old finished work", "completed", [("assistant_message", {"text": "Done long ago."})], ended=at(60 * 24 * 9), age=60 * 24 * 9)
thread("t8", "Old question still open", "running", [], pending=1, age=60 * 24 * 9)
thread("t5", "Side question", None, [])
thread("t6", "New thread", None, [])
db.commit(); db.close()

server.configure({"database": DB})
state = server.build_state(); people = {p["title"]: p for p in state["people"]}
TEAM = ["Lane 1: Search", "Lane 2 · Checkout (payments)", "Lane 3: Help pages", "Lane 5b: Second batch", "Orchestrator"]
check("every lane and the control thread are there, the unused side thread and the hidden title are not",
      [name for name in sorted(people) if not name.startswith("Old")] == TEAM)
check("states: working, finished, waiting for you, cut off", [people[t]["state"] for t in TEAM] == ["working", "done", "needs_you", "cut_off", "done"])
check("work that ended days ago gets no desk, but an old thread still waiting for an answer does",
      "Old finished work" not in people and people["Old question still open"]["state"] == "needs_you" and state["notShown"]["older"] == 1)
server.configure({"database": DB, "recentHours": 0})
check("with the time limit off, everyone is shown", "Old finished work" in {p["title"] for p in server.build_state()["people"]})
server.configure({"database": DB, "maxDesks": 4})
few = server.build_state()
check("a full room keeps the ones still at work and says how many it left out",
      {"Lane 1: Search", "Lane 3: Help pages", "Old question still open", "Orchestrator"} <= {p["title"] for p in few["people"]}
      and len(few["people"]) == 4 and few["notShown"]["extra"] == 2)
server.configure({"database": DB, "projects": ["Some other project"]})
check("naming projects leaves the others out", server.build_state()["people"] == [])
server.configure({"database": DB})
one = people["Lane 1: Search"]
check("lane number, label and short name", (one["number"], one["label"], one["name"]) == (1, "01", "Search")
      and people["Lane 5b: Second batch"]["label"] == "05b" and people["Lane 2 · Checkout (payments)"]["name"] == "Checkout")
check("the control thread is marked", people["Orchestrator"]["manager"] is True)
check("what it is doing comes in plain words", one["doing"] == "running the checks" and one["kind"] == "terminal")
check("its own label for the step is passed on", one["line"] == "Run the tests for the search box")
check("its to-do list is passed on with the step it is on", [s["state"] for s in one["todo"]] == ["done", "now", "todo"])
check("the note is one line without markdown", one["note"].startswith("Adding the search box."))
note = server.tidy("My key is sk-abcdefghijklmnop1234, write to someone@example.com about /home/someone/app/src/secret-plan.md")
check("keys, email addresses and long paths never leave", "sk-abc" not in note and "example.com" not in note and "/home/someone" not in note)
check("an empty opening line is skipped for the first line with content", people["Lane 2 · Checkout (payments)"]["note"].startswith("Totals now round"))
check("questions waiting are counted", people["Lane 3: Help pages"]["questions"] == 2)
check("only a bare file name is used", server.activity("file_change", {"fileName": "/home/someone/app/src/search-box.tsx"})[0] == "editing search-box.tsx"
      and server.activity("dynamic_tool", {"toolName": "edit", "title": "edit"})[0] == "editing a file")
board = state["board"]
check("agenda: lanes still open today", sorted(a["lane"] or a["text"] for a in board["agenda"]) == ["01", "03", "05b", "Old question still open"])
check("achieved: lanes finished today, with their own result line", [a["lane"] for a in board["achieved"] if not a.get("step")] == ["02"]
      and board["achieved"][0]["detail"].startswith("Totals"))
check("a finished step of a working lane counts as achieved", any(a.get("step") and a["text"] == "Read the screen" for a in board["achieved"]))

server.configure({"database": DB, "showText": False})
quiet = {p["title"]: p for p in server.build_state()["people"]}["Lane 1: Search"]
check("with text switched off, no words of the lane are sent", quiet["note"] is None and quiet["line"] is None and quiet["todo"] is None)

server.configure({"database": os.path.join(T, "missing.sqlite")})
try: server.build_state(); words = ""
except server.FeedProblem as problem: words = problem.code
check("a missing data file is explained", words == "no_database")
changed = os.path.join(T, "changed.sqlite"); db = sqlite3.connect(changed); db.execute("create table projection_projects (project_id, title)"); db.commit(); db.close()
server.configure({"database": changed})
try: server.build_state(); words = ""
except server.FeedProblem as problem: words = problem.code
check("a changed T3 Code data layout is explained, not hidden", words == "layout")
server.configure({"database": changed}); server._state["at"] = 0
body = json.loads(server.state_body())
check("the page gets words to show", body["error"] == "layout" and "T3 Code" in body["message"])

private = os.path.join(T, "board.json")
open(private, "w").write(json.dumps({"date": datetime.now().strftime("%Y-%m-%d"), "note": "PRIVATE NOTE", "achieved": [{"text": "PRIVATE WORK"}]}))
server.configure({"database": DB, "board": private})
check("a board file written for today is shown", "PRIVATE WORK" in json.dumps(server.build_state()["board"]))
server.configure({"demo": True, "database": DB, "board": private, "repos": {"/nowhere": {}}})
demo = server.build_state()
check("the demo team shows nothing from your own settings, board or data", "PRIVATE" not in json.dumps(demo) and server.CONFIG.get("board") is None
      and not server.CONFIG["repos"] and "Bookshop" in json.dumps(demo))
check("the demo team needs no T3 Code", demo["demo"] is True and len(demo["people"]) == 12 and demo["board"]["agenda"])
check("the made-up data file was only read", os.path.getsize(DB) > 0 and not os.path.exists(DB + "-journal"))
print("%d problem(s)" % bad); sys.exit(bool(bad))
