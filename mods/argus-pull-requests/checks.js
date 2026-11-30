// Makes the check summary text for a pull request row.
// This file has no Herdr imports, so Node can test it.

/** @typedef {{passed: number, failed: number, running: number, total: number}} Checks */

/**
 * @param {Checks} checks
 * @returns {string}
 */
export function checksText(checks) {
  if (checks.total === 0) return "";
  if (checks.failed > 0) return `✗ ${checks.failed}/${checks.total}`;
  if (checks.running > 0) return "● running";
  return `✓ ${checks.passed}/${checks.total}`;
}
