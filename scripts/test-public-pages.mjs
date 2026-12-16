import assert from "node:assert/strict";
import fs from "node:fs";
import { JSDOM } from "jsdom";

const base = "https://ikonikstation.github.io/lingofusion-developers";
const routes = JSON.parse(fs.readFileSync("src/data/public-pages.json", "utf8"));
const expected = Object.keys(routes).map((route) => base + route);
const sitemap = new JSDOM(fs.readFileSync("dist/sitemap.xml", "utf8"), { contentType: "application/xml" }).window.document;
assert.deepEqual([...sitemap.querySelectorAll("loc")].map((n) => n.textContent), expected);
for (const [route, [title, description]] of Object.entries(routes)) {
  const d = new JSDOM(fs.readFileSync(`dist${route}index.html`, "utf8")).window.document;
  assert.equal(d.documentElement.lang, "en");
  assert.equal(d.querySelectorAll("h1").length, 1);
  assert.equal(d.querySelector("h1").textContent, title);
  assert.equal(d.querySelector('meta[name="description"]').content, description);
  assert.equal(d.querySelector('meta[name="robots"]').content, "index, follow");
  assert.equal(d.querySelector('link[rel="canonical"]').href, base + route);
  assert.equal(d.querySelector('meta[property="og:url"]').content, base + route);
  assert.equal(JSON.parse(d.querySelector('script[type="application/ld+json"]').textContent).url, base + route);
  assert.deepEqual([...d.querySelectorAll("nav a")].map((a) => a.href), expected);
  assert.match(d.querySelector('script[type="module"]').getAttribute("src"), /^\/lingofusion-developers\//);
  if (route.includes("/docs/quickstart") || route.includes("/docs/text-generation")) {
    assert.ok(d.querySelector("main").textContent.includes("POST /v1/translate"));
    assert.ok(d.querySelector("main").textContent.includes("Authorization: Bearer"));
  }
  if (route === "/") assert.equal(d.querySelectorAll("table tbody tr").length, 5);
}
for (const route of ["404.html", "checkout/index.html", "playground/index.html", "subscriptions/ultra/index.html", "contact-sales/index.html"]) {
  const d = new JSDOM(fs.readFileSync(`dist/${route}`, "utf8")).window.document;
  assert.equal(d.querySelector('meta[name="robots"]').content, "noindex, follow");
  assert.equal(d.querySelector('link[rel="canonical"]'), null);
  assert.equal(d.querySelector('script[type="application/ld+json"]'), null);
}
console.log(`Verified static content for ${expected.length} public routes, canonical links, sitemap, and private-flow exclusions.`);
