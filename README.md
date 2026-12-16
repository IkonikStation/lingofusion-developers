# LingoFusion Developers

LingoFusion Developers is the developer portal for LingoFusion, maintained by IkonikStation. The [public portal](https://ikonikstation.github.io/lingofusion-developers/) provides API documentation, published usage pricing, a model catalog, and a translation Playground. The deployed API gateway is separate from the website.

## Development

```bash
pnpm install
pnpm dev
```

The local API server uses:

```bash
pnpm dev:all
```

## Live model providers

The Playground can call live upstream models through the API server without exposing provider keys to the browser.

1. Copy `.env.example` to `.env` and set `LINGOFUSION_REAL_MODELS=true`.
2. Add your upstream provider keys for `LingoFusion Nano` through `LingoFusion Ultra`.
3. Run `pnpm api` or `pnpm dev:all`.

When `LINGOFUSION_REAL_MODELS` is not enabled, the deterministic translation engine remains active.

GitHub Pages hosts the frontend at `https://ikonikstation.github.io/lingofusion-developers/models`. To make live server calls from the public site, deploy `server.mjs` to a server host and set the public `VITE_LINGOFUSION_API_URL` build variable to that server URL.

Local dashboard ledger data is intentionally excluded from version control.

## Enterprise sales acknowledgements

Enterprise forms for 1,000 or more seats send an automatic acknowledgement to the submitted work email through [Resend](https://resend.com). Add `RESEND_API_KEY` and a verified `LINGOFUSION_EMAIL_FROM` address to the API server's `.env`, then run `pnpm api` or deploy `server.mjs` with those variables.

## Deployment

Pushes to `main` deploy the static frontend to GitHub Pages. The Pages build generates [indexable public pages and a sitemap](https://ikonikstation.github.io/lingofusion-developers/sitemap.xml) and noindex shells for the interactive flows and fallback routes. See the [search visibility audit](docs/search-visibility-audit.md).

The Pages workflow does not deploy the API. To enable LingoFusion Auto in production, deploy the Cloudflare Worker from this repository (entry point in `wrangler.toml`). It uses the existing `OPENAI_API_KEY` (Decisions and translation), `OPENROUTER_API_KEY` (Spark), and billing bindings. For the Node API, run with `LINGOFUSION_REAL_MODELS=true` and the same provider keys. Check `GET /v1/models` for `lingofusion-auto` before testing paid translation traffic. The Developer Playground checks that listing before enabling Auto.

Auto runs on `POST /v1/translate` only. Use `model: "lingofusion-auto"`, `input`, `from_language`, and `to_language`; it returns `selected_model` and charges only the concrete translation model's token usage. Auto is synchronous JSON at Standard speed. `POST /api/pricing/text` with the same input calculates a worst-case hold without calling Decisions. Run `pnpm test:auto` for mocked Worker and Node API and billing coverage.

[Voice Flash Lite setup](docs/voice-flash-lite.md) covers the speech API and the private Piper container on Google Cloud Run.

## Gift delivery and receiver preview

Gifts use the signed-in sender's Gmail account after separate Google consent.
See [gift delivery setup](docs/gift-delivery.md) for Gmail OAuth and payment webhook
configuration. The [receiver preview](https://ikonikstation.github.io/lingofusion-developers/playground/?gift_preview=1)
works without purchasing or sending anything.
