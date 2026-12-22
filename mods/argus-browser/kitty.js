// The Kitty graphics sequences that draw a page's picture in a terminal.

const CHUNK = 4096;
const IMAGE = 7;

/**
 * Draws a base64 PNG at a cell position, over the picture before it. Herdr
 * takes the data inline only; it refuses a picture given as a file. Data that is not
 * base64 gives an empty text, because it could end the sequence and start another.
 * @param {string} png base64
 * @param {{col: number, row: number, cols: number, rows: number}} box 1-based position and size in cells
 */
export function drawImage(png, { col, row, cols, rows }) {
  if (!/^[\w+/=-]*$/.test(png)) return "";
  let out = `\x1b[${row};${col}H`;
  for (let at = 0; at < png.length; at += CHUNK) {
    const more = at + CHUNK < png.length ? 1 : 0;
    const head = at === 0 ? `a=T,f=100,t=d,i=${IMAGE},p=1,C=1,c=${cols},r=${rows},` : "";
    out += `\x1b_G${head}m=${more};${png.slice(at, at + CHUNK)}\x1b\\`;
  }
  return out;
}

/** Removes the picture and frees its data. */
export const clearImage = `\x1b_Ga=d,d=I,i=${IMAGE},q=2\x1b\\`;

/**
 * The largest box with the page's proportions that fits below the bar, centered.
 * `rect` is the same box in pixels, for mouse positions.
 * @param {{cols: number, rows: number, cellW: number, cellH: number}} screen
 * @param {{width: number, height: number}} page
 * @param {number} top The rows the bar takes.
 */
export function fitPage(screen, page, top) {
  const { cellW, cellH } = screen;
  const room = Math.max(1, screen.rows - top);
  const scale = Math.min((screen.cols * cellW) / page.width, (room * cellH) / page.height);
  const cols = Math.min(screen.cols, Math.max(1, Math.round((page.width * scale) / cellW)));
  const rows = Math.min(room, Math.max(1, Math.round((page.height * scale) / cellH)));
  const col = 1 + Math.floor((screen.cols - cols) / 2);
  const row = 1 + top;
  return { col, row, cols, rows, rect: { x: (col - 1) * cellW, y: top * cellH, width: cols * cellW, height: rows * cellH } };
}
