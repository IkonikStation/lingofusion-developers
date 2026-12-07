import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Code2, Copy, ImagePlus, Loader2, Play, Plus, X } from "lucide-react";
import { getCurrentUser } from "../data/auth";
import { DEFAULT_EDGE_GATEWAY_URL } from "../data/browserApi";
import { DECISIONS_MODEL } from "../../shared/decisions.mjs";

type QuestionType = "predicate" | "choice" | "score";

type SimpleQuestion = {
  id: string;
  type: QuestionType;
  instructions: string;
  optionsText: string; // comma-separated choices or score levels
};

type DecisionAnswer = {
  type?: string;
  name: string;
  probability?: number;
  value?: boolean | string;
  choice?: string;
  selected_choice?: string;
  score?: number;
  confidence?: number;
  probabilities?: Array<{
    value?: string;
    label?: string;
    level?: number;
    probability: number;
  }>;
  [key: string]: unknown;
};

type DecisionResult = {
  id?: string;
  model: string;
  answers: DecisionAnswer[];
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    total_tokens?: number;
    billed_input_tokens?: number;
    cost_usd?: number;
    balance_usd?: number;
  };
  cost_usd?: number;
  billed_usd?: number;
  balance_usd?: number;
  operation_id?: string;
};

const uid = () => Math.random().toString(36).slice(2, 9);

function slugName(text: string, fallback: string, used: Set<string>) {
  const base =
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || fallback;
  let name = base;
  let n = 2;
  while (used.has(name)) {
    name = `${base}_${n}`;
    n += 1;
  }
  used.add(name);
  return name;
}

function parseList(raw: string) {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function buildQuestionsPayload(questions: SimpleQuestion[]) {
  const used = new Set<string>();
  const out = [];
  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    const instructions = q.instructions.trim();
    if (!instructions) continue;
    const name = slugName(instructions, `decision_${i + 1}`, used);
    if (q.type === "predicate") {
      out.push({ type: "predicate", name, instructions });
    } else if (q.type === "choice") {
      const items = parseList(q.optionsText);
      if (items.length < 2) continue;
      out.push({
        type: "choice",
        name,
        instructions,
        choices: items.map((value) => ({ value })),
      });
    } else {
      const items = parseList(q.optionsText);
      if (items.length < 2) continue;
      out.push({
        type: "score",
        name,
        instructions,
        levels: items.slice(0, 10),
      });
    }
  }
  return out;
}

function formatPct(val?: number) {
  if (typeof val !== "number" || !Number.isFinite(val)) return "—";
  return `${(val * 100).toFixed(1)}%`;
}

