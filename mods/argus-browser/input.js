// Terminal input as events, and the keys Playwright knows them by.

const CSI_KEYS = { A: "ArrowUp", B: "ArrowDown", C: "ArrowRight", D: "ArrowLeft", H: "Home", F: "End" };
const TILDE_KEYS = { 1: "Home", 2: "Insert", 3: "Delete", 4: "End", 5: "PageUp", 6: "PageDown", 7: "Home", 8: "End" };
const BUTTONS = ["left", "middle", "right"];
const PASTE_END = "\x1b[201~";

/** The chord that takes and releases control: ctrl-]. */
export const TOGGLE = "\x1d";

/** Playwright's name for a key with the modifiers of a terminal sequence (1 + shift 1, alt 2, ctrl 4). */
function chord(key, code) {
  const bits = Math.max(0, (Number(code) || 1) - 1);
  return `${bits & 4 ? "ControlOrMeta+" : ""}${bits & 2 ? "Alt+" : ""}${bits & 1 ? "Shift+" : ""}${key}`;
}

function csi(params, final) {
  if (params[0] === "<" && (final === "M" || final === "m")) {
    const [code, x, y] = params.slice(1).split(";").map(Number);
    if (code & 64) {
      const step = { 0: [0, -1], 1: [0, 1], 2: [-1, 0], 3: [1, 0] }[code & 3];
      return { type: "wheel", x, y, dx: step[0], dy: step[1] };
    }
    if (code & 32) return { type: "move", x, y };
    // The side buttons.
    if (code & 128) return null;
    const button = BUTTONS[code & 3];
    return button ? { type: final === "M" ? "down" : "up", button, x, y } : null;
  }
  const parts = params.split(";");
  if (final === "t" && parts[0] === "6") return { type: "cell", height: Number(parts[1]), width: Number(parts[2]) };
  if (final === "y" && parts[0] === "?1016") return { type: "pixels", on: /^[13]/.test(parts[1] ?? "") };
  if (final === "Z") return { type: "key", key: "Shift+Tab" };
  if (Object.hasOwn(CSI_KEYS, final)) return { type: "key", key: chord(CSI_KEYS[final], parts[1]) };
  if (final === "~" && Object.hasOwn(TILDE_KEYS, parts[0])) return { type: "key", key: chord(TILDE_KEYS[parts[0]], parts[1]) };
  return null;
}

function control(char) {
  if (char === TOGGLE) return { type: "toggle" };
  if (char === "\r" || char === "\n") return { type: "key", key: "Enter" };
  if (char === "\t") return { type: "key", key: "Tab" };
  if (char === "\x7f" || char === "\b") return { type: "key", key: "Backspace" };
  const code = char.charCodeAt(0);
  // ControlOrMeta, so ctrl-a selects all on macOS too.
  return code >= 1 && code <= 26 ? { type: "key", key: `ControlOrMeta+${String.fromCharCode(code + 96)}` } : null;
}

/**
 * Splits what the terminal sent into events. `rest` is an unfinished sequence:
 * put it before the next text. With `flush`, a lone Esc counts as the Escape key.
 * @param {string} text
 * @param {boolean} [flush]
 * @returns {{events: any[], rest: string}}
 */
export function parseInput(text, flush = false) {
  const events = [];
  const add = (event) => event && events.push(event);
  let at = 0;
  while (at < text.length) {
    const left = text.slice(at);
    if (left[0] !== "\x1b") {
      const plain = /^[^\x00-\x1f\x7f\x1b]+/.exec(left);
      if (plain) add({ type: "text", text: plain[0] });
      else add(control(left[0]));
      at += plain ? plain[0].length : 1;
      continue;
    }
    if (left.startsWith("\x1b[200~")) {
      const end = left.indexOf(PASTE_END);
      if (end < 0) return { events, rest: left };
      add({ type: "text", text: left.slice(6, end), pasted: true });
      at += end + PASTE_END.length;
      continue;
    }
    if (left.startsWith("\x1b_G")) {
      const end = left.indexOf("\x1b\\");
      if (end < 0) return { events, rest: left };
      add({ type: "ack", ok: left.slice(0, end).endsWith(";OK") });
      at += end + 2;
      continue;
    }
    const sequence = /^\x1b(?:\[([\x30-\x3f]*)[\x20-\x2f]*([\x40-\x7e])|O([A-Z]))/.exec(left);
    if (sequence) {
      add(sequence[3] ? csi("", sequence[3]) : csi(sequence[1], sequence[2]));
      at += sequence[0].length;
      continue;
    }
    // Alt with a key arrives as Esc and the key.
    const alt = /^\x1b([^\x1b[O_])/u.exec(left);
    if (alt) {
      const event = control(alt[1]) ?? { type: "key", key: alt[1] };
      add(event.type === "key" ? { type: "key", key: `Alt+${event.key}` } : event);
      at += alt[0].length;
      continue;
    }
    if (!flush && /^\x1b(?:$|_$|O$|\[[\x30-\x3f]*[\x20-\x2f]*$)/.test(left)) return { events, rest: left };
    add({ type: "key", key: "Escape" });
    at += 1;
  }
  return { events, rest: "" };
}

/**
 * A mouse position as a point on the page, or null outside the picture.
 * @param {{x: number, y: number}} point 1-based, in pixels
 * @param {{x: number, y: number, width: number, height: number}} rect the picture, in pixels
 * @param {{width: number, height: number}} page
 */
export function pagePoint(point, rect, page) {
  const x = point.x - 1 - rect.x;
  const y = point.y - 1 - rect.y;
  if (x < 0 || y < 0 || x >= rect.width || y >= rect.height) return null;
  return { x: (x * page.width) / rect.width, y: (y * page.height) / rect.height };
}
