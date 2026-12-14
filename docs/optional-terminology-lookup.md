# Optional terminology lookup

LingoFusion, Pro and Ultra support one optional terminology lookup at Standard speed. The translator can return a translation directly or request the application function `lookup_terminology`. The gateway sends the model-generated query (up to 128 characters) to [DeepSeek Search](https://api-docs.deepseek.com/guides/search/). The model is instructed to omit private details. A query can contain terms from the source text.

Configure `DEEPSEEK_API_KEY` as a Cloudflare Worker secret or a server environment variable. Without it, requests with search enabled are rejected before reservation. Never put the key in browser code.

The gateway requests five results and passes bounded titles, URLs and snippets to the translator as untrusted reference material. The continuation has no search tool. Ultra retains its clock. Empty results and search errors allow translation to continue without references. The receipt includes the lookup status and source links when available.

A successful nonempty search costs the customer $0.01. DeepSeek lists $0.00075 per successful request. Empty results, failed searches and skipped lookups have no search fee. The translation model bills both steps, including repeated context and reasoning. The gateway sums the provider usage, shares one output budget across steps and releases unused credit at settlement. Replaying a settled operation does not repeat the lookup.
