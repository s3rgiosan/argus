// Turns the text of a Claude Code terminal into the detail lines of an agent card.
// A field is present only when the screen shows it. An empty object means nothing was found.

const RULE = /^─{10,}$/;
// The dashed line above and below a file preview in a permission prompt.
const PREVIEW_RULE = /^\s*╌{10,}$/;
const NUMBERED = /^\s*(?:❯\s*)?(\d+)\.\s+(.+)$/;
// A prompt line that holds a numbered option of a select list, not the person's text.
const OPTION_PROMPT = /^❯\s*\d+\.\s/;
// The footer of a permission prompt. Only its numbered options are answered with their number key.
const PERMISSION_FOOTER = "Tab to amend";
// The most lines of a draft in the input box.
const MAX_DRAFT = 12;
// The most lines that one wrapped option can add below its numbered line.
const MAX_WRAP = 3;
const TOOL_LINE = /^⏺ ([A-Z][\w-]*\(.*\))$/;
const TOOL_START = /^⏺ ([A-Z][\w-]*\(.*\))/;
// The start of a tool call, also when its line wraps before the closing ")".
const TOOL_CALL = /^⏺ [A-Z][\w-]*\(/;
const FINISH_LINE = /^\S \S+ for .+ · done/;
const RECAP = "※ recap: ";
const MAX_OPTIONS = 4;
// The most options of a permission prompt that the card answers: one number key each.
const MAX_ANSWERS = 9;
const MAX_OPTION = 60;
const MAX_ACTION = 80;
const MAX_TAIL = 3;
// A prompt line of the person: "❯" and the text. The input box uses the same mark, so it is cut off first.
const PROMPT = /^❯[ \u00a0](.*\S.*)$/;
// A prompt that another terminal sent with `hc send` is wrapped in an hc tag.
const HC_WRAP = /^<hc from="[^"]*">(.*?)(?:<\/hc>)?$/;
// The most lines of one prompt, and its most characters.
const MAX_PROMPT_LINES = 3;
const MAX_PROMPT = 200;

// A sentence starts at a line start or after ". ", ": ", "! " or "? ".
// A sentence body stops at such a break, so "notes.txt?" stays whole.
const SENTENCE = /(?:^|(?<=[.:!?]\s))\s*((?:(?![.:!?]\s)[^?])*\?)/gm;

const cut = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

// A line that has only white space.
const isBlank = (line) => line.trim() === "";

// The number of spaces before the first other character of a line.
const indentOf = (line) => line.length - line.trimStart().length;

const lastIndex = (lines, test, end = lines.length) => {
  for (let i = end - 1; i >= 0; i -= 1) {
    if (test(lines[i])) return i;
  }
  return -1;
};

// Finds the input box: a "❯" line with a rule line above it, and a rule line
// below it or below the other lines of a draft. Returns the lines above the
// upper rule, or all lines when there is no box.
const contentLines = (lines) => {
  for (let i = lines.length - 1; i >= 1; i -= 1) {
    if (!lines[i].startsWith("❯") || !RULE.test(lines[i - 1])) continue;
    const end = Math.min(lines.length, i + 1 + MAX_DRAFT);
    for (let j = i + 1; j < end; j += 1) {
      if (RULE.test(lines[j])) return lines.slice(0, i - 1);
    }
  }
  return lines;
};

// A short fingerprint of some lines, to tell two prompts apart when their question and options are the same.
const fingerprint = (lines) => {
  let hash = 5381;
  for (const char of lines.map((line) => line.trim()).join("\n")) hash = ((hash * 33) ^ char.codePointAt(0)) >>> 0;
  return hash.toString(16);
};

