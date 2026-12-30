# 统一数据接口契约

## 当前状态

`unified-data-api.openapi.json` 是 OpenAPI 3.1 契约，包含 9 个路径、9 个操作和 4 组来自真实统一数据的响应示例。`scripts/validate_unified_contract.py` 校验结构、引用、响应 Schema、关键枚举以及示例与真实构建结果的一致性。

此处描述统一数据层契约。网站已实现 Next.js 页面及独立的 [Route Handlers](../../apps/web/src/app/api/)，请勿将契约示例当作网站已上线的接口。

## 校验命令

```bash
python scripts/validate_unified_contract.py
python -m unittest discover -s tests -p 'test_unified_contract.py' -v
```

## 端点

| 端点 | 用途 |
| --- | --- |
| `GET /api/v1/datasets/current` | 当前数据版本、地区覆盖和统计口径 |
| `GET /api/v1/institutions` | 按地区、国家/地区和名称查询院校 |
| `GET /api/v1/institutions/{id}` | 院校、行政单位、排名、别名和来源 |
| `GET /api/v1/programs` | 跨地区硕士、博士和本科直博统一筛选 |
| `GET /api/v1/programs/{id}` | 项目、合作方、专业、方向、学位与年度 |
| `GET /api/v1/intakes/{id}` | 交付、费用、资助、路径、事件、规则、课程、结果和证据 |
| `GET /api/v1/sources/{id}` | 来源、证据摘录和反向引用 |
| `GET /api/v1/taxonomies` | 筛选项与版本化字典 |
| `POST /api/v1/matches:evaluate` | 基于学生原始背景的无状态匹配评估 |

列表使用 cursor 分页，limit 默认 20、最大 100。所有响应包含 schemaVersion、datasetReleases 和 requestId；错误统一为 error + requestId。

## 定位语义

- 项目列表返回匹配到的 intake 和 route，避免筛选了路径却只显示项目名。
- 预算筛选只在有可靠原币/汇率口径时比较；未知费用返回 `budgetStatus=unknown`，默认不因预算数字而静默排除。
- Cost 同时返回 `routeId`、`applicantGroup`、`amountStatus` 和 `label`；待批金额、历史金额、不同周期与估算总预算不得直接相加或当作当届正式总费用。
- 申请资格只返回 `eligible / ineligible / unknown`。当前待审核、冲突、适用范围不明或学生字段缺失都返回 unknown。
- 项目适配单独使用 `fitAssessment`，不能改变申请资格，也不生成录取概率。
- 每条规则评估返回 `met / not_met / unknown`、理由和 evidenceIds；结果同时列出缺失学生字段、官方信息缺口和下一步行动。
- `missing`、`not_published`、`pending_verification`、`not_applicable`、`none_required` 等状态不可互换。
- 案例候选关联、insider 和 AI 分析不进入官方硬门槛证据链。

## 真实示例

- `NorthAmericaProgramsExample`：Bentley MSA 与 Accounting PhD 共用同一项目列表结构，学位层级与培养路径分开。
- `EuropeBudgetIntakeExample`：LSE MSc Finance and Risk 的 GBP 48,500 原币学费及 2026-12-14 汇率口径。
- `AsiaRouteUnknownMatchExample`：中央财经大学金融学院统考路径只使用 01–04 统考条款，不套推免 05–06；待审核时返回 unknown、证据和下一步。
- `LseSourceTraceExample`：LSE 官方项目 URL、Additional tests 证据与项目反链。

示例 ID、名称、金额和证据由契约校验器与当前统一构建结果逐项比对。
