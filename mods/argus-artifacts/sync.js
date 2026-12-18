// Copied from lib/sync.js by scripts/sync-lib.mjs: edit lib/sync.js, then run it.
//
// Decides which open copy of a mod runs the shared read, so only one copy
// reads at a time. Copies share a lock through Herdr's shared state.

export const LOCK_MS = 120_000;

const LOAD_TIME_WIDTH = 9;
const BUILD_FORMAT = new RegExp(`^([0-9a-z]{${LOAD_TIME_WIDTH}})-[0-9a-z]{6}$`);

/**
 * One id per load of the mod: the load time in base 36, padded to a fixed width, a dash, then six
 * random characters. Builds sort by load time. Herdr runs a mod's modules once per source version
 * for all its copies, and again on every reload of the mod, so the copies of one build share this id.
 */
export const BUILD = `${Date.now().toString(36).padStart(LOAD_TIME_WIDTH, "0")}-${Math.random().toString(36).slice(2, 8).padEnd(6, "0")}`;

/**
 * The load time of a build id. An id in any other format counts as 0, so it is older than any
 * build of this format.
 *
 * @param {unknown} build
 * @returns {number}
 */
export function buildTime(build) {
  const match = typeof build === "string" ? BUILD_FORMAT.exec(build) : null;
  return match ? parseInt(match[1], 36) : 0;
}

/**
 * The owner id of one copy: the build of this load, a slash, then `id`.
 *
 * @param {string} id
 */
export function ownerId(id) {
  return `${BUILD}/${id}`;
}

/**
 * The build that an owner id starts with, or null when it has none.
 *
 * @param {unknown} owner
 * @returns {string | null}
 */
export function buildOf(owner) {
  if (typeof owner !== "string") return null;
  const slash = owner.indexOf("/");
  return slash > 0 ? owner.slice(0, slash) : null;
}

/**
 * Whether this copy should fetch now.
 *
 * @param {{ now: number, fetchedAt?: number, lock?: { owner: string, until: number } | null, intervalMs: number, owner: string, force?: boolean }} input
 * @returns {boolean} False while another copy holds a live lock. Otherwise
 *   true when forced or when the shared data is older than the interval.
 */
export function shouldFetch({ now, fetchedAt, lock, intervalMs, owner, force }) {
  if (lock && lock.owner !== owner && lock.until > now) return false;
  if (force) return true;
  return now - (fetchedAt ?? 0) >= intervalMs;
}

/**
 * A lock for `owner`, valid for `lockMs` from `now`.
 *
 * @param {string} owner
 * @param {number} now
 * @param {number} [lockMs]
 */
export function takeLock(owner, now, lockMs = LOCK_MS) {
  return { owner, until: now + lockMs };
}

/**
 * Whether `owner` holds a live lock.
 *
 * @param {{ owner: string, until: number } | null | undefined} lock
 * @param {string} owner
 * @param {number} now
 */
export function holdsLock(lock, owner, now) {
  return Boolean(lock) && lock.owner === owner && lock.until > now;
}

/**
 * True when the lock that `owner` holds ends in less than half of `lockMs`. Only then does a
 * long read write the lock again, so it does not render every mod after each step.
 *
 * @param {{ owner: string, until: number } | null | undefined} lock
 * @param {string} owner
 * @param {number} now
 * @param {number} [lockMs]
 * @returns {boolean}
 */
export function lockNeedsRenewal(lock, owner, now, lockMs = LOCK_MS) {
  return holdsLock(lock, owner, now) && lock.until - now < lockMs / 2;
}

/**
 * The lock value that gives the lock back: the same owner, already ended, so
 * another copy can read at once.
 *
 * @param {string} owner
 */
export function releasedLock(owner) {
  return { owner, until: 0 };
}

/**
 * The lock as a copy of build `build` sees it. Herdr reloads a mod without calling `close()`, so
 * the old build never gives its lock back. An owner id starts with its build and a slash.
 *
 * - A lock of the same build is returned.
 * - A lock of an older build is null when `olderFree` is true, else the lock itself.
 * - A lock of a newer build (or of another build with the same load time) is returned, so it
 *   holds only until it runs out and an older build never takes it.
 *
 * @param {{ owner?: unknown, until: number } | null | undefined} lock
 * @param {string | null} build
 * @param {{ olderFree?: boolean }} [options]
 */
export function lockOfBuild(lock, build, { olderFree = true } = {}) {
  if (!build || !lock || typeof lock.owner !== "string") return null;
  const lockBuild = buildOf(lock.owner);
  if (lockBuild === build) return lock;
  if (buildTime(lockBuild) < buildTime(build)) return olderFree ? null : lock;
  return lock;
}
