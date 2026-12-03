# dsh-plugin-deepseek-balance

多厂商 Token 余额仪表盘插件 —— 在 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）左栏点「Token 余额」，按已接入的厂商/模型切换选项卡，查看该厂商的账户余额（若能查到）与 token 用量趋势。

```
左栏 → Token 余额（中央主区整页）
┌────────────────────────────────────────────────────────┐
│  [ DeepSeek 官方 ] [ DeepSeek 账户 ] [ 小米 MiMo ]   ● 实时 │
│  ┌────────┐   总余额 ¥62.48                             │
│  │  62%   │   赠金 ¥0.00 · 充值 ¥62.48                  │
│  └────────┘   预算 ¥100 · 预计可用 244 天                │
│  余额趋势 ────╲╱────  24 小时 / 7 天 / 30 天 / 全部       │
│  Token 使用趋势 ────  按天 / 按周 / 按月                  │
│  按模型：DeepSeek Flash 414.61M · DeepSeek V4 Pro 未使用  │
└────────────────────────────────────────────────────────┘
```

![左栏入口 + 整页仪表盘](./docs/sidebar-entry.png)

## 这是什么

**DeepSeek Harness（DSH）插件**，不是独立应用。它由两半组成，并用 `dsh.bundle` 声明自己是可安装的**组合包（bundle）**：

| 信号 | 位置 |
| --- | --- |
| `dsh-plugin` topic | 本仓库 GitHub Topics（`dsh-plugin`、`dsh`、`deepseek-harness`…） |
| `dsh.bundle` 声明 | 根目录 `package.json` → `"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }` |
| 插件模块（导出 `apply(ctx)`） | `lib/index.js`：`export const name`、`export const inject`、`export function apply(ctx)` |
| 浏览器半边 | `lib/client.js`：`window.__ModuleLoader__.load({ id: 'dsh-plugin-deepseek-balance', … })` |
| Token 用量模块 | `lib/token-usage.js`：读 `~/.dsh/sessions` 里多帧 zstd 会话日志，按天/周/月聚合 |
| 模型目录模块 | `lib/model-catalog.js`：通过 `ctx.llm` 列出已接入的 provider 与模型，合并出「按模型」表 |

一句话价值：**装完不用再切浏览器查余额 —— 左栏点一下就打开仪表盘，还剩多少钱、按当前速度还能撑几天一眼看到。**

安装就一行（桌面端把 `web` 换成 `desktop`）：

```bash
dsh plugin --profile web add github:MatthewTian2018/dsh-plugin-deepseek-balance
```

> ⚠️ **不要用裸包名安装本插件**：npm 上 `dsh-plugin-deepseek-balance` 是另一位作者（`fanlr`）发布的**同名不同项目**（`dsh-plugins/packages/balance`）。本插件目前没有、也不能用这个名字发到 npm，请按上面的 `github:` 形式或 tgz 安装。

## 功能

![按厂商选项卡](./docs/tabs-deepseek.png)

- **按厂商 / 模型选项卡**：读取 DSH 已接入的 provider（`ctx.llm.listProviders()`），每个厂商一个选项卡，切换后整页内容跟着切到该厂商；DeepSeek 的多个 provider（官方 / 账户）指向同一账户，会合并成一个「DeepSeek」选项卡。
- **每个选项卡内全套内容**：账户余额仪表（有余额接口的厂商）、余额趋势、该厂商的 token 使用趋势、该厂商的按模型明细；没有余额接口的厂商（如小米 MiMo）只显示用量统计与趋势。
- **环形仪表**：以预算为分母显示当前余额占比，预算可在页面内直接改（防抖 450 ms 落盘）。
- **余额构成**：区分充值余额与赠送余额，多币种按币种符号显示（CNY / USD / EUR / JPY）。
- **消耗指标**：日均消耗、按当前速率可用的天数、预算剩余、距上次快照时间。
- **余额趋势**：24 小时 / 7 天 / 30 天 / 全部四档，鼠标悬停看单点数值，宽度自适应（ResizeObserver）。
- **Token 使用趋势**：按天 / 按周 / 按月切换，堆叠显示缓存命中、输入、输出；今日 / 本周 / 本月用量与缓存命中率一眼可见。数据来自本机会话日志，不需要额外接口。
- **按模型用量**：参考 DeepSeek 用量页的口径，逐个模型列出输入（缓存未命中）/ 缓存命中 / 输出 / 合计 / 占比与请求次数。模型清单来自 DSH 的 `llm` 服务，**配置了但还没用过的模型也会列出来**（显示「未使用」）。
- **后台采样**：Host 每 10 分钟补一次快照，即使不打开这个面板，趋势也不断档。
- **本地优先**：Key、历史、预算全部留在本机，浏览器只拿到数字。

## 组成

