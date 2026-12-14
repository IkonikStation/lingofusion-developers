import { SEARCH_FEE_MICROS } from "../../shared/webTranslation.mjs";
import { waitForDubbing } from "./dubbingApi";
import { dubbingModels, musicModels, resolveImageModel, textModelsByPricingMode } from "./pricing";
import type { TextPricingMode } from "./pricing";
import { buildImageTranslationInstruction, buildModelSystemPrompt } from "./systemPrompts";
import { getCurrentUser } from "./auth";
import { countTokens } from "../lib/tokenizer";
import { FLASH_LITE_AUDIO_TYPES, isVoiceFlashLite, VOICE_FLASH_LITE_MODEL } from "../../shared/voiceFlashLite.mjs";

export type ModelPricingRecord = {
  id: string;
  model_id: string;
  object?: string;
  provider: string;
  upstream_model_name: string;
  input_per_million: number;
  output_per_million: number;
  is_active: boolean;
  local?: boolean;
};

export type UsageLedgerRecord = {
  id: string;
  user_id: string;
  api_key_id: string | null;
  model_id: string;
  prompt_tokens: number;
  completion_tokens: number;
  cost_usd: number;
  source: "playground" | "api";
  created_at: string;
};

export type DepositLedgerRecord = {
  id: string;
  user_id: string;
  stripe_session_id: string;
  net_deposited_usd: number;
  gross_charged_usd: number;
  status: string;
  created_at: string;
};

type BrowserProject = {
  id: string;
  name: string;
  description: string;
  status: string;
  budgetMicroCents: number;
  createdAt: string;
};

type BrowserApiKey = {
  id: string;
  name: string;
  projectId: string;
  masked: string;
  key_prefix?: string;
  scopes: string[];
  createdAt: string;
  expiresAt: string | null;
  spendLimitMicroCents: number;
  status: string;
  is_active?: boolean;
};

type BrowserRequestLog = {
  id: string;
  timestamp: string;
  projectId: string;
  keyId: string;
  endpoint: string;
  model: string;
  feature: string;
  status: number;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens?: number;
  words: number;
  cost: number;
  latencyMs: number;
  errorCode: string;
  streaming: boolean;
};

type BrowserLedgerEntry = {
  id: string;
  type: string;
  amount: number;
  description: string;
  status: string;
  createdAt: string;
};

type BrowserDashboard = {
  user?: {
    id: string;
    email: string;
    balance_usd: number;
    created_at: string;
  };
  modelPricing?: ModelPricingRecord[];
  usageLedger?: UsageLedgerRecord[];
  depositLedger?: DepositLedgerRecord[];
  account: {
    unlimitedBalance?: boolean;
    paidBalance: number;
    rewardBalance: number;
    pendingCharges: number;
    lifetimeSpend: number;
    totalPaidCreditPurchased: number;
    totalRewardCreditEarned: number;
  };
  autoRecharge: {
    enabled: boolean;
    threshold: number;
    amount: number;
    monthlyLimit: number;
    notify: boolean;
    paymentMethod: string;
  };
  projects: BrowserProject[];
  apiKeys: BrowserApiKey[];
  ledger: BrowserLedgerEntry[];
  requestLogs: BrowserRequestLog[];
  usage: {
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    inputTokens: number;
    outputTokens: number;
    reasoningTokens: number;
    totalTokens: number;
    words: number;
    streamingRequests: number;
    nonStreamingRequests: number;
    totalSpend: number;
    averageLatencyMs: number;
  };
  models: Array<{ model: string; input: number; output: number }>;
};

type BrowserState = {
  dashboard: BrowserDashboard;
  secrets: Record<string, string>;
};

const storageKey = "lingofusion-browser-api-v3";

export const defaultBrowserModelPricing: ModelPricingRecord[] = [
  { id: "LingoFusion Spark", model_id: "LingoFusion Spark", object: "model", provider: "openrouter", upstream_model_name: "qwen/qwen3.7-flash", input_per_million: 0.05, output_per_million: 0.25, is_active: true },
  { id: "LingoFusion Lite", model_id: "LingoFusion Lite", object: "model", provider: "lingofusion", upstream_model_name: "gpt-5.6-luna", input_per_million: 0.5, output_per_million: 2.0, is_active: true },
  { id: "LingoFusion", model_id: "LingoFusion", object: "model", provider: "lingofusion", upstream_model_name: "gpt-6-luna", input_per_million: 1.0, output_per_million: 5.0, is_active: true },
  { id: "LingoFusion Pro", model_id: "LingoFusion Pro", object: "model", provider: "lingofusion", upstream_model_name: "gpt-6-sol", input_per_million: 3.5, output_per_million: 20.0, is_active: true },
  { id: "Ask LingoFusion", model_id: "Ask LingoFusion", object: "model", provider: "lingofusion", upstream_model_name: "gpt-6-luna", input_per_million: 2.0, output_per_million: 5.0, is_active: true },
  { id: "LingoFusion Decisions", model_id: "LingoFusion Decisions", object: "model", provider: "lingofusion", upstream_model_name: "gpt-6-luna", input_per_million: 0.25, output_per_million: 0.0, is_active: true },
  { id: "ExplainFusion", model_id: "ExplainFusion", object: "model", provider: "lingofusion", upstream_model_name: "gpt-6-luna", input_per_million: 2.0, output_per_million: 0.5, is_active: true },
  { id: "LingoFusion Ultra", model_id: "LingoFusion Ultra", object: "model", provider: "lingofusion", upstream_model_name: "gpt-6.3-astra", input_per_million: 20.0, output_per_million: 120.0, is_active: true },
];

export function getWebSearchCallRateUsd() {
  return SEARCH_FEE_MICROS / 1e6;
}

export function resolveBackendModelRouting(
  modelName: string,
  options?: {
    reasoning?: boolean | string;
    reasoning_enabled?: boolean;
    reasoning_effort?: string;
    max?: boolean;
    max_reasoning?: boolean;
    allow_web_search?: boolean;
    web_search?: boolean;
  },
): { upstreamModel: string; displayModel: string; reasoning?: string; reasoningEffort?: string; webSearch: boolean; webSearchCallFeeUsd: number } {
  const name = String(modelName || "LingoFusion").trim();
  const webSearchEnabled = Boolean(options?.allow_web_search || options?.web_search);
  const reasoningEnabled = Boolean(
    options?.reasoning ||
      options?.reasoning_enabled ||
      options?.reasoning_effort === "medium" ||
      options?.reasoning === "medium",
  );
  const maxEnabled = Boolean(
    options?.max ||
      options?.max_reasoning ||
      String(options?.reasoning_effort || "").toLowerCase() === "max",
  );

  if (webSearchEnabled) {
    if (!["LingoFusion", "LingoFusion Pro", "LingoFusion Ultra"].includes(name)) throw new Error("Terminology lookup is available on LingoFusion, Pro and Ultra.");
    const selected = resolveBackendModelRouting(name, { ...options, allow_web_search: false, web_search: false });
    return { ...selected, webSearch: true, webSearchCallFeeUsd: getWebSearchCallRateUsd() };
  }

  if (name === "LingoFusion Spark") {
    return {
      upstreamModel: "qwen/qwen3.7-flash",
      displayModel: "Qwen3.7 Flash",
      reasoning: "none" as const,
      reasoningEffort: "minimal" as const,
      webSearch: false,
      webSearchCallFeeUsd: 0,
    };
  }
  if (name === "LingoFusion Lite") {
    return {
      upstreamModel: "gpt-5.6-luna",
      displayModel: "GPT-5.6 Luna",
      reasoning: "none" as const,
      reasoningEffort: "none" as const,
      webSearch: false,
      webSearchCallFeeUsd: 0,
    };
  }
  if (name === "LingoFusion") {
    return {
      upstreamModel: "gpt-6-luna",
      displayModel: "GPT-6 Luna",
      reasoning: "none" as const,
      reasoningEffort: "none" as const,
      webSearch: false,
      webSearchCallFeeUsd: 0,
    };
  }
  if (name === "ExplainFusion" || name === "LingoFusion Explain") {
    return {
      upstreamModel: "gpt-6-luna",
      displayModel: "GPT-6 Luna",
      reasoning: "low" as const,
      reasoningEffort: "low" as const,
      webSearch: false,
      webSearchCallFeeUsd: 0,
    };
  }
  if (name === "LingoFusion Pro") {
    if (reasoningEnabled) {
      return {
        upstreamModel: "gpt-6.1-sol",
        displayModel: "GPT-6.1 Sol",
        reasoning: "medium" as const,
        reasoningEffort: "medium" as const,
        webSearch: false,
        webSearchCallFeeUsd: 0,
      };
    }
    return {
      upstreamModel: "gpt-6-sol",
      displayModel: "GPT-6 Sol",
      reasoning: undefined,
      reasoningEffort: undefined,
      webSearch: false,
      webSearchCallFeeUsd: 0,
    };
  }
  if (name === "LingoFusion Ultra") {
    return {
      upstreamModel: "gpt-6.3-astra",
      displayModel: "GPT-6.3 Astra",
      reasoning: "pro" as const,
      reasoningEffort: (maxEnabled ? "max" : "high") as "high" | "max",
      webSearch: false,
      webSearchCallFeeUsd: 0,
    };
  }
  return {
    upstreamModel: "gpt-6-luna",
    displayModel: "GPT-6 Luna",
    reasoning: undefined,
    reasoningEffort: undefined,
    webSearch: false,
    webSearchCallFeeUsd: 0,
  };
}

export function calculateGrossDeposit(depositAmountUsd: number) {
  const net = Number(depositAmountUsd);
  if (!Number.isFinite(net) || net < 1 || net > 50000) {
    throw new Error("Top-up amount must be between $1.00 and $50,000.00 USD.");
  }
  const total = ((net * 1.15) + 0.30) / 0.941;
  const grossAmountCents = Math.ceil(total * 100);
  const grossChargedUsd = Number((grossAmountCents / 100).toFixed(2));
  const estimatedStripeFeeUsd = Number((grossChargedUsd - net).toFixed(2));
  return {
    netDepositedUsd: Number(net.toFixed(2)),
    grossAmountCents,
    grossChargedUsd,
    estimatedStripeFeeUsd,
  };
}

export function calculateTokenCost(
  promptTokens: number,
  completionTokens: number,
  inputPerMillion: number,
  outputPerMillion: number,
  modelId?: string,
) {
  let p = Math.max(0, promptTokens);
  let c = Math.max(0, completionTokens);
  const cost = (p * (inputPerMillion / 1_000_000)) + (c * (outputPerMillion / 1_000_000));
  return Number(cost.toFixed(6));
}

function emptyUsage(): BrowserDashboard["usage"] {
  return {
    totalRequests: 0,
    successfulRequests: 0,
    failedRequests: 0,
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    words: 0,
    streamingRequests: 0,
    nonStreamingRequests: 0,
    totalSpend: 0,
    averageLatencyMs: 0,
  };
}

