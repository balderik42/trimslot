'use strict';
/*
 * Email delivery (invite booking: sign-in codes and booking emails). Same idea as sms.js.
 *   MAIL_PROVIDER=console (default) – prints emails in the server log (development). In production the sign-in code
 *                                     is masked in the log.
 *   MAIL_PROVIDER=brevo             – sends through the Brevo transactional email API:
 *        BREVO_API_KEY               API key (Brevo → SMTP & API → API keys)
 *        MAIL_FROM                   sender address on a domain verified in Brevo (SPF + DKIM), e.g. bookings@kyoo.in
 *        MAIL_FROM_NAME              sender name, default "Kyoo"
 */
const PROVIDER = process.env.MAIL_PROVIDER || 'console';
const PROD = process.env.NODE_ENV === 'production';
const FROM = process.env.MAIL_FROM || 'no-reply@example.com';
const FROM_NAME = process.env.MAIL_FROM_NAME || 'Kyoo';

const escHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Plain, short layout: a heading, lines of text, an optional button. Returns { html, text }. */
function layout({ title, lines, button }) {
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#F4F4F1;font-family:Arial,Helvetica,sans-serif;color:#0B0B0B">
<div style="max-width:480px;margin:0 auto;background:#fff;border-radius:16px;padding:24px">
<div style="font-weight:800;font-size:18px;letter-spacing:2px;margin-bottom:16px">KYOO</div>
<h1 style="font-size:20px;margin:0 0 12px">${escHtml(title)}</h1>
${lines.map(l => `<p style="font-size:15px;line-height:1.5;margin:0 0 10px">${l.html ?? escHtml(l)}</p>`).join('\n')}
${button ? `<p style="margin:18px 0 0"><a href="${escHtml(button.url)}" style="display:inline-block;background:#BCFA11;color:#0B0B0B;font-weight:700;text-decoration:none;padding:12px 18px;border-radius:12px">${escHtml(button.label)}</a></p>` : ''}
</div>
<p style="max-width:480px;margin:12px auto 0;font-size:12px;color:#6B7280">You get this email because you booked through Kyoo. Kyoo – salon bookings.</p>
</body></html>`;
  const text = [title, '', ...lines.map(l => (typeof l === 'string' ? l : l.text)), ...(button ? ['', `${button.label}: ${button.url}`] : []), '', '– Kyoo'].join('\n');
  return { html, text };
}

async function brevo(to, subject, { html, text }) {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': process.env.BREVO_API_KEY || '', 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: { email: FROM, name: FROM_NAME }, to: [{ email: to }], subject, htmlContent: html, textContent: text }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Brevo responded ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
}

/** Sends an email. `secret` (e.g. a sign-in code) is masked when the console provider logs in production. */
async function sendMail(to, subject, content, { secret } = {}) {
  const body = layout(content);
  if (PROVIDER === 'brevo') return brevo(to, subject, body);
  let text = body.text;
  if (secret && PROD) text = text.split(secret).join('******');
  console.log(`[MAIL] to ${to} · ${subject}\n${text.replace(/^/gm, '  ')}`);
}

/** Fire-and-forget (booking updates). Never throws. */
function sendMailLater(to, subject, content) {
  if (!to) return;
  sendMail(to, subject, content).catch(e => console.error('Email failed:', e.message));
}

module.exports = { sendMail, sendMailLater, PROVIDER, escHtml };
