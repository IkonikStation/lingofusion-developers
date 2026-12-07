export const DECISIONS_MODEL: 'LingoFusion Decisions';
export const DECISIONS_UPSTREAM_MODEL: 'gpt-6-luna';
export const DECISIONS_ENDPOINT: 'https://api.openai.com/v1/decisions';
export const DECISIONS_PRICING_VERSION: 'decisions-input-v1';
export const MAX_DECISIONS_QUESTIONS: number;
export const MAX_DECISIONS_IMAGE_BYTES: number;
export const IMAGE_TOKEN_UPPER_BOUND: number;

export const DECISIONS_POLICY: Readonly<{
  model: 'LingoFusion Decisions';
  upstream: 'gpt-6-luna';
  ri: number;
  ro: number;
  wi: number;
  wo: number;
  cached: number;
  write: number;
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
}>;

export function priceDecisionsUsage(input: { inputTokens: number; outputTokens?: number }): {
  chargeMicros: number;
  cost_usd: number;
  pricing_version: string;
  service_fee_usd: number;
  token_cost_usd: number;
  provider_cost_upper_bound_usd: number;
  gross_profit_lower_bound_usd: number;
  billed_input_tokens: number;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
};

export function prepareDecisionsRequest(body: unknown, count?: (text: string) => number): any;
export function verifyAndPriceDecisions(prepared: any, data: any): any;
export function formatDecisionsResult(prepared: any, data: any, price: any, operationId: string): any;
export function simulateDecisionsResponse(prepared: any, operationId?: string): any;
