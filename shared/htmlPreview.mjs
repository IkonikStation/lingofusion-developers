// HTML is sanitized before entering an opaque, script-free iframe. Its CSP also
// prevents external assets, CSS requests, forms, and nested browsing contexts.
export function buildHtmlPreview(html, sanitize) {
  const clean = sanitize(html, {
    WHOLE_DOCUMENT: true,
    RETURN_TRUSTED_TYPE: false,
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'meta', 'base', 'link'],
    FORBID_ATTR: ['href', 'xlink:href', 'action', 'formaction', 'target', 'ping', 'download'],
  });
  const policy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">`;
  const defaults = '<meta name="viewport" content="width=device-width,initial-scale=1"><style>html{color-scheme:light}body{box-sizing:border-box;margin:0;padding:24px;font:15px/1.65 system-ui,sans-serif;color:#171717;background:#fff;overflow-wrap:anywhere}*,*:before,*:after{box-sizing:border-box}img,svg,video{max-width:100%}pre{overflow:auto}table{border-collapse:collapse;max-width:100%}td,th{padding:8px 12px;border:1px solid #ddd}</style>';
  if (!/<head>/i.test(clean)) throw new Error('Unable to prepare HTML preview');
  return '<!doctype html>' + clean.replace(/<head>/i, '<head>' + policy + defaults);
}

export const isHtmlResponse = text => /^\s*(?:<!doctype\s+html\b|<(?:html|head|body|style|div|section|article|main|svg|h[1-6]|p|table)\b)/i.test(text) && !text.includes('```');
