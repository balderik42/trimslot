'use strict';
/*
 * SMS delivery.
 *   SMS_PROVIDER=console (default) – prints messages in the server log (development).
 *   SMS_PROVIDER=msg91             – sends via the MSG91 Flow API. In India every SMS needs a DLT-approved template:
 *        MSG91_AUTH_KEY
 *        MSG91_TEMPLATE_ID          OTP template, variable ##otp##
 *        MSG91_DELAY_TEMPLATE_ID    optional, variables ##time## ##barber## ##salon## ##minutes##
 *        MSG91_CANCEL_TEMPLATE_ID   optional, variables ##time## ##date## ##salon##
 *   Notices without a template are only shown in the app (and logged).
 */
const PROVIDER = process.env.SMS_PROVIDER || 'console';
const NOTICE_TEMPLATES = { delay: process.env.MSG91_DELAY_TEMPLATE_ID, cancel: process.env.MSG91_CANCEL_TEMPLATE_ID, reminder: process.env.MSG91_REMINDER_TEMPLATE_ID };

async function msg91(templateId, phone, vars) {
  const res = await fetch('https://control.msg91.com/api/v5/flow', {
    method: 'POST',
    headers: { authkey: process.env.MSG91_AUTH_KEY || '', 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ template_id: templateId, short_url: '0', recipients: [{ mobiles: '91' + phone, ...vars }] }),
  });
  if (!res.ok) throw new Error(`MSG91 responded ${res.status}: ${await res.text().catch(() => '')}`);
}

async function sendOtp(phone, code) {
  if (PROVIDER === 'msg91') return msg91(process.env.MSG91_TEMPLATE_ID, phone, { otp: code });
  console.log(`[OTP] +91 ${phone} → ${code}`);
}

/** Fire-and-forget customer notice (delay / cancellation). Never throws. */
function sendNotice(phone, kind, text, vars) {
  if (!phone) return;
  if (PROVIDER === 'msg91' && NOTICE_TEMPLATES[kind]) {
    msg91(NOTICE_TEMPLATES[kind], phone, vars).catch(e => console.error('Notice SMS failed:', e.message));
    return;
  }
  console.log(`[SMS ${kind}] +91 ${phone} → ${text}`);
}

module.exports = { sendOtp, sendNotice, PROVIDER };
