import test from 'node:test';
import assert from 'node:assert/strict';
import createDOMPurify from 'dompurify';
import { JSDOM } from 'jsdom';
import { buildHtmlPreview, isHtmlResponse } from '../shared/htmlPreview.mjs';
const window = new JSDOM('').window;
const purifier = createDOMPurify(window);
const preview = html => buildHtmlPreview(html, (value, config) => purifier.sanitize(value, config));

test('renders styled documents and SVG while keeping styles inside the preview', () => {
  const result = preview('<!doctype html><html><head><style>.card{background:linear-gradient(45deg,blue,purple)}</style></head><body><section class="card"><h1>Hello</h1><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="red"/></svg></section></body></html>');
  const doc = new JSDOM(result).window.document;
  assert.equal(doc.querySelector('h1').textContent, 'Hello');
  assert.ok(doc.querySelector('style').textContent);
  assert.ok(doc.querySelector('circle'));
  assert.ok(result.includes('linear-gradient'));
  assert.equal(doc.head.firstElementChild.httpEquiv, 'Content-Security-Policy');
});
test('removes scripts, event handlers, navigation, refresh, forms, and nested frames', () => {
  const result = preview('<meta http-equiv="refresh" content="0;url=https://evil.invalid"><base href="https://evil.invalid"><script>parent.document.body.remove()</script><iframe src="https://evil.invalid"></iframe><form action="https://evil.invalid"><input></form><a href="https://evil.invalid" ping="https://evil.invalid">Link</a><img src="data:image/png;base64,AA" onerror="alert(1)"><svg><a xlink:href="javascript:alert(1)">X</a></svg>');
  const doc = new JSDOM(result).window.document;
  assert.equal(doc.querySelectorAll('script,iframe,form,base,object,embed').length, 0);
  assert.equal(doc.querySelectorAll('[href],[onerror],[ping],[action],[target]').length, 0);
  assert.equal(doc.querySelectorAll('meta[http-equiv]').length, 1);
  const csp = doc.querySelector('meta[http-equiv]').content;
  for (const rule of ["default-src 'none'", "script-src 'none'", "connect-src 'none'", "form-action 'none'", 'img-src data:']) assert.ok(csp.includes(rule));
});
test('partial and raw HTML can render; ordinary text is not treated as markup', () => {
  assert.equal(isHtmlResponse('<div class="card">Hello'), true);
  assert.equal(isHtmlResponse('Here is an example: <div>Hello</div>'), false);
  assert.equal(isHtmlResponse('```html\n<h1>Hello</h1>\n```'), false);
  assert.ok(preview('<section><h1>Streaming').includes('Streaming</h1>'));
});
