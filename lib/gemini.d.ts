export type GeminiFailureKind =
  | "model_unavailable"
  | "rate_limit"
  | "provider_error"
  | "timeout"
  | "invalid_json"
  | "config"
  | "too_large"
  | "bad_request"
  | "unknown";

export interface GeminiAttempt {
  model: string;
  status: number;
  kind: GeminiFailureKind;
}

export interface GeminiSuccess {
  ok: true;
  model: string;
  payload: Record<string, unknown>;
  attempts: GeminiAttempt[];
}

export interface GeminiFailure {
  ok: false;
  kind: GeminiFailureKind;
  status?: number;
  attempts: GeminiAttempt[];
}

export type GeminiOutcome = GeminiSuccess | GeminiFailure;

export interface CallGeminiOptions {
  models: string[];
  apiKey: string;
  parts: Array<Record<string, unknown>>;
  generationConfig?: Record<string, unknown>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  maxAttemptsPerModel?: number;
}

export function classifyGeminiError(
  status: number,
  providerMessage: string
): GeminiFailureKind;

export function callGeminiWithFallback(
  opts: CallGeminiOptions
): Promise<GeminiOutcome>;