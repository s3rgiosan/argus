// What the Markdown preview knows without Herdr: which terminal clicks it
// handles, the file of each tab, where a link inside a document leads, and the
// note for a file it cannot show. No Herdr imports, so Node can test it.

import { isObject } from "./values.js";

export const MOD = "argus-markdown";
/** Shared state: an object from tab id to the absolute path that tab's preview shows. */
export const FILES_KEY = "argus-markdown.files";

export const NOT_FOUND = "File not found";
export const TOO_LARGE = "File too large to preview (over 1 MiB)";
export const UNREADABLE = "Cannot read this file";

const MARKDOWN = /\.(md|markdown)$/i;

/**
 * @param {string} path
 * @returns {boolean}
 */
export function isMarkdownPath(path) {
  return MARKDOWN.test(path);
}

/**
 * The file, tab and pane of a terminal click the preview handles: a local
 * Markdown file clicked in a terminal that is in a tab. Null for any other click.
 *
 * @param {{ link: { kind: string, path?: string | null }, source: { machine: string | null, pane: string | null, tab: string | null } }} click
 * @returns {{ path: string, tab: string, pane: string } | null}
 */
export function clickTarget({ link, source }) {
  if (link.kind !== "file" || typeof link.path !== "string") return null;
  if (source.machine !== null || !source.pane || !source.tab) return null;
  if (!isMarkdownPath(link.path)) return null;
  return { path: link.path, tab: source.tab, pane: source.pane };
}

/**
 * A new files object with `tab` set to `path`. It keeps only the entries of
 * tabs in `liveTabs`, so tabs whose preview pane closed drop out.
 *
 * @param {unknown} files `shared(FILES_KEY)`.
 * @param {string} tab
 * @param {string} path
 * @param {Set<string>} liveTabs The tabs that have a preview pane.
 * @returns {Record<string, string>}
 */
export function withFile(files, tab, path, liveTabs) {
  /** @type {Record<string, string>} */
  const next = {};
  if (isObject(files)) {
    for (const [key, value] of Object.entries(files)) {
      if (typeof value === "string" && liveTabs.has(key)) next[key] = value;
    }
  }
  next[tab] = path;
  return next;
}

/** The last part of a path. */
export function fileName(path) {
  return path.slice(path.lastIndexOf("/") + 1);
}

/**
 * The command that opens `path` in the app the system sets for its file type,
 * for Herdr's `window().platform`. Null on other platforms, where the pane
 * shows no open button.
 *
 * @param {string | undefined} platform
 * @param {string} path
 * @returns {{ command: string, args: string[] } | null}
 */
export function openCommand(platform, path) {
  switch (platform) {
    case "macos":
      return { command: "open", args: [path] };
    case "linux":
      return { command: "xdg-open", args: [path] };
    default:
      return null;
  }
}

/** The folder of a path; "/" for a file at the root. */
export function folderOf(path) {
  const at = path.lastIndexOf("/");
  return at <= 0 ? "/" : path.slice(0, at);
}

/**
 * True when a folder watch batch names the file at `path` or its folder. It
 * compares the last part only, ignoring case, because macOS reports paths with
 * symbolic links resolved (`/tmp` as `/private/tmp`) and in the case on disk.
 *
 * @param {string[]} changed The paths a watch gave.
 * @param {string} path The shown file.
 * @returns {boolean}
 */
export function touchesDoc(changed, path) {
  const name = fileName(path).toLowerCase();
  const folder = fileName(folderOf(path)).toLowerCase();
  return changed.some((changedPath) => {
    const clean = changedPath.replace(/\/+$/, "");
    const last = fileName(clean).toLowerCase();
    return last === name || last === folder;
  });
}

/** An absolute path with "." and ".." parts collapsed. */
function normalize(path) {
  const parts = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return `/${parts.join("/")}`;
}

/**
 * Where a link in the document at `from` leads: a web page for http and https,
 * a Markdown file (absolute, `file://`, or relative to the document's folder),
 * or null for anything else.
 *
 * @param {string} href
 * @param {string} from The absolute path of the shown document.
 * @returns {{ kind: "web", url: string } | { kind: "doc", path: string } | null}
 */
