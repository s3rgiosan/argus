// The `argus-dev-servers` hook in Argus's sidebar copy of Herdr's `sheet-side`: a
// space row ends with a dot when the space has a live dev server. The dot has the
// color of the worst server in the space, as `argus-dev-servers` stores it.

import { div } from "gpui-kit";
import { shared } from "herdr";
import { SERVERS_KEY, healthColor, readSummary } from "./space-servers.js";

/** What each dot color means, for its tooltip. */
const TIPS = {
  ok: "Dev server answers",
  down: "Dev server does not answer",
  starting: "Dev server is starting",
  error: "Dev server shows an error",
};

/** True when the space rows show their dev server dots. The one place that turns the dots on or off. */
function dotsShown() {
  return true;
}

/**
 * The dot at the end of a space row: one element in a list for `.children()`, or an
 * empty list when the space has no live server.
 * @param {{ id: string }} space
 * @param {Record<string, string>} t The theme.
 */
export function argusServerDot(space, t) {
  if (!dotsShown()) return [];
  const health = readSummary(shared(SERVERS_KEY))[space.id];
  if (!health) return [];
  return [div().id(`argus-server-${space.id}`).size(7).flex_none().rounded_full().bg(healthColor(t, health)).tooltip(TIPS[health])];
}
