// Process ancestry from a `ps` listing. No Herdr imports, so Node can test it.

/**
 * The pids under `root` in a `ps -A -o pid=,ppid=` listing.
 * @param {string} psText
 * @param {number} root
 * @returns {number[]}
 */
export function descendantPids(psText, root) {
  const children = new Map();
  for (const line of String(psText ?? "").split("\n")) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (!Number.isInteger(pid) || !Number.isInteger(ppid)) continue;
    if (!children.has(ppid)) children.set(ppid, []);
    children.get(ppid).push(pid);
  }
  const out = [];
  const queue = [...(children.get(root) ?? [])];
  const seen = new Set([root]);
  while (queue.length > 0) {
    const pid = queue.shift();
    if (seen.has(pid)) continue;
    seen.add(pid);
    out.push(pid);
    queue.push(...(children.get(pid) ?? []));
  }
  return out;
}
