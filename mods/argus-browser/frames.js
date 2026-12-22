// Holds the newest picture of the page until the terminal can draw it.

/**
 * The browser stops sending pictures while too many are not confirmed, so each
 * picture is confirmed with `done` exactly once, also one that is never drawn.
 */
export function createFrames() {
  let current = null;
  let fresh = false;
  return {
    /** Takes a new picture and confirms the one it replaces, when that one was not drawn. */
    put(frame) {
      if (fresh) current.done();
      let open = true;
      const done = () => {
        if (open) frame.done();
        open = false;
      };
      current = { ...frame, done };
      fresh = true;
    },
    /** The picture to draw now, or null when there is no new one. */
    take() {
      if (!fresh) return null;
      fresh = false;
      return current;
    },
    /** Draws the last picture again. */
    again() {
      fresh = current !== null;
    },
  };
}
