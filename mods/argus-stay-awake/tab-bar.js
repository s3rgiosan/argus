// How the Argus blocks beside Herdr's tab row draw themselves (the toolbar and the
// keep-awake button). Herdr 0.1.19's `sheet-tabs` puts its buttons in a 35 px line at
// the bottom of its 46 px block and draws no line under the row; the layout then
// passes that line's height as `tabRow`. Without it, the blocks keep the look that
// matches Herdr's older `tabs` row: centered, with a line under the row.

/** Herdr's Files and Changes buttons in `sheet-tabs`. */
const SHEET_BUTTON = { height: 28, padding: 9, gap: 6, radius: 7, text: 12.5 };
/** The buttons that matched Herdr's older `tabs` row. */
const OLD_BUTTON = { height: 26, padding: 8, gap: 5, radius: 6, text: 12 };

/**
 * The look of a block beside the tab row, from its props.
 *
 * @param {unknown} props The block's `props()`.
 * @returns {{ row: number | null, line: boolean, button: { height: number, padding: number, gap: number, radius: number, text: number } }}
 *   `row` is the height of the button line at the bottom of the block, or null to center the buttons;
 *   `line` says whether to draw a line under the block.
 */
export function tabBarLook(props) {
  const row = props && typeof props === "object" ? props.tabRow : undefined;
  if (typeof row === "number" && Number.isFinite(row) && row > 0) return { row, line: false, button: { ...SHEET_BUTTON } };
  return { row: null, line: true, button: { ...OLD_BUTTON } };
}
