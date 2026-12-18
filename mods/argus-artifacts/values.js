// Checks on values read from shared state, JSON replies and files. No Herdr imports, so Node can test it.

/**
 * True for a plain object: not null and not an array.
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
export function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
