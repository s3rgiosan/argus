// The emoji list, the search and the plans of the Space style popup. No Herdr
// imports, so Node can test it.

import { isObject } from "./values.js";
import { leadingEmoji } from "./space-emoji.js";

export { leadingEmoji, emojiOf, emojiPlan } from "./space-emoji.js";

/**
 * The hex swatches the popup offers under Herdr's 6 theme colors: a rainbow in two
 * rows of 6, one color per hue from red to pink. Each is the Tailwind CSS shade (400
 * to 600) that keeps the 12 as far apart as they can be (a test keeps every pair
 * apart). They are
 * values a person stores, as Herdr's own sidebar keeps hex colors in "space.colors",
 * not colors of the UI.
 */
export const SWATCHES = [
  "#f87171", "#fb923c", "#fbbf24", "#a3e635", "#16a34a", "#14b8a6",
  "#38bdf8", "#3b82f6", "#4f46e5", "#c084fc", "#c026d3", "#db2777",
];

/**
 * Herdr's six theme colors, in the order of its own Color menu (`PALETTE` in
 * sheet-side's spaces.js). They follow the theme, so a space keeps them as names.
 */
export const THEME_COLORS = [
  { color: "ansi6", label: "Cyan" }, { color: "ansi3", label: "Yellow" }, { color: "ansi4", label: "Blue" },
  { color: "ansi5", label: "Magenta" }, { color: "ansi2", label: "Green" }, { color: "ansi1", label: "Red" },
];
const DEFAULT_COLOR = "ansi6";

// Herdr's sidebar draws letter marks in one strong color per hue, because theme
// colors can be too pale under a letter. These are Herdr's values (STRONG in
// sheet-side's spaces.js), so the preview shows what the sidebar shows.
const STRONG = { ansi6: "#1b8a7e", ansi3: "#c8653a", ansi4: "#3f74d9", ansi5: "#7461e0", ansi2: "#2f8f55", ansi1: "#c24f84" };
const HEX = /^#[0-9a-f]{6}$/i;

/**
 * The fill of a space's mark, as Herdr's `markFill` draws it.
 * @param {Record<string, string>} t the theme
 * @param {unknown} color the stored color: a hex color, a theme color name or null
 * @param {boolean} letters true when the sidebar shows letter marks
 * @returns {string}
 */
export function markFill(t, color, letters) {
  const name = color ?? DEFAULT_COLOR;
  if (letters && typeof name === "string" && STRONG[name]) return STRONG[name];
  if (typeof color === "string" && HEX.test(color)) return color;
  return t[name] ?? t[DEFAULT_COLOR];
}

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/**
 * The text color on a space's mark, as Herdr's `letterMark` picks it: white,
 * or near-black on a light custom color.
 * @param {string} fill
 * @returns {string}
 */
export function markText(fill) {
  return HEX.test(fill) && !Object.values(STRONG).includes(fill) && luminance(fill) > 0.18 ? "#1b1b1b" : "#ffffff";
}

