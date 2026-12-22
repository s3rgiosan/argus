// Sends the mouse and keyboard to the shown page, only while the person has control.

/** The page distance of one wheel step. */
const WHEEL_PX = 60;

/** @param {() => void} [changed] Called when control starts or ends. */
export function createControl(changed = () => {}) {
  let page = null;
  let on = false;
  let sending = Promise.resolve();
  /** The mouse move that waits for the page. */
  let waiting = null;
  /** Buttons that the page holds down. */
  const held = new Set();

  /** Sends input to the page in order. An input that the page refuses is dropped. */
  function send(action) {
    const target = page;
    if (target) sending = sending.then(() => action(target)).catch(() => {});
  }

  function release() {
    for (const button of held) send((target) => target.mouse.up({ button }));
    held.clear();
  }

  function set(next) {
    if (!next) release();
    on = next && page !== null;
    changed();
  }

  return {
    get on() {
      return on;
    },
    set,
    /**
     * Makes `next` the page that gets the input. Control ends unless the person
     * picked the page, so what they type never goes to a page they did not choose.
     */
    follow(next, picked = false) {
      if (next === page) return;
      release();
      if (on && !(picked && next)) set(false);
      page = next;
      waiting = null;
    },
    /** A `text` or `key` event of `parseInput`. */
    keyboard(event) {
      if (!on) return;
      if (event.type === "key") send((target) => target.keyboard.press(event.key));
      else send((target) => (event.pasted ? target.keyboard.insertText(event.text) : target.keyboard.type(event.text)));
    },
    /** A mouse event of `parseInput` at the point `at` of the page, or null outside the picture. */
    mouse(event, at) {
      if (!on) return;
      if (event.type === "up") {
        // A release outside the picture still ends the press.
        if (!held.delete(event.button)) return;
        send(async (target) => {
          if (at) await target.mouse.move(at.x, at.y);
          await target.mouse.up({ button: event.button });
        });
        return;
      }
      if (!at) return;
      if (event.type === "move") {
        // Only the newest position counts while the page is busy.
        if (waiting) {
          waiting.at = at;
          return;
        }
        const move = { at };
        waiting = move;
        send(async (target) => {
          if (waiting === move) waiting = null;
          await target.mouse.move(move.at.x, move.at.y);
        });
        return;
      }
      if (event.type === "wheel") {
        send(async (target) => {
          await target.mouse.move(at.x, at.y);
          await target.mouse.wheel(event.dx * WHEEL_PX, event.dy * WHEEL_PX);
        });
        return;
      }
      held.add(event.button);
      send(async (target) => {
        await target.mouse.move(at.x, at.y);
        await target.mouse.down({ button: event.button });
      });
    },
  };
}
