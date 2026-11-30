/**
 * DeepSeek 余额仪表盘 —— 已接入模型目录。
 *
 * 用量表要显示「全部配置接入的模型」，光靠会话日志只能看到「用过的」模型，
 * 所以这里通过 DSH 的 `llm` 服务拿注册的 provider 与各自模型目录：
 *
 *   ctx.llm.listProviders()  → [{ id, name }]
 *   ctx.llm.listModels(id)   → [{ provider, id, name }]
 *
 * 服务没注入、首次还没就绪或某 provider 查询失败时都不阻塞：先返回空/旧目录，
 * 后台刷新，下一次请求自然补上。最终合并时，会话里出现过但目录里没有的模型
 * （换过的、停用的）也保留，标记为未接入。
 */

const CACHE_TTL_MS = 5 * 60_000;
const PROVIDER_TIMEOUT_MS = 4_000;

/** @type {{ listProviders?: Function, listModels?: Function, listConfigurableProviders?: Function } | null} */
let service = null;
let snapshot = { at: 0, value: { source: 'none', providers: [], models: [], configurable: 0, refreshedAt: null } };
let refreshing = false;

/**
 * 注入 DSH 的 llm 服务实例。
 * @param service_ - Cordis 上下文里的 llm 服务。
 */
export function attachLlm(service_) {
  service = service_ || null;
}

/**
 * 当前目录快照（不阻塞）：超过 TTL 会顺手触发后台刷新。
 * @returns {{source: string, providers: Array<object>, models: Array<object>, configurable: number, refreshedAt: string|null}}
 */
export function catalogSnapshot() {
  if (!service) return { ...snapshot.value, source: 'none' };
  if (snapshot.at > 0 && Date.now() - snapshot.at < CACHE_TTL_MS) return snapshot.value;
  void refresh();
  return snapshot.value;
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`目录查询超时（${ms}ms）`)), ms);
    Promise.resolve(promise).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function refresh() {
  if (refreshing || !service) return;
  refreshing = true;
  try {
    const providers = (service.listProviders?.() || []).map((provider) => ({
      id: provider.id,
      name: provider.name || provider.id,
    }));

    const models = [];
    await Promise.all(
      providers.map(async (provider) => {
        try {
          const list = await withTimeout(service.listModels(provider.id), PROVIDER_TIMEOUT_MS);
          for (const model of list || []) {
            models.push({
              provider: provider.id,
              id: model.id,
              name: model.name || model.id,
              ...(model.description ? { description: model.description } : {}),
            });
          }
        } catch {
          /* 单个 provider 查询失败不影响其它 */
        }
      }),
    );

    let configurable = 0;
    try {
      configurable = service.listConfigurableProviders?.()?.length || 0;
    } catch {
      configurable = 0;
    }

    snapshot = {
      at: Date.now(),
      value: {
        source: providers.length ? 'llm' : 'sessions',
        providers,
        models,
        configurable,
        refreshedAt: new Date().toISOString(),
      },
    };
  } catch {
    snapshot = {
      at: Date.now(),
      value: { ...snapshot.value, source: snapshot.value.source === 'none' ? 'error' : snapshot.value.source },
    };
  } finally {
    refreshing = false;
  }
}

/**
 * 把会话日志里的按模型用量与目录合并成表格行。
 * @param {Array<object>} rows - token-usage 里按 provider/model 聚合的行。
 * @param {object} catalog - catalogSnapshot() 的返回值。
 * @param {string} [onlyProvider] - 只合并这个 provider 的模型与用量。
 * @returns {Array<object>} 合并后的行（配置了没用过的模型也会出现，total 为 0）。
 */
export function mergeModelRows(rows = [], catalog = {}, onlyProvider) {
  const keyOf = (provider, model) => `${provider || ''}\u0000${model || ''}`;
  const providerNames = new Map((catalog.providers || []).map((provider) => [provider.id, provider.name]));
  const scopedRows = onlyProvider ? rows.filter((row) => row.provider === onlyProvider) : rows;
  const usage = new Map(scopedRows.map((row) => [keyOf(row.provider, row.model), row]));
  const models = onlyProvider
    ? (catalog.models || []).filter((model) => model.provider === onlyProvider)
    : catalog.models || [];
  const merged = [];

  for (const model of models) {
    const used = usage.get(keyOf(model.provider, model.id));
    merged.push({
      provider: model.provider,
      providerName: providerNames.get(model.provider) || model.provider,
      model: model.id,
      modelName: model.name || model.id,
      configured: true,
      input: used?.input || 0,
      output: used?.output || 0,
      cacheRead: used?.cacheRead || 0,
      cacheWrite: used?.cacheWrite || 0,
      total: used?.total || 0,
      requests: used?.requests || 0,
      lastAt: used?.lastAt || 0,
    });
    usage.delete(keyOf(model.provider, model.id));
  }

  // 会话里出现过、但当前目录里没有的（换过模型或 provider 已停用）。
  for (const used of usage.values()) {
    merged.push({
      provider: used.provider,
      providerName: providerNames.get(used.provider) || used.provider || '未知 provider',
      model: used.model,
      modelName: used.model || '未知模型',
      configured: false,
      input: used.input,
      output: used.output,
      cacheRead: used.cacheRead,
      cacheWrite: used.cacheWrite,
      total: used.total,
      requests: used.requests,
      lastAt: used.lastAt,
    });
  }

  merged.sort(
    (a, b) =>
      b.total - a.total ||
      Number(b.configured) - Number(a.configured) ||
      `${a.provider}/${a.model}`.localeCompare(`${b.provider}/${b.model}`),
  );
  return merged;
}
