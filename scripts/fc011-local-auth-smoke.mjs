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

function findUrl(value, keyHint = '') {
  if (typeof value === 'string') {
    return /mailpit|mail_ui|inbucket/i.test(keyHint) && /^https?:\/\//.test(value) ? value : null;
  }
  if (!value || typeof value !== 'object') return null;
  for (const [key, child] of Object.entries(value)) {
    const hint = /mailpit|mail_ui|inbucket/i.test(key) ? key : keyHint;
    const found = findUrl(child, hint);
    if (found) return found;
  }
  return null;
}
const mailpitUrl = findUrl(status.endpoints) ?? findUrl(status);
assert.ok(mailpitUrl, 'Mailpit URL was not present in local Supabase status output');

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

  let message = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const inbox = await request(`${mailpitUrl.replace(/\/$/, '')}/api/v1/messages?limit=50`);
    assert.equal(inbox.response.ok, true, `Mailpit API unavailable: HTTP ${inbox.response.status}`);
    const items = inbox.body.messages ?? inbox.body.Messages ?? [];
    message = items.find(item => JSON.stringify(item.To ?? item.to ?? []).toLowerCase().includes(email.toLowerCase()));
    if (message) break;
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  assert.ok(message, 'OTP email was not captured by local Mailpit');
  const id = message.ID ?? message.Id ?? message.id;
  assert.ok(id, 'Mailpit message ID missing');
  const detail = await request(`${mailpitUrl.replace(/\/$/, '')}/api/v1/message/${encodeURIComponent(id)}`);
  assert.equal(detail.response.ok, true, 'Could not retrieve captured OTP email');
  // Mailpit versions return message bodies either as strings or nested objects
  // (for example Text.Body / HTML.Body). Walk only the captured message payload;
  // never print the message body, OTP, or verification URL to the Actions log.
  function collectStrings(value, output = []) {
    if (typeof value === 'string') output.push(value);
    else if (Array.isArray(value)) value.forEach(item => collectStrings(item, output));
    else if (value && typeof value === 'object') {
      for (const child of Object.values(value)) collectStrings(child, output);
    }
    return output;
  }
  const content = collectStrings(detail.body).join('\n');
  // The hosted Flashcards Auth setting uses an eight-digit OTP, while a fresh
  // local Supabase stack may default to six. Accept either valid configured
  // length; the Auth verify endpoint remains the authority on validity.
  const token = content.match(/(?:^|\\D)(\\d{6}|\\d{8})(?:\\D|$)/m)?.[1];
  if (!token) {
    const digitRunLengths = [...content.matchAll(/\\d+/g)].map(match => match[0].length);
    console.error('OTP extraction diagnostics (no message contents or digits):', {
      messageBodyKeys: Object.keys(detail.body),
      digitRunLengths
    });
  }
  assert.ok(token, 'Could not locate a six- or eight-digit OTP in local captured email');
  console.log('PASS: Auth email captured locally by Mailpit (message contents withheld)');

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
