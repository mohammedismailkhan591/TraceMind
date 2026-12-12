export function getVapidConfig(env?: Record<string, string | undefined>): { publicKey: string; privateKey: string; subject: string };
export function getVapidPublicKey(env?: Record<string, string | undefined>): string | null;
export function normalizePushSubscription(value: unknown, userId: string, now?: Date): { user_id: string; endpoint: string; p256dh: string; auth: string; expiration_time: string | null; updated_at: string };
