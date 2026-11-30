import type { SupabaseClient } from '@supabase/supabase-js';
import { toInternationalPhone } from './messaging';

export async function getVerifiedNotificationPhones(db: SupabaseClient, userIds: string[]): Promise<Map<string, string>> {
  if (!userIds.length) return new Map();
  const { data, error } = await db.rpc('verified_notification_phones', { p_user_ids: userIds });
  if (error) throw new Error('Could not check verified phone numbers.');
  const numbers = new Map<string, string>();
  for (const { user_id, phone } of (data || []) as Array<{ user_id: string; phone: string }>) {
    const number = toInternationalPhone(phone);
    if (/^\+[1-9]\d{6,14}$/.test(number)) numbers.set(user_id, number);
  }
  return numbers;
}
