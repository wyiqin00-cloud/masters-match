# Masters Match · 寻津

面向经管与泛商科申请者的全球硕士与本科直博结构化索引及决策诊断平台。系统基于可溯源的三地院校与项目数据，结合确定性规则引擎与大语言模型解释层，提供项目检索、资格核验、背景沙盒推演与信息缺口提示。

## 项目宣传片

https://github.com/user-attachments/assets/eade6525-db01-44df-8037-eb84fbaf8e63

## 核心功能

- **多视角项目探索**
  - **全球图谱（`/atlas`）**：按地区与国家浏览全球院校与项目分布。
  - **索引账本（`/map`）**：免填个人资料直接检索，支持 Split-View 预览卡与 `⌘K` 全局快速搜索。
  - **个人档案与智能匹配（`/profile`、`/discover`）**：支持简历文本/PDF 解析与三层可编辑档案，自动识别硬条件与缺失信息，默认折叠已截止或资料尚不完整的项目。
  - **项目专页与 What-If 沙盒（`/programs/[id]`）**：支持实时调整 GPA、雅思/托福、标化与预算，动态重算门槛匹配状态。
- **混合决策与证据溯源**
  - **确定性规则引擎**（`apps/web/src/lib/rule-engine.ts`）：核对 GPA、语言总分/单项、标化政策、推免路径与预算等硬条件。
  - **结构化决策与解释层**（`apps/web/src/lib/decision-provider.ts`、`apps/web/src/lib/llm-service.ts`）：支持结构化决策接口与离线启发式模式自动切换；严禁编造录取率或将非官方偏好写成硬门槛。
  - **证据印章（Evidence Stamp）**：可通过带证据入口的条目打开溯源抽屉，将官方要求、去标识化案例与主观经验物理分层。

## 数据规模与目录结构

当前规范化数据（`apps/web/src/data/canonical/`）由 `scripts/build_canonical.py` 汇总三地原始数据生成：

- **146** 所院校 · **1,051** 条硕博路径（841 硕士 + 210 直博/硕博，其中 **414** 条已核验、**534** 条标为当届有效，数据快照 2026-12-28）
- **885** 条原子申请规则 · **213** 条升学与合作记录，其中 **32** 条计入项目案例（含自报及机构披露） · **3,046** 条去重来源（含第三方及待核）

| 目录 / 文件 | 说明 |
| --- | --- |
| `apps/web/` | Next.js + TypeScript + Tailwind CSS 前端应用与决策 API |
| `data/` | 北美（`north-america/`）、欧洲（`europe/`）与亚太（`entry/`、`details/`）原始数据 |
| `scripts/` | 规范化数据构建脚本（`build_canonical.py`）及数据校验脚本 |
| `docs/` | 数据模型、三地整合基线、对账报告与 OpenAPI 契约文档 |
| `db/` & `schemas/` | PostgreSQL DDL 迁移与统一数据 Schema 定义 |
| `tests/` | 数据构建与契约校验单元测试 |

### 地区数据资产

| 地区 | 位置 | 当前规模与说明 |
| --- | --- | --- |
| 北美 | `data/north-america/` | 59 所院校、306 个硕士项目、132 个本科直博项目、76 条归档、1761 个去重来源 |
| 欧洲 | `data/europe/` | 59 个院校条目、234 个硕士项目、16 条本科可申博士路径、51 条归档、885 条申请规则、213 条案例/合作记录 |
| 亚太 | `data/entry/`、`data/details/` | 28 个学校 ID、363 条申请路径、285 条方向/培养选项、392 条名称记录、1,676 条详情证据 |

亚太一行代表一条申请路径，不能直接解释为独立项目或学位数量。`data/entry/hold.csv`、`data/discovery/` 和 `data/pilot/` 不进入默认候选集。北美另有 289 个美国硕士的欧洲首批基准对齐及 7198 条同构规则；全北美扩展共 438 个项目、8947 条规则。北美补采现有 615 条官方页面证据、1923 条关联 costItems 和 256 条人工检查；Rutgers Camden MBS 的 10 条错误费用映射已解除，同 URL 的 living 记录保留。详见[北美数据说明](data/north-america/README.md)。

网站直接读取已提交的规范化 JSON，无需启动 PostgreSQL。另一个入口 `scripts/build_unified_data.py` 用于统一数据层对账，使用不同的 ID 和归并规则。当前对账构建有 1,046 个规范项目、539 条申请路径、3,136 个来源、3,607 条费用记录、219 个审核项和 132 个归档项。历史报告的数字仅代表当时快照。

## 本地与服务器运行

同一版本即可在个人电脑或服务器运行：部署者只需决定在哪里启动、是否提供默认模型，无需连接项目方的中心服务。前端只读取「默认模型是否可用 + 展示名称」，部署密钥只留在后端环境变量中。

### 1. 配置环境变量（默认模型可选）

只试用检索、地图、规则匹配和本地解析可直接跳到第 2 步。需要配置默认模型时，在仓库根目录复制示例配置（切勿将 `.env.local` 提交到仓库）：

```bash
cp .env.example apps/web/.env.local
```

不配置 `AI_API_KEY` 也能启动：规则匹配、发现页、背景沙盘和项目详情仍可用，申请工具会在输入前提示缺少模型，诊断会标明规则决策与模板解释。

账号同步默认关闭。启用方式见 [Supabase 配置](apps/web/supabase/README.md)。未启用时使用游客档案。简历文件在浏览器中读取。选择「仅使用规则匹配」可在本机解析正文；使用默认模型会在确认后将正文发给本站后端，使用个人模型则由浏览器直连所选服务。清空本机档案不会删除已同步的云端副本。

