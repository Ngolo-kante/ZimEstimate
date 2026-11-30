// ─── Send myself a test message ───────────────────────────────────────────────
// POST /api/notifications/test { channel: 'email' | 'whatsapp' | 'sms' }
// Sends one short message to the signed-in person's email or verified phone.
// Each SMS and WhatsApp costs money, hence the tight limit.

import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server/auth';
import { enforceCsrf, enforceRateLimit } from '@/lib/server/security';
import { createServiceRoleClient } from '@/lib/supabase';
import { sendEmail } from '@/lib/server/email';
import { sendSms, sendWhatsApp } from '@/lib/server/messaging';
import { getVerifiedNotificationPhones } from '@/lib/server/notificationPhones';

const TITLE = 'ZimEstimate test message';
const BODY = 'This is a test. Your project reminders will arrive here.';

export async function POST(request: Request) {
  const rateLimit = await enforceRateLimit(request, { keyPrefix: 'notifications-test', limit: 5, windowMs: 10 * 60_000 });
  if (rateLimit) return rateLimit;
  const csrf = enforceCsrf(request);
  if (csrf) return csrf;
  const auth = await requireAuth(request);
  if (auth instanceof NextResponse) return auth;

  const body = await request.json().catch(() => null);
  const channel = body?.channel;
  if (!['email', 'whatsapp', 'sms'].includes(channel)) {
    return NextResponse.json({ error: 'Choose email, WhatsApp or SMS.' }, { status: 400 });
  }

  const db = createServiceRoleClient();
  try {
    if (channel === 'email') {
      const { data } = await db.from('profiles').select('email').eq('id', auth.userId).single();
      const email = (data as { email: string | null } | null)?.email;
      if (!email) return NextResponse.json({ sent: false, error: 'No email address on your account.' }, { status: 400 });
      if (!(await sendEmail({ to: email, subject: TITLE, html: `<p>${BODY}</p>`, text: BODY }))) {
        throw new Error('The email could not be sent.');
      }
    } else {
      const phones = await getVerifiedNotificationPhones(db, [auth.userId]);
      const phone = phones.get(auth.userId);
      if (!phone) return NextResponse.json({ sent: false, error: 'A verified account phone number is required.' }, { status: 400 });
      if (channel === 'sms') await sendSms(phone, `${TITLE}: ${BODY}`);
      else await sendWhatsApp(phone, { title: TITLE, body: BODY });
    }
    return NextResponse.json({ sent: true });
  } catch (error) {
    console.error('Test notification failed', { channel, error: error instanceof Error ? error.name : 'Unknown' });
    return NextResponse.json({ sent: false, error: 'Could not send the test message.' }, { status: 502 });
  }
}
