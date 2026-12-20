#!/usr/bin/env python3
"""Make the folder T3 Code loads through View > Use Custom Frontend.

It is T3 Code's own built-in screen, copied unchanged out of the app installed
on this computer, plus one extra script (addon/addon.js) that adds the office
icon. Nothing in the installed app is changed, and the copy stays on this
computer: it is T3 Code's code, not this project's, and is never committed.

  build-frontend.py                    build or refresh ./frontend
  build-frontend.py --status           print the installed and the built version as JSON
  build-frontend.py --app PATH         where the app's app.asar is, if it is not found by itself
  build-frontend.py --office URL       the office feed the icon opens (default http://127.0.0.1:4517)

The running feed runs this again by itself after a T3 Code update.
"""
import argparse
import glob
import hashlib
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
INSIDE = ["apps", "server", "dist", "client"]
OUT = os.path.join(HERE, "frontend")
DEFAULT_OFFICE = "http://127.0.0.1:4517"
# Where the desktop app usually lives. Only the Linux places have been tried; the others are best guesses.
PLACES = [
    "/opt/T3 Code*/resources/app.asar", "/usr/lib/t3*code*/resources/app.asar", "/usr/share/t3*code*/resources/app.asar",
    "/Applications/T3 Code*.app/Contents/Resources/app.asar", "~/Applications/T3 Code*.app/Contents/Resources/app.asar",
    os.path.join(os.environ.get("LOCALAPPDATA", "~/AppData/Local"), "Programs", "*[tT]3*[cC]ode*", "resources", "app.asar"),
]
ARGS = argparse.Namespace(app=None, office=None, status=False)


def find_app():
    for place in [ARGS.app, os.environ.get("T3_ASAR")]:
        if place:
            return place
    try:                                   # remember the choice made at the last build
        with open(os.path.join(OUT, "lane-office", "version.json"), encoding="utf-8") as handle:
            saved = json.load(handle).get("app")
        if saved and os.path.isfile(saved):
            return saved
    except (OSError, ValueError):
        pass
    for pattern in PLACES:
        found = sorted(glob.glob(os.path.expanduser(pattern)))
        if found:
            return found[-1]
    return None


def read_head(archive):
    head = archive.read(16)
    header_size = struct.unpack("<I", head[4:8])[0]
    text_size = struct.unpack("<I", head[12:16])[0]
    tree = json.loads(archive.read(text_size).decode("utf-8"))
    base = 8 + header_size
    version = "?"
    package = tree["files"].get("package.json")
    if package and "offset" in package:
        archive.seek(base + int(package["offset"]))
        version = json.loads(archive.read(package["size"])).get("version", "?")
    return tree, base, version


def built():
    try:
        with open(os.path.join(OUT, "lane-office", "version.json"), encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError):
        return {}


def status():
    app, installed = find_app(), None
    if app and os.path.isfile(app):
        try:
            with open(app, "rb") as archive:
                installed = read_head(archive)[2]
        except (OSError, ValueError, KeyError, struct.error):
            pass
    print(json.dumps({"app": app, "installed": installed, "built": built().get("t3code"), "office": built().get("office")}))


def addon_source():
    """The add-on script, pointed at the office feed it should open."""
    office = ARGS.office or built().get("office") or DEFAULT_OFFICE
    with open(os.path.join(HERE, "addon", "addon.js"), encoding="utf-8") as handle:
        script = handle.read()
    marker = 'const OFFICE = "%s";' % DEFAULT_OFFICE
    if script.count(marker) != 1:
        sys.exit("addon/addon.js changed: could not find the office address in it")
    return script.replace(marker, 'const OFFICE = "%s";' % office.rstrip("/")).encode("utf-8"), office.rstrip("/")


def main():
    ASAR = find_app()
    if not ASAR or not os.path.isfile(ASAR):
        sys.exit("T3 Code's desktop app was not found. Pass its app.asar with --app, for example:\n"
                 '  python3 build-frontend.py --app "/opt/T3 Code (Beta)/resources/app.asar"')
    addon, office = addon_source()
    # The add-on's fingerprint is part of the tag, so the page changes whenever the add-on does
    # and T3 Code reloads the window by itself.
    TAG = '<script src="/lane-office/addon.js?v=%s" defer></script>' % hashlib.sha256(addon).hexdigest()[:10]
    with open(ASAR, "rb") as archive:
        tree, base, version = read_head(archive)
        node = tree
        try:
            for part in INSIDE:
                node = node["files"][part]
        except KeyError:
            sys.exit("this version of T3 Code (%s) keeps its built-in screen somewhere new; nothing changed" % version)

        wanted = {}

        def walk(folder, prefix):
            for name, child in folder["files"].items():
                path = prefix + name
                if "files" in child:
                    walk(child, path + "/")
                elif "link" not in child:
                    wanted[path] = child
        walk(node, "")
        if "index.html" not in wanted:
            sys.exit("the installed app has no built-in screen where expected; nothing changed")

        os.makedirs(OUT, exist_ok=True)
        written = 0
        for path, entry in sorted(wanted.items(), key=lambda item: item[0] == "index.html"):
            target = os.path.join(OUT, path)
            if entry.get("unpacked"):
                with open(os.path.join(ASAR + ".unpacked", *INSIDE, path), "rb") as handle:
                    data = handle.read()
            else:
                archive.seek(base + int(entry["offset"]))
                data = archive.read(entry["size"])
            check = entry.get("integrity", {})
            if check.get("algorithm") == "SHA256" and hashlib.sha256(data).hexdigest() != check.get("hash"):
                sys.exit("a file in the installed app did not match its own checksum (%s); stopped" % path)
            if path == "index.html":
                page = data.decode("utf-8")
                if "</body>" not in page:
                    sys.exit("the built-in page has an unexpected shape; stopped before changing index.html")
                data = page.replace("</body>", TAG + "</body>", 1).encode("utf-8")
            try:
                with open(target, "rb") as handle:
                    if handle.read() == data:
                        continue
            except OSError:
                pass
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with open(target + ".tmp", "wb") as handle:
                handle.write(data)
            os.replace(target + ".tmp", target)
            written += 1

    os.makedirs(os.path.join(OUT, "lane-office"), exist_ok=True)
    addon_target = os.path.join(OUT, "lane-office", "addon.js")
    try:
        same = open(addon_target, "rb").read() == addon
    except OSError:
        same = False
    if not same:
        with open(addon_target, "wb") as handle:
            handle.write(addon)
        os.utime(os.path.join(OUT, "index.html"))          # T3 Code reloads when index.html changes
        written += 1
    keep = set(wanted) | {"lane-office/addon.js", "lane-office/version.json"}
    removed = 0
    for folder, _, files in os.walk(OUT):
        for name in files:
            rel = os.path.relpath(os.path.join(folder, name), OUT)
            if rel not in keep:
                os.remove(os.path.join(folder, name))
                removed += 1
    with open(os.path.join(OUT, "lane-office", "version.json"), "w", encoding="utf-8") as handle:
        json.dump({"t3code": version, "files": len(wanted), "app": ASAR, "office": office}, handle)
    print("frontend folder ready for T3 Code %s: %d files, %d written, %d old removed" % (version, len(wanted), written, removed))
    print(OUT)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--status", action="store_true")
    parser.add_argument("--app")
    parser.add_argument("--office")
    ARGS = parser.parse_args()
    status() if ARGS.status else main()
