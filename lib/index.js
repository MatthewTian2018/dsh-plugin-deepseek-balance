/**
 * DeepSeek 余额仪表盘 —— Host 半边。
 *
 * 在 DSH 的 Web 服务上挂两条只读/单写路由，由浏览器半边轮询：
 *   GET  /api/deepseek-balance/summary   余额 + 趋势 + 统计 + 预算 + token 用量
 *   POST /api/deepseek-balance/budget    {"budget": 100}
 *
 * API Key 只在这里读取并只用于请求 api.deepseek.com，绝不下发浏览器。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { catalogSnapshot, attachLlm, mergeModelRows } from './model-catalog.js';
import { getUsage } from './token-usage.js';

/** Cordis 插件名。 */
export const name = 'deepseek-balance';

/** 依赖 Web 服务来挂路由。 */
export const inject = ['webServer'];

const API_BASE = (process.env.DEEPSEEK_API_BASE || 'https://api.deepseek.com').replace(/\/+$/, '');
const DATA_DIR = path.join(os.homedir(), '.dsh', 'deepseek-balance');
const HISTORY_FILE = path.join(DATA_DIR, 'history.json');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

const CACHE_TTL_MS = 15_000;
const SNAPSHOT_GAP_MS = 45_000;
const MAX_HISTORY = 20_000;
const FETCH_TIMEOUT_MS = 15_000;
const BACKGROUND_SAMPLE_MS = 10 * 60_000;

let lastResult = null;
let lastError = null;
let inflight = null;

/* ------------------------------------------------------------------ 存储 */

function ensureDir() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch {
    /* 目录不可写时退化为纯内存，仪表盘仍可用 */
  }
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  try {
    ensureDir();
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value));
    fs.renameSync(tmp, file);
  } catch {
    /* 写盘失败不影响本次读取 */
  }
}

function loadConfig() {
  const raw = readJson(CONFIG_FILE, null);
  const budget = Number(raw?.budget);
  return { budget: Number.isFinite(budget) && budget > 0 ? budget : 100 };
}

function loadHistory() {
  const raw = readJson(HISTORY_FILE, null);
  if (!Array.isArray(raw)) return [];
  return raw.filter((row) => row && Number.isFinite(row.t) && Number.isFinite(row.total));
}

function saveHistory(rows) {
  const trimmed = rows.length > MAX_HISTORY ? rows.slice(rows.length - MAX_HISTORY) : rows;
  writeJson(HISTORY_FILE, trimmed);
  return trimmed;
}

/* ------------------------------------------------------------------ 密钥 */

