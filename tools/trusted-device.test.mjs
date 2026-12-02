import test from 'node:test';
import assert from 'node:assert/strict';
import { TrustedDevices } from './trusted-device.mjs';

test('device exemption is bound to the browser identity, signed, durable and issued once', () => {
  let now = Date.now();
  const devices = new TrustedDevices('test-device-secret', () => now);
  const grant = devices.createGrant();
  const cookie = devices.claim(grant.token, 'browser-a', true);
  assert.match(cookie, /HttpOnly.*Secure/);
  assert.equal(devices.claim(grant.token, 'browser-b'), null);
  assert.equal(devices.allows(cookie, 'browser-a'), true);
  assert.equal(devices.allows(cookie, 'browser-b'), false);
  assert.equal(devices.allows(cookie.replace(/\.[^.]+;/, '.tampered;'), 'browser-a'), false);
  assert.equal(new TrustedDevices('test-device-secret', () => now).allows(cookie, 'browser-a'), true);
  assert.equal(new TrustedDevices('other-secret', () => now).allows(cookie, 'browser-a'), false);
  const expiredGrant = devices.createGrant();
  now += 6 * 60 * 1000;
  assert.equal(devices.claim(expiredGrant.token, 'browser-a'), null);
  now += 366 * 86400000;
  assert.equal(devices.allows(cookie, 'browser-a'), false);
});