export function resolveDocLink(href, from) {
  const link = String(href).trim();
  if (/^https?:\/\//i.test(link)) return { kind: "web", url: link };

  let target = link.replace(/[#?].*$/, "");
  if (/^file:\/\//i.test(target)) target = target.slice("file://".length);
  else if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return null;
  if (target === "") return null;

  try {
    target = decodeURIComponent(target);
  } catch {
    return null;
  }
  const path = normalize(target.startsWith("/") ? target : `${folderOf(from)}/${target}`);
  return isMarkdownPath(path) ? { kind: "doc", path } : null;
}

/**
 * The document, or the note to show, for one read of the file.
 *
 * @param {string | null} text What `readTextFile` gave.
 * @param {unknown} error What it threw, or null.
 * @returns {{ kind: "doc", text: string } | { kind: "note", text: string }}
 */
export function readState(text, error) {
  if (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { kind: "note", text: /exceeds 1 MiB/.test(message) ? TOO_LARGE : UNREADABLE };
  }
  if (text === null) return { kind: "note", text: NOT_FOUND };
  return { kind: "doc", text };
}

/** Where drawn diagrams are kept, relative to Herdr's app folder. */
export const CACHE_DIR = "argus-cache/markdown";
/** The version of the drawing settings; a new one keeps older drawings from being reused. */
const DRAWING = "3";

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
/** A one-line link reference definition, `[label]: url`; a footnote `[^label]:` is not one. */
const LINK_DEFINITION = /^ {0,3}\[(?!\^)((?:[^\[\]\\]|\\.)+)\]:[ \t]*\S.*$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;

/**
 * The document cut into Markdown parts and Mermaid blocks. Fences follow
 * CommonMark: a block closes on a line of the same fence character, at least as
 * long. Other fenced blocks stay whole inside the Markdown, so a Mermaid
 * example inside a longer fence is not cut out, and an unclosed fence runs to
 * the end. Blank Markdown parts are dropped.
 *
 * Only a Mermaid fence at the start of a line splits the text; an indented one
 * stays a code block, so a list item is not cut in two. Each Markdown part ends
 * with the link definitions of the whole document, so a link in one part
 * resolves to a definition in another.
 *
 * @param {string} text
 * @returns {({ kind: "md", text: string } | { kind: "mermaid", source: string, fence: string })[]}
 */
export function splitDoc(text) {
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  /** @type {({ kind: "md", text: string } | { kind: "mermaid", source: string, fence: string })[]} */
  const parts = [];
  let md = "";
  // Link definitions outside fenced code, by label; the first one of a label counts.
  const definitions = new Map();
  let i = 0;
  while (i < lines.length) {
    const open = FENCE_OPEN.exec(lines[i].replace(/\n$/, ""));
    const marker = open?.[1] ?? "";
    if (!open || (marker[0] === "`" && open[2].includes("`"))) {
      md += lines[i];
      const label = LINK_DEFINITION.exec(lines[i].replace(/\n$/, ""))?.[1];
      if (label !== undefined) {
        const key = label.trim().replace(/\s+/g, " ").toLowerCase();
        if (!definitions.has(key)) definitions.set(key, lines[i].endsWith("\n") ? lines[i] : `${lines[i]}\n`);
      }
      i += 1;
      continue;
    }
    let close = -1;
    for (let j = i + 1; j < lines.length; j += 1) {
      const end = FENCE_CLOSE.exec(lines[j].replace(/\n$/, ""));
      if (end && end[1][0] === marker[0] && end[1].length >= marker.length) {
        close = j;
        break;
      }
    }
    if (close === -1) {
      md += lines.slice(i).join("");
      break;
    }
    const block = lines.slice(i, close + 1).join("");
    const info = open[2].trim().split(/\s+/)[0].toLowerCase();
    if (info === "mermaid" && !lines[i].startsWith(" ")) {
      if (md.trim() !== "") parts.push({ kind: "md", text: md });
      md = "";
      parts.push({ kind: "mermaid", source: lines.slice(i + 1, close).join("").replace(/\n$/, ""), fence: block });
    } else {
      md += block;
    }
    i = close + 1;
  }
  if (md.trim() !== "") parts.push({ kind: "md", text: md });
  if (!parts.some((part) => part.kind === "mermaid")) return [{ kind: "md", text }];
  for (const part of parts) {
    if (part.kind !== "md") continue;
    const own = new Set(part.text.match(/[^\n]*\n|[^\n]+$/g));
    const missing = [...definitions.values()].filter((line) => !own.has(line));
    if (missing.length === 0) continue;
    part.text = `${part.text.endsWith("\n") ? part.text : `${part.text}\n`}\n${missing.join("")}`;
  }
  return parts;
}

/** cyrb53, a 53-bit hash, as 14 hex digits. */
function hash(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

/**
 * The cache file name of a drawn diagram: a hash of the drawing settings
 * version, the theme and the source.
 *
 * @param {string} source
 * @param {boolean} dark
 * @returns {string}
 */
export function diagramFile(source, dark) {
  const theme = dark ? "dark" : "default";
  return `${hash(`${DRAWING}\n${theme}\n${source}`)}-${theme}.svg`;
}

/**
 * True for a dark color: relative luminance below 0.5. A color it cannot read
 * counts as dark.
 *
 * @param {string} color `#rgb`, `#rrggbb` or `#rrggbbaa`.
 * @returns {boolean}
 */
export function isDarkColor(color) {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(String(color));
  if (!match) return true;
  const hex = match[1].length === 3 ? [...match[1]].map((digit) => digit + digit).join("") : match[1].slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance < 0.5;
}

/**
 * The size of an SVG from its root `viewBox`, or null.
 *
 * @param {string} svg
 * @returns {{ w: number, h: number } | null}
 */
export function svgSize(svg) {
  const root = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? "";
  const box = /\bviewBox\s*=\s*["']([^"']*)["']/i.exec(root)?.[1];
  if (!box) return null;
  const numbers = box.trim().split(/[\s,]+/).map(Number);
  if (numbers.length !== 4 || numbers.some((n) => !Number.isFinite(n))) return null;
  const [, , w, h] = numbers;
  return w > 0 && h > 0 ? { w, h } : null;
}

/**
 * A size scaled down to fit `maxW`, keeping its ratio; never scaled up.
 *
 * @param {{ w: number, h: number }} size
 * @param {number} maxW
 * @returns {{ w: number, h: number }}
 */
export function fitSize(size, maxW) {
  if (!(maxW > 0) || size.w <= maxW) return size;
  return { w: maxW, h: (size.h * maxW) / size.w };
}
