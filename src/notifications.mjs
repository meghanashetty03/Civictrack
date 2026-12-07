import dotenv from 'dotenv';

dotenv.config();

async function sendEmail({ to, subject, text }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from || !to) return;

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text }),
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) console.error(`CivicTrack email notification failed (${response.status}).`);
  } catch (error) {
    console.error('CivicTrack email notification could not be delivered:', error.message);
  }
}

export async function emailWardOfficers(query, wardId, { subject, text }) {
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return;
  const result = await query(
    `SELECT email FROM users WHERE role IN ('admin', 'staff') AND ward_id = $1`,
    [wardId]
  );
  await Promise.all(result.rows.map(user => sendEmail({ to: user.email, subject, text })));
}

export async function emailReporter(query, reporterId, { subject, text }) {
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return;
  const result = await query('SELECT email FROM users WHERE id = $1', [reporterId]);
  if (result.rows[0]) await sendEmail({ to: result.rows[0].email, subject, text });
}
