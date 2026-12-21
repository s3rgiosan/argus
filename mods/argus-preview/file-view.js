// Copied from lib/file-view.js by scripts/sync-lib.mjs: edit lib/file-view.js, then run it.
//
// Helpers for a pane that shows a file: its name, the note for a file it
// cannot show, the system opener, and the size of a picture. No Herdr
// imports, so Node can test it.

export const NOT_FOUND = "File not found";
export const TOO_LARGE = "File too large to preview (over 1 MiB)";
export const UNREADABLE = "Cannot read this file";

/** The last part of a path. */
export function fileName(path) {
  return path.slice(path.lastIndexOf("/") + 1);
}

/**
 * The command that opens `path` with the system's default app, or null when the system has none.
 * With `asText`, macOS opens it in the default text editor, so a script is shown and never run;
 * other systems have no such option and get null.
 *
 * @param {string | undefined} platform `window().platform`.
 * @param {string} path
 * @param {{ asText?: boolean }} [options]
 * @returns {{ command: string, args: string[] } | null}
 */
export function openCommand(platform, path, { asText = false } = {}) {
  switch (platform) {
    case "macos":
      return { command: "open", args: asText ? ["-t", path] : [path] };
    case "linux":
      return asText ? null : { command: "xdg-open", args: [path] };
    default:
      return null;
  }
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
