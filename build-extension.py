#!/usr/bin/env python3
"""Build the small browser add-on that puts the office icon into a T3 Code
window that runs in a browser tab (a T3 Code server opened at localhost).

The desktop app loads the add-on through its custom frontend folder
(build-frontend.py). A browser tab cannot do that, so the same script is
packed as an unpacked browser extension instead:

  build-extension.py --t3-port 3773 [--office http://127.0.0.1:4517] [--name "Lane office"] [--out extension]

Then, in a Chromium-based browser: chrome://extensions, switch on Developer
mode, Load unpacked, choose the folder. Run this again after changing
addon/addon.js and press the reload arrow on the add-on. The add-on only runs
on this computer's own address, and only on the port you name.
"""
import argparse
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
parser.add_argument("--t3-port", type=int, required=True, help="the port your T3 Code server is opened on in the browser")
parser.add_argument("--office", default="http://127.0.0.1:4517", help="the office feed for that server")
parser.add_argument("--name", default="Lane office")
parser.add_argument("--out", default="extension")
args = parser.parse_args()
out = os.path.join(HERE, args.out)

with open(os.path.join(HERE, "addon", "addon.js"), encoding="utf-8") as handle:
    script = handle.read()
swaps = [
    ('const OFFICE = "http://127.0.0.1:4517";', 'const OFFICE = "%s";' % args.office.rstrip("/")),
    # the desktop app keeps the open thread after "#"; the browser version keeps it in the path
    ('location.hash = "#/" + encodeURIComponent(e.data.environmentId) + "/" + encodeURIComponent(e.data.threadId);',
     'location.assign("/" + encodeURIComponent(e.data.environmentId) + "/" + encodeURIComponent(e.data.threadId));'),
]
for old, new in swaps:
    if script.count(old) != 1:
        raise SystemExit("addon.js changed: could not find %r" % old[:50])
    script = script.replace(old, new)

os.makedirs(out, exist_ok=True)
with open(os.path.join(out, "office.js"), "w", encoding="utf-8") as handle:
    handle.write(script)
with open(os.path.join(out, "manifest.json"), "w", encoding="utf-8") as handle:
    json.dump({
        "manifest_version": 3,
        "name": args.name,
        "version": "1.0",
        "description": "Adds the lane office icon to a T3 Code tab. Works only on this computer's own address.",
        "content_scripts": [{"matches": ["http://localhost:%d/*" % args.t3_port, "http://127.0.0.1:%d/*" % args.t3_port],
                             "js": ["office.js"], "run_at": "document_idle"}],
    }, handle, indent=2)
print("browser add-on ready:", out)
print("remember to add http://localhost:%d and http://127.0.0.1:%d to \"origins\" in that office's settings file" % (args.t3_port, args.t3_port))
