#!/usr/bin/env node
// Contrast ratios for text colours on their backgrounds (WCAG 2.x), so they are computed and not estimated.
// Usage: node contrast.mjs <text> <background> [<text> <background> ...]
import { pathToFileURL } from "node:url";

export function parseColour(value) {
  const text = String(value).trim().toLowerCase();
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(text);
  if (hex) {
    const digits = hex[1].length === 3 ? [...hex[1]].map((digit) => digit + digit).join("") : hex[1];
    return [0, 2, 4].map((at) => parseInt(digits.slice(at, at + 2), 16));
  }
  const rgb = /^rgb\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*\)$/.exec(text);
  if (rgb) {
    const channels = rgb.slice(1).map(Number);
    if (channels.every((channel) => channel <= 255)) return channels;
  }
  return null;
}

export function relativeLuminance([red, green, blue]) {
  const linear = (channel) => {
    const unit = channel / 255;
    return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

export function contrastRatio(first, second) {
  const lighter = Math.max(relativeLuminance(first), relativeLuminance(second));
  const darker = Math.min(relativeLuminance(first), relativeLuminance(second));
  return (lighter + 0.05) / (darker + 0.05);
}

// Body text needs 4.5:1, large text (24px, or 18.66px bold) and interface parts 3:1; AAA asks 7:1 and 4.5:1.
export function verdict(ratio) {
  if (ratio >= 7) return "passes AAA for all text";
  if (ratio >= 4.5) return "passes AA for all text (AAA for large text only)";
  if (ratio >= 3) return "passes AA for large text and interface parts only; fails for body text";
  return "fails for all text";
}

export function report(pairs) {
  return pairs.map(([text, background]) => {
    const parsed = [parseColour(text), parseColour(background)];
    if (parsed.includes(null)) return `${text} on ${background}: not a colour this tool reads (use #rgb, #rrggbb or rgb())`;
    const ratio = contrastRatio(parsed[0], parsed[1]);
    return `${text} on ${background}: ${ratio.toFixed(2)}:1, ${verdict(ratio)}`;
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const values = process.argv.slice(2);
  if (values.length === 0 || values.length % 2 !== 0) {
    process.stderr.write("Usage: node contrast.mjs <text> <background> [<text> <background> ...]\n");
    process.exit(1);
  }
  const pairs = [];
  for (let at = 0; at < values.length; at += 2) pairs.push([values[at], values[at + 1]]);
  const lines = report(pairs);
  process.stdout.write(`${lines.join("\n")}\n`);
  process.exit(lines.some((line) => line.includes("not a colour")) ? 1 : 0);
}
