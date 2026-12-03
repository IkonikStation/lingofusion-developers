import { useEffect, useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { buildHtmlPreview } from "../../shared/htmlPreview.mjs";

export function HtmlResponsePreview({ html, streaming = false }: { html: string; streaming?: boolean }) {
  const [source, setSource] = useState(false);
  const [previewHtml, setPreviewHtml] = useState(html);
  const latest = useRef(html);
  latest.current = html;
  // Limit iframe refreshes while tokens arrive; always flush the finished HTML.
  useEffect(() => {
    if (!streaming) { setPreviewHtml(html); return; }
    const interval = window.setInterval(() => setPreviewHtml(latest.current), 400);
    return () => clearInterval(interval);
  }, [streaming]);
  useEffect(() => { if (!streaming) setPreviewHtml(html); }, [html, streaming]);
  const document = useMemo(() => DOMPurify.isSupported
    ? buildHtmlPreview(previewHtml, (value, config) => String(DOMPurify.sanitize(value, { ...config, RETURN_TRUSTED_TYPE: false })))
    : null, [previewHtml]);
  return <div className="ask-html-preview">
    <div className="ask-html-toolbar" role="group" aria-label="HTML view">
      <button type="button" aria-pressed={!source} onClick={() => setSource(false)}>Preview</button>
      <button type="button" aria-pressed={source} onClick={() => setSource(true)}>HTML</button>
    </div>
    {source || !document ? <pre><code>{html}</code></pre> : <iframe
      title="Rendered HTML response" sandbox="" referrerPolicy="no-referrer" srcDoc={document}
      className="ask-html-frame" />}
  </div>;
}
