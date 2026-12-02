import { readFile, writeFile, mkdir, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export const MODEL_PRICE_FEN = Object.freeze({ 'gpt-image-2-1K': 10, 'gpt-image-2.5': 30 });
export const DAILY_LIMIT_FEN = 500;
export const money = fen => `¥${(fen / 100).toFixed(2)}`;

export class GenerationBudget {
  constructor(file, now = () => new Date()) {
    this.file = file;
    this.now = now;
    this.queue = Promise.resolve();
    this.data = null;
  }
  date() {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(this.now()).map(part => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }
  async locked(action) {
    const result = this.queue.then(async () => {
      if (!this.data) {
        try {
          this.data = JSON.parse(await readFile(this.file, 'utf8'));
          if (this.data.version !== 1 || !this.data.days || typeof this.data.days !== 'object') throw new Error('额度记录格式无效');
        } catch (error) {
          if (error.code !== 'ENOENT') { this.data = null; throw error; }
          this.data = { version: 1, days: {} };
        }
      }
      return action();
    });
    this.queue = result.catch(() => {});
    return result;
  }
  userKey(userId) {
    if (!userId) throw new Error('缺少用户标识');
    return crypto.createHash('sha256').update(userId).digest('hex');
  }
  snapshot(key, date = this.date()) {
    const spentFen = Object.values(this.data.days[date]?.[key] || {}).reduce((sum, cost) => sum + cost, 0);
    if (!Number.isSafeInteger(spentFen) || spentFen < 0) throw new Error('额度记录金额无效');
    return { date, timezone: 'Asia/Shanghai', currency: 'CNY', dailyLimitFen: DAILY_LIMIT_FEN,
      spentFen, remainingFen: Math.max(0, DAILY_LIMIT_FEN - spentFen), prices: MODEL_PRICE_FEN };
  }
  async save() {
    await mkdir(path.dirname(this.file), { recursive: true });
    const temp = `${this.file}.${crypto.randomUUID()}.tmp`;
    try {
      await writeFile(temp, JSON.stringify(this.data), { mode: 0o600 });
      await rename(temp, this.file);
    } finally {
      try { await unlink(temp); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  }
  status(userId) {
    return this.locked(() => this.snapshot(this.userKey(userId)));
  }
  restoreReceipts(userId, receipts) {
    return this.locked(async () => {
      const key = this.userKey(userId), date = this.date();
      const added = [];
      for (const receipt of receipts) {
        if (receipt.date !== date || !/^[\w-]{12}$/.test(receipt.id) || ![10, 20, 30, 40, 60].includes(receipt.costFen)) continue;
        const day = this.data.days[date] ||= {};
        const requests = day[key] ||= {};
        if (!Object.hasOwn(requests, receipt.id)) {
          requests[receipt.id] = receipt.costFen;
          added.push(receipt.id);
        }
      }
      if (added.length) {
        try { await this.save(); }
        catch (error) { for (const id of added) delete this.data.days[date][key][id]; throw error; }
      }
      return this.snapshot(key, date);
    });
  }
  reserve(userId, model, count = 1) {
    if (!Number.isSafeInteger(count) || count < 1 || count > 2) return Promise.reject(new Error('生成张数无效'));
    return this.reserveModels(userId, Array(count).fill(model));
  }
  reserveModels(userId, models, { unlimited = false } = {}) {
    return this.locked(async () => {
      if (!Array.isArray(models) || models.length < 1 || models.length > 2 || models.some(model => !Object.hasOwn(MODEL_PRICE_FEN, model))) return { ok: false, status: 400, error: '所选模型尚未配置生成费用。' };
      const key = this.userKey(userId), date = this.date(), costFen = models.reduce((sum, model) => sum + MODEL_PRICE_FEN[model], 0);
      const before = this.snapshot(key, date);
      if (!unlimited && before.remainingFen < costFen) return { ok: false, status: 429, code: 'DAILY_BUDGET_EXCEEDED',
        error: `今日剩余额度 ${money(before.remainingFen)}，本次需 ${money(costFen)}。每日限额 ${money(DAILY_LIMIT_FEN)}。`, budget: before };
      const id = crypto.randomBytes(9).toString('base64url');
      const day = this.data.days[date] ||= {};
      const requests = day[key] ||= {};
      requests[id] = costFen;
      try { await this.save(); } catch (error) { delete requests[id]; throw error; }
      return { ok: true, type: 'money', reserved: true, date, key, id, costFen, budget: this.snapshot(key, date) };
    });
  }
  release(reservation) {
    return this.locked(async () => {
      const requests = this.data.days[reservation.date]?.[reservation.key];
      if (requests && Object.hasOwn(requests, reservation.id)) {
        const cost = requests[reservation.id];
        delete requests[reservation.id];
        try { await this.save(); } catch (error) { requests[reservation.id] = cost; throw error; }
      }
      return this.snapshot(reservation.key);
    });
  }
}
