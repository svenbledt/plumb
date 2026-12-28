// How a preview is served, the same on the user's machine and hosted, where there is no Node: this file imports nothing.
// Room for a comment's text and pin with the 8 KB its moment may have.
export const BODY_LIMIT = 24 * 1024;
// A page is held in memory while it is sent, since a script is added to it; other files are streamed.
export const PAGE_LIMIT = 5 * 1024 * 1024;
export const REVIEWER_POSTS = 20;
export const REVIEWER_WINDOW_MS = 60_000;
export const HTML = "text/html; charset=utf-8";
export const TYPES = {
  ".html": HTML,
  ".htm": HTML,
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};
// The address holds the secret and a design may load things from other sites, so no referrer is ever sent.
export const COMMON_HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
// Every raw file, as more than HTML can run scripts (SVG does). Without the server's origin they cannot call the API;
// the design's frame has none either, so its fonts need the open Allow-Origin. Only the preview's own page frames them.
export const RAW_HEADERS = { "Content-Security-Policy": "sandbox allow-scripts allow-forms; frame-ancestors 'self'", "Access-Control-Allow-Origin": "*" };

export function typeOf(path) {
  const ending = /\.[^./]+$/.exec(path)?.[0].toLowerCase();
  return TYPES[ending] ?? "application/octet-stream";
}

export class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export const STORE_STATUS = { invalid: 400, full: 409, "not-found": 404 };