function createInitialState(): BrowserState {
  return {
    dashboard: {
      user: {
        id: "00000000-0000-4000-8000-000000000001",
        email: "developer@lingofusion.dev",
        balance_usd: 0.0,
        created_at: new Date().toISOString(),
      },
      modelPricing: defaultBrowserModelPricing,
      usageLedger: [],
      depositLedger: [],
      account: {
        paidBalance: 0.0,
        rewardBalance: 0,
        pendingCharges: 0,
        lifetimeSpend: 0,
        totalPaidCreditPurchased: 0.0,
        totalRewardCreditEarned: 0,
      },
      autoRecharge: {
        enabled: false,
        threshold: 10,
        amount: 50,
        monthlyLimit: 250,
        notify: true,
        paymentMethod: "Stripe Checkout",
      },
      projects: [
        {
          id: "proj_default",
          name: "Default Project",
          description: "Prepaid LLM Proxy & Playground workspace",
          status: "active",
          budgetMicroCents: 500 * 100_000_000,
          createdAt: new Date().toISOString(),
        },
      ],
      apiKeys: [],
      ledger: [],
      requestLogs: [],
      usage: emptyUsage(),
      models: textModelsByPricingMode.instant.map((model) => ({
        model: model.model,
        input: model.inputUsd,
        output: model.outputUsd,
      })),
    },
    secrets: {},
  };
}

function getUserStorageKey(userId: string) {
  if (!userId || userId === "00000000-0000-4000-8000-000000000001") {
    return storageKey;
  }
  return `lingofusion-browser-api-user-${userId}`;
}

const DEFAULT_API_KEY_SCOPES = ["Text translation", "Music generation", "Chat completions"];

function normalizeApiKey(raw: Partial<BrowserApiKey> & Record<string, unknown>, defaultProjectId = "proj_default"): BrowserApiKey {
  const keyPrefix = typeof raw.key_prefix === "string" && raw.key_prefix ? raw.key_prefix : undefined;
  const status = typeof raw.status === "string" && raw.status
    ? raw.status
    : raw.is_active === false
      ? "revoked"
      : "active";
  const scopes = Array.isArray(raw.scopes) && raw.scopes.length
    ? raw.scopes.map(String)
    : [...DEFAULT_API_KEY_SCOPES];
  const spendLimit = Number(raw.spendLimitMicroCents);
  return {
    id: String(raw.id || randomId("key")),
    name: String(raw.name || "Default API Key"),
    projectId: String(raw.projectId || defaultProjectId),
    masked: String(raw.masked || (keyPrefix ? `${keyPrefix.slice(0, 11)}••••••••` : "sk_live_••••••••")),
    ...(keyPrefix ? { key_prefix: keyPrefix } : {}),
    scopes,
    createdAt: String(raw.createdAt || new Date().toISOString()),
    expiresAt: raw.expiresAt ? String(raw.expiresAt) : null,
    spendLimitMicroCents: Number.isFinite(spendLimit) ? spendLimit : 0,
    status,
    is_active: raw.is_active !== false && status === "active",
  };
}

function normalizeApiKeys(keys: unknown, defaultProjectId = "proj_default"): BrowserApiKey[] {
  if (!Array.isArray(keys)) return [];
  return keys
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map((item) => normalizeApiKey(item, defaultProjectId));
}

function loadState(targetUserId?: string): BrowserState {
  const currentUser = getCurrentUser();
  const userId = targetUserId || currentUser.id;
  const key = getUserStorageKey(userId);
  try {
    const stored = window.localStorage.getItem(key);
    if (!stored) {
      const initial = createInitialState();
      initial.dashboard.user = {
        id: userId,
        email: targetUserId ? (targetUserId === currentUser.id ? currentUser.email : "user@lingofusion.dev") : currentUser.email,
        balance_usd: 0.0,
        created_at: currentUser.createdAt || new Date().toISOString(),
      };
      return initial;
    }
    const parsed = JSON.parse(stored) as BrowserState;
    parsed.dashboard.modelPricing = defaultBrowserModelPricing;
    parsed.dashboard.models = textModelsByPricingMode.instant.map((model) => ({
      model: model.model,
      input: model.inputUsd,
      output: model.outputUsd,
    }));
    if (!parsed.dashboard.usageLedger) parsed.dashboard.usageLedger = [];
    if (!parsed.dashboard.depositLedger) parsed.dashboard.depositLedger = [];
    const defaultProjectId = parsed.dashboard.projects?.[0]?.id || "proj_default";
    parsed.dashboard.apiKeys = normalizeApiKeys(parsed.dashboard.apiKeys, defaultProjectId);
    if (!parsed.dashboard.user || parsed.dashboard.user.id !== userId) {
      parsed.dashboard.user = {
        id: userId,
        email: currentUser.email,
        balance_usd: parsed.dashboard.account?.paidBalance ?? 0,
        created_at: currentUser.createdAt || new Date().toISOString(),
      };
    }
    return parsed;
  } catch {
    return createInitialState();
  }
}

function saveState(state: BrowserState, targetUserId?: string) {
  const userId = targetUserId || state.dashboard.user?.id || getCurrentUser().id;
  const key = getUserStorageKey(userId);
  window.localStorage.setItem(key, JSON.stringify(state));
}

function randomId(prefix: string) {
  const random = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}_${random.replace(/-/g, "").slice(0, 16)}`;
}

function createSecret() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return `sk_live_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function maskSecret(secret: string) {
  return `${secret.slice(0, 11)}••••••••${secret.slice(-4).toUpperCase()}`;
}

function requestBody(options?: RequestInit) {
  if (!options?.body || typeof options.body !== "string") return {};
  return JSON.parse(options.body) as Record<string, unknown>;
}

function requestSecret(options?: RequestInit) {
  return new Headers(options?.headers).get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
}

function getAuthBearer(options?: RequestInit, state?: BrowserState, fallbackKey?: string): string {
  const explicit = requestSecret(options) || fallbackKey;
  if (explicit) return explicit;
  const user = getCurrentUser();
  if (user?.sessionToken) return user.sessionToken;
  if (state?.secrets) {
    const activeKeyId = state.dashboard?.apiKeys?.find((k) => k.status === "active")?.id;
    if (activeKeyId && state.secrets[activeKeyId]) {
      return state.secrets[activeKeyId];
    }
    const anySecret = Object.values(state.secrets).find((s) => typeof s === "string" && s.startsWith("sk_live_"));
    if (anySecret) return anySecret;
  }
  return "";
}

function recalculateUsage(dashboard: BrowserDashboard) {
  const usage = dashboard.requestLogs.reduce((total, log) => {
    total.totalRequests += 1;
    total.successfulRequests += log.status < 400 ? 1 : 0;
    total.failedRequests += log.status >= 400 ? 1 : 0;
    total.inputTokens += log.inputTokens;
    total.outputTokens += log.outputTokens;
    total.reasoningTokens += log.reasoningTokens || 0;
    total.words += log.words;
    total.streamingRequests += log.streaming ? 1 : 0;
    total.nonStreamingRequests += log.streaming ? 0 : 1;
    total.totalSpend += log.cost;
    total.averageLatencyMs += log.latencyMs;
    return total;
  }, emptyUsage());
  usage.totalTokens = dashboard.requestLogs.reduce((total, log) => total + (log.totalTokens ?? log.inputTokens + log.outputTokens), 0);
  usage.averageLatencyMs = usage.totalRequests ? Math.round(usage.averageLatencyMs / usage.totalRequests) : 0;
  dashboard.usage = usage;
}

function fail(message: string): never {
  throw new Error(message);
}

function authorize(state: BrowserState, options?: RequestInit) {
  const secret = requestSecret(options);
  if (!secret) fail("missing_api_key");
  const keyId = Object.keys(state.secrets).find((id) => state.secrets[id] === secret);
  const key = state.dashboard.apiKeys.find((candidate) => candidate.id === keyId && candidate.status === "active");
  if (!key) fail("invalid_api_key");
  const project = state.dashboard.projects.find((candidate) => candidate.id === key.projectId && candidate.status === "active") || state.dashboard.projects[0];
  if (!project) fail("project_not_active");
  return { key, project };
}

function tokenEstimate(text: unknown) {
  return countTokens(text);
}

function translatePhrase(input: string, fromLanguage: string, toLanguage: string, modelId = "LingoFusion") {
  const normalizedInput = input.trim().toLowerCase().replace(/\s+/g, " ");
  const key = `${fromLanguage.toLowerCase()}:${toLanguage.toLowerCase()}:${normalizedInput}`;
  const phrases: Record<string, string> = {
    "english:french:hello": "Bonjour",
    "english:french:hello, how are you?": "Bonjour, comment allez-vous ?",
    "english:french:how are you?": "Comment allez-vous ?",
    "english:french:good morning": "Bonjour",
    "english:french:thank you": "Merci",
    "english:french:thank you very much": "Merci beaucoup",
    "english:french:welcome": "Bienvenue",
    "english:french:yes": "Oui",
    "english:french:no": "Non",
    "english:french:goodbye": "Au revoir",
    "english:french:i love this": "J’adore ça.",
    "english:spanish:hello": "Hola",
    "english:spanish:hello, how are you?": "Hola, ¿cómo estás?",
    "english:spanish:how are you?": "¿Cómo estás?",
    "english:spanish:good morning": "Buenos días",
    "english:spanish:thank you": "Gracias",
    "english:spanish:yes": "Sí",
    "english:spanish:no": "No",
    "english:spanish:goodbye": "Adiós",
    "english:german:hello": "Hallo",
    "english:german:hello, how are you?": "Hallo, wie geht es dir?",
    "english:german:how are you?": "Wie geht es dir?",
    "english:german:good morning": "Guten Morgen",
    "english:german:thank you": "Danke",
    "english:german:yes": "Ja",
    "english:german:no": "Nein",
    "english:german:goodbye": "Auf Wiedersehen",
  };

  if (phrases[key]) {
    if (modelId === "ExplainFusion" || modelId === "LingoFusion Explain") {
      return `${phrases[key]}\n\n— Literal & Contextual Note (${fromLanguage} → ${toLanguage}): Natural idiomatic rendering produced by ${modelId}.`;
    }
    return phrases[key];
  }

  const targetLower = toLanguage.toLowerCase();
  const dictionaryMap: Record<string, string> = {
    french: `Traduction (${modelId}) : « ${input.trim()} »`,
    spanish: `Traducción (${modelId}): "${input.trim()}"`,
    german: `Übersetzung (${modelId}): „${input.trim()}“`,
    italian: `Traduzione (${modelId}): "${input.trim()}"`,
    portuguese: `Tradução (${modelId}): "${input.trim()}"`,
    japanese: `翻訳 (${modelId}): 「${input.trim()}」`,
    chinese: `翻译 (${modelId})：“${input.trim()}”`,
  };
  return dictionaryMap[targetLower] ?? `[${toLanguage} — ${modelId}] ${input.trim()}`;
}

function applyCharge(state: BrowserState, cost: number) {
  const account = state.dashboard.account;
  if (account.unlimitedBalance) return;
  if (account.paidBalance + account.rewardBalance < cost || account.paidBalance + account.rewardBalance <= 0) {
    fail("Insufficient balance. Please deposit credits.");
  }
  const rewardCharge = Math.min(account.rewardBalance, cost);
  const paidCharge = cost - rewardCharge;
  account.rewardBalance = Number((account.rewardBalance - rewardCharge).toFixed(6));
  account.paidBalance = Number((account.paidBalance - paidCharge).toFixed(6));
  account.lifetimeSpend = Number((account.lifetimeSpend + paidCharge).toFixed(6));
  if (state.dashboard.user) {
    state.dashboard.user.balance_usd = account.paidBalance;
  }
  syncCloudBalanceUpdate(account.paidBalance, -paidCharge);


}

function logRequest(state: BrowserState, log: BrowserRequestLog) {
  state.dashboard.requestLogs.unshift(log);
  recalculateUsage(state.dashboard);
}

