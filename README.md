# Masters Match

硕士项目信息收集与定位：根据个人背景，使用可解释规则匹配硕博项目，并提供来源、信息缺口和背景提升建议。

## 当前状态

三地远程成果已真实拉取并整合，原始数据、文档、来源和校验能力均保留。统一数据模型、三地全量适配器、对账报告、PostgreSQL DDL 和 OpenAPI 3.1 契约已在本地整合分支完成并小步提交；最终合并后，本地 `main` 是完整工作基线。

| 成果 | 实现与验证状态 |
| --- | --- |
| 三地数据整合 | 已实现；tree/blob 审计无地区文件缺失 |
| 统一 Schema 与全量适配 | 已实现；真实数据、关系、来源、发布边界与幂等验证通过 |
| PostgreSQL 结构 | DDL 已实现并通过静态契约测试；当前环境无 PostgreSQL/Docker，真实建库未验证 |
| OpenAPI 数据接口 | 契约已实现；9 个操作与 4 组真实数据示例验证通过，服务尚未启动 |
| WebApp、生产匹配引擎 | 尚未实现 |

系统不生成录取率，不把历史案例或 insider 主观经验直接作为官方门槛。当前所有统一申请规则仍为 provisional/pending review，可执行规则数为 0，因此未知资格与信息缺口必须如实展示。

## 地区数据资产

| 地区 | 位置 | 当前规模与说明 |
| --- | --- | --- |
| 北美 | `data/north-america/` | 59 所院校、306 个硕士项目、132 个本科直博项目、76 条归档、1761 个去重来源 |
| 欧洲 | `data/europe/` | 59 个院校条目、234 个硕士项目、16 条本科可申博士路径、51 条归档、885 条申请规则、213 条案例/合作记录 |
| 亚太 | `data/entry/`、`data/details/` | 28 个学校 ID、363 条申请路径、285 条方向/培养选项、392 条名称记录、183 条详情证据 |

亚太一行代表一条申请路径，不能直接解释为独立项目或学位数量。`data/entry/hold.csv`、`data/discovery/` 和 `data/pilot/` 不进入默认候选集。北美另有 289 个美国硕士的欧洲首批基准对齐及 7208 条同构规则；全北美扩展共 438 个项目、8959 条规则，详见[北美数据说明](data/north-america/README.md)。

统一构建目前得到 1046 个规范项目、539 条申请路径/本科直申范围记录、2720 个去重来源、209 个审核项和 132 个归档项。已有费用原文已解析为 1632 条费用记录，其中 1037 条含数值、595 条保留文本/待核状态。学位、费用和规则覆盖缺口见[对账报告](docs/data/reconciliation-report.md)。

## 设计与接口入口

- [三地成果整合基线](docs/data/regional-integration.md)
- [统一数据库设计](docs/data/unified-database-design.md)
- [三地字段映射与发布规则](docs/data/region-field-mapping.md)
- [真实对账报告与可靠性缺口](docs/data/reconciliation-report.md)
- [数据缺失 Checklist（费用、预算、生活配套与亚太详版）](docs/data/missing-data-checklist.md)
- [已有费用数据结构化报告](docs/data/structured-cost-report.md)
- [PostgreSQL 建库说明](db/README.md) · [DDL](db/migrations/001_unified_core.sql)
- [OpenAPI 使用说明](docs/api/README.md) · [OpenAPI 3.1 契约](docs/api/unified-data-api.openapi.json)

地区原始说明：[北美](data/north-america/README.md) · [欧洲](data/europe/README.md) · [亚太路径](data/entry/README.md) · [亚太证据](data/details/README.md)。

## 统一构建与验证

```bash
python scripts/build_unified_data.py --output build/unified
python scripts/validate_unified_data.py --input build/unified
python scripts/validate_unified_contract.py
python -m unittest discover -s tests -v
```

`build/` 是 Git 忽略的可重建输出，不是另一份事实源。重复构建应具有相同集合文件和 manifest；原始记录数、规范项目数、路径数、学位关系和审核/归档数分别解释。

## 地区原有校验

```bash
python scripts/validate_north_america.py
python scripts/validate_europe.py --offline
python scripts/check_entry.py
python scripts/check_profiles.py
python scripts/check_details.py
python scripts/check_pilot.py
```

北美与亚太原有校验通过。欧洲内部校验仍有源分支既有的 README/manifest 哈希不一致，外部工作簿对账因原文件未提供而跳过；详见[整合基线](docs/data/regional-integration.md)。欧洲校验会重写根目录 `validation_report.json`。

## 核心任务

用户输入个人背景，系统依据有来源的项目数据和明确规则，输出：

1. 匹配项目及其 intake/route 上下文；
2. 申请资格为符合、不符合或未知及逐规则理由；
3. 项目适配、预算状态和信息缺口；
4. 可回查的证据与官方来源；
5. 背景提升建议和下一步行动。

## 协作方式

- 本次整合在本地 `integration/unified-data` 分支小步提交，完成审查后合入本地 `main`。
- 每个可独立检查的成果单独提交，提交信息说明实际变化。
- 地区个人工作通过 Pull Request 审核；说明目的、文件、来源、已执行检查、已知缺口和审核重点。
- 个人 AI 交互日志不放入公开仓库，按课程要求单独提交。
- 未经明确批准不推送远程。

## 环境与运行

项目拟采用 Next.js、TypeScript、Tailwind CSS、本地 PostgreSQL 和 Python 数据处理工具。WebApp 的安装和启动命令待功能实现并验证后补充；PostgreSQL 建库命令见 `db/README.md`。
