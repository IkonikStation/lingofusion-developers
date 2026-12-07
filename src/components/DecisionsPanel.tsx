import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Code2,
  Copy,
  ImagePlus,
  Loader2,
  Play,
  Plus,
  Scale,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { getCurrentUser } from "../data/auth";
import { DEFAULT_EDGE_GATEWAY_URL } from "../data/browserApi";
import { DECISIONS_MODEL } from "../../shared/decisions.mjs";

type QuestionType = "predicate" | "choice" | "score";

type ChoiceItem = {
  id: string;
  value: string;
  description: string;
};

type ScoreLevelItem = {
  id: string;
  label: string;
  description: string;
};

type DecisionQuestionDraft = {
  id: string;
  type: QuestionType;
  name: string;
  instructions: string;
  choices: ChoiceItem[];
  levels: ScoreLevelItem[];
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
  simulated?: boolean;
};

const uid = () => Math.random().toString(36).slice(2, 10);

const DEFAULT_QUESTIONS: DecisionQuestionDraft[] = [
  {
    id: "q_pred_1",
    type: "predicate",
    name: "is_urgent",
    instructions: "Does this input describe an urgent issue that needs immediate attention?",
    choices: [],
    levels: [],
  },
  {
    id: "q_choice_1",
    type: "choice",
    name: "category",
    instructions: "Which category best matches this input?",
    choices: [
      { id: "c1", value: "billing", description: "Invoices, refunds, or payment problems" },
      { id: "c2", value: "technical", description: "Bugs, outages, or hardware/software defects" },
      { id: "c3", value: "general", description: "General questions or feedback" },
    ],
    levels: [],
  },
  {
    id: "q_score_1",
    type: "score",
    name: "severity",
    instructions: "Rate the overall severity from minor to critical.",
    choices: [],
    levels: [
      { id: "l1", label: "Minor", description: "Low impact or cosmetic" },
      { id: "l2", label: "Moderate", description: "Impaired experience with workaround" },
      { id: "l3", label: "Critical", description: "Broken, blocked, or safety risk" },
    ],
  },
];

const PRESETS = [
  {
    label: "Support triage",
    systemPrompt: "You are a strict, accurate customer support triage evaluator.",
    prompt: "The laptop I ordered yesterday arrived with a completely shattered screen and won't turn on. I need a replacement or refund today.",
    questions: DEFAULT_QUESTIONS,
  },
  {
    label: "Image inspection",
    systemPrompt: "Inspect the provided image and text objectively for visual quality and defects.",
    prompt: "Evaluate this product image for visible defects and marketplace readiness.",
    questions: [
      {
        id: "img_pred",
        type: "predicate" as const,
        name: "has_visible_defect",
        instructions: "Does the image show visible physical damage, blur, or defects?",
        choices: [],
        levels: [],
      },
      {
        id: "img_score",
        type: "score" as const,
        name: "photo_quality",
        instructions: "Rate the visual clarity and presentation quality of the image.",
        choices: [],
        levels: [
          { id: "iq1", label: "Poor", description: "Blurry, dark, or unusable" },
          { id: "iq2", label: "Acceptable", description: "Clear enough to identify subject" },
          { id: "iq3", label: "Studio", description: "Sharp, well-lit, ready to publish" },
        ],
      },
    ],
  },
  {
    label: "Content safety",
    systemPrompt: "Evaluate user-submitted content strictly against community safety guidelines.",
    prompt: "Thanks for the quick delivery! Everything works great and the packaging was spotless.",
    questions: [
      {
        id: "safe_pred",
        type: "predicate" as const,
        name: "policy_violation",
        instructions: "Does the input contain harassment, spam, or unsafe content?",
        choices: [],
        levels: [],
      },
      {
        id: "safe_choice",
        type: "choice" as const,
        name: "moderation_action",
        instructions: "Select the appropriate moderation action.",
        choices: [
          { id: "m1", value: "approve", description: "Safe to publish immediately" },
          { id: "m2", value: "review", description: "Flag for human moderator review" },
          { id: "m3", value: "reject", description: "Block automatically" },
        ],
        levels: [],
      },
    ],
  },
];

