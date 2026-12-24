// The page around a design in the preview. A placeholder: the frame, the comment panel and the pointer come later.

export function FRAME_CSP(nonce) {
  return (
    `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; ` +
    "frame-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'"
  );
}

export function framePage({ role, nonce }) {
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Design preview</title>' +
    `<style nonce="${nonce}">body{font-family:system-ui,sans-serif}</style></head>` +
    `<body><p>Design preview (${role})</p></body></html>`
  );
}

export function injectPointer(html) {
  return html;
}
