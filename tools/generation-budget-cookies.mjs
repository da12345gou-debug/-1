import crypto from 'node:crypto';

const prefix = 'gtm_budget_';
const costs = new Set([10, 20, 30, 40, 60]);
const signature = (user, date, id, cost, secret) => crypto.createHmac('sha256', secret)
  .update(`${user}\n${date}\n${id}\n${cost}`).digest('base64url');

export function readBudgetReceipts(cookieHeader, user, secret, today) {
  const found = new Map();
  for (const part of String(cookieHeader || '').split(';')) {
    const at = part.indexOf('=');
    const name = part.slice(0, at).trim();
    if (at < 0 || !name.startsWith(prefix)) continue;
    const id = name.slice(prefix.length);
    const [date, costText, supplied, extra] = part.slice(at + 1).trim().split('.');
    const costFen = Number(costText);
    if (!/^[\w-]{12}$/.test(id) || date !== today || !costs.has(costFen) || extra || !supplied) continue;
    const expected = Buffer.from(signature(user, date, id, costFen, secret));
    const actual = Buffer.from(supplied);
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) continue;
    found.set(id, { id, date, costFen });
  }
  return [...found.values()];
}

export function budgetReceiptCookie(reservation, user, secret, now = Date.now(), secure = false) {
  const { date, id, costFen } = reservation;
  const expires = new Date(`${date}T00:00:00+08:00`).getTime() + 86400000;
  const maxAge = Math.max(1, Math.min(86400, Math.ceil((expires - now) / 1000)));
  const value = `${date}.${costFen}.${signature(user, date, id, costFen, secret)}`;
  return `${prefix}${id}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}
