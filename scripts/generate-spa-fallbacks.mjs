import fs from "node:fs";
import path from "node:path";
import { TEXT_PRICE_POLICY } from "../shared/textPricing.mjs";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, "../dist");
const indexHtmlPath = path.join(distDir, "index.html");

if (!fs.existsSync(indexHtmlPath)) {
  console.error("dist/index.html does not exist. Run vite build first.");
  process.exit(1);
}

const indexHtml = fs.readFileSync(indexHtmlPath, "utf-8");

const routes = [
  "models",
  "subscriptions",
  "subscriptions/ultra",
  "ultra",
  "playground",
  "checkout",
  "teams",
  "contact-sales",
  "terms",
  "terms-of-service",
  "privacy",
  "privacy-policy",
  "docs/speech-generation",
  "docs/text-generation",
  "docs/lingofusion-auto",
  "docs/image-translation",
  "docs/dubbing",
  "docs/transcription",
  "docs/music",
  "docs/pdf-text-extraction",
  "docs/sdks-and-libraries",
  "docs/error-codes",
  "docs/changelog",
  "docs/support",
  "docs/status",
  "docs/quickstart",
  "docs/overview",
  "models/lingofusion-auto",
  "models/lingofusion",
  "models/lingofusion-nano",
  "models/lingofusion-lite",
  "models/lingofusion-decisions",
  "models/lingofusion-pro",
  "models/explainfusion",
  "models/lingofusion-explain",
  "models/lingofusion-ultra",
  "models/lingofusion-native-air",
  "models/lingofusion-native-core",
  "models/lingofusion-native-max",
];

