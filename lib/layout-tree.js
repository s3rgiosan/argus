// Reads the shown layout from `layout()`. No Herdr imports, so Node can test it.

/**
 * Whether a block that shows `mod` is on screen: no node on its path is hidden, and each
 * stack on its path shows the child that leads to it. A stack with no `active` shows its
 * first child.
 *
 * @param {unknown} tree The shown layout, from `layout()`.
 * @param {string} mod A mod folder name.
 * @returns {boolean}
 */
export function modShown(tree, mod) {
  if (!tree || typeof tree !== "object") return false;
  const node = /** @type {Record<string, any>} */ (tree);
  if (node.hidden === true) return false;
  if (node.type === "block") return node.content?.mod === mod;
  const children = Array.isArray(node.children) ? node.children : [];
  if (node.type === "stack") {
    const active = typeof node.active === "string" ? children.find((child) => child?.id === node.active) : children[0];
    return modShown(active, mod);
  }
  return children.some((child) => modShown(child, mod));
}
