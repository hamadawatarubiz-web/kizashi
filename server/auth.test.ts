import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSessionToken, hashPassword, hashSessionToken, verifyPassword } from './auth';
import { computeXWebhookCrcResponse, verifyXWebhookSignature } from './xApiConnector';

test('scrypt password hashing verifies matching password and rejects wrong password', () => {
  const hash = hashPassword('KizashiSeed2026!');
  assert.ok(hash.includes(':'));
  assert.equal(verifyPassword('KizashiSeed2026!', hash), true);
  assert.equal(verifyPassword('WrongPassword!', hash), false);
  assert.equal(verifyPassword('KizashiSeed2026!', 'invalid-format'), false);
});

test('session token generator creates unique high-entropy tokens and deterministic SHA-256 hashes', () => {
  const t1 = generateSessionToken();
  const t2 = generateSessionToken();
  assert.notEqual(t1, t2);
  assert.ok(t1.length >= 32);
  assert.equal(hashSessionToken(t1), hashSessionToken(t1));
  assert.notEqual(hashSessionToken(t1), hashSessionToken(t2));
});

test('X Activity API CRC token and HMAC-SHA256 webhook signature verification', () => {
  const secret = 'test-webhook-secret-2026';
  const crc = computeXWebhookCrcResponse('crc-challenge-token', secret);
  assert.ok(crc.startsWith('sha256='));

  const payload = JSON.stringify({ event_type: 'follow.follow', id: '12345' });
  const validSig = computeXWebhookCrcResponse(payload, secret);
  assert.equal(verifyXWebhookSignature(payload, validSig, secret), true);
  assert.equal(verifyXWebhookSignature(payload, 'sha256=invalid', secret), false);
  assert.equal(verifyXWebhookSignature(payload, undefined, secret), false);
  assert.equal(verifyXWebhookSignature(payload, validSig, ''), false);
});

