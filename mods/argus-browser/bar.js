// The viewer's top row: control, page tabs, the address and Open in browser.

const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u;
const ZERO = /[\p{Mn}\p{Me}\u200b-\u200d\ufe0f]/u;
const TAB_WIDTH = 20;

const cellsOf = (char) => (ZERO.test(char) ? 0 : WIDE.test(char) ? 2 : 1);

/** The number of cells a text takes. */
export function textWidth(text) {
  return [...text].reduce((sum, char) => sum + cellsOf(char), 0);
}

/**
 * Text from a page made safe to print, cut to `max` cells. A page chooses its
 * title, so control and direction characters must not reach the terminal.
 */
export function cleanText(text, max) {
  const clean = String(text ?? "").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").trim();
  if (textWidth(clean) <= max) return clean;
  let out = "";
  let width = 0;
  for (const char of clean) {
    if (width + cellsOf(char) > max - 1) break;
    out += char;
    width += cellsOf(char);
  }
  return max > 0 ? `${out}…` : "";
}

/**
 * The row as printable text, and the cells that take a click.
 * @param {{cols: number, control: boolean, closed: boolean, url: string, pages: {title: string, current: boolean}[]}} state
 * @returns {{text: string, hits: {from: number, to: number, action: string, index?: number}[]}}
 */
export function drawBar({ cols, control, closed, url, pages }) {
  const parts = [];
  if (closed) parts.push({ label: "Browser closed", style: "2" });
  else parts.push({ label: control ? " Release (ctrl-]) " : " Take control ", style: control ? "7;1" : "7", action: "control" });
  if (pages.length > 1) {
    pages.forEach((page, index) => {
      const label = cleanText(page.title, TAB_WIDTH) || "Untitled";
      parts.push({ label, style: page.current ? "1" : "2", action: "page", index });
    });
  }
  const open = /^https?:\/\//.test(url) ? { label: " Open in browser ", style: "7", action: "open" } : null;
  const used = parts.reduce((sum, part) => sum + textWidth(part.label) + 1, 0) + (open ? textWidth(open.label) : 0);
  const address = cleanText(url, Math.max(0, cols - used - 1));
  if (address) parts.push({ label: address, style: "2" });
  if (open) parts.push(open);

  let text = "";
  let at = 0;
  const hits = [];
  for (const part of parts) {
    const width = textWidth(part.label);
    if (at + width > cols) break;
    text += `\x1b[${part.style}m${part.label}\x1b[0m `;
    if (part.action) hits.push({ from: at, to: at + width, action: part.action, ...(part.index === undefined ? {} : { index: part.index }) });
    at += width + 1;
  }
  return { text, hits };
}