export function DecisionsPanel({
  onBalance,
  onSignIn,
}: {
  onBalance: (balance: number) => void;
  onSignIn?: () => void;
}) {
  const [systemPrompt, setSystemPrompt] = useState("");
  const [prompt, setPrompt] = useState("");
  const [imageDataUrl, setImageDataUrl] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [imageName, setImageName] = useState("");
  const [questions, setQuestions] = useState<SimpleQuestion[]>([
    {
      id: "q1",
      type: "predicate",
      instructions: "",
      optionsText: "",
    },
  ]);

  const [quote, setQuote] = useState<{ body: string; maximum: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<DecisionResult | null>(null);
  const [showJson, setShowJson] = useState(false);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const retryRef = useRef<{ body: string; id: string } | undefined>(undefined);
  const token = getCurrentUser().sessionToken;
  const activeImage = imageDataUrl || imageUrl.trim();

  const serializedQuestions = useMemo(() => buildQuestionsPayload(questions), [questions]);

  const requestBodyString = useMemo(() => {
    if (!serializedQuestions.length) return "";
    if (!prompt.trim() && !activeImage) return "";
    return JSON.stringify({
      model: DECISIONS_MODEL,
      ...(systemPrompt.trim() ? { system_prompt: systemPrompt.trim() } : {}),
      ...(prompt.trim() ? { prompt: prompt.trim() } : {}),
      ...(activeImage ? { image_url: activeImage } : {}),
      questions: serializedQuestions,
    });
  }, [systemPrompt, prompt, activeImage, serializedQuestions]);

  useEffect(() => {
    if (!requestBodyString || !token || busy) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/pricing/decisions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: requestBodyString,
          signal: controller.signal,
        });
        const data = await res.json();
        if (res.ok && Number.isFinite(data.maximum_cost_usd) && !controller.signal.aborted) {
          setQuote({ body: requestBodyString, maximum: data.maximum_cost_usd });
        }
      } catch {}
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [requestBodyString, token, busy]);

  function handleImageFile(file?: File) {
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      setError("Choose a PNG, JPEG, WebP, or GIF image.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("Image must be 10 MB or smaller.");
      return;
    }
    setError("");
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setImageDataUrl(reader.result);
        setImageUrl("");
        setImageName(file.name);
      }
    };
    reader.readAsDataURL(file);
  }

  function updateQuestion(id: string, patch: Partial<SimpleQuestion>) {
    setQuestions((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  }

  function setQuestionType(id: string, nextType: QuestionType) {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== id) return q;
        const defaultOptions =
          nextType === "choice"
            ? q.optionsText || "billing, technical, general"
            : nextType === "score"
              ? q.optionsText || "Low, Medium, High"
              : "";
        return { ...q, type: nextType, optionsText: defaultOptions };
      }),
    );
  }

  async function run() {
    if (!token) {
      onSignIn?.();
      return;
    }
    if (!requestBodyString || busy) return;

    const operation =
      retryRef.current?.body === requestBodyString
        ? retryRef.current
        : { body: requestBodyString, id: crypto.randomUUID() };
    retryRef.current = operation;

    setBusy(true);
    setError("");
    setCopied(false);
    try {
      const parsed = JSON.parse(requestBodyString);
      const maxCost = quote?.body === requestBodyString ? quote.maximum : undefined;
      const res = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/playground/decisions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "Idempotency-Key": operation.id,
        },
        body: JSON.stringify({
          ...parsed,
          ...(maxCost !== undefined ? { max_cost_usd: maxCost } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || data.error?.message || data.error || "Decision request failed.");
      }
      setResult(data as DecisionResult);
      retryRef.current = undefined;
      const balance = data.balance_usd ?? data.usage?.balance_usd;
      if (Number.isFinite(balance)) onBalance(balance);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Decision request failed.");
    } finally {
      setBusy(false);
    }
  }

  async function copyOutput() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(result, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {}
  }

  return (
    <section
      className="playground-workspace mt-5 rounded-2xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-neutral-900/70"
      aria-label="LingoFusion Decisions workspace"
    >
      {/* Top toolbar matching Playground */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-200/80 p-4 dark:border-white/10 sm:p-5">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-sm font-medium text-neutral-950 dark:text-white">{DECISIONS_MODEL}</span>
          <span className="text-xs text-neutral-500">$0.25 / 1M input · $0.00 / 1M output</span>
        </div>

        <div className="flex items-center gap-3">
          {quote && quote.body === requestBodyString && (
            <span className="text-xs tabular-nums text-neutral-500">
              Max ${quote.maximum.toFixed(6)}
            </span>
          )}
          <button
            type="button"
            disabled={busy || !requestBodyString}
            onClick={() => void run()}
            className="inline-flex items-center gap-2 rounded-lg bg-neutral-950 px-4 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 disabled:opacity-40 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            {busy ? "Running…" : "Run"}
          </button>
        </div>
      </div>

      {/* Clean 2-column split matching Text & Transcription workspaces */}
      <div className="grid divide-y divide-neutral-200/80 dark:divide-white/10 md:grid-cols-2 md:divide-x md:divide-y-0">
        {/* Left pane: Input */}
        <div className="space-y-4 p-4 sm:p-5">
          <div className="space-y-1.5">
            <label htmlFor="decisions-system-prompt" className="block text-xs font-medium text-neutral-600 dark:text-neutral-300">
              System prompt <span className="font-normal text-neutral-400">(optional)</span>
            </label>
            <textarea
              id="decisions-system-prompt"
              rows={2}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="Optional rules or context for how to judge the input…"
              className="w-full resize-y rounded-lg border border-neutral-300/80 bg-white px-3 py-2 text-sm text-neutral-950 outline-none focus:border-neutral-500 dark:border-white/15 dark:bg-neutral-950 dark:text-white"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="decisions-prompt" className="block text-xs font-medium text-neutral-600 dark:text-neutral-300">
              Prompt
            </label>
            <textarea
              id="decisions-prompt"
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Paste text, a message, or anything you want judged…"
              className="w-full resize-y rounded-lg border border-neutral-300/80 bg-white px-3 py-2 text-sm text-neutral-950 outline-none focus:border-neutral-500 dark:border-white/15 dark:bg-neutral-950 dark:text-white"
            />
          </div>

          {/* Compact image attachment */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="sr-only"
                onChange={(e) => handleImageFile(e.target.files?.[0])}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-neutral-300/80 px-3 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-white/15 dark:text-neutral-200 dark:hover:bg-white/5"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                {imageName || "Add image"}
              </button>
              <input
                type="url"
                value={imageUrl}
                onChange={(e) => {
                  setImageUrl(e.target.value);
                  if (e.target.value.trim()) {
                    setImageDataUrl("");
                    setImageName("");
                  }
                }}
                placeholder="or paste image URL"
                className="h-9 min-w-[160px] flex-1 rounded-lg border border-neutral-300/80 bg-white px-3 text-xs text-neutral-950 outline-none focus:border-neutral-500 dark:border-white/15 dark:bg-neutral-950 dark:text-white"
              />
              {activeImage && (
                <button
                  type="button"
                  aria-label="Remove image"
                  onClick={() => {
                    setImageDataUrl("");
                    setImageUrl("");
                    setImageName("");
                    if (fileInputRef.current) fileInputRef.current.value = "";
                  }}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-neutral-200 text-neutral-500 hover:text-neutral-900 dark:border-white/15 dark:hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {activeImage && (
              <img
                src={activeImage}
                alt="Attached preview"
                className="max-h-36 rounded-lg border border-neutral-200 object-contain dark:border-white/10"
              />
            )}
          </div>

          {/* Simple Question(s) */}
          <div className="space-y-3 border-t border-neutral-200/80 pt-4 dark:border-white/10">
            {questions.map((q, index) => (
              <div key={q.id} className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg border border-neutral-200 p-0.5 text-xs dark:border-white/15">
                    {(
                      [
                        { id: "predicate", label: "Yes / No" },
                        { id: "choice", label: "Choices" },
                        { id: "score", label: "Score" },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setQuestionType(q.id, tab.id)}
                        className={`rounded-md px-2.5 py-1 font-medium transition ${
                          q.type === tab.id
                            ? "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950"
                            : "text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white"
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  {questions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setQuestions((prev) => prev.filter((item) => item.id !== q.id))}
                      className="text-xs text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
                    >
                      Remove
                    </button>
                  )}
                </div>

                <input
                  type="text"
                  value={q.instructions}
                  onChange={(e) => updateQuestion(q.id, { instructions: e.target.value })}
                  aria-label={`Question ${index + 1}`}
                  placeholder={
                    q.type === "predicate"
                      ? "Ask a yes/no question (e.g. Is this message urgent?)"
                      : q.type === "choice"
                        ? "Ask a classification question (e.g. Which team should handle this?)"
                        : "Ask a scoring question (e.g. How severe is this issue?)"
                  }
                  className="h-10 w-full rounded-lg border border-neutral-300/80 bg-white px-3 text-sm text-neutral-950 outline-none focus:border-neutral-500 dark:border-white/15 dark:bg-neutral-950 dark:text-white"
                />

                {q.type !== "predicate" && (
                  <input
                    type="text"
                    value={q.optionsText}
                    onChange={(e) => updateQuestion(q.id, { optionsText: e.target.value })}
                    aria-label={q.type === "choice" ? "Allowed choices" : "Ordered score levels"}
                    placeholder={
                      q.type === "choice"
                        ? "Choices, separated by commas (e.g. billing, technical, general)"
                        : "Levels from lowest to highest, separated by commas (e.g. Low, Medium, High)"
                    }
                    className="h-9 w-full rounded-lg border border-neutral-300/80 bg-white px-3 text-xs text-neutral-950 outline-none focus:border-neutral-500 dark:border-white/15 dark:bg-neutral-950 dark:text-white"
                  />
                )}
              </div>
            ))}

            <button
              type="button"
              onClick={() =>
                setQuestions((prev) => [
                  ...prev,
                  { id: uid(), type: "predicate", instructions: "", optionsText: "" },
                ])
              }
              className="inline-flex items-center gap-1 text-xs font-medium text-neutral-500 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Add another question
            </button>
          </div>

          {error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
        </div>

        {/* Right pane: Result */}
        <div className="flex min-h-80 flex-col gap-4 p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-neutral-950 dark:text-white">Result</h2>
            {result && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowJson((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs text-neutral-500 hover:text-neutral-950 dark:hover:text-white"
                >
                  <Code2 className="h-3.5 w-3.5" />
                  {showJson ? "Formatted" : "JSON"}
                </button>
                <button
                  type="button"
                  onClick={() => void copyOutput()}
                  className="inline-flex items-center gap-1 text-xs text-neutral-500 hover:text-neutral-950 dark:hover:text-white"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            )}
          </div>

          {!result ? (
            <div className="flex flex-1 items-start text-sm text-neutral-400">
              Your decision result will appear here.
            </div>
          ) : showJson ? (
            <pre className="flex-1 overflow-auto rounded-lg bg-neutral-950 p-3.5 text-xs leading-6 text-neutral-100">
              {JSON.stringify(result, null, 2)}
            </pre>
          ) : (
            <div className="flex-1 space-y-4">
              {result.answers.map((ans, idx) => {
                const chosen = ans.choice ?? ans.selected_choice;
                return (
                  <div
                    key={`${ans.name}-${idx}`}
                    className="space-y-2 border-b border-neutral-200/70 pb-4 last:border-b-0 last:pb-0 dark:border-white/10"
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-xs font-medium text-neutral-500">{ans.name}</span>
                      {typeof ans.probability === "number" && (
                        <span className="text-lg font-semibold tabular-nums text-neutral-950 dark:text-white">
                          {formatPct(ans.probability)}
                        </span>
                      )}
                      {typeof chosen === "string" && (
                        <span className="text-base font-semibold text-neutral-950 dark:text-white">
                          {chosen}
                        </span>
                      )}
                      {typeof ans.score === "number" && (
                        <span className="text-lg font-semibold tabular-nums text-neutral-950 dark:text-white">
                          {ans.score.toFixed(2)}
                        </span>
                      )}
                    </div>

                    {typeof ans.probability === "number" && (
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-white/10">
                        <div
                          className="h-full rounded-full bg-neutral-950 dark:bg-white"
                          style={{ width: `${Math.min(100, Math.max(0, ans.probability * 100))}%` }}
                        />
                      </div>
                    )}

                    {Array.isArray(ans.probabilities) && ans.probabilities.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        {ans.probabilities.map((entry, pIdx) => {
                          const label = entry.value ?? entry.label ?? `Level ${entry.level ?? pIdx}`;
                          return (
                            <div key={`${label}-${pIdx}`} className="space-y-1">
                              <div className="flex justify-between text-xs">
                                <span className="text-neutral-700 dark:text-neutral-300">{label}</span>
                                <span className="tabular-nums text-neutral-500">{formatPct(entry.probability)}</span>
                              </div>
                              <div className="h-1 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-white/10">
                                <div
                                  className="h-full rounded-full bg-neutral-950 dark:bg-white"
                                  style={{ width: `${Math.min(100, Math.max(0, entry.probability * 100))}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {typeof ans.confidence === "number" && (
                      <p className="text-xs text-neutral-500">Confidence: {formatPct(ans.confidence)}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {result?.usage && (
            <p className="text-xs tabular-nums text-neutral-500">
              {(result.usage.input_tokens ?? 0).toLocaleString()} input tokens · 0 output tokens · Cost: $
              {Number(result.cost_usd ?? result.usage.cost_usd ?? 0).toFixed(6)}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
