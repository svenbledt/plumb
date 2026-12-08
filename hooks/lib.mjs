import { closeSync, existsSync, openSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const MAX_INPUT_BYTES = 4 * 1024 * 1024;
const MAX_DESIGN_FILE_BYTES = 512 * 1024;

export const DESIGN_FILE = "DESIGN.md";
export const FORMAT_MARKER = /<!--\s*plumb design file, format (\d+)\s*-->/;

// The hook's input is JSON on stdin. Anything unreadable yields null and the hook stays silent.
export function readHookInput() {
  try {
    const buffer = Buffer.alloc(MAX_INPUT_BYTES);
    let length = 0;
    for (;;) {
      const read = readSync(0, buffer, length, MAX_INPUT_BYTES - length, null);
      if (read === 0) break;
      length += read;
      if (length === MAX_INPUT_BYTES) return null;
    }
    const input = JSON.parse(buffer.subarray(0, length).toString("utf8"));
    return input !== null && typeof input === "object" ? input : null;
  } catch {
    return null;
  }
}

export function projectDir(input) {
  const dir = process.env.CLAUDE_PROJECT_DIR || (input && typeof input.cwd === "string" ? input.cwd : "");
  return dir || process.cwd();
}

// Returns the design file's text, or null when the project has none or it is too large to be one.
export function readDesignFile(dir) {
  const path = join(dir, DESIGN_FILE);
  try {
    if (!existsSync(path)) return null;
    const { size } = statSync(path);
    if (size === 0 || size > MAX_DESIGN_FILE_BYTES) return null;
    const buffer = Buffer.alloc(size);
    const fd = openSync(path, "r");
    try {
      const read = readSync(fd, buffer, 0, size, 0);
      return buffer.subarray(0, read).toString("utf8");
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

// The first line of text under a "## <heading>" section, kept short and on one line.
export function sectionLead(text, heading, maxLength = 140) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim().toLowerCase() === `## ${heading.toLowerCase()}`);
  if (start < 0) return "";
  for (const line of lines.slice(start + 1)) {
    const trimmed = line.trim();
    if (trimmed.startsWith("#")) return "";
    if (trimmed === "" || trimmed.startsWith("<!--")) continue;
    const plain = trimmed.replace(/[`*_>\[\]]/g, "").replace(/\s+/g, " ");
    return plain.length > maxLength ? `${plain.slice(0, maxLength - 1)}…` : plain;
  }
  return "";
}

// Every hex colour in the text, as lower-case #rrggbb or #rrggbbaa.
export function hexColours(text) {
  const found = new Set();
  for (const match of text.matchAll(/#([0-9a-fA-F]{3,8})(?![0-9a-zA-Z_-])/g)) {
    const digits = match[1].toLowerCase();
    if (digits.length === 3 || digits.length === 4) {
      found.add(`#${[...digits].map((digit) => digit + digit).join("")}`);
    } else if (digits.length === 6 || digits.length === 8) {
      found.add(`#${digits}`);
    }
  }
  return found;
}

// The CSS colour keywords. Compared by name, except the two whose hex value is beyond doubt.
const NAMED_COLOURS = new Set(
  (
    "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood " +
    "cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod " +
    "darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon " +
    "darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray " +
    "dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green " +
    "greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon " +
    "lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon " +
    "lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen " +
    "magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue " +
    "mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy " +
    "oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip " +
    "peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown " +
    "seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal " +
    "thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen"
  ).split(" "),
);
const NAMED_HEX = new Map([["white", "#ffffff"], ["black", "#000000"]]);
const COLOUR_PROPERTY = /(?:color|background|border|outline|fill|stroke|shadow|caret|decoration|accent)/i;
const DECLARATION = /([a-zA-Z-]+)\s*:\s*([^;{}\n]{1,400})/g;
const FUNCTIONAL = /\b(rgba?|hsla?)\(\s*([^()]{1,80})\)/gi;

const toHex = (channels) => `#${channels.map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;

function number(token, scale) {
  const match = /^(-?\d*\.?\d+)(%?)$/.exec(token);
  if (!match) return null;
  const value = Number(match[1]);
  return match[2] === "%" ? (value / 100) * scale : value;
}

// The red, green and blue of an rgb() or hsl() value's arguments; null when they are not plain numbers.
function functionalChannels(kind, body) {
  const tokens = body.split("/")[0].trim().split(/[\s,]+/).filter(Boolean);
  if (tokens.length < 3) return null;
  if (kind.startsWith("rgb")) {
    const channels = tokens.slice(0, 3).map((token) => number(token, 255));
    return channels.every((channel) => channel !== null && channel >= 0 && channel <= 255) ? channels : null;
  }
  const hue = number(tokens[0].replace(/deg$/, ""), 360);
  const saturation = number(tokens[1], 1);
  const lightness = number(tokens[2], 1);
  if (hue === null || saturation === null || lightness === null) return null;
  if (!tokens[1].endsWith("%") || !tokens[2].endsWith("%") || saturation > 1 || lightness > 1) return null;
  const chroma = saturation * Math.min(lightness, 1 - lightness);
  const channel = (offset) => {
    const k = (offset + (((hue % 360) + 360) % 360) / 30) % 12;
    return 255 * (lightness - chroma * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [channel(0), channel(8), channel(4)];
}

// Every colour the text states, in any CSS notation: { text: as written, hex: "#rrggbb" or null, name or null }.
export function colourMentions(text) {
  const mentions = new Map();
  for (const hex of hexColours(text)) mentions.set(hex, { text: hex, hex: hex.slice(0, 7), name: null });
  for (const match of text.matchAll(FUNCTIONAL)) {
    const channels = functionalChannels(match[1].toLowerCase(), match[2].toLowerCase());
    if (channels === null) continue;
    const written = match[0].replace(/\s+/g, " ");
    mentions.set(written, { text: written, hex: toHex(channels), name: null });
  }
  for (const match of text.matchAll(DECLARATION)) {
    if (!COLOUR_PROPERTY.test(match[1])) continue;
    for (const word of match[2].toLowerCase().match(/[a-z]+/g) ?? []) {
      if (NAMED_COLOURS.has(word)) mentions.set(word, { text: word, hex: NAMED_HEX.get(word) ?? null, name: word });
    }
  }
  return [...mentions.values()];
}

// True when two #rrggbb colours differ by at most one step per channel, which rounding between notations causes.
export function sameColour(first, second) {
  return [1, 3, 5].every((at) => Math.abs(parseInt(first.slice(at, at + 2), 16) - parseInt(second.slice(at, at + 2), 16)) <= 1);
}

export function emitContext(hookEventName, additionalContext) {
  process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext } })}\n`);
}

// True when the module was started as the hook, false when a test imports it.
export function isMain(moduleUrl) {
  return Boolean(process.argv[1]) && pathToFileURL(process.argv[1]).href === moduleUrl;
}
