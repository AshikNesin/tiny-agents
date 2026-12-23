import { DESKTOP_TOOL_PATHS } from "./vm-setup";

export const DESKTOP_HELPER_FILE = ".desktop-helper.py";
export const EPOCH_FILE = ".desktop-epoch";

export const DESKTOP_HELPER_SOURCE = String.raw`#!/usr/bin/python3
# tiny-agents desktop helper. One JSON request per stdin line, one JSON reply per stdout line.
# Usage: helper.py STATE_DIR   (DISPLAY and DBUS_SESSION_BUS_ADDRESS come from the environment)
import base64, fcntl, hashlib, json, os, re, subprocess, sys, tempfile, time

XDOTOOL = "${DESKTOP_TOOL_PATHS.xdotool}"
WMCTRL = "${DESKTOP_TOOL_PATHS.wmctrl}"
SCROT = "${DESKTOP_TOOL_PATHS.scrot}"
GTK_LAUNCH = "${DESKTOP_TOOL_PATHS.gtkLaunch}"

STATE_DIR = sys.argv[1] if len(sys.argv) > 1 else "."
STATE_FILE = os.path.join(STATE_DIR, ".desktop-helper.json")
EPOCH_FILE = os.path.join(STATE_DIR, "${EPOCH_FILE}")
LOCK_FILE = os.path.join(STATE_DIR, ".desktop-helper.lock")

MAX_NODES = 250
MAX_VISITED = 6000
MAX_CHILDREN = 400
WALK_SECONDS = 4.0
NAME_LIMIT = 80
VALUE_LIMIT = 200
DIFF_LIMIT = 60
KEPT_FRAMES = 4
SETTLE_POLL = 0.12
SETTLE_SECONDS = 2.0
FOCUS_SECONDS = 0.25   # a click moves keyboard focus a moment later; keys sent sooner are lost
OPEN_SECONDS = 6.0
HIDDEN_WINDOWS = 20

BUTTONS = {"left": 1, "middle": 2, "right": 3}
SCROLL = {"up": 4, "down": 5, "left": 6, "right": 7}
MODIFIERS = ("ctrl", "shift", "alt", "super")
CHORD = re.compile(r"^[A-Za-z0-9_+]{1,64}$")
APP_ID = re.compile(r"^[\w.+-]{1,128}$")

# Containers that say nothing themselves: their children are shown one level up.
HOISTED = {
    "filler", "panel", "scroll pane", "viewport", "section", "redundant object", "unknown",
    "split pane", "layered pane", "root pane", "glass pane", "option pane", "grouping",
    "tool bar", "menu bar", "page tab list", "tree table", "table", "list", "tree",
    "internal frame", "form", "landmark", "block quote", "table row", "invalid",
}
DROPPED = {"separator", "scroll bar", "tool tip"}
WINDOW_ROLES = {"frame", "dialog", "window", "alert", "file chooser", "color chooser", "font chooser"}
SECRET_ROLES = {"password text"}
TEXT_ROLES = {"text", "entry", "terminal", "document text", "document web", "paragraph", "editbar"}
# Roles worth showing even with no name: the model can still fill or toggle them.
NAMELESS_OK = TEXT_ROLES | SECRET_ROLES | {"combo box", "spin button", "slider", "check box", "radio button"}
OPAQUE_ROLES = {"panel", "drawing area", "canvas", "layered pane", "animation", "image"}
OPAQUE_SIDE = 48


class Refused(Exception):
    def __init__(self, message, hint=None):
        super().__init__(message)
        self.hint = hint


class BadRequest(Exception):
    pass


def run(args, stdin=None, timeout=20):
    return subprocess.run(args, input=stdin, capture_output=True, timeout=timeout)


def xdo(*args, stdin=None):
    done = run([XDOTOOL, *[str(a) for a in args]], stdin=stdin)
    if done.returncode != 0:
        raise RuntimeError("xdotool %s failed: %s" % (args[0], done.stderr.decode("utf8", "replace")[-200:]))
    return done.stdout.decode("utf8", "replace")


def integer(value, name, low, high):
    if not isinstance(value, int) or isinstance(value, bool) or value < low or value > high:
        raise BadRequest("%s must be a whole number from %d to %d" % (name, low, high))
    return value


# ---------- state ----------

def load_state():
    try:
        with open(STATE_FILE) as handle:
            state = json.load(handle)
    except (OSError, ValueError):
        state = {}
    state.setdefault("windows", {})    # window key -> "wN"
    state.setdefault("refs", {})       # node key (where it sits in the tree) -> "wN:rN"
    state.setdefault("counters", {})   # "w" and each "wN" -> last number used
    state.setdefault("lines", {})      # ref -> the line last shown for it
    state.setdefault("frames", {})     # "fN" -> layout signature
    state.setdefault("frame", 0)
    state.setdefault("shot", "")
    return state


def save_state(state):
    state.pop("_fresh", None)
    handle, path = tempfile.mkstemp(dir=STATE_DIR, prefix=".desktop-helper-")
    with os.fdopen(handle, "w") as out:
        json.dump(state, out)
    os.replace(path, STATE_FILE)


def current_epoch():
    try:
        with open(EPOCH_FILE) as handle:
            return int(handle.read().strip() or "0")
    except (OSError, ValueError):
        return 0


def check_epoch(epoch):
    if epoch < current_epoch():
        raise Refused("The owner took control of the computer; nothing more was done.")


# ---------- X windows ----------

def x_windows():
    """Managed windows from wmctrl: id, pid, geometry, title."""
    done = run([WMCTRL, "-l", "-p", "-G"])
    windows = []
    for line in done.stdout.decode("utf8", "replace").splitlines():
        parts = line.split(None, 8)
        if len(parts) < 8 or parts[1] == "-1":
            continue
        try:
            windows.append({
                "id": int(parts[0], 16), "pid": int(parts[2]),
                "box": [int(parts[3]), int(parts[4]), int(parts[5]), int(parts[6])],
                "title": parts[8] if len(parts) > 8 else "",
            })
        except ValueError:
            continue
    return windows


def active_window():
    done = run([XDOTOOL, "getactivewindow"])
    try:
        return int(done.stdout.decode().strip())
    except ValueError:
        return 0


def layout():
    """What a coordinate depends on: which windows exist, where, and which one is in front."""
    boxes = sorted("%x:%s" % (w["id"], ",".join(map(str, w["box"]))) for w in x_windows())
    return {"windows": boxes, "active": active_window()}


def screen_size():
    out = xdo("getdisplaygeometry").split()
    return int(out[0]), int(out[1])


# ---------- accessibility tree ----------

_atspi = None


def atspi():
    global _atspi
    if _atspi is None:
        try:
            import gi
            gi.require_version("Atspi", "2.0")
            from gi.repository import Atspi
            Atspi.init()
            _atspi = Atspi
        except Exception as error:
            raise Refused("The accessibility tree is not available on this desktop (%s). Use computer_gui." % error, "px")
    return _atspi


def clean(text, limit):
    text = re.sub(r"\s+", " ", text or "").strip()
    return text if len(text) <= limit else text[:limit] + "…(+%d)" % (len(text) - limit)


class Node:
    __slots__ = ("acc", "key", "ref", "depth", "role", "name", "value", "states", "box", "pid",
                 "interactive", "window", "line")


class Snapshot:
    def __init__(self):
        self.windows = []   # header nodes, in order
        self.nodes = []     # every shown node, in order (headers included)
        self.by_ref = {}
        self.truncated = False
        self.focus = None

    def signature(self):
        return hashlib.sha1("\n".join(n.line for n in self.nodes).encode()).hexdigest()


def states_of(acc, A):
    try:
        return acc.get_state_set()
    except Exception:
        return None


def box_of(acc, A):
    try:
        ext = acc.get_extents(A.CoordType.SCREEN)
        return [ext.x, ext.y, ext.width, ext.height]
    except Exception:
        return None


def text_of(acc, A, role):
    if role in SECRET_ROLES:
        return None
    try:
        text = acc.get_text_iface()
        if text is not None:
            count = A.Text.get_character_count(text)
            return A.Text.get_text(text, 0, min(count, VALUE_LIMIT * 2)) + ("…" if count > VALUE_LIMIT * 2 else "")
    except Exception:
        pass
    return None


def borrowed_name(acc, A):
    """For a node with no name: the label that says it labels this node, else the node's description."""
    try:
        for relation in acc.get_relation_set() or []:
            if relation.get_relation_type() == A.RelationType.LABELLED_BY and relation.get_n_targets() > 0:
                label = clean(relation.get_target(0).get_name(), NAME_LIMIT)
                if label:
                    return label
        return clean(acc.get_description(), NAME_LIMIT)
    except Exception:
        return ""


def describe(node, A, st):
    S = A.StateType
    flags = []
    for flag, label in ((S.FOCUSED, "focused"), (S.CHECKED, "checked"), (S.SELECTED, "selected"),
                        (S.PRESSED, "pressed"), (S.MODAL, "modal"), (S.ACTIVE, "active")):
        if st.contains(flag) and not (label == "active" and node.role not in WINDOW_ROLES):
            flags.append(label)
    if st.contains(S.EXPANDABLE):
        flags.append("expanded" if st.contains(S.EXPANDED) else "collapsed")
    if not st.contains(S.SENSITIVE) and node.role not in WINDOW_ROLES:
        flags.append("disabled")
    return flags


def take_snapshot(state, only_window=None, limit=MAX_NODES, shallow=False):
    A = atspi()
    S = A.StateType
    width, height = screen_size()
    snap = Snapshot()
    deadline = time.time() + WALK_SECONDS
    visited = [0]
    xwins = x_windows()
    active = active_window()
    desktop = A.get_desktop(0)

    def emit(node):
        if len(snap.nodes) >= limit:
            snap.truncated = True
            return False
        snap.nodes.append(node)
        if node.ref:
            snap.by_ref[node.ref] = node
        return True

    def walk(acc, parent_key, depth, window, named_above):
        counts = {}
        try:
            total = min(acc.get_child_count(), MAX_CHILDREN)
        except Exception:
            return
        for index in range(total):
            if snap.truncated or visited[0] > MAX_VISITED or time.time() > deadline:
                snap.truncated = True
                return
            visited[0] += 1
            try:
                child = acc.get_child_at_index(index)
                if child is None:
                    continue
                role = child.get_role_name()
                name = clean(child.get_name(), NAME_LIMIT)
            except Exception:
                continue
            slot = "%s:%s" % (role, name)
            if not name:
                name = borrowed_name(child, A)
            counts[slot] = counts.get(slot, 0) + 1
            key = "%s/%s#%d" % (parent_key, slot, counts[slot])
            st = states_of(child, A)
            if st is None or not st.contains(S.SHOWING) or role in DROPPED:
                continue
            box = box_of(child, A)
            on_screen = box is not None and box[2] > 0 and box[3] > 0 and box[0] < width and box[1] < height \
                and box[0] + box[2] > 0 and box[1] + box[3] > 0
            node = Node()
            node.acc, node.key, node.role, node.name, node.box = child, key, role, name, box
            node.window, node.pid, node.depth, node.ref, node.value = window, window.pid, depth, None, None
            try:
                action = child.get_action_iface()
                actions = A.Action.get_n_actions(action) if action is not None else 0
            except Exception:
                actions = 0
            editable = st.contains(S.EDITABLE)
            node.interactive = on_screen and (actions > 0 or editable or role in SECRET_ROLES)
            if editable or role in TEXT_ROLES or role in SECRET_ROLES:
                node.value = text_of(child, A, role)
                if role in SECRET_ROLES:
                    node.value = None
                elif node.value is not None:
                    node.value = node.value.replace("\ufffc", "")
            else:
                try:
                    value = child.get_value_iface()
                    if value is not None:
                        node.value = "%g" % A.Value.get_current_value(value)
                except Exception:
                    pass
            shown = on_screen and role not in HOISTED and (
                (name and name != named_above) or node.value or (node.interactive and role in NAMELESS_OK))
            opaque = not shown and on_screen and role in OPAQUE_ROLES and st.contains(S.FOCUSABLE) \
                and box[2] >= OPAQUE_SIDE and box[3] >= OPAQUE_SIDE and child.get_child_count() == 0
            if opaque:
                node.line = "%s \"\" [pixels only: computer_gui zoom x=%d y=%d width=%d height=%d]" % (
                    role, max(box[0], 0), max(box[1], 0), min(box[2], width - max(box[0], 0)),
                    min(box[3], height - max(box[1], 0)))
                node.ref = ref_for(state, window, key)
                node.line = node.ref + " " + node.line
                if not emit(node):
                    return
                continue
            if shown:
                node.ref = ref_for(state, window, key)
                flags = describe(node, A, st)
                if st.contains(S.FOCUSED):
                    snap.focus = node
                line = "%s%s \"%s\"" % ((node.ref + " ") if node.ref else "", role, name)
                if node.value is not None and clean(node.value, VALUE_LIMIT) != name:
                    line += " = \"%s\"" % clean(node.value, VALUE_LIMIT)
                if role in SECRET_ROLES:
                    line += " (hidden)"
                if flags:
                    line += " [%s]" % ", ".join(flags)
                node.line = line
                if not emit(node):
                    return
            said = (name or clean(node.value, NAME_LIMIT)) if shown else ""
            walk(child, key, depth + 1 if shown else depth, window, said or named_above)

    tops = []
    for app_index in range(desktop.get_child_count()):
        try:
            app = desktop.get_child_at_index(app_index)
            if app is None:
                continue
            app.clear_cache()
            app_name = clean(app.get_name(), 40)
            pid = app.get_process_id()
            counts = {}
            for index in range(min(app.get_child_count(), MAX_CHILDREN)):
                top = app.get_child_at_index(index)
                if top is None:
                    continue
                role = top.get_role_name()
                title = clean(top.get_name(), NAME_LIMIT)
                slot = "%s:%s" % (role, title)
                counts[slot] = counts.get(slot, 0) + 1
                st = states_of(top, A)
                box = box_of(top, A)
                if st is None or not st.contains(S.SHOWING) or box is None:
                    continue
                if box[2] < 8 or box[3] < 8 or box[0] >= width or box[1] >= height or box[0] + box[2] <= 0:
                    continue
                xid = 0
                for xw in xwins:
                    if xw["pid"] == pid and clean(xw["title"], NAME_LIMIT) == title:
                        xid = xw["id"]
                tops.append([app_name, pid, top, role, title, "%d/%s#%d" % (pid, slot, counts[slot]), st, box, xid])
        except Exception:
            continue

    # A dialog's title bar can differ from its accessible name: pair what is left by process and size.
    taken = {t[8] for t in tops}
    for top in tops:
        if top[8]:
            continue
        spare = [xw for xw in xwins if xw["pid"] == top[1] and xw["id"] not in taken]
        if spare:
            best = min(spare, key=lambda xw: abs(xw["box"][2] - top[7][2]) + abs(xw["box"][3] - top[7][3]))
            top[8] = best["id"]
            taken.add(best["id"])
    for top in tops:
        if top[8]:
            top[5] = "%d/x%x" % (top[1], top[8])
    modal_pids = {t[1] for t in tops if t[6].contains(S.MODAL)}
    x_titles = {xw["id"]: xw["title"] for xw in xwins}
    for app_name, pid, top, role, title, key, st, box, xid in tops:
        wref = window_ref(state, key)
        if only_window and wref != only_window:
            continue
        head = Node()
        head.acc, head.key, head.ref, head.depth, head.role, head.name = top, key, wref, 0, role, title
        head.value, head.box, head.pid, head.interactive, head.window = None, box, pid, False, head
        head.states = {"xid": xid, "app": app_name}
        flags = []
        if xid and xid == active or (not xid and st.contains(S.ACTIVE)):
            flags.append("active")
        if st.contains(S.MODAL):
            flags.append("modal")
        blocked = pid in modal_pids and not st.contains(S.MODAL) and role in ("frame", "dialog")
        if blocked:
            flags.append("blocked by a dialog")
        head.line = "%s %s \"%s\" (%s)%s" % (wref, role, title, app_name, " [%s]" % ", ".join(flags) if flags else "")
        snap.windows.append(head)
        if not emit(head):
            break
        if not blocked and not shallow:
            walk(top, key, 1, head, title)
            if snap.nodes[-1] is head and not snap.truncated:
                if title or x_titles.get(xid):
                    head.line += " (nothing readable here: use computer_gui)"
                else:
                    snap.nodes.pop()
                    snap.windows.pop()
                    del snap.by_ref[wref]
        if snap.truncated:
            break
    known = {t[8] for t in tops}
    for xw in xwins:
        if xw["id"] in known or snap.truncated:
            continue   # below: windows of apps that publish no accessibility tree (xterm, games, canvases)
        wref = window_ref(state, "x/%x" % xw["id"])
        if only_window and wref != only_window:
            continue
        head = Node()
        head.acc, head.key, head.ref, head.depth, head.role = None, "x/%x" % xw["id"], wref, 0, "window"
        head.name, head.value, head.box, head.pid, head.interactive = clean(xw["title"], NAME_LIMIT), None, xw["box"], xw["pid"], False
        head.window, head.states = head, {"xid": xw["id"], "app": ""}
        head.line = "%s window \"%s\"%s (no accessibility tree: use computer_gui)" % (
            wref, head.name, " [active]" if xw["id"] == active else "")
        snap.windows.append(head)
        emit(head)
    adopt_moved(state, snap)
    return snap


def adopt_moved(state, snap):
    fresh = state.pop("_fresh", set())
    if not fresh:
        return
    gone = {}
    for ref, line in state["lines"].items():
        if ref not in snap.by_ref and ":" in ref:
            gone.setdefault((ref.split(":")[0], line.split(" ", 1)[1]), []).append(ref)
    if not gone:
        return
    old_keys = {ref: key for key, ref in state["refs"].items()}
    for node in snap.nodes:
        if node.key not in fresh or node.depth == 0:
            continue
        text = node.line.split(" ", 1)[1]
        spare = gone.get((node.window.ref, text))
        if not spare:
            continue
        ref = spare.pop(0)
        state["refs"].pop(old_keys.get(ref), None)
        del snap.by_ref[node.ref]
        state["refs"][node.key] = ref
        node.ref, node.line = ref, ref + " " + text
        snap.by_ref[ref] = node


def window_ref(state, key):
    ref = state["windows"].get(key)
    if ref is None:
        state["counters"]["w"] = state["counters"].get("w", 0) + 1
        ref = "w%d" % state["counters"]["w"]
        state["windows"][key] = ref
    return ref


def shown_lines(snap):
    return {node.ref: node.line for node in snap.nodes}


def ref_for(state, window, key):
    ref = state["refs"].get(key)
    if ref is None:
        state.setdefault("_fresh", set()).add(key)
        wref = window.ref
        state["counters"][wref] = state["counters"].get(wref, 0) + 1
        ref = "%s:r%d" % (wref, state["counters"][wref])
        state["refs"][key] = ref
    return ref


def render(snap):
    return "\n".join(" " * node.depth + node.line for node in snap.nodes)


def remember(state, snap, partial):
    """Keep what was shown, so the next diff and the next ref check have something to compare with."""
    lines = shown_lines(snap)
    if partial:
        seen = tuple(w.ref + ":" for w in snap.windows)
        for ref, line in state["lines"].items():
            if not ref.startswith(seen):
                lines.setdefault(ref, line)
    state["lines"] = lines
    if not partial:
        hidden = [v for v in state["windows"].values() if v not in lines][-HIDDEN_WINDOWS:]
        keep = set(lines).union(hidden)
        state["refs"] = {k: v for k, v in state["refs"].items() if v.split(":")[0] in keep}
        state["windows"] = {k: v for k, v in state["windows"].items() if v in keep}


def diff(before, snap):
    """Lines that appeared, went away or changed since before (ref -> line)."""
    after = shown_lines(snap)
    out = []
    for node in snap.nodes:
        old = before.get(node.ref)
        if old is None:
            out.append("+ " + node.line)
        elif old != node.line:
            out.append("~ " + node.line)
    quiet = {w.ref for w in snap.windows if "blocked by a dialog" in w.line}
    for ref, line in before.items():
        if ref in after:
            continue
        window = ref.split(":")[0]
        if ":" in ref and (window not in after or window in quiet):
            continue   # the window closed or is behind a dialog: one line says so, not one per child
        out.append("- " + line)
    return out


def settle(state, seconds, until_changed_from=None):
    """Wait until two looks in a row match (and, when asked, differ from before)."""
    deadline = time.time() + seconds
    last = None
    while True:
        time.sleep(SETTLE_POLL)
        snap = take_snapshot(state)
        sig = snap.signature()
        stable = sig == last
        changed = until_changed_from is None or sig != until_changed_from
        if (stable and changed) or time.time() > deadline:
            return snap
        last = sig


def norm_name(text):
    return re.sub(r"[\s.…:_]+$", "", (text or "").replace("_", "")).strip().lower()


def find_target(state, snap, step):
    ref = step.get("ref")
    if ref is not None:
        node = snap.by_ref.get(ref)
        if node is None:
            known = ref in state["refs"].values()
            raise Refused("%s is %s. Look at the changes below, or observe again." % (
                ref, "no longer on screen" if known else "not a ref from this desktop"))
        return node
    name = step.get("name")
    if not isinstance(name, str) or not name.strip():
        raise BadRequest("Give the action a ref (from observe) or a name.")
    want, role = norm_name(name), step.get("role")
    matches = [n for n in snap.nodes if n.depth > 0 and norm_name(n.name) == want and (not role or n.role == role)]
    for prefer in (lambda n: n.name.strip().lower() == name.strip().lower(),
                   lambda n: step.get("do") in ("fill", "type") and n.value is not None,
                   lambda n: n.interactive):
        if len(matches) > 1 and any(prefer(n) for n in matches):
            matches = [n for n in matches if prefer(n)]
    if len(matches) > 1:
        active = [n for n in matches if "[active" in n.window.line]
        if len(active) == 1:
            matches = active
    if len(matches) == 1:
        return matches[0]
    if not matches:
        raise Refused("Nothing on screen is named \"%s\"%s." % (name, " with role " + role if role else ""))
    raise Refused("\"%s\" names %d things; use a ref: %s" % (
        name, len(matches), "; ".join(n.line for n in matches[:6])))


def raise_window(node):
    xid = node.window.states.get("xid")
    if xid and xid != active_window():
        run([WMCTRL, "-i", "-a", "0x%x" % xid])
        time.sleep(0.25)
        return True
    return False


def point_at(node):
    """Move the pointer onto the element and prove the element's own app is what is under it."""
    A = atspi()
    box = box_of(node.acc, A)
    if box is None or box[2] <= 0 or box[3] <= 0:
        raise Refused("%s has no place on screen right now." % (node.ref or node.name), "px")
    x, y = box[0] + box[2] // 2, box[1] + box[3] // 2
    for attempt in range(2):
        xdo("mousemove", x, y)
        time.sleep(0.04)
        under = re.search(r"WINDOW=(\d+)", xdo("getmouselocation", "--shell"))
        pid = 0
        if under:
            got = run([XDOTOOL, "getwindowpid", under.group(1)])
            try:
                pid = int(got.stdout.decode().strip())
            except ValueError:
                pid = 0
        if pid == 0 or pid == node.pid:
            return x, y
        if attempt == 0 and not raise_window(node):
            break
    raise Refused("%s is covered by another window." % (node.ref or node.name), "foreground")


def click_node(node, step):
    button = step.get("button", "left")
    if button not in BUTTONS:
        raise BadRequest("Not a mouse button: %s" % button)
    count = integer(step.get("count", 1), "count", 1, 3)
    raise_window(node)
    point_at(node)
    xdo("click", "--repeat", count, "--delay", 80, BUTTONS[button])


def type_text(text):
    if not isinstance(text, str) or not text:
        raise BadRequest("type needs text")
    xdo("type", "--clearmodifiers", "--delay", 12, "--file", "-", stdin=text.encode())


def press(keys, repeat=1):
    chords = keys.split() if isinstance(keys, str) else list(keys or [])
    if not chords:
        raise BadRequest("key needs keys")
    for chord in chords:
        if not isinstance(chord, str) or not CHORD.match(chord):
            raise BadRequest("Not a key name: %s" % chord)
    xdo("key", "--clearmodifiers", "--repeat", integer(repeat, "repeat", 1, 20), "--delay", 80, "--", *chords)


def fill_node(node, text):
    A = atspi()
    if not isinstance(text, str):
        raise BadRequest("fill needs text")
    if node.role in SECRET_ROLES:
        raise Refused("That is a password field. Use computer_fill_secret or computer_request_takeover.")
    raise_window(node)
    try:
        editable = node.acc.get_editable_text_iface()
        if editable is not None and "\n" not in text and A.EditableText.set_text_contents(editable, text):
            if (text_of(node.acc, A, node.role) or "") == text:
                return True
    except Exception:
        pass
    point_at(node)
    xdo("click", 1)
    press("ctrl+a")
    if text:
        type_text(text)
    else:
        press("BackSpace")
    return False


def window_by_ref(snap, ref):
    for head in snap.windows:
        if head.ref == ref:
            if not head.states.get("xid"):
                raise Refused("%s has no window the window manager knows." % ref, "px")
            return head
    raise Refused("%s is not an open window. Observe again." % ref)


def open_app(app):
    if not isinstance(app, str) or not APP_ID.match(app):
        raise BadRequest("Not an application id: %s" % app)
    home = os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share")
    dirs = [home + "/applications", os.path.expanduser("~/.local/share/applications"),
            "/usr/local/share/applications", "/usr/share/applications"]
    if not any(os.path.isfile("%s/%s.desktop" % (d, app)) for d in dirs):
        raise Refused("No application \"%s\". List them with op apps." % app)
    subprocess.Popen([GTK_LAUNCH, app], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                     stderr=subprocess.DEVNULL, start_new_session=True)


def portable(step, node, recipe, number):
    """Add the step to the recipe aimed by name, since refs differ on a later run. Returns why it cannot be."""
    if "window" in step:
        return "Action %d names a window by ref, which a later run will not have." % number
    if "ref" not in step:
        recipe.append(dict(step))
        return None
    if node is None or not node.name:
        return "Action %d aims at an element with no name, so a later run cannot find it." % number
    again = {k: v for k, v in step.items() if k != "ref"}
    again["name"], again["role"] = node.name, node.role
    recipe.append(again)
    return None


def do_act(params, epoch):
    actions = params.get("actions")
    if not isinstance(actions, list) or not 1 <= len(actions) <= 20:
        raise BadRequest("actions takes 1 to 20 actions")
    state = load_state()
    result = {"applied": 0}
    before_shot = shot_hash()
    try:
        snap = take_snapshot(state)
        ax = True
    except Refused:
        snap, ax = None, False
    before = dict(state["lines"]) if state["lines"] else (shown_lines(snap) if snap else {})
    start_sig = snap.signature() if snap else None
    filled = None
    recipe, gap = [], None
    try:
        for index, step in enumerate(actions):
            check_epoch(epoch)
            if not isinstance(step, dict):
                raise BadRequest("Each action is an object")
            do = step.get("do")
            needs_tree = do in ("click", "fill", "focus_window", "close_window") or (do == "type" and (step.get("ref") or step.get("name")))
            if needs_tree and not ax:
                atspi()
            wait_for_change = None
            node = None
            if do == "click":
                node = find_target(state, snap, step)
                click_node(node, step)
            elif do == "fill":
                node = find_target(state, snap, step)
                filled = fill_node(node, step.get("text"))
            elif do == "type":
                if step.get("ref") or step.get("name"):
                    node = find_target(state, snap, step)
                    click_node(node, {})
                type_text(step.get("text"))
            elif do == "key":
                press(step.get("keys"), step.get("repeat", 1))
            elif do == "wait":
                time.sleep(integer(step.get("ms"), "ms", 0, 10000) / 1000.0)
            elif do == "open_app":
                open_app(step.get("app"))
                wait_for_change = snap.signature() if snap else None
            elif do == "focus_window":
                run([WMCTRL, "-i", "-a", "0x%x" % window_by_ref(snap, step.get("window")).states["xid"]])
            elif do == "close_window":
                run([WMCTRL, "-i", "-c", "0x%x" % window_by_ref(snap, step.get("window")).states["xid"]])
            else:
                raise BadRequest("Not an action: %s" % do)
            result["applied"] = index + 1
            gap = gap or portable(step, node, recipe, index + 1)
            if ax:
                snap = settle(state, OPEN_SECONDS if wait_for_change else SETTLE_SECONDS, wait_for_change)
            elif not ax:
                time.sleep(0.4)
    except Refused as error:
        result["effect"] = "refused"
        result["error"] = "Action %d: %s" % (result["applied"] + 1, error)
        if error.hint:
            result["hint"] = error.hint
        if ax:
            try:
                snap = take_snapshot(state)
            except Refused:
                pass
    if snap is not None and ax:
        changes = diff(before, snap)
        remember(state, snap, False)
        save_state(state)
        result["changes"] = len(changes)
        result["diff"] = "\n".join(changes[:DIFF_LIMIT])
        if len(changes) > DIFF_LIMIT:
            result["diff"] += "\n… %d more changes; observe to see the whole screen." % (len(changes) - DIFF_LIMIT)
        active = [w for w in snap.windows if "[active" in w.line]
        result["active"] = active[0].line if active else ""
        result["focus"] = snap.focus.line if snap.focus else ""
        tree_changed = bool(changes) or snap.signature() != start_sig
    else:
        tree_changed = False
        result["diff"] = ""
    if "effect" not in result:
        if tree_changed or filled:
            result["effect"] = "confirmed"
        elif shot_hash() != before_shot:
            result["effect"] = "unverifiable"
            result["hint"] = "px"
        else:
            result["effect"] = "suspected_noop"
            result["hint"] = "px"
    if params.get("recipe") is True and result["effect"] == "confirmed":
        if gap:
            result["recipe_gap"] = gap
        else:
            result["recipe"] = recipe
    return result


def do_observe(params, epoch):
    state = load_state()
    only = params.get("window")
    if only is not None and not (isinstance(only, str) and re.match(r"^w\d+$", only)):
        raise BadRequest("window is a ref like w2")
    limit = integer(params.get("max", MAX_NODES), "max", 10, 1000)
    shallow = params.get("windows_only") is True
    snap = take_snapshot(state, only, limit, shallow)
    if only and not snap.windows:
        raise Refused("%s is not an open window. Observe without a window to list them." % only)
    if not shallow:
        remember(state, snap, bool(only) or snap.truncated)
    save_state(state)
    return {"text": render(snap), "windows": len(snap.windows), "nodes": len(snap.nodes),
            "truncated": snap.truncated}


# ---------- pixels ----------

def grab(region=None):
    handle, path = tempfile.mkstemp(suffix=".jpg", prefix="ta-shot-")
    os.close(handle)
    try:
        args = [SCROT, "-o", "-p", "-q", "80"]
        if region:
            args += ["-a", "%d,%d,%d,%d" % tuple(region)]
        done = run(args + [path])
        if done.returncode != 0:
            raise RuntimeError("scrot failed: %s" % done.stderr.decode("utf8", "replace")[-200:])
        with open(path, "rb") as shot:
            return shot.read()
    finally:
        try:
            os.unlink(path)
        except OSError:
            pass


def shot_hash():
    try:
        return hashlib.sha256(grab()).hexdigest()[:16]
    except Exception:
        return ""


def do_capture(params, epoch):
    state = load_state()
    region = params.get("region")
    if region is not None:
        width, height = screen_size()
        region = [integer(region.get("x"), "x", 0, width - 1), integer(region.get("y"), "y", 0, height - 1),
                  integer(region.get("width"), "width", 8, width), integer(region.get("height"), "height", 8, height)]
        return {"jpeg": base64.b64encode(grab(region)).decode()}
    shot = grab()
    digest = hashlib.sha256(shot).hexdigest()[:16]
    now = layout()
    frame = "f%d" % state["frame"]
    unchanged = digest == state["shot"] and state["frames"].get(frame) == now
    if not unchanged:
        state["frame"] += 1
        frame = "f%d" % state["frame"]
        state["frames"][frame] = now
        for old in sorted(state["frames"], key=lambda f: int(f[1:]))[:-KEPT_FRAMES]:
            del state["frames"][old]
        state["shot"] = digest
        save_state(state)
    return {"frame": frame, "hash": digest, "jpeg": base64.b64encode(shot).decode(), "unchanged": unchanged}


def do_gui(params, epoch):
    state = load_state()
    frame = params.get("frame")
    seen = state["frames"].get(frame) if isinstance(frame, str) else None
    if seen is None:
        raise Refused("Frame %s is not a recent capture. Capture the screen and use its frame." % frame)
    actions = params.get("actions")
    if not isinstance(actions, list) or not 1 <= len(actions) <= 50:
        raise BadRequest("actions takes 1 to 50 actions")
    width, height = screen_size()

    def at(step, xk="x", yk="y"):
        return integer(step.get(xk), xk, 0, width - 1), integer(step.get(yk), yk, 0, height - 1)

    def guard(index):
        if layout() != seen:
            raise Refused("Action %d: the windows moved or changed since frame %s, so its coordinates are stale. "
                          "Capture again." % (index + 1, frame))

    applied = 0
    clicked = False
    try:
        for index, step in enumerate(actions):
            check_epoch(epoch)
            if not isinstance(step, dict):
                raise BadRequest("Each action is an object")
            do = step.get("do")
            if clicked and do in ("type", "key"):
                time.sleep(FOCUS_SECONDS)
            clicked = do in ("click", "drag")
            if do == "click":
                x, y = at(step)
                button = step.get("button", "left")
                mods = step.get("modifiers") or []
                if button not in BUTTONS or any(m not in MODIFIERS for m in mods):
                    raise BadRequest("Not a button or modifier")
                guard(index)
                args = ["mousemove", x, y, "sleep", "0.05"]
                for m in mods:
                    args += ["keydown", m]
                args += ["click", "--repeat", integer(step.get("count", 1), "count", 1, 3), "--delay", 80, BUTTONS[button]]
                for m in mods:
                    args += ["keyup", m]
                xdo(*args)
            elif do == "move":
                x, y = at(step)
                guard(index)
                xdo("mousemove", x, y)
            elif do == "drag":
                x, y = at(step, "from_x", "from_y")
                tx, ty = at(step, "to_x", "to_y")
                guard(index)
                xdo("mousemove", x, y, "sleep", "0.05", "mousedown", 1, "sleep", "0.1",
                    "mousemove", (x + tx) // 2, (y + ty) // 2, "sleep", "0.05",
                    "mousemove", tx, ty, "sleep", "0.1", "mouseup", 1)
            elif do == "scroll":
                x, y = at(step)
                if step.get("direction") not in SCROLL:
                    raise BadRequest("Not a direction: %s" % step.get("direction"))
                guard(index)
                xdo("mousemove", x, y, "sleep", "0.05", "click", "--repeat",
                    integer(step.get("amount", 3), "amount", 1, 20), "--delay", 30, SCROLL[step["direction"]])
            elif do == "type":
                if index == 0:
                    guard(index)
                type_text(step.get("text"))
            elif do == "key":
                if index == 0:
                    guard(index)
                press(step.get("keys"), step.get("repeat", 1))
            elif do == "wait":
                time.sleep(integer(step.get("ms"), "ms", 0, 10000) / 1000.0)
            else:
                raise BadRequest("Not an action: %s" % do)
            applied = index + 1
    except Refused as error:
        return {"applied": applied, "refused": str(error)}
    return {"applied": applied}


METHODS = {"observe": do_observe, "act": do_act, "capture": do_capture, "gui": do_gui}


def handle(request):
    method = METHODS.get(request.get("method"))
    if method is None:
        raise BadRequest("Unknown method: %s" % request.get("method"))
    params = request.get("params") or {}
    epoch = request.get("epoch", 0)
    if not isinstance(epoch, int):
        raise BadRequest("epoch must be a number")
    with open(LOCK_FILE, "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)   # one caller drives the desktop at a time
        check_epoch(epoch)
        return method(params, epoch)


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        reply = {"id": None}
        try:
            request = json.loads(line)
            reply["id"] = request.get("id")
            reply["result"] = handle(request)
        except Refused as error:
            reply["error"] = {"code": "refused", "message": str(error), "hint": error.hint}
        except BadRequest as error:
            reply["error"] = {"code": "bad_request", "message": str(error)}
        except Exception as error:
            reply["error"] = {"code": "failed", "message": "%s: %s" % (type(error).__name__, error)}
        sys.stdout.write(json.dumps(reply) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
`;