| 变量 | 说明 |
| --- | --- |
| `AI_PROVIDER` | `deepseek` 或 `openai-compatible`（默认 `deepseek`） |
| `AI_MODEL` | 默认模型名，例如 `deepseek-chat` 或兼容接口上的模型名 |
| `AI_API_KEY` | 默认模型密钥；仅用于后端请求 |
| `AI_BASE_URL` | 可选自定义接口地址；DeepSeek 默认 `https://api.deepseek.com`，OpenAI 兼容接口请填到 `/v1` |
| `DECISION_PROVIDER` | 匹配阶段选择：`auto` / `jev` / `ai` / `heuristic` |
| `JEV_API_KEY` / `JEV_BASE_URL` / `JEV_MODEL` | 可选 TypeSafe AI Jev（System One 决策）配置 |

切换供应商只需修改运行配置并重启，不需要改源码或重新构建镜像。

DeepSeek 示例：

```bash
AI_PROVIDER=deepseek
AI_MODEL=deepseek-chat
AI_API_KEY=sk-...
# AI_BASE_URL 留空即使用 https://api.deepseek.com
```

OpenAI 兼容接口示例：

```bash
AI_PROVIDER=openai-compatible
AI_MODEL=your-model-name
AI_API_KEY=...
AI_BASE_URL=https://your-provider.example/v1
```

**旧配置迁移**：原来的 `DEEPSEEK_API_KEY`、`DEEPSEEK_MODEL`、`DEEPSEEK_BASE_URL` 可分别替换为 `AI_API_KEY`、`AI_MODEL`、`AI_BASE_URL`，并设置 `AI_PROVIDER=deepseek`（或 `openai-compatible`）。为兼容迁移，旧变量在缺少对应 `AI_*` 时仍会被读取；两者同时存在时以 `AI_*` 为准。`DECISION_PROVIDER=deepseek` 旧值会自动按 `ai` 处理。

**Jev 选择规则**：

- `auto`（默认）：配置了 `JEV_API_KEY` 时匹配阶段优先调用 Jev；Jev 失败或未配置时使用默认 AI 模型；再失败回退本地规则。
- `jev`：仅优先 Jev，失败回退本地规则；`ai`：匹配阶段仅使用默认 AI 模型，失败回退本地规则；`heuristic`：强制本地规则，不发起模型请求。
- 诊断请求显式传入 `useRemoteAI: false` 时，覆盖上述所有配置（即使同时配置了默认模型与 Jev），不发起任何模型请求，报告标明规则决策与模板解释。
- 用户个人密钥模式（#63）不会调用部署者的默认模型或 Jev。

### 2. 本机启动

从仓库根目录开始，推荐 Node.js 24 和 npm 11。英文字体随 npm 依赖安装，构建时无需连接 Google Fonts。页面加载中文字体需要访问 CDN，离线时使用系统字体。

```bash
cd apps/web
npm ci
npm run dev
```

浏览器打开 `http://localhost:3000`。停止开发服务器后，在同一个 `apps/web` 目录执行测试、生产构建与启动。

```bash
npm test
npm run build
npm run start -- -H 127.0.0.1 -p 3000
```

### 3. Docker 服务器部署

`apps/web/Dockerfile` 使用同一份源码构建可部署镜像，本地与服务器共用同一镜像。在仓库根目录执行：

```bash
docker build -t masters-match-web ./apps/web
```

服务器运行时按需提供环境变量文件（可选；不提供则自动使用规则与模板模式）：

```bash
cp .env.example ~/masters-match.env
# 编辑 ~/masters-match.env（放在仓库外），按需填入 AI_PROVIDER / AI_MODEL / AI_API_KEY / AI_BASE_URL / DECISION_PROVIDER

docker run -d --name masters-match   -p 3000:3000   --env-file ~/masters-match.env   masters-match-web
```

另一台设备访问 `http://<服务器 IP>:3000` 即可使用同一版本；密钥只存在该服务器后端环境变量中，不会下发到浏览器或接口响应。

## 设计与接口入口

- [三地成果整合基线](docs/data/regional-integration.md)
- [统一数据库设计](docs/data/unified-database-design.md)
- [三地字段映射与发布规则](docs/data/region-field-mapping.md)
- [真实对账报告与可靠性缺口](docs/data/reconciliation-report.md)
- [数据缺失 Checklist（费用、预算、生活配套与亚太详版）](docs/data/missing-data-checklist.md)
- [已有费用数据结构化报告](docs/data/structured-cost-report.md)
- [PostgreSQL 建库说明](db/README.md) · [DDL](db/migrations/001_unified_core.sql)
- [OpenAPI 使用说明](docs/api/README.md) · [OpenAPI 3.1 契约](docs/api/unified-data-api.openapi.json)

## 更新与校验数据

以下命令从仓库根目录执行，已在 Python 3.13 验证。仅运行网站时无需安装 Python 依赖。

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
```

若更新了根目录 `data/` 下的三地数据，可重新生成前端规范化 JSON：

```bash
python3 scripts/build_canonical.py
# 仅此入口生成网站数据，保留原项目 ID。build_from_unified.py 只写 build/unified-preview/，UUID 不兼容既有收藏和对比。
```

如需指向其他数据根目录，可通过环境变量 `MASTERS_RAW_BASE` 指定路径。运行数据与契约测试：

```bash
python -m pytest -q
python scripts/check_pilot.py
```
