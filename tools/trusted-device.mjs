import crypto from 'node:crypto';

export const trustedDeviceCookieName = 'gtm_unlimited_device';
export class TrustedDevices {
  constructor(secret, now = () => Date.now()) { this.secret = secret; this.now = now; this.grants = new Map(); }
  sign(value) { return crypto.createHmac('sha256', this.secret).update(value).digest('base64url'); }
  createGrant() {
    const now = this.now();
    for (const [key, expires] of this.grants) if (expires <= now) this.grants.delete(key);
    const token = crypto.randomBytes(32).toString('base64url'), expiresAt = now + 5 * 60 * 1000;
    this.grants.set(token, expiresAt);
    return { token, expiresAt };
  }
  claim(token, userId, secure = false) {
    const expires = this.grants.get(token);
    this.grants.delete(token);
    if (!userId || !expires || expires <= this.now()) return null;
    const payload = Buffer.from(JSON.stringify({ userId, expiresAt: this.now() + 365 * 86400000 })).toString('base64url');
    return `${trustedDeviceCookieName}=${payload}.${this.sign(payload)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${secure ? '; Secure' : ''}`;
  }
  allows(cookieHeader, userId) {
    const value = String(cookieHeader || '').split(';').map(v => v.trim()).find(v => v.startsWith(trustedDeviceCookieName + '='))?.slice(trustedDeviceCookieName.length + 1);
    if (!value || !userId) return false;
    const [payload, signature, extra] = value.split('.');
    if (!payload || !signature || extra) return false;
    const expected = Buffer.from(this.sign(payload)), supplied = Buffer.from(signature);
    if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) return false;
    try { const data = JSON.parse(Buffer.from(payload, 'base64url')); return data.userId === userId && data.expiresAt > this.now(); } catch { return false; }
  }
}