function readApiKey() {
  if (process.env.DEEPSEEK_API_KEY?.trim()) return process.env.DEEPSEEK_API_KEY.trim();
  const candidates = [
    path.join(os.homedir(), '.dsh', '.credentials.yaml'),
    path.join(os.homedir(), '.dsh', 'credentials.yaml'),
  ];
  for (const file of candidates) {
    try {
      const text = fs.readFileSync(file, 'utf8');
      const match = text.match(/DEEPSEEK_API_KEY\s*[:=]\s*["']?([A-Za-z0-9_\-]+)/);
      if (match?.[1]) return match[1];
    } catch {
      /* 继续找下一个候选文件 */
    }
  }
  return null;
}

/* ------------------------------------------------------------------ 取数 */

function toNumber(value) {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

function normalize(json) {
  const infos = Array.isArray(json?.balance_infos) ? json.balance_infos : [];
  const preferred = infos.find((i) => i?.currency === 'CNY') || infos[0] || {};
  return {
    isAvailable: Boolean(json?.is_available),
    currency: preferred.currency || 'CNY',
    total: toNumber(preferred.total_balance),
    granted: toNumber(preferred.granted_balance),
    toppedUp: toNumber(preferred.topped_up_balance),
  };
}

async function fetchBalance() {
  const key = readApiKey();
  if (!key) {
    const error = new Error('未找到 DeepSeek API Key（可设置环境变量 DEEPSEEK_API_KEY）');
    error.code = 'NO_API_KEY';
    throw error;
  }
  const response = await fetch(`${API_BASE}/user/balance`, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const text = await response.text();
  if (!response.ok) {
    const error = new Error(`DeepSeek 接口返回 ${response.status}${text ? `：${text.slice(0, 160)}` : ''}`);
    error.code = 'UPSTREAM_ERROR';
    throw error;
  }
  try {
    return normalize(JSON.parse(text));
  } catch {
    const error = new Error('DeepSeek 返回了无法解析的内容');
    error.code = 'BAD_RESPONSE';
    throw error;
  }
}

function recordSnapshot(balance) {
  let rows = loadHistory();
  const last = rows[rows.length - 1];
  const changed = !last || last.total !== balance.total || last.granted !== balance.granted;
  if (!last || changed || Date.now() - last.t >= SNAPSHOT_GAP_MS) {
    rows = rows.concat({
      t: Date.now(),
      currency: balance.currency,
      total: Number(balance.total.toFixed(4)),
      granted: Number(balance.granted.toFixed(4)),
      toppedUp: Number(balance.toppedUp.toFixed(4)),
    });
    rows = saveHistory(rows);
  }
  return rows;
}

function statsFor(rows, days = 7) {
  if (!rows.length) {
    return { points: 0, dailyBurn: 0, daysLeft: null, change: 0, spanHours: 0 };
  }
  const cutoff = days ? Date.now() - days * 86_400_000 : 0;
  const window = rows.filter((row) => row.t >= cutoff);
  const first = window[0] || rows[0];
  const last = rows[rows.length - 1];
  const spanHours = (last.t - first.t) / 3_600_000;
  const drop = first.total - last.total;
  const dailyBurn = spanHours >= 0.5 ? (drop / spanHours) * 24 : 0;
  const daysLeft = dailyBurn > 0.001 ? last.total / dailyBurn : null;
  return {
    points: window.length,
    dailyBurn: Math.max(0, Number(dailyBurn.toFixed(4))),
    daysLeft: daysLeft && Number.isFinite(daysLeft) ? Number(daysLeft.toFixed(1)) : null,
    change: Number((last.total - first.total).toFixed(4)),
    spanHours: Number(spanHours.toFixed(3)),
  };
}

/**
 * token 用量快照。
 * 会话日志读失败不该影响余额主功能，所以这里吞掉异常并给出空快照。
 */
async function usageSnapshot() {
  try {
    const usage = await getUsage();
    const catalog = catalogSnapshot();
    const merge = (window) => ({
      ...window,
      rows: mergeModelRows(window?.rows || [], catalog),
    });
    return {
      ...usage,
      models: {
        catalog: {
          source: catalog.source,
          providers: (catalog.providers || []).length,
          models: (catalog.models || []).length,
          configurable: catalog.configurable || 0,
          refreshedAt: catalog.refreshedAt || null,
        },
        day: merge(usage.models?.day),
        week: merge(usage.models?.week),
        month: merge(usage.models?.month),
      },
    };
  } catch (error) {
    return {
      ok: false,
      available: false,
      error: { message: error?.message || String(error) },
      totals: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, requests: 0 },
      day: { granularity: 'day', buckets: [] },
      week: { granularity: 'week', buckets: [] },
      month: { granularity: 'month', buckets: [] },
      models: { catalog: { source: 'error' }, day: { rows: [] }, week: { rows: [] }, month: { rows: [] } },
    };
  }
}

const ZERO_TOTALS = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, requests: 0 });

/** 目录元信息（不含完整模型列表）。 */
function catalogMeta() {
  const catalog = catalogSnapshot();
  return {
    source: catalog.source,
    providers: (catalog.providers || []).length,
    models: (catalog.models || []).length,
    configurable: catalog.configurable || 0,
    refreshedAt: catalog.refreshedAt || null,
  };
}

/**
 * 组装「按厂商/模型」选项卡的数据。
 *
 * DeepSeek 的多个 provider（官方 / 账户等）指向同一个账户、同一份余额，
 * 所以合并成一个选项卡：余额只查一次，用量按 provider 累加、模型行按模型 id
 * 去重累加。其它厂商一个 provider 一个选项卡，没有余额接口时只给用量。
 * @param {object} args - usage / balance / stats / history / budget。
 * @returns {Array<object>} 面板数组。
 */
function providerPanels({ usage, balance, stats, history, budget }) {
  const catalog = catalogSnapshot();
  const catalogProviders = catalog.providers || [];
  const datasets = new Map((usage?.providers || []).map((item) => [item.provider, item]));
  const kindOf = (id) => (/deepseek/i.test(String(id || '')) ? 'deepseek' : 'other');
  const emptyWindow = (granularity) => ({ granularity, buckets: [] });

  // 先分组：DeepSeek 系合并成一个组，其它 provider 各自成组。
  const groups = [];
  const ensureGroup = (id, name) => {
    const kind = kindOf(id);
    if (kind === 'deepseek') {
      let group = groups.find((item) => item.kind === 'deepseek');
      if (!group) {
        group = { key: 'deepseek', name: name || id, kind, providers: [] };
        groups.push(group);
      }
      if (group.providers.indexOf(id) < 0) group.providers.push(id);
      return group;
    }
    let group = groups.find((item) => item.key === id);
    if (!group) {
      group = { key: id, name: name || id, kind, providers: [id] };
      groups.push(group);
    }
    return group;
  };

  for (const provider of catalogProviders) ensureGroup(provider.id, provider.name);
  for (const id of datasets.keys()) ensureGroup(id, id);
  if (!groups.length) ensureGroup('deepseek', 'DeepSeek');

  // 合并一个组内各 provider 的用量。
  const mergeUsage = (group) => {
    const totals = ZERO_TOTALS();
    let lastEventAt = null;
    const windows = { day: null, week: null, month: null };
    const rows = { day: new Map(), week: new Map(), month: new Map() };
    const modelWindowMeta = {};

    for (const id of group.providers) {
      const dataset = datasets.get(id);
      if (!dataset) continue;
      for (const key of Object.keys(totals)) totals[key] += dataset.totals?.[key] || 0;
      if (dataset.lastEventAt && (!lastEventAt || dataset.lastEventAt > lastEventAt)) lastEventAt = dataset.lastEventAt;

      for (const window of ['day', 'week', 'month']) {
        const buckets = dataset[window]?.buckets || [];
        if (!windows[window]) {
          windows[window] = buckets.map((bucket) => ({ ...bucket }));
        } else {
          const index = new Map(windows[window].map((bucket) => [bucket.key, bucket]));
          for (const bucket of buckets) {
            const target = index.get(bucket.key);
            if (!target) continue;
            target.input += bucket.input;
            target.output += bucket.output;
            target.cacheRead += bucket.cacheRead;
            target.total += bucket.total;
            target.requests += bucket.requests;
          }
        }

        if (!modelWindowMeta[window] && dataset.models?.[window]) modelWindowMeta[window] = dataset.models[window];
        const merged = mergeModelRows(dataset.models?.[window]?.rows || [], catalog, id);
        for (const row of merged) {
          const current = rows[window].get(row.model);
          if (!current) {
            rows[window].set(row.model, { ...row, providerName: group.name });
            continue;
          }
          current.input += row.input;
          current.output += row.output;
          current.cacheRead += row.cacheRead;
          current.cacheWrite += row.cacheWrite;
          current.total += row.total;
          current.requests += row.requests;
          current.configured = Boolean(current.configured) || Boolean(row.configured);
          if (row.lastAt > current.lastAt) current.lastAt = row.lastAt;
        }
      }
    }

    const billed = totals.input + totals.cacheRead;
    const modelsOf = (window) => {
      const list = [...rows[window].values()].sort(
        (a, b) => b.total - a.total || Number(b.configured) - Number(a.configured) || String(a.model).localeCompare(String(b.model)),
      );
      return {
        from: modelWindowMeta[window]?.from || Date.now(),
        to: modelWindowMeta[window]?.to || Date.now(),
        rows: list,
      };
    };

    return {
      totals,
      cacheHitRate: billed > 0 ? Number((totals.cacheRead / billed).toFixed(4)) : 0,
      lastEventAt,
      day: windows.day ? { granularity: 'day', buckets: windows.day } : emptyWindow('day'),
      week: windows.week ? { granularity: 'week', buckets: windows.week } : emptyWindow('week'),
      month: windows.month ? { granularity: 'month', buckets: windows.month } : emptyWindow('month'),
      models: { day: modelsOf('day'), week: modelsOf('week'), month: modelsOf('month') },
    };
  };

  return groups.map((group) => {
    const deepseek = group.kind === 'deepseek';
    return {
      id: group.key,
      name: group.name,
      kind: group.kind,
      providers: group.providers,
      balanceCapable: deepseek && Boolean(balance),
      balance: deepseek && balance ? balance : null,
      stats: deepseek && stats ? stats : null,
      history: deepseek && history ? history : [],
      budget: deepseek ? budget ?? null : null,
      usage: mergeUsage(group),
    };
  });
}

async function summary(force = false) {
  if (!force && inflight) return inflight;
  if (!force && lastResult && Date.now() - lastResult.at < CACHE_TTL_MS) return lastResult.payload;

  const task = (async () => {
    try {
      const balance = await fetchBalance();
      const history = recordSnapshot(balance);
      const stats = statsFor(history, 7);
      const budget = loadConfig().budget;
      const usage = await usageSnapshot();
      const payload = {
        ok: true,
        fetchedAt: new Date().toISOString(),
        balance,
        stats,
        budget,
        history: history.slice(-2000),
        usage,
        catalog: catalogMeta(),
        providers: providerPanels({ usage, balance, stats, history, budget }),
        stale: false,
      };
      lastResult = { at: Date.now(), payload };
      lastError = null;
      return payload;
    } catch (error) {
      lastError = { message: error?.message || String(error), code: error?.code || 'ERROR' };
      if (lastResult) {
        return { ...lastResult.payload, stale: true, error: lastError };
      }
      const history = loadHistory();
      const fallbackRow = history[history.length - 1] || null;
      const fallbackBalance = fallbackRow
        ? {
            currency: fallbackRow.currency,
            total: fallbackRow.total,
            granted: fallbackRow.granted,
            toppedUp: fallbackRow.toppedUp,
            isAvailable: null,
          }
        : null;
      const stats = statsFor(history, 7);
      const budget = loadConfig().budget;
      const usage = await usageSnapshot();
      return {
        ok: false,
        fetchedAt: null,
        balance: fallbackBalance,
        stats,
        budget,
        history: history.slice(-2000),
        usage,
        catalog: catalogMeta(),
        providers: providerPanels({ usage, balance: fallbackBalance, stats, history, budget }),
        stale: true,
        error: lastError,
      };
    } finally {
      inflight = null;
    }
  })();
  inflight = task;
  return task;
}

/* ------------------------------------------------------------------ 路由 */

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

/**
 * 挂载仪表盘路由。
 * @param ctx - Cordis 上下文，已注入 webServer。
 */
export function apply(ctx) {
  ensureDir();
  const base = '/api/deepseek-balance';

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'exact',
        path: `${base}/summary`,
        resource: async (request) => {
          const force = new URL(request.url, 'http://local').searchParams.get('force') === '1';
          try {
            const payload = await summary(force);
            return jsonResponse(payload);
          } catch (error) {
            return jsonResponse({ ok: false, error: { message: error?.message || String(error) } });
          }
        },
      }),
    'deepseek-balance: summary route',
  );

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'exact',
        path: `${base}/budget`,
        resource: async (request) => {
          if (request.method !== 'POST') {
            return jsonResponse({ ok: false, error: '仅支持 POST' }, 405);
          }
          let body;
          try {
            body = await request.json();
          } catch {
            return jsonResponse({ ok: false, error: '请求体必须是 JSON' }, 400);
          }
          const budget = Number(body?.budget);
          if (!Number.isFinite(budget) || budget <= 0) {
            return jsonResponse({ ok: false, error: '预算需为正数' }, 400);
          }
          const config = { budget: Math.round(budget * 100) / 100 };
          writeJson(CONFIG_FILE, config);
          return jsonResponse({ ok: true, budget: config.budget });
        },
      }),
    'deepseek-balance: budget route',
  );

  // 页面没打开时也保持采样，趋势才不会断档。
  // timer 是可选依赖：没有 timer 服务时只靠页面轮询，插件本身照常可用。
  // llm 是可选依赖：拿得到就用它列「全部配置接入模型」，拿不到就只用会话日志。
  ctx.inject(['llm'], (llmCtx) => {
    attachLlm(llmCtx.llm);
  });

  ctx.inject(['timer'], (timerCtx) => {
    timerCtx.interval(() => {
      void summary(true).catch(() => {});
    }, BACKGROUND_SAMPLE_MS);
  });
}
