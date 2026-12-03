# 变更日志

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [SemVer](https://semver.org/lang/zh-CN/)。

## v0.4.0

仪表盘从「设置 → Token 余额」搬到左栏：侧边栏多了「Token 余额」入口，点开是中央主区的一整页；设置面板里不再出现这一项。

### 变更

- Client：注册方式由 `settings.section` 换成左栏标准入口 —— `sidebar.panellist`（左栏图标 + 文字，`order: 12`，排在「自动化任务」之后）+ `main`（`key: deepseek-balance`）。两者的 id 必须同名：外壳点图标时按 id 反查 `main` 面板。
- Client：`inject` 从 `['slots']` 改为 `['slots', 'layout']`，保证布局服务先就绪再挂面板。
- Client：面板自带整页外壳（`.dsb-page`）—— 标题「Token 余额」+ 一行说明、独立滚动容器、`clamp(24px,4vw,48px)` 内边距与 920px 内容宽度；仪表盘本体（厂商选项卡、环形仪表、余额趋势、token 趋势、按模型表）原样复用，设置分区那种「外壳给标题和内边距」的假设随之去掉。
- Client：`BalanceSection` 新增 `embedded` 入参，整页模式下不再重复画一遍「Token 余额」标题。
- Client：新增左栏图标 —— 270° 仪表环 + 指针 + 轴心，`currentColor` 跟随选中态，边长由外壳传入（收起成图标栏时同样适用）。
- `package.json`：`dsh.client.inject` 里的 `dsh-client-ui-settings` 换成 `dsh-client-ui-sidebar`；描述改为「在 DSH 侧边栏查看余额」。
- 文档：README 的入口说明、组成表、已知限制同步更新。

### 迁移

- 老入口没有了：原来从「设置 → Token 余额」进来的用户改从左栏进入。
- 只有 Client 改动，`Cmd + R` 刷新即生效；预算、选项卡选中项这些 localStorage 状态不受影响。

### 验证

- 运行中的 DSH（`0.2.2-rc.5`）里查插槽：`sidebar.panellist` 多出 `deepseek-balance`（order 12），`settings.section` 里该项已消失，`main` 里多出 `key: deepseek-balance` —— 三处一致。
- 截图核对：左栏第四行「Token 余额」（图标为仪表环），点击后中央主区整页打开，标题 / 说明 / 厂商选项卡 / 环形仪表 / 余额趋势全部正常，实时状态与「¥59.85」余额照常从 `/api/deepseek-balance/summary` 取到。
- 无头渲染（React 18 + `renderToStaticMarkup`，模拟 `window.__ModuleLoader__`）：两个注册项、`id === key`、label 为「Token 余额」、图标 svg 随 `size` 变化、页面外壳与滚动容器存在、样式表只注入一次。

## v0.3.1

去掉重复的 DeepSeek 选项卡。

### 变更

- Host：`providers[]` 分组 —— 所有 DeepSeek 系 provider（如 官方 / 账户）合并成一个名为「DeepSeek」的选项卡：余额只展示一份，用量按 provider 累加、按模型行按模型 id 去重累加；面板里保留 `providers[]` 记录合并了哪些 provider。其它厂商仍是一个 provider 一个选项卡。
- Client：提示文案改为「已合并 N 个 DeepSeek provider 的用量（同一账户余额）」，不再出现重复页签。
- docs 截图更新为合并后的两个选项卡。

### 验证

- Host：注入含 `deepseek-official` / `deepseek-account` / `xiaomi` 的假目录后只剩 2 个面板（DeepSeek 合并 + xiaomi），合并后总量等于各 provider 之和（666,105,343 + 81,713,038 = 747,818,381，与全量 totals 一致）。
- Client：迷你 React 运行时渲染 —— 选项卡为「DeepSeek | xiaomi」，DeepSeek 页显示合并提示与 2 条模型行；切到 xiaomi 显示离线卡片。

## v0.3.0

改成按厂商的选项卡界面：设置里这一项从「余额」改名为「Token 余额」，页面标题变成已接入厂商的选项卡，切换选项卡即切换整套余额与用量视图。

### 新增

- `providers[]` 面板：Host 用 `ctx.llm.listProviders()` 的注册顺序组装每个厂商的面板，包含该厂商的余额（DeepSeek 系）、余额历史与指标、token 用量（天/周/月分桶 + 按模型行）。
- Token 用量按 provider 拆分：`usage.providers` 里每个 provider 一份 dataset，`providers[]` 面板复用同一份数据。
- Client：顶部选项卡（选中项记进 localStorage）；DeepSeek 系显示仪表盘 + 余额趋势 + token 趋势 + 按模型；没有余额接口的厂商显示「未提供余额接口」+ 用量概览 + token 趋势 + 按模型。
- 多个 DeepSeek provider 共用同一账户余额时，界面上有说明文案。

### 验证

- Host：注入假 `llm` 服务后得到 3 个面板（deepseek-official / deepseek-account / xiaomi），kind、balanceCapable、按模型行数、预算与历史字段均正确；无 `llm` 时退化为单账户面板。
- Client：迷你 React 运行时渲染并模拟点击选项卡 —— 默认 DeepSeek 官方（3 张卡 + 2 条模型行）、切到小米 MiMo（「未提供余额接口」、无余额趋势、2 条模型行、页脚说明）、切到 DeepSeek 账户（3 张卡 + 1 条模型行），选项卡选中态写入 localStorage。
- headless Chrome 截图核对两个选项卡的外观。

### 升级提示

Host 与 Client 都改了，**需要重启 DeepSeek Harness**（之后改 Client 只需 `Cmd + R`）。

## v0.2.0

按模型看用量：参考 DeepSeek 用量页的口径，在「Token 使用趋势」卡片里加一张「按模型」表。

### 新增

- `lib/model-catalog.js`：通过 DSH 的 `llm` 服务（`listProviders()` + `listModels()`）列出已接入的 provider 与模型；5 分钟缓存、单 provider 4 秒超时、后台刷新不阻塞请求；服务缺失或首次未就绪时退化为会话日志里出现过的模型。
- `/api/deepseek-balance/summary` 的 `usage` 增加 `models.day/week/month.rows`：每个模型在窗口内的输入（缓存未命中）/ 缓存命中 / 输出 / 合计 / 请求数，含 provider 显示名与「未接入目录」标记。
- Client：Token 卡片底部加「按模型」表 —— 模型（含 provider 与请求次数）、输入、缓存命中、输出、合计、占比条；配置了但没用过的模型显示为「未使用」；底部有合计行。表跟随上方「按天 / 按周 / 按月」切换统计窗口。

### 验证

- Host 侧两种场景都跑过：无 `llm` 服务时 3 行（仅会话日志，configured=false）；注入假 `llm` 服务后 5 行（3 个有用量 + 2 个未使用），provider 显示名与排序正确。
- Client 侧用迷你 React 运行时渲染整页并断言：Token 卡片仍在最后、表头 6 列、5 条数据行、占比条宽度 55.7% / 33.2% / 11.1% / 0% / 0%、合计行数字与窗口总计一致；headless Chrome 截图核对。

### 升级提示

Host 半边有改动，**需要重启 DeepSeek Harness** 才能看到「按模型」表。

## v0.1.5

版式调整，只动 Client 半边，不需要重启 Harness（`Cmd + R` 即可）。

### 变更

- 「Token 使用趋势」卡片从中间移到最后，排在余额指标之后。
- 消耗指标（预计可用天数 / 窗口内变化 / 采样覆盖 / 预算剩余）与数据来源说明一起收进「余额趋势」卡片底部，不再单独成排。

### 验证

- 组件树断言：卡片顺序为 主卡 → 余额趋势 → Token 使用趋势；余额趋势卡内 4 张指标 + 页脚说明；Token 卡内 4 张指标；根节点外无游离页脚。
- headless Chrome 截图核对外观。

## v0.1.4

新增 **Token 使用趋势**：在设置里按天 / 按周 / 按月看 token 消耗。

### 新增

- `lib/token-usage.js`：读取 `~/.dsh/sessions/**/session*.jsonl.zstd`，按 zstd 帧结构逐帧解压（Node 的 `zstdDecompressSync` 只解第一帧），抽出 `assistant/message` 的 `data.usage`，按天（30 天）/ 周（12 周）/ 月（12 个月）分桶；按文件 mtime+size 缓存并只解压新增帧。
- Host：`/api/deepseek-balance/summary` 新增 `usage` 字段（总计、缓存命中率、三档分桶、数据源统计）；会话日志读取失败不影响余额主功能。
- Client：新增「Token 使用趋势」卡片 —— 堆叠柱状图（缓存命中 / 输入 / 输出）、悬停看单点明细、按天/按周/按月切换（选择记进 localStorage）、今日 / 本周 / 本月 / 缓存命中率四张指标卡。

### 验证

- 增量解析结果与 `zstd -dc` 独立统计逐项对平（630 条记录、总量 116,450,453 tokens）。
- 用 Node 里跑的迷你 React 运行时把整棵组件树渲染了一遍：卡片、柱状图、切换按钮、localStorage 落键均正常。

### 升级提示

Host 半边有改动，**需要重启 DeepSeek Harness** 才能看到 token 数据；之后改 Client 只需 `Cmd + R`。

## v0.1.3

解除 npm 发布限制，并把 npm 同名冲突写进文档。插件行为不变。

### 变更

- `package.json`：`"private": true` → `"false"`，包本身具备 `npm publish` 条件；版本 `0.1.2` → `0.1.3`。
- README：新增警告——npm 上 `dsh-plugin-deepseek-balance` 是他人（`fanlr`）发布的同名不同项目，请勿用裸包名安装；「发布（维护者）」补 npm 发布说明（需改用带 scope 的包名）。

### 说明

- 未发布到 npm：该包名已被占用（`fanlr/dsh-plugins`，v2.0.0），`npm publish` 会 403。分发仍走 GitHub（`github:` 安装）与 Release 的 tgz。

## v0.1.2

面向插件市场（DSH Plugin Hub）收录的元数据版本，插件行为不变。

### 变更

- `package.json`：`dsh.bundle.patch` 改为官方文档的规范写法 `"./cordis.patch.yml"`（DSH 同时接受有序数组，字符串形式对扫描器更明确）；版本 `0.1.1` → `0.1.2`。
- README 新增「这是什么」一节：明确本仓库是 DeepSeek Harness（DSH）插件，逐条列出 `dsh-plugin` topic、`dsh.bundle` 声明、导出 `apply(ctx)` 的插件模块、浏览器半边。
- README 安装命令改为收录要求的 `dsh plugin --profile web add <包名>` 形式（GitHub 源码安装），并补一行 `--dump-config` 校验命令。
- 仓库 Topics 追加 `deepseek-harness`。

### 验证

- `dsh plugin --profile <tmp> add`（tgz 与 `github:` 两种来源）后，`--dump-config` 均出现 `# == dsh-plugin-deepseek-balance` 层。

## v0.1.1

打包与分发版本：插件本身行为不变，补齐作为 DSH 组合包（bundle）发布所需的一切。

### 新增

- `npm run pack` 脚本：`npm pack` 产出 `dist/dsh-plugin-deepseek-balance-<version>.tgz`，可直接 `dsh plugin add`。
- `CHANGELOG.md`；`LICENSE` 加入 `files`，随包分发。
- README 补齐三种安装方式：发布包 tgz、`github:` 直接安装、本地 `link:` 开发；补卸载与维护者发布流程。

### 变更

- `package.json` 版本 `0.1.0` → `0.1.1`，新增 `engines.node >= 20`。
- `.gitignore` 忽略 `dist/`。

## v0.1.0

首个可用版本。

### 新增

- Host 半边 `lib/index.js`：`GET /api/deepseek-balance/summary`、`POST /api/deepseek-balance/budget`，读取 DeepSeek `/user/balance`，每 10 分钟后台补采样，历史与预算写入 `~/.dsh/deepseek-balance/`。
- Client 半边 `lib/client.js`：注册 `settings.section`「余额」，环形仪表、余额构成、消耗指标、24h/7d/30d/全部四档趋势。
- `cordis.patch.yml`：作为 profile 组合包被引入时插入 Loader 树。
- API Key 仅在 Host 进程读取，浏览器只拿数字。