function createChargeEntry(state: BrowserState, amount: number, description: string) {
  state.dashboard.ledger.unshift({
    id: randomId("ch"),
    type: state.dashboard.account.unlimitedBalance ? "complimentary_usage" : "api_usage_charge",
    amount: state.dashboard.account.unlimitedBalance ? 0 : -amount,
    description,
    status: "succeeded",
    createdAt: new Date().toISOString(),
  });
}

export const DEFAULT_EDGE_GATEWAY_URL = String(
  import.meta.env.VITE_LINGOFUSION_GATEWAY_URL ||
    import.meta.env.VITE_LINGOFUSION_API_URL ||
    "https://lingofusion-gateway.lingofusion-api.workers.dev",
).replace(/\/$/, "");

export async function syncCloudBalance(targetEmail?: string, targetUserId?: string): Promise<number | null> {
  const currentUser = getCurrentUser();
  const email = (targetEmail || currentUser.email || "").trim().toLowerCase();
  const userId = targetUserId || currentUser.id;
  if (!email || email === "developer@lingofusion.dev") return null;

  try {
    const res = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/user/balance?email=${encodeURIComponent(email)}&userId=${encodeURIComponent(userId)}`, {
      headers: currentUser.sessionToken ? { Authorization: `Bearer ${currentUser.sessionToken}` } : {},
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (getCurrentUser().id !== currentUser.id || userId !== currentUser.id) return null;
    if (typeof data.balance_usd === "number") {
      const state = loadState(userId);
      state.dashboard.account.paidBalance = data.balance_usd;
      state.dashboard.account.unlimitedBalance = data.unlimited_balance === true;
      if (state.dashboard.user) {
        state.dashboard.user.balance_usd = data.balance_usd;
      }
      saveState(state, userId);
      window.dispatchEvent(new CustomEvent("lingofusion-balance-status", { detail: { userId, unlimited: data.unlimited_balance === true } }));
      return data.balance_usd;
    }
  } catch {
    // Offline fallback
  }
  return null;
}

export function syncCloudBalanceUpdate(newBalance: number, deltaUsd?: number) {
  const currentUser = getCurrentUser();
  const email = (currentUser.email || "").trim().toLowerCase();
  if (!email || email === "developer@lingofusion.dev") return;
  void fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/user/balance`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
      ...(currentUser.sessionToken ? { Authorization: `Bearer ${currentUser.sessionToken}` } : {}),
    },
    body: JSON.stringify({
      email,
      userId: currentUser.id,
      delta_usd: deltaUsd,
    }),
  }).catch(() => {});
}

function decodeUpstreamGateway() {
  return {
    endpoint: `${DEFAULT_EDGE_GATEWAY_URL}/api/playground/chat`,
    editsEndpoint: `${DEFAULT_EDGE_GATEWAY_URL}/api/playground/image`,
  };
}

function buildBrowserTranslationPrompt(fromLanguage: string, toLanguage: string, modelId: string, tone?: string) {
  return buildModelSystemPrompt({
    modelName: modelId,
    fromLanguage,
    toLanguage,
    tone,
  });
}

export async function textOperationId(body: Record<string, any>): Promise<string> {
  if (body.idempotency_key) return String(body.idempotency_key);
  const signature = JSON.stringify({ model: body.model, messages: body.messages,
    from: body.from_language, to: body.to_language, tone: body.tone,
    mode: body.pricing_mode, persistent: body.persistent, reasoning: body.reasoning, reasoning_effort: body.reasoning_effort,
    reasoning_enabled: body.reasoning_enabled, max: body.max, max_reasoning: body.max_reasoning,
    temperature: body.temperature, allow_web_search: body.allow_web_search, web_search: body.web_search, stream: body.stream,
    max_completion_tokens: body.max_completion_tokens ?? 512,
    input: body.input, context: body.context, glossary: body.glossary, accuracy_requirements: body.accuracy_requirements });
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(signature));
  const hash = Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, "0")).join("");
  const key = `lf-pending-text:${getCurrentUser().id}:${hash}`;
  const previous = sessionStorage.getItem(key);
  if (previous) return previous;
  const id = crypto.randomUUID();
  sessionStorage.setItem(key, id);
  return id;
}

export function clearTextOperation(operationId: string) {
  const prefix = `lf-pending-text:${getCurrentUser().id}:`;
  for (const key of Object.keys(sessionStorage)) {
    if (key.startsWith(prefix) && sessionStorage.getItem(key) === operationId) sessionStorage.removeItem(key);
  }
}

export function pendingTextOperations(): string[] {
  const prefix = `lf-pending-text:${getCurrentUser().id}:`;
  return Object.keys(sessionStorage).filter(key => key.startsWith(prefix))
    .map(key => sessionStorage.getItem(key)).filter((id): id is string => Boolean(id));
}

async function runChatCompletionBrowser(state: BrowserState, options?: RequestInit, source: "api" | "playground" = "playground") {
  const started = Date.now();
  let keyId: string | null = null;
  let projectId = state.dashboard.projects[0]?.id || "proj_default";

  if (source === "api") {
    const auth = authorize(state, options);
    keyId = auth.key.id;
    projectId = auth.project.id;
  }

  if (!state.dashboard.account.unlimitedBalance && (state.dashboard.user?.balance_usd ?? state.dashboard.account.paidBalance) <= 0) {
    fail("Insufficient balance. Please deposit credits.");
  }

  const body = requestBody(options);
  const rawModelId = String(body.model || "LingoFusion");
  const normalizedModelId = rawModelId.toLowerCase() === "lingofusion explain" ? "ExplainFusion" : rawModelId;
  const modelPricing = defaultBrowserModelPricing.find(
    (m) => m.model_id.toLowerCase() === normalizedModelId.toLowerCase()
  ) ?? defaultBrowserModelPricing[2];

  const routing = resolveBackendModelRouting(modelPricing.model_id, {
    reasoning: body.reasoning as boolean | string | undefined,
    reasoning_enabled: Boolean(body.reasoning_enabled),
    reasoning_effort: typeof body.reasoning_effort === "string" ? body.reasoning_effort : undefined,
    max: Boolean(body.max),
    max_reasoning: Boolean(body.max_reasoning),
    allow_web_search: Boolean(body.allow_web_search),
    web_search: Boolean(body.web_search),
  });

  const messages = Array.isArray(body.messages) ? body.messages as Array<{ role: string; content: string }> : [];
  const lastUser = String(messages.filter((m) => m.role === "user").pop()?.content || body.input || "Hello, how are you?").trim();
  const fromLanguage = String(body.from_language || "English");
  const toLanguage = String(body.to_language || "French");

  let promptTokens = tokenEstimate(lastUser);
  let replyText = "";
  let completionTokens = 0;
  let webSearchSources: Array<{url:string;title:string}> = [];
  let serverSettlement: { cost_usd: number; balance_usd: number; service_fee_usd: number } | null = null;

  // Attempt live behind-the-scenes model call via secure edge gateway
  try {
    const { endpoint } = decodeUpstreamGateway();
    const effort = routing.reasoningEffort === "max" ? "xhigh" : routing.reasoningEffort;
    const pricingMode = String(body.pricing_mode || "default").toLowerCase();
    const isUltrafast = pricingMode === "ultrafast" && ["LingoFusion Pro", "LingoFusion Ultra"].includes(modelPricing.model_id);
    const isFast = pricingMode === "fast" && ["LingoFusion Lite", "LingoFusion", "LingoFusion Pro", "LingoFusion Ultra"].includes(modelPricing.model_id);
    const serviceTier = isUltrafast ? "ultrafast" : isFast ? "fast" : undefined;
    const authToken = getAuthBearer(options, state);

    const upstreamRes = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-LingoFusion-Client-Token": "lf_play_secure_649f7",
        "X-LingoFusion-Billing-Version": "full-input-tokens-v2",
        "Idempotency-Key": await textOperationId(body),
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({
        // Send the product ID so the gateway can select its authoritative
        // prompt, provider route, and price. Provider IDs bypass that mapping.
        model: modelPricing.model_id,
        from_language: fromLanguage,
        to_language: toLanguage,
        tone: body.tone,
        pricing_mode: body.pricing_mode,
        max_completion_tokens: body.max_completion_tokens ?? 512,
        max_cost_usd: body.max_cost_usd,
        allow_web_search: routing.webSearch,
        messages: [
          {
            role: "system",
            content: buildBrowserTranslationPrompt(
              fromLanguage,
              toLanguage,
              modelPricing.model_id,
              body.tone as string | undefined,
            ),
          },
          {
            role: "user",
            content: lastUser,
          },
        ],
        ...(body.persistent === true ? { persistent: true } : effort ? { reasoning_effort: effort } : {}),
        ...(["LingoFusion", "LingoFusion Lite"].includes(modelPricing.model_id) && !routing.webSearch && Number.isFinite(Number(body.temperature))
          ? { temperature: Math.min(2, Math.max(0, Number(body.temperature))) }
          : {}),
        ...(serviceTier ? { service_tier: serviceTier } : {}),
        stream: false,
      }),
    });

    if (upstreamRes.ok) {
      const upstreamData = await upstreamRes.json();
      const content = String(upstreamData.choices?.[0]?.message?.content || "").trim();
      if (content) {
        replyText = content;
        const reportedPromptTokens = Number(upstreamData.usage?.prompt_tokens);
        // Full server input is billable, including built-in instructions.
        // Never replace the authoritative receipt with a customer-text estimate.
        if (!Number.isSafeInteger(reportedPromptTokens) || reportedPromptTokens < 0) fail("Server input usage missing");
        promptTokens = reportedPromptTokens;
        completionTokens = Number(upstreamData.usage?.completion_tokens) || Math.max(1, tokenEstimate(replyText));
        if (!Number.isFinite(upstreamData.cost_usd) || !Number.isFinite(upstreamData.balance_usd)) fail("Server billing receipt missing");
        webSearchSources = upstreamData.web_search_sources || [];
        serverSettlement = { cost_usd: upstreamData.cost_usd, balance_usd: upstreamData.balance_usd, service_fee_usd: upstreamData.service_fee_usd || 0 };
        if (typeof upstreamData.operation_id === "string") clearTextOperation(upstreamData.operation_id);
      }
    } else {
      const errorData = (await upstreamRes.json().catch(() => ({}))) as Record<string, any>;
      const upstreamMsg =
        errorData?.error?.message ||
        (typeof errorData?.error === "string" && errorData.error ? `${errorData.error}: ${errorData.message || ""}` : "") ||
        errorData?.message ||
        `Translation upstream returned HTTP ${upstreamRes.status}`;
      console.error("Translation upstream error:", upstreamRes.status, upstreamMsg);
      throw new Error(upstreamMsg.trim() || `Translation upstream returned HTTP ${upstreamRes.status}`);
    }
  } catch (err) {
    if (err instanceof Error && err.message && !err.message.includes("Failed to fetch")) {
      throw err;
    }
    // Fallback to deterministic local translation if completely offline
  }

  if (!replyText) {
    replyText = translatePhrase(lastUser, fromLanguage, toLanguage, modelPricing.model_id);
    completionTokens = Math.max(1, tokenEstimate(replyText));
  }

  const pricingMode = String(body.pricing_mode || "default").toLowerCase();
  const priceMultiplier = pricingMode === "ultrafast" ? 6 : pricingMode === "fast" ? 1.5 : 1;
  const tokenCostUsd = calculateTokenCost(
    promptTokens,
    completionTokens,
    modelPricing.input_per_million * priceMultiplier,
    modelPricing.output_per_million * priceMultiplier,
    modelPricing.model_id,
  );
  if (!serverSettlement) fail("Translation was not settled by the server. Please retry with the same request ID.");
  const costUsd = serverSettlement.cost_usd;
  state.dashboard.account.paidBalance = serverSettlement.balance_usd;
  if (!state.dashboard.account.unlimitedBalance) state.dashboard.account.lifetimeSpend = Number((state.dashboard.account.lifetimeSpend + costUsd).toFixed(6));
  if (state.dashboard.user) state.dashboard.user.balance_usd = serverSettlement.balance_usd;
  const requestId = `chatcmpl-${randomId("browser")}`;
  const now = new Date().toISOString();

  state.dashboard.usageLedger?.unshift({
    id: randomId("ulg"),
    user_id: state.dashboard.user?.id || "00000000-0000-4000-8000-000000000001",
    api_key_id: keyId,
    model_id: modelPricing.model_id,
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    cost_usd: costUsd,
    source,
    created_at: now,
  });

  createChargeEntry(state, costUsd, `${modelPricing.model_id}${routing.webSearch ? " + Web Search" : ""} (${promptTokens} in / ${completionTokens} out) via ${source}`);
  logRequest(state, {
    id: requestId,
    timestamp: now,
    projectId,
    keyId: keyId || "playground_session",
    endpoint: source === "api" ? "/v1/chat/completions" : "/api/playground/chat",
    model: modelPricing.model_id,
    feature: routing.webSearch ? "Web search translation" : "Chat completions",
    status: 200,
    inputTokens: promptTokens,
    outputTokens: completionTokens,
    reasoningTokens: 0,
    totalTokens: promptTokens + completionTokens,
    words: replyText.split(/\s+/).length,
    cost: costUsd,
    latencyMs: Math.max(20, Date.now() - started),
    errorCode: "",
    streaming: Boolean(body.stream),
  });

  return {
    id: requestId,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: modelPricing.model_id,
    provider: modelPricing.provider,
    upstream_model: routing.upstreamModel,
    upstream_display_model: routing.displayModel,
    web_search_sources: webSearchSources,
    allow_web_search: routing.webSearch,
    ...(routing.reasoning ? { reasoning: routing.reasoning } : {}),
    ...(routing.reasoningEffort ? { reasoning_effort: routing.reasoningEffort } : {}),
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content: replyText,
        },
        finish_reason: "stop",
      },
    ],
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
      cost_usd: costUsd,
      service_fee_usd: serverSettlement.service_fee_usd,
      balance_usd: state.dashboard.user?.balance_usd ?? state.dashboard.account.paidBalance,
    },
  };
}

