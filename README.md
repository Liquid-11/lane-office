# Lane office

A live office view for [T3 Code](https://t3.codes). Every thread you run becomes a person at a desk. You see at a glance who is working, who is waiting for your answer, who was cut off and who has finished, with one line on what each is doing right now and two wall boards: the agenda for today and what has been achieved so far.

![The office with a made-up team](docs/office-dark.png)

It is a small add-on that runs on your own computer. It is not made by, or affiliated with, the makers of T3 Code.

## What it does

A "lane" here is simply a thread. You do not have to name yours in any special way: ordinary threads get a desk too, shown by their title. By default the room holds what is going on now and what was active in the last day, so years of old threads do not crowd it.

- **A desk per thread.** Threads named `Lane 1: Search`, `Lane 2: Checkout` and so on get numbered desks. The thread that manages the others (named `Orchestrator` by default) gets the glass room.
- **Status by place and colour.** Working at the desk, waiting for you in the marked area, finished in the break area. Blue is working, amber needs you, red was cut off, green is finished.
- **What each one is doing.** The lane you point at gets a card with its current step, its to-do progress and how long it has been at it. The others keep a small tag, so the room stays readable.
- **Two boards.** Agenda for today and achieved so far, filled from the threads themselves or from a short file your control thread writes.
- **One click from T3 Code.** An icon beside T3 Code's own icons opens the office full screen. `Ctrl+Shift+O` does the same, `Esc` goes back. Double-click a person to jump to their thread.
- **Light and dark**, following T3 Code's own look.

## Privacy, in plain words

- It **only reads**. T3 Code's data file is opened read-only, and nothing in T3 Code or in your projects is changed.
- It **stays on your computer**. The feed listens on `127.0.0.1` only and refuses any other address. The page loads no fonts, scripts or pictures from the internet, and nothing is sent anywhere.
- It shows **short text from your threads** (a step label, the first line of the latest note, a bare file name). Email addresses, keys, tokens and long folder paths are replaced before the text leaves the feed. If you would rather show no text at all, set `"showText": false`.
- Your settings, your boards and your screenshots are in `.gitignore`, so they do not end up in a copy you share.

## Try it without connecting anything

You need Python 3.8 or newer. Nothing else is installed.

```
python3 server.py --demo --port 4599
```

Open `http://127.0.0.1:4599` in a browser. You get a made-up team in a made-up bookshop project. Sample mode reads nothing of yours.

## Install

Tried on Linux with the T3 Code desktop app. The paths for macOS and Windows are in the code as best guesses and have not been tried; see "Known limits".

```
git clone https://github.com/Liquid-11/lane-office.git
cd lane-office
./install.sh --dry-run    # says what it would do, changes nothing
./install.sh
```

The installer needs no sudo. It copies the example settings, checks that it can read T3 Code's records, builds the folder T3 Code loads, and starts the feed as a background service for your user.

Then, once, in T3 Code: **View > Use Custom Frontend**, and choose the `frontend` folder inside this one. The office icon appears beside the small icons at the top right.

To remove it: `./install.sh --uninstall`, and switch the custom frontend off in the same menu.

### What the `frontend` folder is

T3 Code can load its screen from a folder you choose. `build-frontend.py` copies T3 Code's own screen, unchanged, out of the app installed on your computer and adds one script (`addon/addon.js`) that draws the office icon. The installed app is not touched. The copy is T3 Code's code, not this project's, so it is never committed. After a T3 Code update the running feed notices and rebuilds the folder by itself; the office shows a notice if it could not.

### T3 Code in a browser tab

If you run a T3 Code server and open it in a browser, the desktop menu is not there. Build the same icon as a small browser add-on instead:

```
python3 build-extension.py --t3-port <the port your T3 Code server is opened on>
```

Then in a Chromium-based browser: `chrome://extensions`, switch on Developer mode, **Load unpacked**, choose the `extension` folder. The add-on only runs on your own computer's address and only on the port you name. For a second T3 Code server, run a second feed with its own settings file (`python3 server.py other.config.json`) and pass `--office` and `--out` to the builder.

## Settings

`office.config.json`, next to `server.py`. Everything is optional.

| Setting | What it does | Default |
| --- | --- | --- |
| `port` | Where the feed listens, on this computer only | `4517` |
| `database` | T3 Code's data file | `~/.t3/userdata/statev2.sqlite` |
| `manager.titles` | Thread titles that get the glass room | `["Orchestrator"]` |
| `hideTitles` | Thread titles to leave out | `["New thread"]` |
| `showText` | Show short text from the threads | `true` |
| `recentHours` | Who gets a desk: threads still working or waiting for you, plus those active in the last so many hours. `0` shows every thread, which suits a fixed team of lanes | `24` |
| `maxDesks` | The most desks in the room. Threads still at work always get one. `0` means no limit | `24` |
| `projects` | Only show these T3 Code projects, by name | all |
| `board` | A file with today's agenda (see below) | none |
| `origins` | Extra addresses allowed to read the feed, for the browser-tab variant | none |
| `repos` | Per project folder, the branch that finished work is combined into, so the office can tell "finished" from "finished and combined" | none |
| `watchFrontend` | Rebuild the `frontend` folder after a T3 Code update | `true` |

If you change the port, run `python3 build-frontend.py --office http://127.0.0.1:<port>` so the icon knows where to look.

## The boards

With no board file, the boards fill themselves: lanes still open today on the left, lanes finished today on the right.

For a written agenda, let your control thread (or yourself) keep a small file and name it under `board`. See [`boards/example.json`](boards/example.json). It is used only on the day in its `date`, so yesterday's agenda never lingers.

## When the office is empty

```
python3 server.py --check
```

It says, line by line, whether the settings were found, whether T3 Code's records can be read, whether the feed is running, and whether the `frontend` folder matches the installed T3 Code.

## Known limits

- **It reads T3 Code's own data file, which is not a public interface.** A T3 Code update can change its layout. When that happens the office says so in plain words instead of showing a wrong picture, and this project needs an update.
- **Built against T3 Code desktop 0.1.17 on Linux.** macOS and Windows are untried.
- **Desk numbers come from the title**: `Lane <number>` at the start. Other threads appear under their own title, and with more than a dozen of them in view the room gets busy.
- The background service uses systemd. Without it, start the feed yourself with `python3 server.py`.

## Checks

```
python3 tests/test_feed.py
```

Runs the feed against a small made-up data file: the states, the boards, the hiding of keys and addresses, the plain-words messages, and that sample mode shows nothing of yours.

## Thanks

The idea of a living office for T3 Code threads comes from [T3 Office](https://github.com/felixgollnhuber/t3-office) by Felix Gollnhuber. This is a separate project with its own code and its own drawings.

## Licence

Free to use, change and share, including at your job. **Not to be sold**: nobody may sell it, or charge for a product or service whose value comes mainly from it.

In formal terms this is the MIT licence with the Commons Clause condition; the full text is in [LICENSE](LICENSE). Because selling is not allowed, this is "source available" rather than "open source" in the strict sense of that term.
