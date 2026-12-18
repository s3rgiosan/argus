// Copied from lib/timeout.js by scripts/sync-lib.mjs: edit lib/timeout.js, then run it.
//
// A time limit for a call that may hang, such as `hc send` while a person has an
// unfinished draft in the terminal. No Herdr imports, so Node can test it.

/**
 * Resolves with `promise`, or rejects when `sleep(ms)` ends first. The call itself
 * keeps running; only the wait ends.
 * @template T
 * @param {Promise<T>} promise
 * @param {(ms: number) => Promise<unknown>} sleep
 * @param {number} ms
 * @returns {Promise<T>}
 */
export function withTimeout(promise, sleep, ms) {
  return Promise.race([
    promise,
    Promise.resolve(sleep(ms)).then(() => {
      throw new TimeoutError(ms);
    }),
  ]);
}

/** What `withTimeout` rejects with, so a caller can tell a timeout from a failed call. */
export class TimeoutError extends Error {
  constructor(ms) {
    super(`The call timed out after ${ms} ms.`);
    this.name = "TimeoutError";
  }
}

/** True for the error `withTimeout` rejects with. */
export const isTimeout = (error) => error instanceof TimeoutError;