export function recordBrowserStreamUsage({
  modelId,
  promptTokens,
  completionTokens,
  costUsd,
  source = "playground",
  balanceUsd,
  operationId,
}: {
  modelId: string;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  source?: "api" | "playground";
  balanceUsd?: number;
  operationId?: string;
}): number {
  const state = loadState();
  if (!Number.isFinite(balanceUsd)) fail("Server billing receipt missing");
  state.dashboard.account.paidBalance = balanceUsd!;
  if (!state.dashboard.account.unlimitedBalance) state.dashboard.account.lifetimeSpend = Number((state.dashboard.account.lifetimeSpend + costUsd).toFixed(6));
  if (state.dashboard.user) state.dashboard.user.balance_usd = balanceUsd!;
  if (operationId) clearTextOperation(operationId);
  const now = new Date().toISOString();
  state.dashboard.usageLedger?.unshift({
    id: randomId("ulg"),
    user_id: state.dashboard.user?.id || "00000000-0000-4000-8000-000000000001",
    api_key_id: null,
    model_id: modelId,
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    cost_usd: costUsd,
    source,
    created_at: now,
  });
  createChargeEntry(
    state,
    costUsd,
    `${modelId} (${promptTokens} in / ${completionTokens} out) via ${source}`,
  );
  logRequest(state, {
    id: `chatcmpl-${randomId("browser")}`,
    timestamp: now,
    projectId: state.dashboard.projects[0]?.id || "proj_default",
    keyId: "playground_session",
    endpoint: source === "api" ? "/v1/chat/completions" : "/api/playground/chat",
    model: modelId,
    feature: "Chat completions (streaming)",
    status: 200,
    inputTokens: promptTokens,
    outputTokens: completionTokens,
    reasoningTokens: 0,
    totalTokens: promptTokens + completionTokens,
    words: 0,
    cost: costUsd,
    latencyMs: 120,
    errorCode: "",
    streaming: true,
  });
  saveState(state);
  return state.dashboard.user?.balance_usd ?? state.dashboard.account.paidBalance;
}

export function recordBrowserTranscriptionUsage(receipt: {
  model: string; operation_id: string; duration_seconds: number; cost_usd: number; balance_usd: number;
}): void {
  const state = loadState();
  if (!Number.isFinite(receipt.balance_usd) || !Number.isFinite(receipt.cost_usd)) fail("Server billing receipt missing");
  state.dashboard.account.paidBalance = receipt.balance_usd;
  if (state.dashboard.user) state.dashboard.user.balance_usd = receipt.balance_usd;
  const id = `transcription-${receipt.operation_id}`;
  // A recovered receipt updates the authoritative balance without counting usage twice.
  if (!state.dashboard.requestLogs.some(log => log.id === id) && receipt.duration_seconds > 0) {
    if (!state.dashboard.account.unlimitedBalance) state.dashboard.account.lifetimeSpend = Number((state.dashboard.account.lifetimeSpend + receipt.cost_usd).toFixed(6));
    const now = new Date().toISOString();
    state.dashboard.usageLedger?.unshift({ id, user_id: state.dashboard.user?.id || "", api_key_id: null,
      model_id: receipt.model, prompt_tokens: 0, completion_tokens: 0, cost_usd: receipt.cost_usd, source: "playground", created_at: now });
    createChargeEntry(state, receipt.cost_usd, `${receipt.model} (${receipt.duration_seconds.toFixed(1)}s) via playground`);
    logRequest(state, { id, timestamp: now, projectId: state.dashboard.projects[0]?.id || "proj_default",
      keyId: "playground_session", endpoint: "/api/transcription", model: receipt.model, feature: "Transcription",
      status: 200, inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0, words: 0,
      cost: receipt.cost_usd, latencyMs: 0, errorCode: "", streaming: receipt.model === "LingoFusion Live Transcribe" });
  }
  saveState(state);
}

export function recordBrowserMusicUsage({
  modelId,
  costUsd = 0.10,
  durationSeconds = 60,
  prompt = "",
  source = "playground",
}: {
  modelId: string;
  costUsd?: number;
  durationSeconds?: number;
  prompt?: string;
  source?: "api" | "playground";
}): number {
  const state = loadState();
  applyCharge(state, costUsd);
  const now = new Date().toISOString();
  state.dashboard.usageLedger?.unshift({
    id: randomId("ulg"),
    user_id: state.dashboard.user?.id || "00000000-0000-4000-8000-000000000001",
    api_key_id: null,
    model_id: modelId,
    prompt_tokens: 0,
    completion_tokens: 0,
    cost_usd: costUsd,
    source,
    created_at: now,
  });
  createChargeEntry(
    state,
    costUsd,
    `${modelId} (${durationSeconds}s) via ${source}`,
  );
  logRequest(state, {
    id: `music-${randomId("browser")}`,
    timestamp: now,
    projectId: state.dashboard.projects[0]?.id || "proj_default",
    keyId: "playground_session",
    endpoint: source === "api" ? "/v1/music" : "/api/playground/music",
    model: modelId,
    feature: "Music generation",
    status: 200,
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    words: prompt.split(/\s+/).length,
    cost: costUsd,
    latencyMs: 120,
    errorCode: "",
    streaming: false,
  });
  saveState(state);
  return state.dashboard.user?.balance_usd ?? state.dashboard.account.paidBalance;
}

export async function streamChatCompletionBrowser(
  body: Record<string, any>,
  signal?: AbortSignal,
): Promise<Response> {
  const state = loadState();
  if (!state.dashboard.account.unlimitedBalance && (state.dashboard.user?.balance_usd ?? state.dashboard.account.paidBalance) <= 0) {
    fail("Insufficient balance. Please deposit credits.");
  }

  const rawModelId = String(body.model || "LingoFusion");
  const normalizedModelId =
    rawModelId.toLowerCase() === "lingofusion explain" ? "ExplainFusion" : rawModelId;
  const modelPricing =
    defaultBrowserModelPricing.find(
      (m) => m.model_id.toLowerCase() === normalizedModelId.toLowerCase(),
    ) ?? defaultBrowserModelPricing[2];

  const routing = resolveBackendModelRouting(modelPricing.model_id, {
    reasoning: body.reasoning as boolean | string | undefined,
    reasoning_enabled: Boolean(body.reasoning_enabled),
    reasoning_effort: typeof body.reasoning_effort === "string" ? body.reasoning_effort : undefined,
    max: Boolean(body.max),
    max_reasoning: Boolean(body.max_reasoning),
    allow_web_search: Boolean(body.allow_web_search),
    web_search: Boolean(body.web_search),
  });

  const messages = Array.isArray(body.messages)
    ? (body.messages as Array<{ role: string; content: string }>)
    : [];
  const lastUser = String(
    messages.filter((m) => m.role === "user").pop()?.content ||
      body.input ||
      "Hello, how are you?",
  ).trim();
  const fromLanguage = String(body.from_language || "English");
  const toLanguage = String(body.to_language || "French");

  const { endpoint } = decodeUpstreamGateway();
  const effort = routing.reasoningEffort === "max" ? "xhigh" : routing.reasoningEffort;
  const pricingMode = String(body.pricing_mode || "default").toLowerCase();
  const isUltrafast = pricingMode === "ultrafast" && ["LingoFusion Pro", "LingoFusion Ultra"].includes(modelPricing.model_id);
  const isFast = pricingMode === "fast" && ["LingoFusion Lite", "LingoFusion", "LingoFusion Pro", "LingoFusion Ultra"].includes(modelPricing.model_id);
  const serviceTier = isUltrafast ? "ultrafast" : isFast ? "fast" : undefined;
  const authToken = getAuthBearer(undefined, state, typeof body.apiKey === "string" ? body.apiKey : typeof body.api_key === "string" ? body.api_key : undefined);

  const upstreamRes = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-LingoFusion-Client-Token": "lf_play_secure_649f7",
      "X-LingoFusion-Billing-Version": "full-input-tokens-v2",
      "Idempotency-Key": await textOperationId(body),
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    body: JSON.stringify({
      model: modelPricing.model_id,
      from_language: fromLanguage,
      to_language: toLanguage,
      tone: body.tone,
      pricing_mode: body.pricing_mode,
      max_completion_tokens: body.max_completion_tokens ?? 512,
      max_cost_usd: body.max_cost_usd,
        allow_web_search: routing.webSearch,
      messages: [
        {
          role: "system",
          content: buildBrowserTranslationPrompt(
            fromLanguage,
            toLanguage,
            modelPricing.model_id,
            body.tone as string | undefined,
          ),
        },
        {
          role: "user",
          content: lastUser,
        },
      ],
      stream: true,
      stream_options: { include_usage: true },
      ...(body.persistent === true ? { persistent: true } : effort ? { reasoning_effort: effort } : {}),
      ...(["LingoFusion", "LingoFusion Lite"].includes(modelPricing.model_id) && !routing.webSearch && Number.isFinite(Number(body.temperature))
        ? { temperature: Math.min(2, Math.max(0, Number(body.temperature))) }
        : {}),
      ...(serviceTier ? { service_tier: serviceTier } : {}),
    }),
    signal,
  });

  if (!upstreamRes.ok) {
    const errorData = (await upstreamRes.json().catch(() => ({}))) as Record<string, any>;
    const upstreamMsg =
      errorData?.error?.message ||
      (typeof errorData?.error === "string" && errorData.error ? `${errorData.error}: ${errorData.message || ""}` : "") ||
      errorData?.message ||
      `Translation upstream returned HTTP ${upstreamRes.status}`;
    throw new Error(upstreamMsg.trim() || `Translation upstream returned HTTP ${upstreamRes.status}`);
  }

  return upstreamRes;
}

