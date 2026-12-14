// Loads a mod's main.js in Node with made-up "herdr", "gpui-kit" and "gpui-base"
// modules, so a test can drive a view's init, handlers and close. Each Herdr
// function calls `globalThis.herdrStub[name]`, which the test sets. Elements are
// chainable stubs that draw nothing.

import { register } from "node:module";

const HERDR = [
  "agents", "appHome", "checking", "closeOverlay", "exec", "focused", "hc", "home", "knownAgents", "layout",
  "layoutOptions", "machines", "notify", "openOverlay", "panes", "pickFolder", "props", "readTextFile", "run",
  "setShared", "settings", "shared", "spaces", "terminals", "theme", "watchFolder", "window", "writeTextFile",
];

const ELEMENT = `
const element = () => new Proxy(function () {}, { get: (_t, key) => (key === "then" ? undefined : () => element()), apply: () => element() });
`;

const SOURCES = {
  herdr: HERDR.map((name) => `export const ${name} = (...args) => globalThis.herdrStub[${JSON.stringify(name)}](...args);`).join("\n"),
  "gpui-kit": `${ELEMENT}export class View {}\nexport const div = element, svg = element, image = element;`,
  "gpui-base": `${ELEMENT}export const h_flex = element, v_flex = element, Input = element, Textarea = element, Scrollbar = element(), TextView = element(), Editor = element;\nexport const EditorState = { new: element }, InputState = { new: element }, TextareaState = { new: element };`,
};

const hooks = `
const SOURCES = ${JSON.stringify(SOURCES)};
export async function resolve(specifier, context, next) {
  if (Object.hasOwn(SOURCES, specifier)) return { url: "data:text/javascript," + encodeURIComponent(SOURCES[specifier]), shortCircuit: true };
  return next(specifier, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(hooks)}`);

/**
 * Imports the default export of `mods/<mod>/main.js`.
 * @param {string} mod
 */
export async function loadView(mod) {
  return (await import(new URL(`../mods/${mod}/main.js`, import.meta.url).href)).default;
}
