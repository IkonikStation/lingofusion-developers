# Optional terminology lookup

Spark, Lite, LingoFusion, Pro and Ultra support multiple optional terminology lookups at Standard speed. The translator can return a translation directly or request the application function `lookup_terminology`. The gateway sends the model-generated query (up to 128 characters) to [DeepSeek Search](https://api-docs.deepseek.com/guides/search/). The model is instructed to omit private details. A query can contain terms from the source text.

Configure `DEEPSEEK_API_KEY` as a Cloudflare Worker secret or a server environment variable. Without it, requests with search enabled are rejected before reservation. Never put the key in browser code.

The gateway requests five results and passes bounded titles, URLs and snippets to the translator as untrusted reference material. The model may make follow-up searches to verify translations, one query at a time, without a fixed call count. The gateway skips duplicate queries and combines source links by URL. Ultra retains its clock. Empty results and search errors allow translation to continue without references. The receipt includes the lookup status and source links when available.

A successful nonempty search costs the customer $0.01. DeepSeek lists $0.00075 per successful request. Empty results, failed searches and skipped lookups have no search fee. The translation model bills all steps, including repeated context and reasoning. The gateway sums the provider usage, shares one output budget across steps and releases unused credit at settlement. Replaying a settled operation does not repeat any lookups.

The initial quote reserves enough for one search and a continuation. Additional searches use the existing reservation where possible. Before offering another search, the gateway reserves any extra funds needed for the lookup and a final translation. If funds or context are insufficient it asks the model to finish with the references already collected. The output token budget and request timeouts still apply.

Set `max_cost_usd` to limit the combined translation and search cost. Passing the initial quote as the cap prevents the reservation from growing. Without a cap, the reservation can grow up to available credit. The Playground uses the available balance for search-enabled translations. The receipt reports attempts in `web_search_call_count`, paid lookups in `web_search_calls`, and the total search fee in `usage.web_search_cost_usd`.
