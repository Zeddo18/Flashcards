import test from 'node:test';
import assert from 'node:assert/strict';
import { extractOtpFromMailpitMessage } from './fc011-otp-extract.mjs';

test('extracts OTP from Mailpit plain-text body', () => {
  assert.equal(extractOtpFromMailpitMessage({
    Date: '2026-12-07T02:05:29Z',
    ID: '12345678',
    Text: 'Your verification code is 482916. It expires soon.'
  }), '482916');
});

test('extracts eight-digit OTP from HTML body', () => {
  assert.equal(extractOtpFromMailpitMessage({
    HTML: '<p>Your one-time code: <strong>12345678</strong></p>'
  }), '12345678');
});

test('does not mistake Mailpit metadata for an OTP', () => {
  assert.equal(extractOtpFromMailpitMessage({
    Date: '2026-12-07T02:05:29Z',
    ID: '12345678',
    MessageID: '987654321',
    Subject: 'Sign in',
    Text: 'Open the email link to continue.'
  }), null);
});

test('rejects ambiguous standalone numeric values', () => {
  assert.equal(extractOtpFromMailpitMessage({
    Text: 'Reference 123456 and secondary value 654321'
  }), null);
});

test('does not truncate a longer numeric run into a shorter OTP', () => {
  assert.equal(extractOtpFromMailpitMessage({
    Text: 'Your verification code is 1234567'
  }), null);
});