// Reads the answer choices just above the footer, skipping blank lines.
const readOptions = (lines, footer, blockStart) => {
  const above = [];
  for (let i = footer - 1; i > blockStart; i -= 1) above.unshift({ line: lines[i], at: i });

  const numbered = [];
  let first = above.length;
  // Lines below a numbered line that are not numbered: the wrapped rest of its text.
  let wrapped = [];
  for (let i = above.length - 1; i >= 0; i -= 1) {
    const line = above[i].line;
    if (isBlank(line)) {
      if (wrapped.length > 0) break;
      continue;
    }
    const match = line.match(NUMBERED);
    if (match === null) {
      if (wrapped.length === MAX_WRAP) break;
      wrapped.unshift(line);
      continue;
    }
    // A wrapped line starts at or after the column where the option text starts.
    const textColumn = line.length - match[2].length;
    const joins = wrapped.every((rest) => indentOf(rest) >= textColumn);
    if (!joins) break;
    const text = [match[2], ...wrapped].map((part) => part.trim()).join(" ");
    numbered.unshift({ number: Number(match[1]), text });
    wrapped = [];
    first = i;
  }
  if (numbered.length > 0) {
    // Cards number the options 1, 2, 3, so a list that does not count up from 1 gives no options.
    const counted = numbered.every((option, index) => option.number === index + 1);
    const texts = counted ? numbered.map((option) => option.text) : [];
    return { texts, numbered: counted, first: above[first].at };
  }

  const plain = [];
  let start = footer;
  let i = above.length - 1;
  while (i >= 0 && isBlank(above[i].line)) i -= 1;
  for (; i >= 0 && !isBlank(above[i].line); i -= 1) {
    plain.unshift(above[i].line.trim());
    start = above[i].at;
  }
  const marked = plain.some((line) => line.startsWith("❯"));
  if (!marked) return { texts: [], numbered: false, first: footer };
  return { texts: plain.map((line) => line.replace(/^❯\s*/, "")), numbered: false, first: start };
};

// Finds the prompt block of a waiting screen: its footer line and the rule line above it, or null.
const waitingBlock = (lines) => {
  const footer = lastIndex(lines, (line) => line.includes("Esc to cancel") || line.includes("Enter to confirm"));
  if (footer < 0) return null;
  const rule = lastIndex(lines, (line) => RULE.test(line), footer);
  if (rule < 0) return null;
  return { footer, rule };
};

const parseWaiting = (lines) => {
  const block = waitingBlock(lines);
  if (block === null) return {};
  const { footer, rule: blockStart } = block;
  const { texts, numbered, first } = readOptions(lines, footer, blockStart);
  // The question comes after a file preview, so the text above its last dashed line is left out.
  const preview = lastIndex(lines, (line) => PREVIEW_RULE.test(line), first);
  const questionStart = Math.max(blockStart, preview) + 1;

  const questionText = lines
    .slice(questionStart, first)
    .filter((line) => {
      const trimmed = line.trimStart();
      return !trimmed.startsWith("⏺");
    })
    .join("\n");
  const matches = [...questionText.matchAll(SENTENCE)];
  if (matches.length === 0) return {};
  const question = matches[matches.length - 1][1].replace(/\s+/g, " ").trim();
  if (question === "") return {};

  const result = { question };
  // The numbered options of a permission prompt are answered with their number key, so all of them show.
  const answers = numbered && lines[footer].includes(PERMISSION_FOOTER) && texts.length <= MAX_ANSWERS;
  const options = texts.slice(0, answers ? MAX_ANSWERS : MAX_OPTIONS).map((text) => cut(text.trim(), MAX_OPTION));
  if (options.length > 0) {
    result.options = options;
    // The fingerprint covers the whole block with its preview, so a new prompt with the same question is not taken for the old one.
    if (answers) {
      result.numbered = true;
      result.block = fingerprint(lines.slice(blockStart, footer + 1));
    }
  }

  const toolAt = lastIndex(lines, (line) => TOOL_LINE.test(line), blockStart);
  if (toolAt >= 0) result.tool = lines[toolAt].match(TOOL_LINE)[1];
  return result;
};

const parseWorking = (lines) => {
  const running = lastIndex(lines, (line) => /^\s*Running (.+)$/.test(line));
  if (running >= 0) {
    const text = lines[running].match(/^\s*Running (.+)$/)[1];
    const dot = text.lastIndexOf(" · ");
    const action = dot >= 0 ? text.slice(0, dot) : text;
    return { action: cut(action, MAX_ACTION) };
  }
  const tool = lastIndex(lines, (line) => TOOL_START.test(line));
  if (tool >= 0) return { action: cut(lines[tool].match(TOOL_START)[1], MAX_ACTION) };
  return {};
};