// One entry per emoji: the emoji, a space, then its search words.
const RAW = [
  ["work", "Work", "💼", [
    "💼 briefcase work job office", "🧑‍💻 developer coder programmer laptop", "💻 laptop computer code", "🖥️ desktop computer screen monitor",
    "⌨️ keyboard type", "🖱️ mouse click", "🗂️ folders dividers files", "📁 folder files", "📂 open folder files", "🗃️ card box archive",
    "📊 chart bar stats analytics", "📈 chart up growth trend", "📉 chart down decline", "📋 clipboard list tasks", "📝 memo note write",
    "📌 pin pushpin", "📎 paperclip attach", "✏️ pencil edit", "🖊️ pen write", "📅 calendar date schedule", "🗓️ planner calendar",
    "⏰ alarm clock time", "⏱️ stopwatch timer", "📦 package box ship release", "🏷️ label tag", "🔖 bookmark", "📚 books library docs",
    "📖 book read docs", "📰 newspaper news blog", "✉️ envelope mail email", "📮 mailbox post", "📣 megaphone announce marketing",
    "💡 idea bulb light", "🔍 search magnifier find", "🧾 receipt invoice billing", "💰 money bag finance", "💳 card payment",
    "🏦 bank finance", "🤝 handshake deal partner client", "🎯 target goal focus",
  ]],
  ["tools", "Tools and tech", "🛠️", [
    "🛠️ tools hammer wrench build", "🔧 wrench fix tool", "🔨 hammer build tool", "⚙️ gear settings config", "🔩 bolt nut hardware",
    "🧰 toolbox kit", "🪛 screwdriver tool", "🧪 test tube lab experiment", "🔬 microscope research science", "🧬 dna biology",
    "🤖 robot bot ai agent", "🧠 brain mind ai think", "🔌 plug power connect", "🔋 battery power", "📡 satellite antenna signal",
    "🛰️ satellite space orbit", "📱 phone mobile app", "🖨️ printer print", "💾 floppy disk save", "💿 disc cd", "🗄️ cabinet storage database",
    "🔒 lock secure private", "🔓 unlock open", "🔑 key secret access", "🛡️ shield security protect", "🐛 bug insect debug",
    "🚧 construction wip work in progress", "🏗️ crane construction build", "🧱 brick wall", "🧩 puzzle piece plugin", "🔗 link chain url",
    "🌐 globe web internet www", "☁️ cloud", "🗜️ clamp compress", "🧲 magnet", "⚗️ alembic chemistry", "🔭 telescope",
    "📟 pager", "🎛️ control knobs", "🪄 magic wand",
  ]],
  ["smileys", "Smileys", "😀", [
    "😀 grin smile happy", "😃 smile happy joy", "😄 laugh smile happy", "😁 beam grin", "😆 laugh squint", "😅 sweat smile phew",
    "😂 joy tears laugh lol", "🙂 slight smile", "😉 wink", "😊 blush smile", "😇 halo angel innocent", "🥰 love hearts", "😍 heart eyes love",
    "🤩 star struck wow", "😎 cool sunglasses", "🤓 nerd glasses geek", "🧐 monocle inspect", "🤔 thinking hmm", "🤨 raised eyebrow",
    "😐 neutral meh", "😴 sleep tired zzz", "🥱 yawn tired", "😬 grimace awkward", "🙃 upside down", "😏 smirk", "😌 relieved calm",
    "😤 huff steam", "😡 angry mad rage", "🤯 mind blown exploding", "😱 scream fear", "🥳 party celebrate", "🤠 cowboy",
    "😈 devil evil", "👻 ghost boo", "💀 skull dead", "🤡 clown", "👽 alien ufo", "👾 space invader game monster", "💩 poop",
    "🙈 see no evil monkey",
  ]],
  ["people", "People and hands", "👋", [
    "👋 wave hello hi", "👍 thumbs up yes ok like", "👎 thumbs down no dislike", "👏 clap applause", "🙌 raised hands celebrate",
    "🙏 pray please thanks", "💪 muscle strong flex", "✌️ peace victory", "🤞 fingers crossed luck", "👌 ok perfect", "🤘 rock horns metal",
    "👉 point right", "☝️ point up", "✋ hand stop high five", "🫶 heart hands love", "👀 eyes look watch", "👁️ eye see",
    "🧑 person", "👶 baby", "👨‍👩‍👧 family", "🧑‍🎨 artist painter design", "🧑‍🔬 scientist research", "🧑‍🏫 teacher school",
    "🧑‍🚀 astronaut space", "🧑‍🍳 cook chef kitchen", "🧑‍🔧 mechanic fix", "🧑‍⚕️ health doctor", "🥷 ninja stealth",
    "🦸 superhero hero", "🧙 wizard mage magic", "🧛 vampire", "🧟 zombie", "🗣️ speaking talk voice", "👥 people team users group",
    "🏃 run runner fast", "🚶 walk", "🧘 yoga calm meditate", "🏋️ lift weights gym", "🕺 dance", "💃 dancer",
  ]],
  ["nature", "Animals and nature", "🌱", [
    "🐶 dog puppy", "🐱 cat kitten", "🦊 fox", "🐻 bear", "🐼 panda", "🐨 koala", "🐯 tiger", "🦁 lion", "🐮 cow", "🐷 pig",
    "🐸 frog", "🐵 monkey", "🐔 chicken", "🐧 penguin", "🐦 bird", "🦉 owl", "🦄 unicorn magic", "🐝 bee honey", "🦋 butterfly",
    "🐢 turtle slow", "🐍 snake python", "🦖 dinosaur t-rex", "🐙 octopus", "🦀 crab rust", "🐳 whale docker", "🐬 dolphin",
    "🦈 shark", "🐘 elephant php", "🦒 giraffe", "🦔 hedgehog", "🌱 seedling sprout grow plant", "🌿 herb leaf", "🍀 clover luck",
    "🌵 cactus desert", "🌲 tree evergreen forest", "🌳 tree park", "🌸 blossom flower", "🌻 sunflower", "🌹 rose flower",
    "🍄 mushroom", "🌊 wave ocean sea water", "🔥 fire hot flame", "⚡ lightning zap fast", "❄️ snowflake cold winter",
    "☀️ sun sunny", "🌙 moon night", "⭐ star", "🌈 rainbow", "🌍 earth globe world", "🌋 volcano",
  ]],
  ["food", "Food and drink", "🍕", [
    "🍎 apple fruit", "🍊 orange tangerine fruit", "🍋 lemon", "🍌 banana", "🍉 watermelon", "🍇 grapes", "🍓 strawberry",
    "🍒 cherries", "🍑 peach", "🥑 avocado", "🥕 carrot", "🌶️ pepper chili hot", "🌽 corn", "🥐 croissant", "🍞 bread",
    "🧀 cheese", "🥚 egg", "🍳 cooking pan egg", "🥞 pancakes", "🍔 burger hamburger", "🍟 fries", "🍕 pizza", "🌮 taco",
    "🌯 burrito", "🍣 sushi", "🍜 ramen noodles", "🍝 spaghetti pasta", "🍩 donut doughnut", "🍪 cookie", "🎂 cake birthday",
    "🍰 cake slice", "🧁 cupcake", "🍫 chocolate", "🍿 popcorn", "☕ coffee hot drink", "🍵 tea", "🧋 bubble tea boba",
    "🍺 beer", "🍷 wine", "🍹 cocktail tropical",
  ]],
  ["activity", "Activities", "🎮", [
    "🎮 game controller play", "🕹️ joystick arcade", "🎲 dice game random", "♟️ chess pawn strategy", "🧸 teddy bear toy",
    "🎨 art palette paint design", "🎭 theater drama", "🎬 film movie clapper video", "🎤 microphone sing", "🎧 headphones music",
    "🎵 music note", "🎸 guitar", "🎹 piano keys", "🥁 drum", "🎺 trumpet", "📷 camera photo", "🎥 movie camera video",
    "📺 tv television", "📻 radio", "⚽ soccer football", "🏀 basketball", "🏈 american football", "⚾ baseball", "🎾 tennis",
    "🏐 volleyball", "🏓 ping pong", "🏸 badminton", "⛳ golf", "🎳 bowling", "🥊 boxing", "🎿 ski", "🏂 snowboard",
    "🏄 surf", "🚴 bike cycling", "🏆 trophy win award", "🥇 gold medal first", "🎉 party popper celebrate tada",
    "🎊 confetti", "🎁 gift present", "🎈 balloon",
  ]],
  ["travel", "Travel and places", "✈️", [
    "✈️ airplane plane travel flight", "🚀 rocket launch ship", "🛸 ufo flying saucer", "🚁 helicopter", "⛵ sailboat",
    "🚢 ship boat", "🚗 car auto", "🚕 taxi", "🚌 bus", "🚂 train locomotive", "🚲 bicycle bike", "🛴 scooter", "🏍️ motorcycle",
    "🚦 traffic light", "🗺️ map world", "🧭 compass direction", "🏠 home house", "🏡 house garden home", "🏢 office building",
    "🏭 factory", "🏥 hospital", "🏫 school", "🏛️ classical building museum", "⛪ church", "🏰 castle", "🗼 tower tokyo",
    "🗽 statue liberty", "🏔️ mountain snow", "⛰️ mountain", "🏕️ camping tent", "🏖️ beach", "🏝️ island", "🏜️ desert",
    "🌆 city dusk", "🌃 night city", "🌉 bridge", "🎡 ferris wheel", "🎢 roller coaster", "⛺ tent", "🛤️ railway track",
  ]],
  ["symbols", "Symbols", "❤️", [
    "❤️ red heart love", "🧡 orange heart", "💛 yellow heart", "💚 green heart", "💙 blue heart", "💜 purple heart", "🖤 black heart",
    "🤍 white heart", "💔 broken heart", "✅ check done yes", "❌ cross no wrong", "⚠️ warning caution", "⛔ no entry stop",
    "🚫 prohibited forbidden", "❓ question", "❗ exclamation important", "💯 hundred perfect", "♻️ recycle", "✨ sparkles new shiny",
    "💥 boom collision", "💫 dizzy", "🔔 bell notification", "🔕 mute bell", "💬 speech bubble chat comment", "💭 thought bubble",
    "🏁 checkered flag finish", "🚩 red flag", "🔴 red circle", "🟠 orange circle", "🟡 yellow circle", "🟢 green circle",
    "🔵 blue circle", "🟣 purple circle", "⚫ black circle", "⚪ white circle", "🟥 red square", "🟩 green square", "🟦 blue square",
    "🔺 red triangle up", "🔷 blue diamond", "➕ plus add", "➖ minus", "♾️ infinity", "#️⃣ hash number keycap", "🆕 new", "🆗 ok button",
    "🔝 top", "🔜 soon", "🏳️ white flag", "🏴‍☠️ pirate flag",
  ]],
  ["flags", "Flags", "🏳️‍🌈", [
    "🏳️‍🌈 rainbow flag pride", "🇺🇸 united states usa america", "🇬🇧 united kingdom uk britain", "🇨🇦 canada", "🇲🇽 mexico",
    "🇧🇷 brazil", "🇦🇷 argentina", "🇵🇹 portugal", "🇪🇸 spain", "🇫🇷 france", "🇩🇪 germany", "🇮🇹 italy", "🇳🇱 netherlands",
    "🇧🇪 belgium", "🇨🇭 switzerland", "🇦🇹 austria", "🇮🇪 ireland", "🇸🇪 sweden", "🇳🇴 norway", "🇩🇰 denmark", "🇫🇮 finland",
    "🇵🇱 poland", "🇺🇦 ukraine", "🇬🇷 greece", "🇹🇷 turkey", "🇮🇳 india", "🇨🇳 china", "🇯🇵 japan", "🇰🇷 south korea",
    "🇦🇺 australia", "🇳🇿 new zealand", "🇿🇦 south africa", "🇳🇬 nigeria", "🇪🇬 egypt", "🇪🇺 european union eu",
  ]],
];