async function runImageTranslationBrowser(
  state: BrowserState,
  options?: RequestInit,
  source: "api" | "playground" = "playground",
) {
  const started = Date.now();
  if (!state.dashboard.account.unlimitedBalance && (state.dashboard.user?.balance_usd ?? state.dashboard.account.paidBalance) <= 0) {
    fail("Insufficient balance. Please deposit credits.");
  }

  const body = requestBody(options);
  const model = resolveImageModel(String(body.model || ""), String(body.resolution || ""));
  const fromLanguage = String(body.from_language || "English") || "English";
  const toLanguage = String(body.to_language || "French") || "French";

  const inlineImage = typeof body.image === "string" ? body.image : "";
  const imageUrl = typeof body.image_url === "string" ? body.image_url : "";

  let blob: Blob | null = null;
  try {
    if (inlineImage.startsWith("data:")) {
      blob = await (await fetch(inlineImage)).blob();
    } else if (/^https?:\/\//i.test(imageUrl)) {
      blob = await (await fetch(imageUrl)).blob();
    } else if (/^https?:\/\//i.test(inlineImage)) {
      blob = await (await fetch(inlineImage)).blob();
    }
  } catch {
    blob = null;
  }
  if (!blob) fail("Could not read the supplied image.");

  const { editsEndpoint } = decodeUpstreamGateway();
  const prompt = buildImageTranslationInstruction({ fromLanguage, toLanguage });
  const size = model.resolution === "4k" ? "3840x2160" : "1024x1024";
  const quality = model.quality || (model.resolution === "4k" ? "max" : "high");

  const form = new FormData();
  form.append("model", model.upstreamModel);
  form.append("prompt", prompt);
  form.append("size", size);
  form.append("quality", quality);
  form.append("n", "1");
  form.append("image", blob, "source.png");

  const authToken = getAuthBearer(options, state);
  const upstreamRes = await fetch(editsEndpoint, {
    method: "POST",
    headers: {
      "X-LingoFusion-Client-Token": "lf_play_secure_649f7",
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    body: form,
  });

  if (!upstreamRes.ok) {
    const errorData = (await upstreamRes.json().catch(() => ({}))) as Record<string, any>;
    const upstreamMsg =
      errorData?.error?.message ||
      (typeof errorData?.error === "string" && errorData.error ? `${errorData.error}: ${errorData.message || ""}` : "") ||
      errorData?.message ||
      `Image upstream returned HTTP ${upstreamRes.status}`;
    throw new Error(upstreamMsg.trim() || `Image upstream returned HTTP ${upstreamRes.status}`);
  }

  const payload = (await upstreamRes.json()) as Record<string, any>;
  const first = Array.isArray(payload?.data) ? payload.data[0] : null;
  const imageResult = first?.b64_json
    ? `data:image/png;base64,${first.b64_json}`
    : String(first?.url || "");
  if (!imageResult) fail("The image provider returned no image.");

  const usage = payload?.usage && typeof payload.usage === "object" ? payload.usage : {};
  const systemPromptTokens = countTokens(prompt);
  const rawInputTokens = Number(usage.input_tokens) || Number(usage.prompt_tokens) || 0;
  // Stop users from paying for internal system prompt:
  // Upstream returns combined prompt text + image tokens; we absorb the system prompt
  // so the user is only billed for their actual image tokens.
  const promptTokens = Math.max(0, rawInputTokens - systemPromptTokens);
  const completionTokens = Number(usage.output_tokens) || Number(usage.completion_tokens) || 0;
  const costUsd = calculateTokenCost(
    promptTokens,
    completionTokens,
    model.inputUsd,
    model.outputUsd,
  );

  applyCharge(state, costUsd);
  const requestId = `img-${randomId("browser")}`;
  const now = new Date().toISOString();

  state.dashboard.usageLedger?.unshift({
    id: randomId("ulg"),
    user_id: state.dashboard.user?.id || "00000000-0000-4000-8000-000000000001",
    api_key_id: null,
    model_id: model.label,
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    cost_usd: costUsd,
    source,
    created_at: now,
  });
  createChargeEntry(
    state,
    costUsd,
    `${model.label} image translation (${promptTokens} in / ${completionTokens} out, ${systemPromptTokens} system absorbed) via ${source}`,
  );
  logRequest(state, {
    id: requestId,
    timestamp: now,
    projectId: state.dashboard.projects[0]?.id || "proj_default",
    keyId: "playground_session",
    endpoint: "/api/playground/image",
    model: model.label,
    feature: "Image translation",
    status: 200,
    inputTokens: promptTokens,
    outputTokens: completionTokens,
    reasoningTokens: 0,
    totalTokens: promptTokens + completionTokens,
    words: 0,
    cost: costUsd,
    latencyMs: Math.max(20, Date.now() - started),
    errorCode: "",
    streaming: false,
  });

  return {
    id: requestId,
    object: "image.translation",
    model: model.model,
    label: model.label,
    resolution: model.resolution,
    provider: "lingofusion",
    from_language: fromLanguage,
    to_language: toLanguage,
    image: imageResult,
    image_mime_type: first?.b64_json ? "image/png" : undefined,
    usage: {
      prompt_tokens: promptTokens,
      system_tokens_absorbed: systemPromptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
      cost_usd: costUsd,
      balance_usd: state.dashboard.user?.balance_usd ?? state.dashboard.account.paidBalance,
    },
  };
}

async function runTranslation(state: BrowserState, options?: RequestInit) {
  const { key } = authorize(state, options);
  if (!key.scopes.includes("Text translation")) fail("missing_scope");
  const body = requestBody(options);
  const mode: TextPricingMode = body.pricing_mode === "batch" ? "batch" : body.pricing_mode === "fast" ? "fast" : body.pricing_mode === "ultrafast" ? "ultrafast" : "instant";
  const model = textModelsByPricingMode[mode].find(candidate => candidate.model === body.model);
  if (!model) fail("unsupported_model");
  const input = String(body.input || "").trim();
  if (!input || !body.from_language || !body.to_language) fail("invalid_request");
  if (model.local) {
    const output = translatePhrase(input, String(body.from_language), String(body.to_language), model.model);
    return { id: randomId("local"), model: model.model, output_text: output, usage: {
      input_tokens: countTokens(input), output_tokens: countTokens(output), cost_usd: 0,
    } };
  }
  const result = await runChatCompletionBrowser(state, { ...options, body: JSON.stringify({ ...body,
    messages: [{ role: "user", content: input }], stream: false,
  }) }, "api");
  return { id: result.id, model: result.model, output_text: result.choices[0].message.content,
    pricing_mode: body.pricing_mode || "default", stream: false,
    usage: { ...result.usage, input_tokens: result.usage.prompt_tokens,
      output_tokens: result.usage.completion_tokens, instruction_tokens_estimate: 0 } };
}

async function runSpeechBrowser(state: BrowserState, options?: RequestInit) {
  const started = Date.now();
  const body = requestBody(options);
  const requestedModel = String(body.model || "LingoFusion Voice");
  const input = String(body.input || body.text || "").trim();
  if (!input) fail("Missing required parameter 'input'");

  const voiceGender = String(body.voice || body.gender || "female").toLowerCase();
  const voiceId =
    voiceGender === "male" || body.voice_id === "1SM7GgM6IMuvQlz2BwM3"
      ? "1SM7GgM6IMuvQlz2BwM3"
      : "BZgkqPqms7Kj9ulSkVzn";

  const isFlash = requestedModel.toLowerCase().includes("flash");
  const rate = isFlash ? 0.08 : 0.15;
  const modelName = isFlash ? "LingoFusion Voice Flash" : "LingoFusion Voice";
  const cost = Number(((input.length / 1000) * rate).toFixed(6));

  if (!state.dashboard.account.unlimitedBalance && (state.dashboard.user?.balance_usd ?? state.dashboard.account.paidBalance) < cost) {
    fail("Insufficient balance. Please deposit credits.");
  }

  const gatewayUrl = DEFAULT_EDGE_GATEWAY_URL;
  if (!gatewayUrl) {
    fail("Voice synthesis requires the private edge gateway (VITE_LINGOFUSION_GATEWAY_URL).");
  }

  let audioUrl = "";
  try {
    const authToken = getAuthBearer(options, state);
    const upstreamRes = await fetch(`${gatewayUrl}/api/playground/speech`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-LingoFusion-Client-Token": "lf_play_secure_649f7",
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({
        input,
        model: modelName,
        voice: voiceId,
      }),
    });

    const data = (await upstreamRes.json().catch(() => ({}))) as Record<string, any>;
    if (!upstreamRes.ok || !data.audio_url) {
      const errMsg =
        data?.error?.message ||
        (typeof data?.error === "string" && data.error ? `${data.error}: ${data.message || ""}` : "") ||
        data?.message ||
        `Voice synthesis failed (HTTP ${upstreamRes.status})`;
      throw new Error(errMsg.trim() || `Voice synthesis failed (HTTP ${upstreamRes.status})`);
    }
    audioUrl = String(data.audio_url);
  } catch (err) {
    throw err instanceof Error ? err : new Error(String(err));
  }

  applyCharge(state, cost);
  createChargeEntry(state, cost, `${modelName} /v1/audio/speech`);
  const requestId = randomId("req");
  logRequest(state, {
    id: requestId,
    timestamp: new Date().toISOString(),
    projectId: state.dashboard.projects[0]?.id || "proj_default",
    keyId: "playground_session",
    endpoint: "/api/playground/speech",
    model: modelName,
    feature: "Voice synthesis",
    status: 200,
    inputTokens: input.length,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: input.length,
    words: input.split(/\s+/).filter(Boolean).length,
    cost,
    latencyMs: Math.max(80, Date.now() - started),
    errorCode: "",
    streaming: false,
  });

  return {
    id: requestId,
    model: modelName,
    status: "completed",
    audio_url: audioUrl,
    chars: input.length,
    cost_usd: cost,
  };
}

