export type DeadlineReminderKind = "24_hours" | "24h" | "7_hours" | "7h" | "1_hour" | "1h";
export type DeadlineReminderWindow = { label: string; offsetMs: number };
export function getReminderWindow(kind: string | null | undefined): DeadlineReminderWindow | null;
export function buildDeadlineReminderSchedule(deadline: string | Date | null | undefined, now?: string | Date): Array<{ kind: "24_hours" | "7_hours" | "1_hour"; label: string; reminderAt: string }>;
export function isDeadlineReminderEligible(reminder: { kind: string | null | undefined; deadline: string | Date | null | undefined; reminderAt: string | Date | null | undefined; completed?: boolean }, now?: string | Date): boolean;
export function formatTimeRemaining(deadline: string | Date, now?: string | Date): string;
export function shouldSendDeadlineEmail(preferences: { email_notifications?: boolean; deadline_reminders?: boolean } | null): boolean;
export function sendIdempotentReminderEmail(params: { apiKey: string; from: string; to: string; reminderId: string; title: string; html: string; fetchImpl?: typeof fetch }): Promise<unknown>;