/** The emoji categories: `{ id, label, icon, items: [{ emoji, words }] }`. */
export const CATEGORIES = RAW.map(([id, label, icon, entries]) => ({
  id,
  label,
  icon,
  items: entries.map((entry) => {
    const at = entry.indexOf(" ");
    return { emoji: entry.slice(0, at), words: entry.slice(at + 1) };
  }),
}));

const ALL = CATEGORIES.flatMap((c) => c.items);

/**
 * The emoji with a search word that starts with each word of `query`, in list
 * order. A query that is one whole emoji gives that emoji.
 * @param {string} query
 * @returns {{ emoji: string, words: string }[]}
 */
export function findEmoji(query) {
  const text = String(query ?? "").trim();
  // One pasted emoji is offered as it is, also one that the list does not have.
  if (text !== "" && leadingEmoji(text) === text) return [{ emoji: text, words: "pasted" }];
  const parts = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!parts.length) return [];
  return ALL.filter(({ words }) => {
    const own = words.split(" ");
    return parts.every((p) => own.some((w) => w.startsWith(p)));
  });
}

/**
 * `items` cut into rows of `size`; the last row can be shorter.
 * @template T
 * @param {T[]} items
 * @param {number} size
 * @returns {T[][]}
 */
export function gridRows(items, size) {
  const rows = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}

/**
 * A 6-digit hex color as `#rrggbb` in lower case, or null.
 * @param {string} text
 * @returns {string | null}
 */
export function normalHex(text) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(text ?? "").trim());
  return m ? `#${m[1].toLowerCase()}` : null;
}

/**
 * The hex field's text for a stored color: the hex color, else empty (an
 * automatic or theme color has no hex text).
 * @param {unknown} color
 * @returns {string}
 */
export function hexText(color) {
  return typeof color === "string" ? normalHex(color) ?? "" : "";
}

/**
 * Herdr's `space.colors` with `color` set for space `id`. A null color removes
 * the entry, so the sidebar picks an automatic color again.
 * @param {unknown} colors
 * @param {string} id
 * @param {string | null} color
 * @returns {Record<string, string>}
 */
export function colorPlan(colors, id, color) {
  const out = { ...(isObject(colors) ? colors : {}) };
  if (color === null) delete out[id];
  else out[id] = color;
  return out;
}