| 半边 | 文件 | 作用 |
| --- | --- | --- |
| Host | `lib/index.js` | 挂 `GET /api/deepseek-balance/summary`、`POST /api/deepseek-balance/budget`；请求 DeepSeek `/user/balance`；落盘采样历史 |
| Client | `lib/client.js` | 注册 `sidebar.panellist` + `main`：「Token 余额」左栏入口与它打开的整页（按厂商选项卡 + 余额仪表 / 余额趋势 / token 趋势 / 按模型明细） |
| Host 子模块 | `lib/token-usage.js` | 解压 `~/.dsh/sessions/**/session*.jsonl.zstd`，抽出 `assistant/message` 的 usage，按天/周/月分桶 |
| Host 子模块 | `lib/model-catalog.js` | 用 `ctx.llm.listProviders()/listModels()` 取已接入的 provider 与模型，按需缓存，与会话用量合并成每个厂商的面板数据 |
| Bundle | `cordis.patch.yml` | 被 profile 作为组合包（bundle）引入时，把自己插进 Loader 树 |

本包是一个**组合包**：`package.json` 里 `dsh.bundle.patch` 指向 `cordis.patch.yml`，被 profile 的 `dsh.profile.bundles` 列出时生效。

## 安装

要求：DSH 已能正常启动，本机已配置可用的 DeepSeek API Key。验证环境：DSH `0.2.2-rc.1`（桌面端与 web 端共用同一套 profile 机制）。

把命令里的 `--profile web` 换成你实际用的 profile（桌面端是 `desktop`）。装完都要**重启 DeepSeek Harness**，插件才会被 Loader 挂载。

> 本包刻意没有声明 `engines.dsh`。DSH 在缺少该字段时退回检查 `@deepseek-ai/dsh*` peer 依赖范围，而本包只 peer 了 `@deepseek-ai/cordis: *`，因此不会被版本号（尤其是 `-rc` 预发布号）拒装。

### 方式一：一行命令，从 GitHub 源码安装（推荐）

```bash
dsh plugin --profile web add github:MatthewTian2018/dsh-plugin-deepseek-balance
```

本包**没有 `prepare` / 构建脚本**（`lib/` 里就是可运行源码），所以 pnpm 不会向你索要 `allowBuilds` 授权，省掉这一步。生产环境建议锁 commit：

```bash
dsh plugin --profile web add github:MatthewTian2018/dsh-plugin-deepseek-balance#<sha>
```

### 方式二：发布包（tgz）

