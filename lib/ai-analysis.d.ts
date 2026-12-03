export declare const allowedMimeTypes: Set<string>;
export declare const allowedAudioMimeTypes: Set<string>;
export declare const DEFAULT_TIME_ZONE = "Asia/Kolkata";
export type DeadlineType = "registration" | "application" | "submission" | "examination" | "interview" | "payment" | "renewal" | "event" | "other";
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
    isOpportunity: boolean;
    opportunityOrganization: string | null;
    opportunityEligibility: string | null;
    opportunityUrl: string | null;
    isAchievement: boolean;
    achievementOrganization: string | null;
    achievedAt: string | null;
    achievementCategory: string | null;
}
export declare function normalizeTimeZone(timeZone?: string | null): string;
export declare function normalizeMimeType(mimeType: string | undefined): string;
export declare function isAudioMimeType(mimeType: string | undefined): boolean;
export declare function validateMediaNotMisclassified(fileBase64: string, declaredMime: string): {
    valid: boolean;
    error?: string;
};
export declare function isRetryableModelError(status: number | undefined, providerMessage: string): boolean;
export declare function getGeminiModelCandidates(): string[];
export declare function getZonedDateParts(date: Date, timeZone: string): {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
    weekday: number;
};
export declare function buildZonedDeadlineISO(year: number, month: number, day: number, hour: number, minute: number, timeZone?: string): {
    deadlineISO: string;
    date: string;
    time: string;
};
export declare function isoToDateTimeLocalInZone(isoString: string, timeZone?: string): string;
export declare function dateTimeLocalInZoneToISO(value: string, timeZone?: string): string | null;
export declare function inferDeadlineType(context: string): DeadlineType;
export declare function resolveDateExpression(expression: string, options?: {
    referenceNow?: Date | string;
    timeZone?: string;
    eventName?: string;
    deadlineType?: DeadlineType;
}): ExtractedDeadline | null;
export declare function extractSmartDeadlines(sourceText: string, options?: {
    referenceNow?: Date | string;
    timeZone?: string;
    fallbackTitle?: string;
}): ExtractedDeadline[];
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
export declare function buildAnalysisPrompt({ captureType, text, link, linkContent, mimeType, timeZone, referenceNow, }: BuildAnalysisPromptOptions): string;
export interface NormalizeOptions {
    timeZone?: string;
    referenceNow?: Date | string;
    sourceTexts?: string[];
}
export declare function normalizeAnalysisResult(result?: Record<string, unknown>, options?: NormalizeOptions): AnalysisResult;
export type PlanPriority = "High" | "Medium" | "Low";
export interface PlanCalendarEvent {
    title: string;
    startsAt: string;
    allDay: boolean;
    category: "Personal" | "Education" | "Career" | "Hackathons" | "Events" | "Deadlines";
}
export interface PlanActionItem {
    title: string;
    category: string;
    dueAt: string | null;
    priority: PlanPriority;
}
export interface PlanOpportunity {
    title: string;
    organization: string | null;
    category: "Scholarships" | "Internships" | "Jobs" | "Hackathons" | "Competitions" | "Courses" | "Events";
    deadline: string | null;
    sourceUrl: string | null;
    personalNotes: string | null;
    isFavorite: boolean;
    priority: PlanPriority;
}
export interface PlanAchievement {
    title: string;
    organization: string | null;
    /** ISO date (YYYY-MM-DD) when known; null when the completion date is unknown. */
    achievedAt: string | null;
    category: "Certificate" | "Course" | "Project" | "Hackathon" | "Award" | "Recognition" | "Personal Milestone";
}
/**
 * Sentinel stored in the (NOT NULL) achievements.achieved_at column when the
 * real completion date is unknown. Never a fabricated real-world date.
 */
export declare const UNKNOWN_ACHIEVEMENT_DATE = "0001-01-01";
export interface WorkspacePlan {
    calendarEvents: PlanCalendarEvent[];
    actionItems: PlanActionItem[];
    opportunities: PlanOpportunity[];
    achievements: PlanAchievement[];
    /** Human-readable summary of intended records, for dev logging. */
    intended: string[];
}
export interface WorkspacePlanInput {
    title: string;
    category: string;
    summary: string | null;
    actionItems: string[];
    deadlines: ExtractedDeadline[];
    isImportant: boolean;
    sourceType: string;
    sourceUrl: string | null;
    isOpportunity: boolean;
    opportunityOrganization: string | null;
    opportunityEligibility: string | null;
    opportunityUrl: string | null;
    isAchievement: boolean;
    achievementOrganization: string | null;
    achievedAt: string | null;
    achievementCategory: string | null;
    timeZone?: string;
    referenceNow?: Date | string;
}
/**
 * Re-derive a deadline's effective type. The deterministic parser can label an
 * event date as "submission"/"registration" when the surrounding sentence also
 * mentions a hackathon/project. When the text clearly describes an event
 * occurrence (and not an action/deadline), treat it as an event.
 */
export declare function effectiveDeadlineType(deadline: ExtractedDeadline): DeadlineType;
export declare function planWorkspaceRecords(input: WorkspacePlanInput): WorkspacePlan;
