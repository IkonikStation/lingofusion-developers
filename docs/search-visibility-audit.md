# LingoFusion search visibility audit

## Baseline: December 16, 2026

- In one signed-out Google sample for `LingoFusion IkonikStation translation API`, the generated answer did not recognize a public matching API and the first sampled results omitted the developer portal. Raffi's separate Google sample did recognize the API and distinguish it from an unrelated 2024 academic dubbing project, but said endpoint schemas and pricing could not be extracted.
- Bing's generated answer for `"LingoFusion" "IkonikStation"` recognized the maintainer and GitHub presence but mixed in unrelated language-learning content. General search returned other uses of the name.
- These are dated observations, not ranking or index coverage claims. The [developer source repository](https://github.com/IkonikStation/lingofusion-developers) is public; that does not establish whether it or individual portal routes are indexed. Search visibility also does not establish whether an API gateway is deployed or a paid request succeeds.

## Portal changes

The [developer portal](https://ikonikstation.github.io/lingofusion-developers/) now builds seven route-specific HTML pages with useful content before JavaScript, canonical URLs, distinct descriptions, social metadata and WebSite/WebPage/TechArticle structured data. The home and text reference read standard base rates from the shared pricing source. Documentation includes the public translation request contract and distinguishes published documentation, deployed model availability, and consumer subscriptions. A sitemap lists only the allowlisted pages. Playground, checkout, account-related flows and fallback pages are excluded and carry noindex; indexing controls are not access controls. GitHub Pages still serves a project-path robots.txt, which does not set policy for the origin root; the sitemap is directly accessible and can be submitted separately.

Static pages have navigable links, semantic landmarks, a skip link and labeled pricing tables. The interactive portal adds a keyboard skip link, named search inputs and real links in the header. Unverified fixed latency and benchmark wording was removed from the pricing overview. These changes are not a full accessibility conformance claim.

## Measurement and credibility

- Verify the project URL-prefix in Google Search Console and Bing Webmaster Tools. Submit the [sitemap](https://ikonikstation.github.io/lingofusion-developers/sitemap.xml), then inspect the home, models, quickstart and text API routes to confirm what the engines chose to crawl and index. A sitemap is not a guarantee of inclusion. Watch for canonical mismatches and unintended noindex.
- Repeat the same queries weekly in comparable signed-out sessions and separately record engine, locale, date, portal appearance, cited URLs and generated claims. Save examples of genuine regressions; do not read rank changes into one answer. Add impressions and clicks only if measured in the webmaster accounts.
- Maintain a copyable authenticated quickstart, label sample responses as samples, publish a dated changelog tied to actual releases, and distinguish live model availability from the catalog. Document how a developer can reach support. Publish uptime only if measured by a real monitor and state the measurement period. Do not invent endorsements or usage figures.