从 [Releases](https://github.com/MatthewTian2018/dsh-plugin-deepseek-balance/releases/latest) 下载 `.tgz`：

```bash
dsh plugin --profile web add ./dsh-plugin-deepseek-balance-0.1.2.tgz
```

装完的 profile `package.json` 会多出依赖，`dsh.profile.bundles` 末尾会追加 `dsh-plugin-deepseek-balance`：

```json
{
  "dependencies": { "dsh-plugin-deepseek-balance": "file:./dsh-plugin-deepseek-balance-0.1.2.tgz" },
  "dsh": { "profile": { "bundles": ["@deepseek-ai/dsh-base", "…", "dsh-plugin-deepseek-balance"] } }
}
```

### 方式三：本地目录（改代码用）

图形界面：设置 → 插件 → 安装，填本地路径 `/path/to/dsh-plugin-deepseek-balance`。

或手动：

```bash
git clone https://github.com/MatthewTian2018/dsh-plugin-deepseek-balance.git
cd ~/.dsh/profiles/desktop
pnpm add link:/path/to/dsh-plugin-deepseek-balance   # link: 便于改代码即时生效
```

再把包名加进该 profile `package.json` 的 `dsh.profile.bundles`：

```json
{
  "dsh": { "profile": { "bundles": ["dsh-plugin-deepseek-balance"] } }
}
```

> 用 `link:`（符号链接）而不是 `file:`：`file:` 会硬链一份副本，改代码不会生效。

### 卸载

```bash
dsh plugin --profile web remove dsh-plugin-deepseek-balance
```

### 校验是否装好

```bash
dsh --profile web --dump-config | grep -A2 '^# == dsh-plugin-deepseek-balance'
```

应看到 `# == dsh-plugin-deepseek-balance` 层与 `- id: deepseek-balance` 行。

## 配置

API Key 只在 Host 进程读取，按以下顺序：

1. 环境变量 `DEEPSEEK_API_KEY`
2. `~/.dsh/.credentials.yaml`（DSH 自己的凭证文件）

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `DEEPSEEK_API_KEY` | 自动读取 | 显式指定 Key |
| `DEEPSEEK_API_BASE` | `https://api.deepseek.com` | 接口地址 |

数据文件（都不进仓库）：

- `~/.dsh/deepseek-balance/history.json` —— 余额采样，最多 20 000 条，新采样与上一条间隔 < 45 s 时合并
- `~/.dsh/deepseek-balance/config.json` —— 预算（默认 100）

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/deepseek-balance/summary?force=1` | 余额 + 余额趋势 + 指标 + 预算 + token 用量（`usage.*` 全量）+ **`providers[]`**（按厂商的面板：余额、历史、用量、按模型行）+ `catalog` 目录元信息；15 s 缓存，`force=1` 跳过 |
| `POST` | `/api/deepseek-balance/budget` | `{"budget": 100}`，仅接受 POST |

两条路由挂在 DSH 自身的鉴权之后：未带登录 cookie 一律 401，且只监听回环地址。

## 安全

- Key 绝不下发浏览器；前端只拿余额、趋势、预算这些数字。
- 不写任何远程服务；除了 `api.deepseek.com`，插件不发起其它请求。
- Token 用量只读本机 `~/.dsh/sessions` 会话日志，读出来的只有时间和 token 数，原文内容不解析、不上送。

## 已知限制

- DeepSeek 余额接口只返回当前快照，**历史是本插件采样出来的**，装完当天曲线从零开始积累。
- 仪表盘是左栏的全局面板（`sidebar.panellist` + `main`），不绑定会话：切到别的会话不会带走它，会话里的对话区与它是并列的两个主面板。
- 左栏入口用的是 DSH 的 `sidebar.panellist` + `main` 插槽（本插件在 `0.2.2-rc.5` 上验证）；更老的 DSH 没有这两个插槽，插件会注册失败。
- 后台采样依赖 DSH 进程常驻；关闭 DSH 期间不会有采样点。
- Token 趋势只覆盖本机会话日志：其他设备、其它客户端或直连 API 的用量不在里面；会话日志被清理后对应统计也会消失。
- 只统计 `assistant/message` 记录里的 usage，压缩摘要（compaction）等记录不计入。
- 「按模型」表的模型清单来自 DSH `llm` 服务的注册路由：只在配置里声明、从未激活的 provider（dormant）没有模型目录，不会出现在表里；目录首次加载前或查询超时时，表里只显示会话日志中出现过的模型。
- 表里的占比按「合计 tokens」计算，包含缓存命中部分；缓存命中价格更低，占比不等于费用占比。
- 选项卡只列出 DSH `llm` 服务里**已注册**的 provider；只在配置里声明、从未激活的 provider（dormant）不会出现。
- 余额查询目前只覆盖 DeepSeek 账户（`/user/balance`）；DeepSeek 的多个 provider（如 官方 / 账户）共用同一账户余额，已合并成一个选项卡，用量与按模型明细累加，卡片里会标注合并了几个 provider；其它厂商没有余额接口，只会显示用量。

## 开发

两份代码的生效方式不同：

| 改动 | 生效方式 | 原因 |
| --- | --- | --- |
| `lib/client.js` | 保存后 `Cmd + R` 刷新 | 前端 bundle 由 Loader 在页面启动时装配 |
| `lib/index.js` | 重启 DeepSeek Harness | Host 半边走 ESM 模块缓存，热替换拿不到新代码 |

调试 Host 路由：

```bash
curl -s http://127.0.0.1:<port>/api/deepseek-balance/summary | head -c 400
# 未登录 cookie 会返回 401，属预期：先 GET /?token=<launch token> 换 cookie
```

数据目录 `~/.dsh/deepseek-balance/` 可以直接删掉重置，插件会重新建。

## 发布（维护者）

```bash
# 1. 改版本号（package.json）与 CHANGELOG.md
# 2. 打包装进 dist/，先 dry-run 确认清单
npm pack --dry-run
npm run pack                                  # → dist/dsh-plugin-deepseek-balance-<version>.tgz

# 3. 推代码、打 tag、建 Release 并挂上 tgz
git add -A && git commit -m "chore: release v<version>"
git push origin main
git tag v<version> && git push origin v<version>
gh release create v<version> dist/dsh-plugin-deepseek-balance-<version>.tgz \
  --title "v<version>" --notes-file <(sed -n '/^## v<version>/,/^## v/p' CHANGELOG.md | head -n -1)
```

`files` 字段决定包里带什么（`lib/`、`cordis.patch.yml`、`README.md`、`LICENSE`），`package.json` 自动带上；`dist/`、`node_modules/` 不进包也不进仓库。

### 关于发布到 npm

`package.json` 已去掉 `"private": true`，具备发布条件；但**包名 `dsh-plugin-deepseek-balance` 已被他人占用**（`fanlr` 的同名插件 v2.0.0），直接 `npm publish` 会 403。要走 npm 分发需要先换成带 scope 的名字，例如：

```bash
npm pkg set name=@<your-scope>/dsh-plugin-deepseek-balance
npm publish --access public
# 用户侧：dsh plugin --profile web add @<your-scope>/dsh-plugin-deepseek-balance
```

换名前请同步更新本仓库 README 的安装命令与 profile 里的依赖名。

## License

[MIT](./LICENSE)
