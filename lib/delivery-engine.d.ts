export type DeliveryChannel = "email" | "push" | "inApp";
export type DeliveryStatus =
  | "pending"
  | "processing"
  | "sent"
  | "delivered"
  | "failed"
  | "permanently_failed"
  | "skipped"
  | "bounced"
  | "complained";

export const MAX_DELIVERY_ATTEMPTS: number;
export const DELIVERY_STATUSES: readonly DeliveryStatus[];

export function computeRetryDelayMs(attempts: number, baseMs?: number, maxMs?: number): number;
export function isPermanentFailure(channel: string, error: unknown): boolean;
export function shouldRetryDelivery(params: {
  status?: string;
  attempts?: number;
  permanent?: boolean;
  maxAttempts?: number;
}): boolean;

export type ChannelResult = {
  status: DeliveryStatus | string;
  permanent?: boolean;
  error?: string;
  detail?: unknown;
};

export function runDeliveryChannels(params: {
  channels?: Record<string, boolean>;
  handlers?: Record<string, (() => Promise<unknown>) | undefined>;
}): Promise<Record<string, ChannelResult>>;

export function resolveReminderStatus(results: Record<string, ChannelResult>): "sent" | "pending";