const isContinuation = (line) => line.startsWith("  ") && !isBlank(line) && !line.trim().startsWith("⎿");

// A reply line of the agent. A tool call (also one that wraps) and the compaction note are not replies.
const isReply = (line) => line.startsWith("⏺ ") && !TOOL_CALL.test(line) && !line.startsWith("⏺ Compacted");

// Reads the reply and the recap of the last turn. A turn ends with a finish line.
// A reply after the last finish line starts a turn that has not ended, so the result is empty.
const parseFinished = (lines) => {
  const finish = lastIndex(lines, (line) => FINISH_LINE.test(line));
  if (finish < 0) return {};
  const replyAfter = lastIndex(lines, isReply);
  if (replyAfter > finish) return {};

  const result = {};
  const recapAt = lastIndex(lines, (line) => line.startsWith(RECAP));
  if (recapAt > finish) {
    const parts = [lines[recapAt].slice(RECAP.length).trim()];
    for (let i = recapAt + 1; i < lines.length && isContinuation(lines[i]); i += 1) parts.push(lines[i].trim());
    result.recap = parts.join(" ");
  }

  const replyAt = lastIndex(lines, isReply, finish);
  if (replyAt >= 0) {
    const reply = [lines[replyAt].slice(2).trim()];
    const next = lines[replyAt + 1];
    if (replyAt + 1 < finish && next !== undefined && isContinuation(next)) reply.push(next.trim());
    result.reply = reply;
  }
  return result;
};

const parseFailed = (lines) => {
  const tail = lines.filter((line) => !isBlank(line) && !RULE.test(line)).slice(-MAX_TAIL);
  return tail.length > 0 ? { tail } : {};
};

// Reads the last prompt of the person above line `end`, with its wrapped lines. Returns null when there is none.
const readPrompt = (lines, end) => {
  const at = lastIndex(lines, (line) => PROMPT.test(line) && !OPTION_PROMPT.test(line), end);
  if (at < 0) return null;
  const parts = [lines[at].match(PROMPT)[1].trim()];
  for (let i = at + 1; i < end && parts.length < MAX_PROMPT_LINES && isContinuation(lines[i]); i += 1) parts.push(lines[i].trim());
  let text = parts.join(" ");
  const wrapped = text.match(HC_WRAP);
  if (wrapped) text = wrapped[1].trim();
  return text === "" ? null : cut(text, MAX_PROMPT);
};

const parseKind = (lines, kind) => {
  switch (kind) {
    case "waiting":
      return parseWaiting(lines);
    case "working":
      return parseWorking(lines);
    case "finished":
      return parseFinished(lines);
    case "failed":
      return parseFailed(lines);
    default:
      return {};
  }
};

/**
 * The detail lines that `parseScreen` found. A field is present only when the screen shows it.
 * @typedef {{question?: string, options?: string[], numbered?: true, block?: string, tool?: string, prompt?: string, action?: string, recap?: string, reply?: string[], tail?: string[]}} Parsed
 */

/**
 * Reads the text of a terminal and returns the detail lines for a card.
 * @param {string} text Screen text.
 * @param {"waiting"|"failed"|"finished"|"working"} kind Card state.
 * @param {boolean} claude True when the terminal runs Claude Code.
 * @returns {Parsed}
 */
export function parseScreen(text, kind, claude) {
  if (!claude || typeof text !== "string") return {};
  const lines = text.split("\n").map((line) => line.trimEnd());
  const content = contentLines(lines);
  const parsed = parseKind(content, kind);
  // On a waiting screen, the prompt block can hold "❯" lines too, so the prompt comes from above it.
  const block = kind === "waiting" ? waitingBlock(content) : null;
  const prompt = readPrompt(content, block === null ? content.length : block.rule);
  return prompt === null ? parsed : { ...parsed, prompt };
}