async function runFlashLiteBrowser(path: string, state: BrowserState, body: Record<string, unknown>, options?: RequestInit) {
  // Older gateways treat any model name containing "flash" as Voice Flash.
  // Require explicit model discovery before sending a synthesis request.
  const models = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/v1/models`, {
    cache: "no-store",
    signal: options?.signal,
  });
  const catalog = models.ok ? await models.json().catch(() => null) : null;
  if (!Array.isArray(catalog?.data) || !catalog.data.some((model: { id?: string } | null) => model?.id === VOICE_FLASH_LITE_MODEL)) {
    fail("Voice Flash Lite is not available on the gateway yet.");
  }
  const started = Date.now();
  const format = body.response_format === "wav" ? "wav" : "mp3";
  const authToken = getAuthBearer(options, state);
  const response = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: FLASH_LITE_AUDIO_TYPES[format],
      "X-LingoFusion-Client-Token": "lf_play_secure_649f7",
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    body: JSON.stringify(body),
    signal: options?.signal,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data?.error?.message || data?.message || `Voice synthesis failed (HTTP ${response.status})`);
  }
  const id = response.headers.get("X-LingoFusion-Request-Id");
  const [chars, cost, billed, balance] = ["Chars", "Cost-Usd", "Billed-Usd", "Balance-Usd"].map((key) =>
    Number(response.headers.get(`X-LingoFusion-${key}`) ?? NaN));
  if (!id || response.headers.get("Content-Type") !== FLASH_LITE_AUDIO_TYPES[format] ||
      ![chars, cost, billed, balance].every(Number.isFinite)) fail("Server speech receipt missing.");
  const audio = await response.blob();
  const timestamp = new Date().toISOString();
  const account = state.dashboard.account;
  account.paidBalance = balance;
  account.unlimitedBalance = billed === 0;
  account.lifetimeSpend = Number((account.lifetimeSpend + billed).toFixed(6));
  if (state.dashboard.user) state.dashboard.user.balance_usd = balance;
  createChargeEntry(state, billed, `LingoFusion Voice Flash Lite · ${chars} characters`);
  const source = path === "/api/playground/speech" ? "playground" : "api";
  state.dashboard.usageLedger?.unshift({
    id, user_id: state.dashboard.user?.id || "", api_key_id: null, model_id: VOICE_FLASH_LITE_MODEL,
    prompt_tokens: chars, completion_tokens: 0, cost_usd: billed, source, created_at: timestamp,
  });
  logRequest(state, {
    id, timestamp, projectId: state.dashboard.projects[0]?.id || "proj_default", keyId: "playground_session",
    endpoint: path, model: VOICE_FLASH_LITE_MODEL, feature: "Voice synthesis", status: 200,
    inputTokens: chars, outputTokens: 0, reasoningTokens: 0, totalTokens: chars,
    words: String(body.input ?? body.text ?? "").trim().split(/\s+/).length,
    cost: billed, latencyMs: Date.now() - started, errorCode: "", streaming: false,
  });
  return {
    id, model: VOICE_FLASH_LITE_MODEL, status: "completed", audio_url: URL.createObjectURL(audio),
    chars, cost_usd: cost, format,
  };
}

async function runMusic(state: BrowserState, options?: RequestInit) {
  const started = Date.now();
  let keyId = "playground_session";
  let projectId = state.dashboard.projects[0]?.id || "proj_default";

  const secret = requestSecret(options);
  if (secret) {
    const auth = authorize(state, options);
    if (!auth.key.scopes.includes("Music generation")) fail("missing_scope");
    keyId = auth.key.id;
    projectId = auth.project.id;
  }

  const body = requestBody(options);
  const model = musicModels.find((candidate) => candidate.model === body.model) ?? musicModels[0];
  const prompt = String(body.prompt ?? "").trim();
  const durationSeconds = Math.round(Number(body.duration_seconds || 30));
  if (!prompt || !Number.isFinite(durationSeconds) || durationSeconds < 1 || durationSeconds > 3600) fail("invalid_request");

  // Rate: $0.10 per song
  const durationMinutes = durationSeconds / 60;
  const cost = Number((model.priceUsd ?? 0.10).toFixed(4));

  if (!state.dashboard.account.unlimitedBalance && (state.dashboard.user?.balance_usd ?? state.dashboard.account.paidBalance) < cost) {
    fail("Insufficient balance. Please deposit credits.");
  }

  let audioUrl = "";
  try {
    const authToken = getAuthBearer(options, state);
    const upstreamRes = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/playground/music`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-LingoFusion-Client-Token": "lf_play_secure_649f7",
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({
        prompt,
        duration_seconds: durationSeconds,
        force_instrumental: Boolean(body.force_instrumental),
      }),
    });

    let data = (await upstreamRes.json().catch(() => ({}))) as Record<string, any>;
    if (!upstreamRes.ok) {
      const errMsg =
        data?.error?.message ||
        (typeof data?.error === "string" && data.error ? `${data.error}: ${data.message || ""}` : "") ||
        data?.message ||
        `Music generation failed (HTTP ${upstreamRes.status})`;
      throw new Error(errMsg.trim() || `Music generation failed (HTTP ${upstreamRes.status})`);
    }

    if (data.status === "processing" && (data.id || data.task_id)) {
      const taskId = String(data.id || data.task_id);
      const pollStart = Date.now();
      while (!data.audio_url && Date.now() - pollStart < 360000) {
        await new Promise((r) => setTimeout(r, 2500));
        const pollRes = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/playground/music?id=${encodeURIComponent(taskId)}`, {
          headers: {
            "X-LingoFusion-Client-Token": "lf_play_secure_649f7",
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        });
        if (pollRes.ok) {
          const pollData = (await pollRes.json().catch(() => ({}))) as Record<string, any>;
          if (pollData.status === "completed" && pollData.audio_url) {
            data = pollData;
            break;
          } else if (pollData.status === "failed") {
            throw new Error(pollData.error || "Music generation failed upstream");
          }
        } else if (pollRes.status >= 400 && pollRes.status !== 404) {
          const errData = (await pollRes.json().catch(() => ({}))) as Record<string, any>;
          const pollErrMsg =
            errData?.error?.message ||
            (typeof errData?.error === "string" && errData.error ? `${errData.error}: ${errData.message || ""}` : "") ||
            errData?.message ||
            `Polling failed (HTTP ${pollRes.status})`;
          throw new Error(pollErrMsg.trim() || `Polling failed (HTTP ${pollRes.status})`);
        }
      }
    }

    if (!data.audio_url) {
      throw new Error(data?.message || data?.error || `Music generation timed out. Please try again.`);
    }
    audioUrl = String(data.audio_url);
  } catch (err) {
    throw err instanceof Error ? err : new Error(String(err));
  }

  const requestId = randomId("req");
  if (cost > 0) {
    applyCharge(state, cost);
    createChargeEntry(state, cost, `${model.model} /v1/music (${durationSeconds}s)`);
  }
  logRequest(state, {
    id: requestId,
    timestamp: new Date().toISOString(),
    projectId,
    keyId,
    endpoint: "/v1/music",
    model: model.model,
    feature: "Music generation",
    status: 200,
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    words: prompt.split(/\s+/).length,
    cost,
    latencyMs: Math.max(24, Date.now() - started),
    errorCode: "",
    streaming: false,
  });
  return {
    id: requestId,
    model: model.model,
    upstream_model: "treblo_v3",
    status: "completed",
    output: {
      prompt,
      duration_seconds: durationSeconds,
      audio_url: audioUrl,
    },
    usage: {
      audio_seconds: durationSeconds,
      audio_minutes: durationMinutes,
      cost_usd: cost,
    },
  };
}

async function runDubbingBrowser(state: BrowserState, options?: RequestInit) {
  const started = Date.now();
  let keyId = "playground_session";
  let projectId = state.dashboard.projects[0]?.id || "proj_default";

  const secret = requestSecret(options);
  if (secret) {
    const auth = authorize(state, options);
    keyId = auth.key.id;
    projectId = auth.project.id;
  }

  const body = requestBody(options);
  const model = dubbingModels.find((candidate) => candidate.model === body.model) ?? dubbingModels[0];
  const targetLang = String(body.target_lang || body.target_language || "Spanish").trim();
  const sourceLang = String(body.source_lang || body.source_language || "Auto-detect").trim();
  const durationSeconds = Math.max(15, Math.min(10800, Math.round(Number(body.duration_seconds || 30))));
  const mediaType = String(body.media_type || "video/mp4");
  const fileName = String(body.file_name || (mediaType.startsWith("video") ? "dubbed_video.mp4" : "dubbed_audio.mp3"));
  const fileBase64 = String(body.file_base64 || "");

  const durationMinutes = durationSeconds / 60;
  const cost = Number((((model.priceUsd ?? 0) * durationMinutes)).toFixed(6));

  if (!state.dashboard.account.unlimitedBalance && (state.dashboard.user?.balance_usd ?? state.dashboard.account.paidBalance) < cost) {
    fail("Insufficient balance. Please deposit credits.");
  }

  const authToken = getAuthBearer(options, state);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-LingoFusion-Client-Token": "lf_play_secure_649f7",
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
  };
  const readResponse = async (response: Response) => {
    const data = await response.json();
    if (!response.ok) fail(data.message || "Dubbing failed.");
    return data;
  };
  const initial = await readResponse(await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/playground/dubbing`, {
    method: "POST", headers,
    body: JSON.stringify({ ...body, model: model.model, target_lang: targetLang, source_lang: sourceLang,
      duration_seconds: durationSeconds, media_type: mediaType, file_name: fileName, file_base64: fileBase64 }),
  }));
  const completed = await waitForDubbing(initial, async (projectId, languageId) =>
    readResponse(await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/playground/dubbing?${new URLSearchParams({ project_id: projectId, language_id: languageId })}`, { headers })),
  );
  const mediaUrl = completed.media_url;

  const requestId = randomId("req");
  applyCharge(state, cost);
  createChargeEntry(state, cost, `${model.model} /v1/dubbing (${durationSeconds}s, ${targetLang})`);
  logRequest(state, {
    id: requestId,
    timestamp: new Date().toISOString(),
    projectId,
    keyId,
    endpoint: "/v1/dubbing",
    model: model.model,
    feature: "Dubbing",
    status: 200,
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    words: 0,
    cost,
    latencyMs: Math.max(120, Date.now() - started),
    errorCode: "",
    streaming: false,
  });

  return {
    id: requestId,
    model: model.model,
    upstream_model: initial.upstream_model,
    status: "dubbed",
    media_url: mediaUrl,
    file_name: fileName.startsWith("dubbed-") ? fileName : `dubbed-${targetLang.toLowerCase()}-${fileName.replace(/\.[^.]+$/, "")}.flac`,
    media_type: "audio/flac",
    target_lang: targetLang,
    source_lang: sourceLang,
    duration_seconds: durationSeconds,
    cost_usd: cost,
  };
}

export function getApiBaseUrl() {
  const configuredApiUrl = String(import.meta.env.VITE_LINGOFUSION_API_URL || "").replace(/\/$/, "");
  return configuredApiUrl;
}

export function shouldUseBrowserApi() {
  return !getApiBaseUrl()
    && (window.location.hostname.endsWith(".github.io")
      || new URLSearchParams(window.location.search).has("browser-api"));
}

export async function browserApi<T>(path: string, options?: RequestInit): Promise<T> {
  await Promise.resolve();
  const method = options?.method ?? "GET";
  if (method === "GET" && path === "/api/dashboard") await syncCloudBalance();
  const state = loadState();
  let result: unknown;

  if (method === "GET" && path === "/api/dashboard") {
    const user = getCurrentUser();
    if (DEFAULT_EDGE_GATEWAY_URL && user.provider !== "guest" && user.sessionToken) {
      try {
        const edgeRes = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/keys`, {
          headers: { Authorization: `Bearer ${user.sessionToken}` },
        });
        if (edgeRes.ok) {
          const data = await edgeRes.json();
          if (Array.isArray(data.apiKeys) && data.apiKeys.length) {
            const defaultProjectId = state.dashboard.projects[0]?.id || "proj_default";
            state.dashboard.apiKeys = normalizeApiKeys(data.apiKeys, defaultProjectId);
            saveState(state);
          }
        }
      } catch {}
    }
    result = state.dashboard;
  } else if (method === "GET" && path === "/v1/models") {
    result = {
      object: "list",
      data: state.dashboard.modelPricing ?? defaultBrowserModelPricing,
    };
  } else if (method === "POST" && path === "/api/playground/chat") {
    result = await runChatCompletionBrowser(state, options, "playground");
  } else if (method === "POST" && path === "/api/playground/image") {
    result = await runImageTranslationBrowser(state, options, "playground");
  } else if (method === "POST" && path === "/v1/chat/completions") {
    result = await runChatCompletionBrowser(state, options, "api");
  } else if (method === "POST" && (path === "/api/create-checkout-session" || path === "/api/billing/deposit")) {
    const user = getCurrentUser();
    if (user.provider === "guest" || !user.sessionToken) {
      fail("Sign-in required. You must be signed in to purchase credits.");
    }
    const body = requestBody(options);
    const depositAmount = Number(body.amount ?? body.depositAmount ?? body.topUpAmount);
    if (!Number.isFinite(depositAmount) || depositAmount < (body.isGift ? 1 : 5) || depositAmount > 50000) {
      fail(`Top-up amount must be between $${body.isGift ? "1.00" : "5.00"} and $50,000.00 USD.`);
    }
    const currency = "usd";
    const { netDepositedUsd, grossAmountCents, grossChargedUsd, estimatedStripeFeeUsd } = calculateGrossDeposit(depositAmount);
    const userId = String(body.userId || state.dashboard.user?.id || "00000000-0000-4000-8000-000000000001");
    const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
    const returnPlaygroundUrl = `${window.location.origin}${basePath}/playground`;

    if (DEFAULT_EDGE_GATEWAY_URL) {
      try {
        const edgeRes = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/create-checkout-session`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(getCurrentUser().sessionToken ? { Authorization: `Bearer ${getCurrentUser().sessionToken}` } : {}) },
          body: JSON.stringify({
            amount: depositAmount,
            userId,
            userEmail: body.userEmail || state.dashboard.user?.email || getCurrentUser().email,
            currency,
            isGift: body.isGift,
            recipientEmail: body.recipientEmail,
            giftMessage: body.giftMessage,
            senderName: body.senderName,
            returnUrl: body.returnUrl || returnPlaygroundUrl,
          }),
        });
        if (!edgeRes.ok) {
          const error = await edgeRes.json().catch(() => ({}));
          throw new Error(error.message || "Gift checkout is unavailable.");
        }
        if (edgeRes.ok) {
          const edgeSession = (await edgeRes.json()) as { id?: string; sessionId?: string; url?: string; checkoutUrl?: string };
          const sessionUrl = edgeSession.url || edgeSession.checkoutUrl;
          if (sessionUrl) {
            result = {
              url: sessionUrl,
              checkoutUrl: sessionUrl,
              sessionId: edgeSession.sessionId || edgeSession.id,
              currency,
              netDepositUsd: netDepositedUsd,
              grossAmountCents,
              grossChargedUsd,
              estimatedStripeFeeUsd,
              metadata: {
                userId,
                topUpAmount: netDepositedUsd.toString(),
                netDepositUsd: netDepositedUsd.toString(),
                currency,
              },
            };
          }
        }
      } catch (error) {
        throw error;
      }
    }

    if (!result) fail("Checkout is unavailable. Please try again later.");
  } else if (method === "POST" && (path === "/api/stripe-webhook" || path === "/api/webhooks/stripe")) {
    fail("Payment notifications must be verified by the server.");
  } else if (method === "POST" && path === "/api/verify-checkout-session") {
    const body = requestBody(options);
    const sessionId = String(body.sessionId || body.session_id || "").trim();
    if (sessionId && /^cs_(live|test)_/.test(sessionId) && DEFAULT_EDGE_GATEWAY_URL) {
      try {
        const stripeRes = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/verify-checkout-session`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(getCurrentUser().sessionToken ? { Authorization: `Bearer ${getCurrentUser().sessionToken}` } : {}),
          },
          body: JSON.stringify({ sessionId }),
        });
        if (stripeRes.ok) {
          const verifiedData = (await stripeRes.json()) as {
            verified?: boolean;
            mode?: string;
            subscription?: unknown;
            sessionId?: string;
            payment_status?: string;
            net_deposited_usd?: number;
            gross_charged_usd?: number;
            balance_usd?: number;
            isGift?: boolean;
            recipientEmail?: string;
            giftCode?: string;
          };
          if (verifiedData.verified && verifiedData.payment_status === "paid") {
            if (verifiedData.mode === "subscription") {
              (state.dashboard as any).workspaceSubscription = verifiedData.subscription;
              saveState(state);
              return structuredClone(verifiedData) as T;
            }
            const userId = String(state.dashboard.user?.id || "00000000-0000-4000-8000-000000000001");
            const netDepositUsd = Number(verifiedData.net_deposited_usd ?? 0);
            const grossChargedUsd = Number(
              verifiedData.gross_charged_usd ?? calculateGrossDeposit(netDepositUsd).grossChargedUsd,
            );
            const isGift = Boolean(verifiedData.isGift);

            const alreadyProcessed = state.dashboard.depositLedger?.some(
              (entry) => entry.stripe_session_id === sessionId,
            );

            if (!alreadyProcessed && Number.isFinite(netDepositUsd) && netDepositUsd > 0) {
              if (isGift) {
                // The purchaser does NOT get the credits; they gifted it!
                state.dashboard.ledger.unshift({
                  id: randomId("gft"),
                  type: "stripe_deposit",
                  amount: 0,
                  description: `Gifted +$${netDepositUsd.toFixed(2)} USD in credits to ${verifiedData.recipientEmail || "recipient"}`,
                  status: "completed",
                  createdAt: new Date().toISOString(),
                });
              } else {
                if (typeof verifiedData.balance_usd !== "number" || !Number.isFinite(verifiedData.balance_usd)) fail("Server balance verification is unavailable.");
                const updatedBalance = verifiedData.balance_usd;
                state.dashboard.account.paidBalance = updatedBalance;
                state.dashboard.account.totalPaidCreditPurchased = Number((state.dashboard.account.totalPaidCreditPurchased + netDepositUsd).toFixed(6));
                if (state.dashboard.user) {
                  state.dashboard.user.balance_usd = state.dashboard.account.paidBalance;
                }
                state.dashboard.depositLedger?.unshift({
                  id: randomId("dep"),
                  user_id: userId,
                  stripe_session_id: sessionId,
                  net_deposited_usd: netDepositUsd,
                  gross_charged_usd: grossChargedUsd,
                  status: "completed",
                  created_at: new Date().toISOString(),
                });
                state.dashboard.ledger.unshift({
                  id: randomId("dep"),
                  type: "stripe_deposit",
                  amount: netDepositUsd,
                  description: `Stripe Deposit (Net $${netDepositUsd.toFixed(2)} / Gross charged $${grossChargedUsd.toFixed(2)})`,
                  status: "completed",
                  createdAt: new Date().toISOString(),
                });
              }
            }

            result = {
              verified: true,
              payment_status: verifiedData.payment_status,
              alreadyProcessed: Boolean(alreadyProcessed),
              balance_usd: state.dashboard.account.paidBalance,
              net_deposited_usd: netDepositUsd,
              gross_charged_usd: grossChargedUsd,
              isGift,
              recipientEmail: verifiedData.recipientEmail,
              giftCode: verifiedData.giftCode,
            };
          } else {
            result = {
              verified: false,
              payment_status: verifiedData.payment_status,
              balance_usd: state.dashboard.account.paidBalance,
            };
          }
        }
      } catch {
        // Ignore network error
      }
    }
    if (!result) {
      result = { verified: false, balance_usd: state.dashboard.account.paidBalance };
    }
  } else if (method === "POST" && path === "/api/projects") {
    const body = requestBody(options);
    const name = String(body.name ?? "").trim();
    if (!name) fail("project_name_required");
    state.dashboard.projects.push({
      id: randomId("proj"),
      name,
      description: String(body.description ?? "").trim(),
      status: "active",
      budgetMicroCents: Math.round(Number(body.budget ?? 0) * 100_000_000),
      createdAt: new Date().toISOString(),
    });
    result = state.dashboard;
  } else if (method === "POST" && path === "/api/keys") {
    const user = getCurrentUser();
    const body = requestBody(options);
    const project = state.dashboard.projects.find((candidate) => candidate.id === body.projectId && candidate.status === "active") || state.dashboard.projects[0];
    if (!project) fail("active_project_required");
    const name = String(body.name ?? "").trim() || "Default API Key";
    const requestedScopes = Array.isArray(body.scopes) && body.scopes.length ? body.scopes.map(String) : [...DEFAULT_API_KEY_SCOPES];
    const requestedExpiresAt = body.expiresAt ? String(body.expiresAt) : null;
    const requestedSpendLimitMicroCents = Math.round(Number(body.spendLimit ?? 0) * 100_000_000);

    if (DEFAULT_EDGE_GATEWAY_URL && user.provider !== "guest" && user.sessionToken) {
      try {
        const edgeRes = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/keys`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${user.sessionToken}`,
          },
          body: JSON.stringify({
            name,
            projectId: project.id,
            scopes: requestedScopes,
            expiresAt: requestedExpiresAt,
            spendLimit: Number(body.spendLimit ?? 0),
          }),
        });
        if (edgeRes.ok) {
          const edgeData = await edgeRes.json();
          const secret = edgeData.secret;
          const keyId = edgeData.key_id || edgeData.id;
          const keyPrefix = edgeData.key_prefix;
          state.secrets[keyId] = secret;
          const clientEntry: BrowserApiKey = {
            id: keyId,
            name,
            projectId: project.id,
            masked: maskSecret(secret),
            key_prefix: keyPrefix,
            scopes: requestedScopes,
            createdAt: edgeData.createdAt || new Date().toISOString(),
            expiresAt: requestedExpiresAt,
            spendLimitMicroCents: requestedSpendLimitMicroCents,
            status: "active",
            is_active: true,
          };
          const normalizedEdgeKeys = Array.isArray(edgeData.apiKeys)
            ? normalizeApiKeys(edgeData.apiKeys, project.id).map((item) =>
                item.id === keyId
                  ? {
                      ...item,
                      projectId: item.projectId || project.id,
                      scopes: requestedScopes,
                      expiresAt: item.expiresAt ?? requestedExpiresAt,
                      spendLimitMicroCents: item.spendLimitMicroCents || requestedSpendLimitMicroCents,
                    }
                  : item,
              )
            : [clientEntry, ...state.dashboard.apiKeys.filter((k) => k.id !== keyId)];
          state.dashboard.apiKeys = normalizedEdgeKeys;
          saveState(state);
          return { secret, key_id: keyId, key_prefix: keyPrefix, dashboard: state.dashboard } as T;
        }
      } catch (err) {
        console.warn("Edge API key generation error, falling back locally:", err);
      }
    }

    const id = randomId("key");
    const secret = createSecret();
    const keyPrefix = secret.slice(0, 14);
    state.secrets[id] = secret;
    state.dashboard.apiKeys.unshift({
      id,
      name,
      projectId: project.id,
      masked: maskSecret(secret),
      key_prefix: keyPrefix,
      scopes: requestedScopes,
      createdAt: new Date().toISOString(),
      expiresAt: requestedExpiresAt,
      spendLimitMicroCents: requestedSpendLimitMicroCents,
      status: "active",
      is_active: true,
    });
    result = { secret, key_id: id, key_prefix: keyPrefix, dashboard: state.dashboard };
  } else if (method === "POST" && /^\/api\/keys\/[^/]+\/rotate$/.test(path)) {
    const user = getCurrentUser();
    const id = path.split("/")[3];
    const key = state.dashboard.apiKeys.find((candidate) => candidate.id === id && candidate.status === "active");
    if (!key) fail("key_not_found");

    if (DEFAULT_EDGE_GATEWAY_URL && user.provider !== "guest" && user.sessionToken) {
      try {
        const edgeRes = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/keys/${encodeURIComponent(id)}/rotate`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${user.sessionToken}`,
          },
        });
        if (edgeRes.ok) {
          const edgeData = await edgeRes.json();
          const secret = edgeData.secret;
          state.secrets[id] = secret;
          key.masked = maskSecret(secret);
          key.key_prefix = edgeData.key_prefix || secret.slice(0, 14);
          if (Array.isArray(edgeData.apiKeys)) {
            const defaultProjectId = state.dashboard.projects[0]?.id || "proj_default";
            state.dashboard.apiKeys = normalizeApiKeys(edgeData.apiKeys, defaultProjectId);
          }
          saveState(state);
          return { secret, dashboard: state.dashboard } as T;
        }
      } catch (err) {
        console.warn("Edge key rotation error:", err);
      }
    }

    const secret = createSecret();
    state.secrets[id] = secret;
    key.masked = maskSecret(secret);
    key.key_prefix = secret.slice(0, 14);
    result = { secret, dashboard: state.dashboard };
  } else if (method === "PATCH" && /^\/api\/keys\/[^/]+$/.test(path)) {
    const user = getCurrentUser();
    const id = decodeURIComponent(path.split("/")[3] || "");
    const body = requestBody(options);
    const key = state.dashboard.apiKeys.find((candidate) => candidate.id === id);
    if (!key) fail("key_not_found");

    const updatedName = String(body.name ?? key.name).trim() || key.name || "Default API Key";
    const updatedProjectId = String(body.projectId || key.projectId || state.dashboard.projects[0]?.id || "proj_default");
    const updatedScopes = Array.isArray(body.scopes) && body.scopes.length ? body.scopes.map(String) : key.scopes;
    const updatedExpiresAt = body.expiresAt === undefined ? key.expiresAt : (body.expiresAt ? String(body.expiresAt) : null);
    const updatedSpendLimitMicroCents =
      body.spendLimit === undefined
        ? key.spendLimitMicroCents
        : Math.round(Math.max(0, Number(body.spendLimit) || 0) * 100_000_000);

    if (DEFAULT_EDGE_GATEWAY_URL && user.provider !== "guest" && user.sessionToken) {
      try {
        const edgeRes = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/keys/${encodeURIComponent(id)}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${user.sessionToken}`,
          },
          body: JSON.stringify({
            name: updatedName,
            projectId: updatedProjectId,
            scopes: updatedScopes,
            expiresAt: updatedExpiresAt,
            spendLimit: body.spendLimit === undefined ? updatedSpendLimitMicroCents / 100_000_000 : Number(body.spendLimit) || 0,
          }),
        });
        if (edgeRes.ok) {
          const edgeData = await edgeRes.json();
          if (Array.isArray(edgeData.apiKeys)) {
            const defaultProjectId = state.dashboard.projects[0]?.id || "proj_default";
            state.dashboard.apiKeys = normalizeApiKeys(edgeData.apiKeys, defaultProjectId);
            saveState(state);
            return { dashboard: state.dashboard } as T;
          }
        }
      } catch (err) {
        console.warn("Edge key update error, applying locally:", err);
      }
    }

    key.name = updatedName;
    key.projectId = updatedProjectId;
    key.scopes = updatedScopes;
    key.expiresAt = updatedExpiresAt;
    key.spendLimitMicroCents = updatedSpendLimitMicroCents;
    result = { dashboard: state.dashboard };
  } else if (method === "DELETE" && /^\/api\/keys\/[^/]+$/.test(path)) {
    const user = getCurrentUser();
    const id = decodeURIComponent(path.split("/")[3] || "");

    if (DEFAULT_EDGE_GATEWAY_URL && user.provider !== "guest" && user.sessionToken) {
      try {
        const edgeRes = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/keys/${encodeURIComponent(id)}/revoke`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${user.sessionToken}`,
          },
        });
        if (edgeRes.ok) {
          const edgeData = await edgeRes.json().catch(() => ({}));
          delete state.secrets[id];
          if (Array.isArray(edgeData.apiKeys)) {
            const defaultProjectId = state.dashboard.projects[0]?.id || "proj_default";
            state.dashboard.apiKeys = normalizeApiKeys(edgeData.apiKeys, defaultProjectId);
          } else {
            state.dashboard.apiKeys = state.dashboard.apiKeys.filter((candidate) => candidate.id !== id);
          }
          saveState(state);
          return { dashboard: state.dashboard } as T;
        }
      } catch (err) {
        console.warn("Edge key delete error, applying locally:", err);
      }
    }

    delete state.secrets[id];
    state.dashboard.apiKeys = state.dashboard.apiKeys.filter((candidate) => candidate.id !== id);
    result = { dashboard: state.dashboard };
  } else if (method === "POST" && path === "/api/billing/subscription-checkout") {
    const response = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/billing/subscription-checkout`, {
      method: "POST", headers: { "Content-Type": "application/json", ...(getCurrentUser().sessionToken ? { Authorization: `Bearer ${getCurrentUser().sessionToken}` } : {}) },
      body: JSON.stringify({ ...requestBody(options), returnUrl: `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, "")}/playground` }),
    });
    const data = await response.json();
    if (!response.ok) fail(data.message || "Subscription checkout is unavailable.");
    result = data;
  } else if (method === "POST" && (path === "/api/account/special-offer" || path === "/api/developer/claim-test-credit")) {
    fail("This offer is no longer available.");
  } else if (method === "POST" && path === "/api/billing/recharge") {
    fail("Simulated credit purchases are unavailable. Please use Stripe Checkout.");
  } else if (method === "POST" && path === "/api/billing/reset-local-data") {
    const body = requestBody(options);
    if (body.confirm !== "RESET_LOCAL_TEST_DATA") fail("reset_confirmation_required");
    state.dashboard.account = {
      paidBalance: 0,
      rewardBalance: 0,
      pendingCharges: 0,
      lifetimeSpend: 0,
      totalPaidCreditPurchased: 0,
      totalRewardCreditEarned: 0,
    };
    if (state.dashboard.user) state.dashboard.user.balance_usd = 0;
    state.dashboard.ledger = [];
    state.dashboard.usageLedger = [];
    state.dashboard.depositLedger = [];
    state.dashboard.requestLogs = [];
    state.dashboard.usage = emptyUsage();
    result = state.dashboard;
  } else if (method === "POST" && path === "/api/auto-recharge") {
    const body = requestBody(options);
    if (body.enabled) fail("Automatic top-up is temporarily unavailable. Please add funds manually.");
    const amount = Number(body.amount ?? body.targetBalance);
    const threshold = Number(body.threshold);
    if (!Number.isFinite(threshold) || threshold < 1 || threshold > 999) {
      fail("'When my balance reaches' must be between $1.00 and $999.00 USD.");
    }
    if (!Number.isFinite(amount) || amount < 1 || amount > 50000) {
      fail("'Bring my balance back up to' must be between $1.00 and $50,000.00 USD.");
    }
    if (threshold >= amount) {
      fail("'Bring my balance back up to' must be greater than 'When my balance reaches'.");
    }
    state.dashboard.autoRecharge = {
      enabled: Boolean(body.enabled),
      threshold: Number(threshold.toFixed(2)),
      amount: Number(amount.toFixed(2)),
      monthlyLimit: Number(body.monthlyLimit ?? 1000),
      notify: body.notify !== undefined ? Boolean(body.notify) : true,
      paymentMethod: String(body.paymentMethod ?? "Stripe Checkout"),
    };
    result = state.dashboard;
  } else if (method === "POST" && path === "/api/gifts/claim") {
    const body = requestBody(options);
    const email = String(body.email || "").trim().toLowerCase();
    const code = String(body.code || "").trim();

    if (DEFAULT_EDGE_GATEWAY_URL) {
      const claimRes = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/gifts/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(getCurrentUser().sessionToken ? { Authorization: `Bearer ${getCurrentUser().sessionToken}` } : {}) },
        body: JSON.stringify({ email, code }),
      });
      const claimData = await claimRes.json();
      if (!claimRes.ok) {
        throw new Error(claimData?.message || "Failed to claim gift");
      }

      // Credit this user's balance with the claimed gift amount!
      const claimedAmount = Number(claimData.claimedAmountUsd || 0);
      if (claimedAmount > 0) {
        if (typeof claimData.newBalance !== "number" || !Number.isFinite(claimData.newBalance)) fail("Gift balance confirmation is unavailable.");
        const updatedBalance = claimData.newBalance;
        state.dashboard.account.paidBalance = updatedBalance;
        state.dashboard.account.totalPaidCreditPurchased = Number((state.dashboard.account.totalPaidCreditPurchased + claimedAmount).toFixed(6));
        if (state.dashboard.user) {
          state.dashboard.user.balance_usd = state.dashboard.account.paidBalance;
        }
        for (const g of claimData.gifts || []) {
          state.dashboard.ledger.unshift({
            id: randomId("gft"),
            type: "gift_received",
            amount: Number(g.amountUsd) || claimedAmount,
            description: `Gift redeemed: +$${(Number(g.amountUsd) || claimedAmount).toFixed(2)} USD from ${g.senderName || "a friend"}${g.giftMessage ? ` ("${g.giftMessage}")` : ""}`,
            status: "completed",
            createdAt: new Date().toISOString(),
          });
        }
      }
      result = {
        success: true,
        claimedAmountUsd: claimedAmount,
        newBalance: state.dashboard.account.paidBalance,
        gifts: claimData.gifts,
      };
    } else {
      fail("Edge gateway required for gifts");
    }
  } else if (method === "POST" && path === "/api/gifts/check") {
    const body = requestBody(options);
    const email = String(body.email || "").trim().toLowerCase();
    if (DEFAULT_EDGE_GATEWAY_URL) {
      const checkRes = await fetch(`${DEFAULT_EDGE_GATEWAY_URL}/api/gifts/check`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(getCurrentUser().sessionToken ? { Authorization: `Bearer ${getCurrentUser().sessionToken}` } : {}) },
        body: JSON.stringify({ email }),
      });
      result = await checkRes.json();
    } else {
      result = { email, gifts: [], totalAvailableUsd: 0 };
    }
  } else if (method === "POST" && path === "/v1/translate") {
    result = await runTranslation(state, options);
  } else if (method === "POST" && (path === "/v1/music" || path === "/api/playground/music")) {
    result = await runMusic(state, options);
  } else if (method === "POST" && (path === "/v1/audio/speech" || path === "/api/playground/speech")) {
    const body = requestBody(options);
    if (isVoiceFlashLite(body.model)) {
      const userId = getCurrentUser().id;
      const speech = await runFlashLiteBrowser(path, state, body, options);
      saveState(state, userId);
      return speech as T;
    }
    result = await runSpeechBrowser(state, options);
  } else if (method === "POST" && (path === "/v1/dubbing" || path === "/api/playground/dubbing")) {
    result = await runDubbingBrowser(state, options);
  } else {
    fail("not_found");
  }

  saveState(state);
  return structuredClone(result) as T;
}