// This project is deployed below a path on GitHub Pages.
const origin = "https://ikonikstation.github.io";
const base = `${origin}/lingofusion-developers`;
const pages = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../src/data/public-pages.json"), "utf8"));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const link = (route, label) => `<a href="${esc(base + route)}">${esc(label)}</a>`;
const source = "https://github.com/IkonikStation/lingofusion-developers";
const models = ["LingoFusion Spark", "LingoFusion Lite", "LingoFusion", "LingoFusion Pro", "LingoFusion Ultra"];
const usd = (n) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n / 1000);
const table = `<table><caption>Standard base text translation rates in USD per million tokens</caption><thead><tr><th scope="col">Model</th><th scope="col">Input</th><th scope="col">Output</th></tr></thead><tbody>${models.map((name) => {
  const p = TEXT_PRICE_POLICY[name];
  return `<tr><th scope="row">${esc(name)}</th><td>${usd(p.ri)}</td><td>${usd(p.ro)}</td></tr>`;
}).join("")}</tbody></table><p>These are published base rates, not a request quote or a confirmation that a model is available on a particular deployment. Context, processing options, and optional services can affect charges.</p>`;
const contract = `<h2>Translation request</h2><p>Use <code>POST /v1/translate</code> with a developer key sent as <code>Authorization: Bearer &lt;key&gt;</code> and <code>Content-Type: application/json</code>. Send a unique <code>Idempotency-Key</code> per new request and reuse it when retrying the same request. Keep your key on your server.</p><pre><code>${esc(JSON.stringify({model:"LingoFusion",input:"Hello, world!",from_language:"en",to_language:"fr"},null,2))}</code></pre><p>Use <code>GET /v1/models</code> on your configured API gateway to check available model IDs before making a billable request.</p>`;
const sections = {
  "/": `<p>The desktop application and the developer API are separate. This site publishes the API documentation and pricing; the API gateway is deployed independently.</p>${table}<p><a href="${source}">Public developer portal source on GitHub</a></p>`,
  "/models/": `<h2>Hosted translation models</h2><ul>${models.map((name) => `<li>${esc(name)}</li>`).join("")}<li>${link("/docs/lingofusion-auto/", "LingoFusion Auto")}, an API-only model selector</li></ul><p>The deployed model list determines availability; a model appearing in documentation does not guarantee access on every gateway.</p>`,
  "/docs/overview/": `<h2>Developer documentation</h2><ul><li>${link("/docs/quickstart/", "Quickstart and authentication")}</li><li>${link("/docs/text-generation/", "Translation request reference")}</li><li>${link("/docs/lingofusion-auto/", "LingoFusion Auto request and billing")}</li></ul><p><a href="${source}">Public source and deployment notes</a></p>`,
  "/docs/quickstart/": contract,
  "/docs/text-generation/": contract + table,
  "/docs/lingofusion-auto/": `<h2>How routing works</h2><p>Auto considers language pair, context, ambiguity, terminology, and fidelity requirements. The API returns <code>selected_model</code>. Billing uses its input and output token rates; there is no separate routing fee.</p><p>Send <code>model: "lingofusion-auto"</code> to <code>POST /v1/translate</code>. Auto supports synchronous JSON at Standard speed, not streaming. Check <code>GET /v1/models</code> for Auto availability on your gateway.</p>`,
  "/subscriptions/": "<h2>Desktop billing</h2><p>Free, Pro and Ultra are desktop app plans. Review current options in the desktop app before purchase. A desktop subscription is not an API credit balance.</p>",
};
const nav = Object.entries(pages).map(([route, [title]]) => `<li>${link(route, title)}</li>`).join("");
function render(route, is404 = false) {
  const page = Object.hasOwn(pages, route) ? pages[route] : null;
  const title = page ? page[0] : is404 ? "Page not found" : "Developer Portal";
  const description = page?.[1] ?? "LingoFusion Developers";
  const canonical = page ? base + route : "";
  const tags = [
    `<title>${esc(title)} | LingoFusion Developers</title>`,
    `<meta name="description" content="${esc(description)}">`,
    `<meta name="robots" content="${page ? "index, follow" : "noindex, follow"}">`,
    ...(page ? [
      `<link rel="canonical" href="${esc(canonical)}">`,
      `<meta property="og:type" content="website">`,
      `<meta property="og:title" content="${esc(title)}">`,
      `<meta property="og:description" content="${esc(description)}">`,
      `<meta property="og:url" content="${esc(canonical)}">`,
      `<script type="application/ld+json">${JSON.stringify(route === "/" ? {
        "@context": "https://schema.org", "@type": "WebSite", name: "LingoFusion Developers", url: canonical, description, inLanguage: "en",
      } : {
        "@context": "https://schema.org", "@type": route.startsWith("/docs/") ? "TechArticle" : "WebPage",
        name: title, url: canonical, description, inLanguage: "en",
        isPartOf: { "@type": "WebSite", name: "LingoFusion Developers", url: base + "/" },
      }).replace(/</g, "\\u003c")}</script>`,
    ] : []),
  ].join("\n    ");
  const shell = indexHtml
    .replace(/<title>[^<]*<\/title>/, "")
    .replace(/<meta\s+(?:name="(?:description|robots)"|property="og:[^"]+")\s+[^>]*>/g, "")
    .replace(/<link\s+rel="canonical"\s+[^>]*>/g, "")
    .replace("</head>", () => `    ${tags}
    <style>
      .public-fallback {max-width: 48rem; margin: 2rem auto; padding: 0 1rem; font: 1rem/1.6 system-ui,sans-serif; color: CanvasText; background: Canvas}
      .public-fallback a {color: LinkText;text-decoration:underline}
      .public-fallback :focus-visible {outline: 2px solid currentColor; outline-offset: 3px}
      .public-fallback table {width:100%;border-collapse:collapse}
      .public-fallback td,.public-fallback th {padding:.35rem;text-align:left;border-bottom:1px solid currentColor}
      .public-fallback pre {overflow:auto}
    </style>\n  </head>`);
  const content = page ? `<p>${esc(description)}</p>${sections[route]}` :
    is404 ? "<p>This address does not match a public documentation page.</p>" : "<p>This section requires the interactive portal. Enable JavaScript to continue.</p>";
  const fallback = `<div class="public-fallback"><a href="#public-content">Skip to content</a><main id="public-content" tabindex="-1"><h1>${esc(title)}</h1>${content}</main><nav aria-label="Public developer pages"><ul>${nav}</ul></nav></div>`;
  const output = shell.replace(/<div id="root"><\/div>/, () => `<div id="root">${fallback}</div>`);
  if (output === shell) throw new Error("Built HTML no longer contains the expected root mount point");
  return output;
}
for (const route of new Set([...Object.keys(pages), ...routes.map((r) => `/${r}/`)])) {
  const target = path.join(distDir, route);
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, "index.html"), render(route), "utf8");
}
fs.writeFileSync(path.join(distDir, "404.html"), render("", true), "utf8");
fs.writeFileSync(path.join(distDir, ".nojekyll"), "", "utf8");
fs.writeFileSync(path.join(distDir, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.keys(pages).map((route) => `  <url><loc>${esc(base + route)}</loc></url>`).join("\n")}\n</urlset>\n`, "utf8");
console.log(`Generated ${Object.keys(pages).length} indexable static pages and noindex fallbacks.`);
