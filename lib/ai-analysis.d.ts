export const allowedMimeTypes: Set<string>;
export const allowedAudioMimeTypes: Set<string>;
export const DEFAULT_TIME_ZONE: string;

export type DeadlineType =
  | "registration"
  | "application"
  | "submission"
  | "examination"
  | "interview"
  | "payment"
  | "renewal"
  | "event"
  | "other";

export interface ExtractedDeadline {
  id: string;
  deadlineISO: string;
  date: string;
  time: string | null;
  hasExplicitTime: boolean;
  eventName: string;
  deadlineType: DeadlineType;
  originalText: string;
  confidence: number;
  isConfirmed: boolean;
  reason?: string;
  timeZone: string;
}

export function normalizeTimeZone(timeZone?: string | null): string;
export function normalizeMimeType(mimeType: string | undefined): string;
export function isAudioMimeType(mimeType: string | undefined): boolean;
export function validateMediaNotMisclassified(
  fileBase64: string,
  declaredMime: string
): { valid: boolean; error?: string };
export function isRetryableModelError(status: number | undefined, providerMessage: string): boolean;
export function getGeminiModelCandidates(): string[];
export function buildZonedDeadlineISO(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone?: string
): { deadlineISO: string; date: string; time: string };
export function isoToDateTimeLocalInZone(isoString: string, timeZone?: string): string;
export function dateTimeLocalInZoneToISO(value: string, timeZone?: string): string | null;
export function resolveDateExpression(
  expression: string,
  options?: {
    referenceNow?: Date | string;
    timeZone?: string;
    eventName?: string;
    deadlineType?: DeadlineType;
  }
): ExtractedDeadline | null;
export function extractSmartDeadlines(
  sourceText: string,
  options?: {
    referenceNow?: Date | string;
    timeZone?: string;
    fallbackTitle?: string;
  }
): ExtractedDeadline[];

export interface BuildAnalysisPromptOptions {
  captureType?: string;
  text?: string;
  link?: string;
  linkContent?: string;
  fileBase64?: string;
  mimeType?: string;
  timeZone?: string;
  referenceNow?: Date | string;
}

export function buildAnalysisPrompt(options: BuildAnalysisPromptOptions): string;

export interface AnalysisResult {
  title: string;
  category: string;
  summary: string;
  extractedText: string;
  transcript: string;
  deadlineISO: string | null;
  deadlines: ExtractedDeadline[];
  deadlineDetectionStatus: "detected" | "needs_confirmation" | "none";
  timeZone: string;
  tags: string[];
  actionItems: string[];
  isImportant: boolean;
}

export function normalizeAnalysisResult(
  result?: Record<string, unknown>,
  options?: {
    timeZone?: string;
    referenceNow?: Date | string;
    sourceTexts?: string[];
  }
): AnalysisResult;
