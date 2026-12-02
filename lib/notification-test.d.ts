export const NOTIFICATION_TEST_KINDS: readonly string[];
export const NOTIFICATION_TEST_CHANNELS: readonly string[];
export function selectNotificationTestChannels(channel: string, enabled: Record<string, boolean>): string[];
export function buildNotificationTestContent(kind: string, label: string, id: string): {
  title: string;
  message: string;
  pushTag: string;
  emailIdempotencyKey: string;
};
