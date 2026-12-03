import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, Copy, MessageSquarePlus, Square } from "lucide-react";
import { getCurrentUser } from "../data/auth";
import { DEFAULT_EDGE_GATEWAY_URL } from "../data/browserApi";
import { countTokens } from "../lib/tokenizer";
import { HtmlResponsePreview } from "./HtmlResponsePreview";
import { isHtmlResponse } from "../../shared/htmlPreview.mjs";
import { readChatStream } from "../../shared/chatStream.mjs";

type Message = { role: "user" | "assistant"; content: string; cost?: number; settled?: boolean };
const model = "Ask LingoFusion";

export function AskLingoFusionPanel({ onBalance, onSignIn }: {
  onBalance: (balance: number) => void;
  onSignIn?: () => void;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [interruptedAnswer, setInterruptedAnswer] = useState("");
  const [quote, setQuote] = useState<{ body: string; maximum: number; inputTokens: number }>();
  const [quoteError, setQuoteError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<number>();
  const [atBottom, setAtBottom] = useState(true);
  const retry = useRef<{ body: string; id: string } | undefined>(undefined);
  const abort = useRef<AbortController | null>(null);
  const inFlight = useRef(false);
  const scroll = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const composer = useRef<HTMLTextAreaElement>(null);
  const token = getCurrentUser().sessionToken;
  const draft = input.trim();
  const nextMessages: Message[] = [...messages, { role: "user", content: draft }];
  const body = draft ? JSON.stringify({ model, messages: nextMessages.map(({ role, content }) => ({ role, content })), max_completion_tokens: 4096, reasoning_effort: "none", stream: true }) : "";
  const maximum = quote?.body === body ? quote.maximum : undefined;

  useEffect(() => () => { abort.current?.abort(); }, []);
  useEffect(() => {
    if (follow.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [messages, busy, interruptedAnswer]);
  useEffect(() => {
    if (!composer.current) return;
    composer.current.style.height = "auto";
    composer.current.style.height = `${Math.min(composer.current.scrollHeight, 180)}px`;
  }, [input]);

  useEffect(() => {
    setQuoteError("");
    if (!body || !token || busy) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/pricing/text`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body, signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok || !Number.isFinite(data.maximum_cost_usd)) throw new Error(data.message || "Price estimate unavailable.");
        if (!controller.signal.aborted) setQuote({ body, maximum: data.maximum_cost_usd, inputTokens: data.estimated_input_tokens ?? data.input_tokens });
      } catch (cause) {
        if (!controller.signal.aborted) setQuoteError(cause instanceof Error ? cause.message : "Price estimate unavailable.");
      }
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [body, token, busy]);

  async function send() {
    if (!token) { onSignIn?.(); return; }
    if (!body || maximum === undefined || inFlight.current) return;
    const operation = retry.current?.body === body ? retry.current : { body, id: crypto.randomUUID() };
    retry.current = operation;
    inFlight.current = true;
    const controller = new AbortController();
    abort.current = controller;
    const history = [...messages];
    const conversation = [...nextMessages];
    let answer = "";
    let completed = false;
    const estimatedInputCost = (quote?.inputTokens ?? 0) * 2 / 1e6;
    follow.current = true;
    setAtBottom(true);
    setBusy(true);
    setError("");
    setInterruptedAnswer("");
    setCopied(undefined);
    setInput("");
    setMessages([...conversation, { role: "assistant", content: "" }]);
    try {
      const response = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/playground/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json", Authorization: `Bearer ${token}`,
          "Idempotency-Key": operation.id,
          "X-LingoFusion-Billing-Version": "full-input-tokens-v2",
          "X-LingoFusion-Client-Token": "lf_play_secure_649f7",
        },
        body: JSON.stringify({ ...JSON.parse(body), max_cost_usd: maximum }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || data.error?.message || data.error || "Ask LingoFusion is unavailable.");
      }
      const accept = (data: any) => {
        if (data.error) throw new Error(data.message || data.error?.message || `${data.error}. Request ${operation.id} may need reconciliation; retry this same message to check its status.`);
        const content = data.choices?.[0]?.delta?.content ?? data.choices?.[0]?.message?.content;
        if (typeof content === "string") {
          answer += content;
          setMessages([...conversation, { role: "assistant", content: answer, cost: estimatedInputCost + countTokens(answer) * 5 / 1e6 }]);
        }
        // Usage cost is distinct from wallet deductions on complimentary accounts.
        const responseCost = data.cost_usd ?? data.usage?.cost_usd ?? data.billed_usd;
        if (Number.isFinite(responseCost) && Number.isFinite(data.usage?.billed_input_tokens) && Number.isFinite(data.usage?.completion_tokens)) {
          completed = true;
          setMessages([...conversation, { role: "assistant", content: answer, cost: responseCost, settled: true }]);
        }
        const balance = data.balance_usd ?? data.usage?.balance_usd;
        if (Number.isFinite(balance)) onBalance(balance);
      };
      if (response.headers.get("content-type")?.includes("text/event-stream")) {
        if (!response.body) throw new Error("Streaming is unavailable. Please retry.");
        await readChatStream(response.body, accept);
      } else {
        accept(await response.json());
      }
      if (!completed) throw new Error(`The connection ended before billing was confirmed. Retry this same message to check request ${operation.id}.`);
      retry.current = undefined;
    } catch (cause) {
      // Restore the exact request so retries reuse its billing operation ID.
      setMessages(history);
      setInterruptedAnswer(answer);
      setInput(draft);
      setError(controller.signal.aborted
        ? "Stopped receiving. The request may still finish and be charged. Retry this message to retrieve the same request."
        : cause instanceof Error ? cause.message : "Unable to send your message.");
    } finally {
      abort.current = null;
      inFlight.current = false;
      setBusy(false);
      composer.current?.focus();
    }
  }

  const latestReply = messages[messages.length - 1];
  const headerCost = latestReply?.role === "assistant" && latestReply.content ? latestReply : undefined;

  return (
    <section className={`ask-chat mt-5 ${messages.length || interruptedAnswer ? "ask-chat-started" : ""}`} aria-label={model}>
      <header className="ask-chat-header">
        <h2>Ask LingoFusion</h2>
        <div className="ask-header-actions">
          {headerCost?.cost !== undefined && <span className="ask-header-cost" aria-label={headerCost.settled ? "Response cost" : "Running response cost"} title={headerCost.settled ? "Response cost at published token rates, confirmed by provider usage" : "Running token cost; finalized when provider usage arrives"}>${headerCost.cost.toFixed(6)}</span>}
          {!busy && <button type="button" className="ask-new-chat" title="New chat" aria-label="New chat" disabled={busy || (!messages.length && !interruptedAnswer)} onClick={() => { setMessages([]); setError(""); setInput(""); setInterruptedAnswer(""); setCopied(undefined); retry.current = undefined; composer.current?.focus(); }}><MessageSquarePlus size={16} /> New chat</button>}
        </div>
      </header>
      <div className="ask-chat-body">
        <div ref={scroll} className="ask-chat-scroll" role="log" aria-label="Conversation" aria-live="off" onScroll={() => {
          const area = scroll.current;
          if (area) { follow.current = area.scrollHeight - area.scrollTop - area.clientHeight < 70; setAtBottom(follow.current); }
        }}>
          {!messages.length && !interruptedAnswer ? <div className="ask-welcome">
            <h3>Start a conversation</h3>
            <p>Send a message to get started.</p>
          </div> : <div className="ask-messages">{messages.map((message, index) => <article key={index} className={`ask-message ask-message-${message.role}`} aria-label={message.role === "user" ? "You" : model}>
            <div className="ask-message-content">{message.role === "assistant" && message.content ? <ChatText text={message.content} cursor={busy && index === messages.length - 1 && !message.settled} /> : message.content || <span className="ask-stream-dot" aria-hidden="true" />}</div>
            {message.role === "assistant" && message.content && !(busy && index === messages.length - 1) && <button type="button" className="ask-icon-button ask-copy" aria-label="Copy response" title="Copy response" onClick={async () => { try { await navigator.clipboard.writeText(message.content); setCopied(index); } catch { setError("Could not copy the response. Select the text to copy it manually."); } }}>{copied === index ? <Check size={15} /> : <Copy size={15} />}</button>}
          </article>)}{interruptedAnswer && <article className="ask-message ask-message-assistant" aria-label="Interrupted response"><div className="ask-assistant-label">Interrupted response</div><div className="ask-message-content">{interruptedAnswer}</div></article>}</div>}
        </div>
        {!atBottom && <button type="button" className="ask-jump ask-icon-button" aria-label="Scroll to latest message" onClick={() => { follow.current = true; setAtBottom(true); scroll.current?.scrollTo({ top: scroll.current.scrollHeight, behavior: "smooth" }); }}><ArrowDown size={17} /></button>}
      </div>
      <div className="ask-composer-area">
        {(error || quoteError) && <p role="alert" className="ask-error">{error || quoteError}</p>}
        <form className="ask-composer" onSubmit={event => { event.preventDefault(); void send(); }}>
          <label className="sr-only" htmlFor="ask-lingofusion-message">Message Ask LingoFusion</label>
          <textarea ref={composer} id="ask-lingofusion-message" rows={1} disabled={busy} value={input} onChange={event => setInput(event.target.value)} placeholder="Write a message…" onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} />
          <div className="ask-composer-toolbar">
            {busy ? <button type="button" className="ask-send" aria-label="Stop receiving response" title="Stop receiving response" onClick={() => abort.current?.abort()}><Square size={14} fill="currentColor" /></button> : <button type="submit" className="ask-send" disabled={!draft || (!!token && maximum === undefined)} aria-label={token ? "Send message" : "Sign in to chat"} title={token ? "Send message" : "Sign in to chat"}><ArrowUp size={20} /></button>}
          </div>
        </form>
        <span className="sr-only" role="status">{busy ? "LingoFusion is responding" : messages.length ? "Response finished" : "Ready to chat"}</span>
      </div>
    </section>
  );
}

// Plain chat stays in React text nodes; HTML is rendered only in isolated previews.
function ChatText({ text, cursor = false }: { text: string; cursor?: boolean }) {
  const blocks = text.split("```");
  const dot = <span className="ask-stream-dot" aria-hidden="true" />;
  const inline = (line: string) => line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) =>
    part.startsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part.startsWith("`") ? <code key={i}>{part.slice(1, -1)}</code> : part);
  if (isHtmlResponse(text)) return <><HtmlResponsePreview html={text} streaming={cursor} />{cursor && dot}</>;
  return <>{blocks.map((block, i) => i % 2
    ? /^(?:html|svg)\s*\n/i.test(block)
      ? <div key={i}><HtmlResponsePreview html={block.replace(/^(?:html|svg)\s*\n/i, "")} streaming={cursor && i === blocks.length - 1} />{cursor && i === blocks.length - 1 && dot}</div>
      : <pre key={i}><code>{block.replace(/^[a-zA-Z0-9+#.-]*\n/, "")}{cursor && i === blocks.length - 1 && dot}</code></pre>
    : <div key={i}>{block.split("\n").map((line, j) => /^#{1,6} /.test(line)
      ? <p className="ask-text-heading" key={j}>{inline(line.replace(/^#{1,6} /, ""))}{cursor && i === blocks.length - 1 && j === block.split("\n").length - 1 && dot}</p>
      : <div key={j}>{inline(line) || (!cursor && <br />)}{cursor && i === blocks.length - 1 && j === block.split("\n").length - 1 && dot}</div>)}</div>)}</>;
}