function serializeQuestions(questions: DecisionQuestionDraft[]) {
  return questions.map((q) => {
    const name = q.name.trim();
    const instructions = q.instructions.trim();
    if (q.type === "predicate") {
      return { type: "predicate", name, instructions };
    }
    if (q.type === "choice") {
      return {
        type: "choice",
        name,
        instructions,
        choices: q.choices
          .filter((c) => c.value.trim())
          .map((c) =>
            c.description.trim()
              ? { value: c.value.trim(), description: c.description.trim() }
              : { value: c.value.trim() },
          ),
      };
    }
    return {
      type: "score",
      name,
      instructions,
      levels: q.levels
        .filter((l) => l.label.trim())
        .map((l) =>
          l.description.trim()
            ? { label: l.label.trim(), description: l.description.trim() }
            : l.label.trim(),
        ),
    };
  });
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
  const [systemPrompt, setSystemPrompt] = useState(PRESETS[0].systemPrompt);
  const [prompt, setPrompt] = useState(PRESETS[0].prompt);
  const [imageDataUrl, setImageDataUrl] = useState<string>("");
  const [imageUrlInput, setImageUrlInput] = useState<string>("");
  const [imageName, setImageName] = useState<string>("");
  const [questions, setQuestions] = useState<DecisionQuestionDraft[]>(DEFAULT_QUESTIONS);

  const [quote, setQuote] = useState<{ body: string; maximum: number; inputTokens: number } | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<DecisionResult | null>(null);
  const [showRawJson, setShowRawJson] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const retryRef = useRef<{ body: string; id: string } | undefined>(undefined);
  const token = getCurrentUser().sessionToken;

  const activeImage = imageDataUrl || imageUrlInput.trim();

  const requestBodyString = useMemo(() => {
    const serializedQuestions = serializeQuestions(questions);
    if (!serializedQuestions.length) return "";
    if (!prompt.trim() && !activeImage) return "";
    return JSON.stringify({
      model: DECISIONS_MODEL,
      ...(systemPrompt.trim() ? { system_prompt: systemPrompt.trim() } : {}),
      ...(prompt.trim() ? { prompt: prompt.trim() } : {}),
      ...(activeImage ? { image_url: activeImage } : {}),
      questions: serializedQuestions,
    });
  }, [systemPrompt, prompt, activeImage, questions]);

  useEffect(() => {
    setQuoteError("");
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
        if (!res.ok || !Number.isFinite(data.maximum_cost_usd)) {
          throw new Error(data.message || "Price estimate unavailable.");
        }
        if (!controller.signal.aborted) {
          setQuote({
            body: requestBodyString,
            maximum: data.maximum_cost_usd,
            inputTokens: data.input_tokens ?? 0,
          });
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setQuoteError(err instanceof Error ? err.message : "Price estimate unavailable.");
        }
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [requestBodyString, token, busy]);

  function handleImageFile(file: File | null) {
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      setError("Please upload a PNG, JPEG, WebP, or GIF image.");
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
        setImageUrlInput("");
        setImageName(file.name);
      }
    };
    reader.readAsDataURL(file);
  }

  function addQuestion(type: QuestionType) {
    const idx = questions.length + 1;
    const next: DecisionQuestionDraft =
      type === "predicate"
        ? {
            id: uid(),
            type: "predicate",
            name: `check_${idx}`,
            instructions: "Does the input meet this condition?",
            choices: [],
            levels: [],
          }
        : type === "choice"
          ? {
              id: uid(),
              type: "choice",
              name: `choice_${idx}`,
              instructions: "Select the best matching category.",
              choices: [
                { id: uid(), value: "option_a", description: "" },
                { id: uid(), value: "option_b", description: "" },
              ],
              levels: [],
            }
          : {
              id: uid(),
              type: "score",
              name: `score_${idx}`,
              instructions: "Score this input on the rubric below.",
              choices: [],
              levels: [
                { id: uid(), label: "Low", description: "" },
                { id: uid(), label: "Medium", description: "" },
                { id: uid(), label: "High", description: "" },
              ],
            };
    setQuestions((prev) => [...prev, next]);
  }

  function updateQuestion(id: string, patch: Partial<DecisionQuestionDraft>) {
    setQuestions((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  }

  function removeQuestion(id: string) {
    setQuestions((prev) => (prev.length > 1 ? prev.filter((q) => q.id !== id) : prev));
  }

  async function runDecisions() {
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
    try {
      const parsedBody = JSON.parse(requestBodyString);
      const maxCost = quote?.body === requestBodyString ? quote.maximum : undefined;
      const response = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/playground/decisions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "Idempotency-Key": operation.id,
        },
        body: JSON.stringify({
          ...parsedBody,
          ...(maxCost !== undefined ? { max_cost_usd: maxCost } : {}),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || data.error?.message || data.error || "LingoFusion Decisions request failed.");
      }
      setResult(data as DecisionResult);
      retryRef.current = undefined;
      const balance = data.balance_usd ?? data.usage?.balance_usd;
      if (Number.isFinite(balance)) onBalance(balance);
    } catch (err) {
      setError(err instanceof Error ? err.message : "LingoFusion Decisions request failed.");
    } finally {
      setBusy(false);
    }
  }

  async function copyRawJson() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(result, null, 2));
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 1600);
    } catch {}
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      {/* Header banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-950">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-neutral-900 text-white dark:bg-white dark:text-neutral-950">
              <Scale className="h-4 w-4" />
            </span>
            <h2 className="text-lg font-semibold text-neutral-950 dark:text-white">{DECISIONS_MODEL}</h2>
            <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              $0.25 / 1M input · $0.00 / 1M output
            </span>
          </div>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            Provide a system prompt, user prompt, and optional image to get fast, calibrated predicate probabilities, category choices, and rubric scores.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                setSystemPrompt(preset.systemPrompt);
                setPrompt(preset.prompt);
                setQuestions(preset.questions.map((q) => ({ ...q, id: uid() })));
                setResult(null);
                setError("");
              }}
              className="rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-700 transition hover:bg-neutral-100 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-900"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left column: Inputs + Questions */}
        <div className="space-y-5 lg:col-span-7">
          {/* System prompt */}
          <div className="rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-950">
            <label htmlFor="decisions-system-prompt" className="mb-2 block text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              System prompt (optional · text only)
            </label>
            <textarea
              id="decisions-system-prompt"
              rows={2}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="Give evaluation rules, rubric framing, or policy guidelines..."
              className="w-full resize-y rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-900 outline-none focus:border-neutral-400 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
            />
          </div>

          {/* Prompt + Image */}
          <div className="rounded-2xl border border-neutral-200 bg-white p-4 space-y-4 dark:border-neutral-800 dark:bg-neutral-950">
            <div>
              <label htmlFor="decisions-prompt" className="mb-2 block text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                Prompt (evidence text)
              </label>
              <textarea
                id="decisions-prompt"
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Enter text, customer message, log entry, or context to evaluate..."
                className="w-full resize-y rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-900 outline-none focus:border-neutral-400 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  Image (optional)
                </span>
                {activeImage && (
                  <button
                    type="button"
                    onClick={() => {
                      setImageDataUrl("");
                      setImageUrlInput("");
                      setImageName("");
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                    className="inline-flex items-center gap-1 text-xs text-rose-600 hover:underline dark:text-rose-400"
                  >
                    <X className="h-3.5 w-3.5" /> Remove image
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => handleImageFile(e.target.files?.[0] ?? null)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-xl border border-dashed border-neutral-300 px-3 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-900"
                >
                  <ImagePlus className="h-4 w-4" />
                  {imageName ? `Uploaded: ${imageName}` : "Upload image"}
                </button>
                <input
                  type="url"
                  value={imageUrlInput}
                  onChange={(e) => {
                    setImageUrlInput(e.target.value);
                    if (e.target.value.trim()) {
                      setImageDataUrl("");
                      setImageName("");
                    }
                  }}
                  placeholder="Or paste an https:// image URL"
                  className="min-w-[200px] flex-1 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs text-neutral-900 outline-none focus:border-neutral-400 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
                />
              </div>

              {activeImage && (
                <div className="overflow-hidden rounded-xl border border-neutral-200 bg-neutral-100 p-2 dark:border-neutral-800 dark:bg-neutral-900">
                  <img
                    src={activeImage}
                    alt="Decisions input preview"
                    className="max-h-48 w-auto rounded-lg object-contain"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Questions Builder */}
          <div className="rounded-2xl border border-neutral-200 bg-white p-4 space-y-4 dark:border-neutral-800 dark:bg-neutral-950">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  Questions ({questions.length} / 400)
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Define the typed answers LingoFusion Decisions is allowed to return.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => addQuestion("predicate")}
                  className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 px-2.5 py-1 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-800 dark:hover:bg-neutral-900"
                >
                  <Plus className="h-3.5 w-3.5" /> Predicate
                </button>
                <button
                  type="button"
                  onClick={() => addQuestion("choice")}
                  className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 px-2.5 py-1 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-800 dark:hover:bg-neutral-900"
                >
                  <Plus className="h-3.5 w-3.5" /> Choice
                </button>
                <button
                  type="button"
                  onClick={() => addQuestion("score")}
                  className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 px-2.5 py-1 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-800 dark:hover:bg-neutral-900"
                >
                  <Plus className="h-3.5 w-3.5" /> Score
                </button>
              </div>
            </div>

            <div className="space-y-3">
              {questions.map((q) => (
                <div
                  key={q.id}
                  className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-3.5 space-y-3 dark:border-neutral-800 dark:bg-neutral-900/60"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-neutral-900 px-2 py-0.5 text-[11px] font-semibold uppercase text-white dark:bg-white dark:text-neutral-950">
                      {q.type}
                    </span>
                    <input
                      type="text"
                      value={q.name}
                      onChange={(e) => updateQuestion(q.id, { name: e.target.value })}
                      placeholder="question_name"
                      aria-label="Question name"
                      className="min-w-[140px] flex-1 rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-xs font-mono text-neutral-900 outline-none dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-100"
                    />
                    {questions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeQuestion(q.id)}
                        aria-label="Remove question"
                        className="rounded-lg p-1 text-neutral-400 hover:bg-neutral-200/70 hover:text-rose-600 dark:hover:bg-neutral-800"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <input
                    type="text"
                    value={q.instructions}
                    onChange={(e) => updateQuestion(q.id, { instructions: e.target.value })}
                    placeholder="Instructions for evaluating this question..."
                    aria-label="Question instructions"
                    className="w-full rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-xs text-neutral-900 outline-none dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-100"
                  />

                  {q.type === "choice" && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-neutral-500">Choices (2–255)</span>
                        <button
                          type="button"
                          onClick={() =>
                            updateQuestion(q.id, {
                              choices: [...q.choices, { id: uid(), value: `option_${q.choices.length + 1}`, description: "" }],
                            })
                          }
                          className="text-[11px] font-medium text-neutral-700 hover:underline dark:text-neutral-300"
                        >
                          + Add choice
                        </button>
                      </div>
                      {q.choices.map((c) => (
                        <div key={c.id} className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={c.value}
                            onChange={(e) =>
                              updateQuestion(q.id, {
                                choices: q.choices.map((item) => (item.id === c.id ? { ...item, value: e.target.value } : item)),
                              })
                            }
                            placeholder="value"
                            className="w-32 rounded-lg border border-neutral-200 bg-white px-2 py-1 text-xs font-mono dark:border-neutral-700 dark:bg-neutral-950"
                          />
                          <input
                            type="text"
                            value={c.description}
                            onChange={(e) =>
                              updateQuestion(q.id, {
                                choices: q.choices.map((item) => (item.id === c.id ? { ...item, description: e.target.value } : item)),
                              })
                            }
                            placeholder="Optional description"
                            className="flex-1 rounded-lg border border-neutral-200 bg-white px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                          />
                          {q.choices.length > 2 && (
                            <button
                              type="button"
                              onClick={() =>
                                updateQuestion(q.id, {
                                  choices: q.choices.filter((item) => item.id !== c.id),
                                })
                              }
                              className="p-1 text-neutral-400 hover:text-rose-600"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {q.type === "score" && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-neutral-500">Ordered Rubric Levels (2–10)</span>
                        {q.levels.length < 10 && (
                          <button
                            type="button"
                            onClick={() =>
                              updateQuestion(q.id, {
                                levels: [...q.levels, { id: uid(), label: `Level ${q.levels.length}`, description: "" }],
                              })
                            }
                            className="text-[11px] font-medium text-neutral-700 hover:underline dark:text-neutral-300"
                          >
                            + Add level
                          </button>
                        )}
                      </div>
                      {q.levels.map((lvl, idx) => (
                        <div key={lvl.id} className="flex items-center gap-1.5">
                          <span className="w-5 text-center text-[11px] font-mono text-neutral-400">{idx}</span>
                          <input
                            type="text"
                            value={lvl.label}
                            onChange={(e) =>
                              updateQuestion(q.id, {
                                levels: q.levels.map((item) => (item.id === lvl.id ? { ...item, label: e.target.value } : item)),
                              })
                            }
                            placeholder="Label"
                            className="w-32 rounded-lg border border-neutral-200 bg-white px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                          />
                          <input
                            type="text"
                            value={lvl.description}
                            onChange={(e) =>
                              updateQuestion(q.id, {
                                levels: q.levels.map((item) => (item.id === lvl.id ? { ...item, description: e.target.value } : item)),
                              })
                            }
                            placeholder="Optional rubric description"
                            className="flex-1 rounded-lg border border-neutral-200 bg-white px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                          />
                          {q.levels.length > 2 && (
                            <button
                              type="button"
                              onClick={() =>
                                updateQuestion(q.id, {
                                  levels: q.levels.filter((item) => item.id !== lvl.id),
                                })
                              }
                              className="p-1 text-neutral-400 hover:text-rose-600"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Action bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-950">
            <div className="text-xs text-neutral-600 dark:text-neutral-400">
              {quote && quote.body === requestBodyString ? (
                <span>
                  Max estimate: <strong className="text-neutral-950 dark:text-white">${quote.maximum.toFixed(6)}</strong>{" "}
                  ({quote.inputTokens.toLocaleString()} max input tokens · $0.00 output)
                </span>
              ) : quoteError ? (
                <span className="text-amber-600 dark:text-amber-400">{quoteError}</span>
              ) : (
                <span>Billed on input tokens only ($0.25 / 1M input · $0.00 / 1M output)</span>
              )}
            </div>
            <button
              type="button"
              onClick={runDecisions}
              disabled={busy || !requestBodyString}
              className="inline-flex items-center gap-2 rounded-xl bg-neutral-950 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              {busy ? "Evaluating..." : "Run Decisions"}
            </button>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}
        </div>

        {/* Right column: Structured Answers + Raw JSON */}
        <div className="lg:col-span-5">
          <div className="sticky top-6 rounded-2xl border border-neutral-200 bg-white p-5 space-y-4 dark:border-neutral-800 dark:bg-neutral-950">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-neutral-500" />
                <h3 className="text-sm font-semibold text-neutral-950 dark:text-white">Decision Output</h3>
              </div>
              {result && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowRawJson((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-100 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-900"
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    {showRawJson ? "Cards" : "Raw JSON"}
                  </button>
                  <button
                    type="button"
                    onClick={copyRawJson}
                    className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-100 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-900"
                  >
                    {copiedJson ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedJson ? "Copied" : "Copy"}
                  </button>
                </div>
              )}
            </div>

            {!result ? (
              <div className="rounded-xl border border-dashed border-neutral-200 p-8 text-center text-sm text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                Configure your system prompt, prompt, optional image, and questions, then click <strong>Run Decisions</strong> to see structured answers and calibrated probabilities.
              </div>
            ) : showRawJson ? (
              <pre className="max-h-[560px] overflow-auto rounded-xl bg-neutral-950 p-4 text-xs text-neutral-100 dark:bg-black">
                {JSON.stringify(result, null, 2)}
              </pre>
            ) : (
              <div className="space-y-3">
                {result.answers.map((ans, idx) => {
                  const chosen = ans.choice ?? ans.selected_choice;
                  return (
                    <div
                      key={`${ans.name}-${idx}`}
                      className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-3.5 space-y-2.5 dark:border-neutral-800 dark:bg-neutral-900/60"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-neutral-900 dark:text-white">
                          {ans.name}
                        </span>
                        {ans.type && (
                          <span className="rounded bg-neutral-200/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                            {ans.type}
                          </span>
                        )}
                      </div>

                      {/* Predicate output */}
                      {typeof ans.probability === "number" && (
                        <div className="space-y-1.5">
                          <div className="flex items-baseline justify-between">
                            <span className="text-xs text-neutral-500">Probability</span>
                            <span className="font-mono text-base font-semibold text-neutral-950 dark:text-white">
                              {formatPct(ans.probability)} <span className="text-xs font-normal text-neutral-500">({ans.probability.toFixed(4)})</span>
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
                            <div
                              className="h-full rounded-full bg-emerald-500 transition-all"
                              style={{ width: `${Math.min(100, Math.max(0, ans.probability * 100))}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {/* Choice output */}
                      {typeof chosen === "string" && (
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-neutral-500">Selected choice</span>
                          <span className="rounded-md bg-neutral-900 px-2.5 py-0.5 font-mono text-xs font-semibold text-white dark:bg-white dark:text-neutral-950">
                            {chosen}
                          </span>
                        </div>
                      )}

                      {/* Score output */}
                      {typeof ans.score === "number" && (
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-neutral-500">Weighted score</span>
                          <span className="font-mono text-base font-semibold text-neutral-950 dark:text-white">
                            {ans.score.toFixed(4)}
                          </span>
                        </div>
                      )}

                      {typeof ans.confidence === "number" && (
                        <div className="flex items-center justify-between text-xs text-neutral-500">
                          <span>Confidence</span>
                          <span className="font-mono text-neutral-800 dark:text-neutral-200">{formatPct(ans.confidence)}</span>
                        </div>
                      )}

                      {/* Probability breakdown */}
                      {Array.isArray(ans.probabilities) && ans.probabilities.length > 0 && (
                        <div className="space-y-1.5 pt-1 border-t border-neutral-200/80 dark:border-neutral-800">
                          {ans.probabilities.map((entry, pIdx) => {
                            const label = entry.value ?? entry.label ?? `Level ${entry.level ?? pIdx}`;
                            return (
                              <div key={`${label}-${pIdx}`} className="space-y-0.5">
                                <div className="flex items-center justify-between text-[11px]">
                                  <span className="font-mono text-neutral-700 dark:text-neutral-300">{label}</span>
                                  <span className="font-mono text-neutral-500">{formatPct(entry.probability)}</span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
                                  <div
                                    className="h-full rounded-full bg-sky-500"
                                    style={{ width: `${Math.min(100, Math.max(0, entry.probability * 100))}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Usage summary */}
                {result.usage && (
                  <div className="rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-xs text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        Input: <strong>{(result.usage.input_tokens ?? 0).toLocaleString()}</strong> tokens
                      </span>
                      <span>
                        Output: <strong>{(result.usage.output_tokens ?? 0).toLocaleString()}</strong> ($0.00)
                      </span>
                      <span>
                        Cost: <strong>${Number(result.cost_usd ?? result.usage.cost_usd ?? 0).toFixed(6)}</strong>
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
