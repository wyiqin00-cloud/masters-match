# Masters Match · 寻津

面向经管与泛商科申请者的全球硕士与本科直博结构化索引及决策诊断平台。系统基于可溯源的三地院校与项目数据，结合确定性规则引擎与大语言模型解释层，提供项目检索、资格核验、背景沙盒推演与信息缺口提示。

## 核心功能

- **多视角项目探索**
  - **全球图谱（`/atlas`）**：按地区与国家浏览全球院校与项目分布。
  - **索引账本（`/map`）**：免填个人资料直接检索，支持 Split-View 预览卡与 `⌘K` 全局快速搜索。
  - **个人档案与智能匹配（`/profile`、`/discover`）**：支持简历文本/PDF 解析与三层可编辑档案，自动识别硬条件与缺失信息，默认折叠已截止或资料尚不完整的项目。
  - **项目专页与 What-If 沙盒（`/programs/[id]`）**：支持实时调整 GPA、雅思/托福、标化与预算，动态重算门槛匹配状态。
- **混合决策与证据溯源**
  - **确定性规则引擎**（`apps/web/src/lib/rule-engine.ts`）：核对 GPA、语言总分/单项、标化政策、推免路径与预算等硬条件。
  - **结构化决策与解释层**（`apps/web/src/lib/decision-provider.ts`、`apps/web/src/lib/llm-service.ts`）：支持结构化决策接口与离线启发式模式自动切换；严禁编造录取率或将非官方偏好写成硬门槛。
  - **证据印章（Evidence Stamp）**：每条要求、案例与判断均附可点击溯源抽屉，将官方要求、去标识化案例与主观经验物理分层。

## 数据规模与目录结构

当前规范化数据（`apps/web/src/data/canonical/`）由 `scripts/build_canonical.py` 汇总三地原始数据生成：

- **146** 所院校 · **1,051** 条硕博路径（841 硕士 + 210 直博/硕博，其中 **414** 条已核验、**530** 条当届有效，数据快照 2026-12-26）
- **885** 条原子申请规则 · **213** 条升学与合作记录，其中 **32** 条计入项目案例（含自报及机构披露） · **3,006** 条去重来源（含第三方及待核）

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
| 亚太 | `data/entry/`、`data/details/` | 28 个学校 ID、363 条申请路径、285 条方向/培养选项、392 条名称记录、183 条详情证据 |

亚太一行代表一条申请路径，不能直接解释为独立项目或学位数量。`data/entry/hold.csv`、`data/discovery/` 和 `data/pilot/` 不进入默认候选集。北美另有 289 个美国硕士的欧洲首批基准对齐及 7198 条同构规则；全北美扩展共 438 个项目、8947 条规则。北美补采现有 615 条官方页面证据、1923 条关联 costItems 和 256 条人工检查；Rutgers Camden MBS 的 10 条错误费用映射已解除，同 URL 的 living 记录保留。详见[北美数据说明](data/north-america/README.md)。

统一构建目前得到 1046 个规范项目、539 条申请路径/本科直申范围记录、2720 个去重来源、209 个审核项和 132 个归档项。已有费用原文已解析为 1638 条费用记录，其中 1037 条含数值、601 条保留文本/待核状态。学位、费用和规则覆盖缺口见[对账报告](docs/data/reconciliation-report.md)。

## 本地运行

### 1. 配置环境变量

在 `apps/web/` 目录下复制示例配置（切勿将 `.env.local` 提交到仓库）：

```bash
cp .env.example apps/web/.env.local
```

按需在 `apps/web/.env.local` 中填入模型 API Key；未配置时系统会自动降级为离线启发式模式运行。

### 2. 启动 Web 应用

```bash
cd apps/web
npm install
npm run dev
```

生产构建与单元测试：

```bash
npm run build
npm run start
npm test
```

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

若更新了根目录 `data/` 下的三地数据，可重新生成前端规范化 JSON：

```bash
python3 scripts/build_canonical.py
# 仅此入口生成网站数据，保留原项目 ID。build_from_unified.py 只写 build/unified-preview/，UUID 不兼容既有收藏和对比。
```

如需指向其他数据根目录，可通过环境变量 `MASTERS_RAW_BASE` 指定路径。运行数据与契约测试：

```bash
python -m unittest discover -s tests -v
```
