import fs from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const statusPath = process.argv[2];
assert.ok(statusPath, 'Pass the local Supabase status JSON path');
const status = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
const env = status.env ?? {};
const apiUrl = env.API_URL;
const anonKey = env.ANON_KEY ?? env.PUBLISHABLE_KEY;
const serviceKey = env.SERVICE_ROLE_KEY;
assert.ok(apiUrl && anonKey && serviceKey, 'Local API URL and local-only keys are required');

const inbucketUrl = status.endpoints?.INBUCKET_URL ?? status.endpoints?.inbucket_url;
assert.ok(inbucketUrl, 'Inbucket URL was not present in local Supabase status output');

const headers = { apikey: anonKey, 'content-type': 'application/json' };
const email = `fc011-${randomUUID()}@example.test`;
let userId = null;
let accessToken = null;

async function request(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(15000) });
  const text = await response.text();
  let body = {};
  try { body = text ? JSON.parse(text) : {}; } catch {}
  return { response, body, text };
}

try {
  const health = await request(`${apiUrl}/auth/v1/health`, { headers });
  assert.equal(health.response.ok, true, `Local Auth health endpoint failed: HTTP ${health.response.status}`);
  console.log('PASS: local Supabase Auth health endpoint');

  const otp = await request(`${apiUrl}/auth/v1/otp`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ email, create_user: true })
  });
  assert.equal(otp.response.ok, true, `Local OTP request failed: HTTP ${otp.response.status} ${otp.text.slice(0, 300)}`);
  console.log('PASS: local Auth accepted OTP request for synthetic address');

  const mailbox = email.split('@')[0];
  let message = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const inbox = await request(`${inbucketUrl.replace(/\/$/, '')}/api/v1/mailbox/${encodeURIComponent(mailbox)}`);
    assert.equal(inbox.response.ok, true, `Inbucket mailbox API unavailable: HTTP ${inbox.response.status}`);
    const items = Array.isArray(inbox.body) ? inbox.body : [];
    message = items.at(-1) ?? null;
    if (message) break;
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  assert.ok(message?.id, 'OTP email was not captured in the synthetic Inbucket mailbox');
  const detail = await request(`${inbucketUrl.replace(/\/$/, '')}/api/v1/mailbox/${encodeURIComponent(mailbox)}/${encodeURIComponent(message.id)}`);
  assert.equal(detail.response.ok, true, `Could not retrieve Inbucket message body: HTTP ${detail.response.status}`);
  const emailText = detail.body?.body?.text ?? '';
  const emailHtml = detail.body?.body?.html ?? '';
  const { extractOtpFromMailpitMessage } = await import('./fc011-otp-extract.mjs');
  const token = extractOtpFromMailpitMessage({ Text: emailText, HTML: emailHtml });
  // Emit only digit-redacted template text; never expose the OTP or email address.
  console.log('Inbucket template diagnostics (all digit runs redacted):', {
    bodyLength: emailText.length + emailHtml.length,
    digitRunLengths: [...emailText, ...emailHtml].join('').match(/[0-9]+/g)?.map(run => run.length) ?? [],
    redactedBody: [emailText, emailHtml].join('\n').replace(/[0-9]+/g, match => `[digits:${match.length}]`).slice(0, 1200)
  });
  assert.ok(token, 'Could not locate an unambiguous six- or eight-digit OTP in the Inbucket email body');
  console.log('PASS: Auth email captured locally by Inbucket (message contents withheld)');

  const verified = await request(`${apiUrl}/auth/v1/verify`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ email, token, type: 'email' })
  });
  assert.equal(verified.response.ok, true, `Local OTP verification failed: HTTP ${verified.response.status} ${verified.text.slice(0, 300)}`);
  accessToken = verified.body.access_token;
  userId = verified.body.user?.id;
  assert.ok(accessToken && userId, 'OTP verification did not return a user session');
  console.log('PASS: local OTP verification returned an authenticated session');

  const signedOut = await request(`${apiUrl}/auth/v1/logout`, {
    method: 'POST',
    headers: { ...headers, authorization: `Bearer ${accessToken}` }
  });
  assert.equal(signedOut.response.ok, true, `Local sign-out failed: HTTP ${signedOut.response.status}`);
  accessToken = null;
  console.log('PASS: local Auth sign-out');
} finally {
  if (userId) {
    const deleted = await request(`${apiUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
      headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` }
    });
    assert.ok(deleted.response.ok || deleted.response.status === 404, 'Could not clean up synthetic local Auth user');
    console.log('PASS: synthetic local Auth user cleaned up');
  }
}
