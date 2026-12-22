import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const PYTHONS = ["/usr/bin/python3", "/usr/bin/python3.12", "/usr/bin/python3.11"];
const NEEDED = ["Xvfb", "dbus-launch", "xfwm4", "mousepad", "xdotool", "wmctrl", "scrot"];

function find(): string | undefined {
  const has = (command: string) => spawnSync("which", [command]).status === 0;
  if (!NEEDED.every(has)) return undefined;
  return PYTHONS.find(
    (python) =>
      existsSync(python) &&
      spawnSync(python, [
        "-c",
        "import gi; gi.require_version('Atspi', '2.0'); gi.require_version('Gtk', '3.0'); from gi.repository import Atspi, Gtk",
      ]).status === 0,
  );
}

export const desktopPython = find();
