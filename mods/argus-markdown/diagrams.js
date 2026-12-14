// Draws Mermaid diagrams with the person's own `mmdc` (@mermaid-js/mermaid-cli)
// into Herdr's app folder, one at a time, and reuses a drawing already on disk.
// It takes Herdr's functions as arguments, so Node can test it.

import { commandCandidates } from "./forge-cli.js";
import { CACHE_DIR, diagramFile, svgSize } from "./preview.js";

const PROBE_TIMEOUT = 10000;
// Herdr draws SVG with resvg, which skips <foreignObject>. Mermaid puts HTML
// labels there by default, so the labels are drawn as SVG text.
const CONFIG = `${JSON.stringify({ htmlLabels: false, flowchart: { htmlLabels: false } }, null, 2)}\n`;
const DRAW_TIMEOUT = 60000;

/**
 * @param {{
 *   exec: (command: string, args: string[], options: object) => Promise<{ code: number }>,
 *   readTextFile: (path: string) => Promise<string | null>,
 *   writeTextFile: (path: string, text: string, expected: string | null) => Promise<null>,
 *   appHome: () => string,
 *   home: () => string,
 * }} host
 */
export function createDiagrams(host) {
  /** @type {Promise<string | null> | null} */
  let found = null;
  // Each draw waits for the one before it: every mmdc run starts a browser.
  let queue = Promise.resolve();

  /** The first `mmdc` that answers `--version`, or null. Asked once. */
  function find() {
    found ??= (async () => {
      for (const command of commandCandidates("", "mmdc", host.home())) {
        try {
          const reply = await host.exec(command, ["--version"], { timeout: PROBE_TIMEOUT });
          if (reply.code === 0) return command;
        } catch {
          continue;
        }
      }
      return null;
    })();
    return found;
  }

  async function readSize(path) {
    try {
      const svg = await host.readTextFile(path);
      return svg === null ? null : svgSize(svg);
    } catch {
      return null;
    }
  }

  async function writeIfChanged(path, text) {
    const before = await host.readTextFile(path);
    if (before !== text) await host.writeTextFile(path, text, before);
  }

  async function drawNow(source, dark) {
    const name = diagramFile(source, dark);
    const dir = `${host.appHome()}/${CACHE_DIR}`;
    const out = `${dir}/${name}`;
    const ready = (size) => ({ kind: "ready", path: `${CACHE_DIR}/${name}`, size });
    const cached = await readSize(out);
    if (cached) return ready(cached);

    const command = await find();
    if (command === null) return { kind: "failed" };
    const input = `${dir}/${name.replace(/\.svg$/, ".mmd")}`;
    try {
      await host.exec("mkdir", ["-p", dir], { timeout: PROBE_TIMEOUT });
      await writeIfChanged(input, source);
      const config = `${dir}/mermaid-config.json`;
      await writeIfChanged(config, CONFIG);
      const reply = await host.exec(command, ["-i", input, "-o", out, "-t", dark ? "dark" : "default", "-b", "transparent", "-c", config], { timeout: DRAW_TIMEOUT });
      if (reply.code !== 0) return { kind: "failed" };
    } catch {
      return { kind: "failed" };
    }
    const size = await readSize(out);
    return size ? ready(size) : { kind: "failed" };
  }

  /**
   * Draws `source` with Mermaid's dark or default theme.
   *
   * @param {string} source
   * @param {boolean} dark
   * @returns {Promise<{ kind: "ready", path: string, size: { w: number, h: number } } | { kind: "failed" }>}
   */
  function draw(source, dark) {
    const result = queue.then(() => drawNow(source, dark));
    queue = result.then(() => undefined);
    return result;
  }

  return { find, draw };
}
