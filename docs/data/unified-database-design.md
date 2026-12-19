# 统一数据库设计

## 状态与目标

统一 JSON Schema、三地全量适配器、关系校验器、PostgreSQL DDL 和 OpenAPI 3.1 契约均已实现。Schema、真实数据适配、关系、幂等和接口示例已实际验证；PostgreSQL DDL 通过静态契约测试，但当前环境不具备 PostgreSQL/Docker，尚未执行真实建库。Next.js 服务和完整推荐功能尚未实现。

统一层服务六类用户问题：可申请哪些硕博路径、如何按偏好筛选、项目之间如何比较、为什么符合/不符合/未知、还需补什么、结论如何回源。它不是三地字段改名或原始行拼接。

## 分层与事实源

```text
地区原始 JSON/CSV/文档（保留）
  → datasets + sourceRecords（原记录、哈希、发布去向）
  → 规范院校/项目/方向/学位/intake/路径/规则/费用
  → sources + evidence（逐事实回源）
  → analyses / caseRecords / reviewItems / archivedRecords（分开发布）
  → 查询与匹配 API、可重建检索分块
```

地区原始文件和统一中间数据同时存在时，原始文件用于审计，统一文件用于查询。统一中间数据可删除后重建，不能成为唯一剩余副本。大体量中间文件不提交 Git，生成器、Schema、校验器和对账报告必须提交。

## 标识与谱系

- 规范实体使用 UUID。适配器以实体类型和稳定业务键生成 UUIDv5，重复构建不会改变 ID。
- 原 `masters.rec...`、`phd.eu-...`、`src...`、`S34` 和亚太复合键保存在 `sourceRecords.externalKey` 或来源 `externalIds`。
- `sourceRecords.rawPayload` 保存完整原记录，`contentHash` 为原记录规范化 JSON 的 SHA-256。
- `canonicalLinks` 允许多对多：一条亚太路径行可链接 program、intake、route；多条路径行也可链接同一个 program。
- `publicationStatus` 分为 `formal`、`analysis`、`review`、`archive`、`derived_only`。默认候选只使用 `formal` 实体。

## 核心实体

### 院校与行政关系

- `institutions`：学校官方名称、中文名、国家/地区、覆盖地区、别名、排名和地区扩展。
- `adminUnits`：学院、学系、研究院、中心及合作入口；`parentUnitId` 表达行政树，年份和来源按关系保存。
- `programs.institutionRoles`：主办、管理、培养、合作、授予和主办校区等角色。
- `programs.unitRoles`：招生、培养、管理、合作和授予角色。
- `campuses` 在当前中间层保留为 intake 的 `campusText` 和地区扩展；出现稳定结构化校区查询需求时再提升为独立表。原始校区信息不丢弃。

### 项目、专业、方向和学位

- `programs` 只保存相对稳定的项目身份。
- `degreeLevel`：`master / doctorate / other / unknown`。
- `programType`：`taught / research / taught_with_research / integrated / other / unknown`。
- `cultivationPath`：普通硕士、本科直博、硕博连续培养等，独立于学位类别。
- `majors`：保存专业名称、代码、目录体系和适用年度；境外项目不强行使用大陆专业代码。
- `tracks`：方向、stream、concentration、研究或培养选项；记录是否单独申请和选择阶段。方向不自动增加项目或学位数量。
- `credentials + programCredentials`：实际学位/证书、学术/专业类别、授予机构、单/双/联合学位及条件。未确认时不从项目名称推断。

北美 `identity.degreeType=授课型硕士` 映射为项目培养类型，不映射成大陆“专业学位”。亚太路径分组至少考虑学校、单位、官方项目/专业、学位层级和培养路径；同学硕士推免/统考可合并，本科直博与硕士必须分开。

## 年度招生与选拔活动

- `intakes`：项目在某入学年度的版本，保存原入学标签、年份、开放状态、学制、授课方式、语言、校区文本、课程、结果、资助和地区扩展。
- `admissionRoutes`：推免、统考、申请—考核、境外直接申请等正式路径，保存本科申请资格、适用人群、方向和核验状态。
- `admissionEvents`：轮次、夏令营、预推免、笔试、面试、材料、押金和入学事件。正式路径与活动通过不同实体表达。
- 规则可关联 intake，并进一步限定 route、track 或 applicant group。无 route 表示该事实当前只确认到年度层级，不能虚构一条正式路径。

`academicYear=null` 表示原始资料未锁定年份。`availabilityStatus=verify_current_portal` 或 `unknown` 不表示正在开放，也不表示停招。

## 事实缺失状态

| 状态 | 含义 | 匹配行为 |
| --- | --- | --- |
| `published` | 已发布事实 | 按原始语义使用 |
| `published_minimum` | 官方公布最低门槛 | 可参与资格判断，仍需审核和适用性检查 |
| `qualitative_only` | 只有“成绩优秀”等定性表述 | 不猜数值线 |
| `not_published` | 已核验官网未公布 | 不等于无要求 |
| `pending_verification` | 原始资料明确待核 | 返回未知 |
| `not_applicable` | 对该项目/人群不适用 | 不作为缺失背景 |
| `none_required` | 官方明确无该项要求 | 与未公布严格区分 |
| `missing` | 当前采集记录没有该字段 | 提醒补数据，不推断官方未公布 |
| `unknown` | 其他无法确定情形 | 返回未知及原因 |

描述字段可以保留原文；影响资格、筛选和比较的事实必须使用上述状态或明确的核验状态。

## 规则执行边界

`admissionRules` 同时保存规则强度、值状态、阈值、替代组、例外、适用人群、阶段、审核和对账状态。

只有同时满足以下条件才允许 `executable=true`：

1. `ruleStrength=official_hard`；
2. `reviewStatus=approved`；
3. `provisional=false`；
4. `reconciliationStatus` 不是 `conflict` 或 `snapshot_review`；
5. 当前学生、路径、方向和入学年度均在适用范围内。

Schema 已强制执行第 2—4 项；适配器和匹配评估必须执行其余条件。`official_preference`、历史班级画像、第三方案例、合作线索、insider 和 AI 分析永不作为自动淘汰依据。学生字段缺失、替代组未满足完或适用范围不明均返回 `unknown`。

## 费用、资助、结果与分析

- `costs` 保存学费、申请费、生活/住宿、保险、总预算、押金等，含金额上下限、币种、周期、学年、原始文本、估算标记和汇率；`routeId` 限定路径，`applicantGroup` 区分人群，`amountStatus` 区分已发布、待批、未公布和缺失，`label` 保留费用组成。
- 人民币估算不能覆盖原币事实；预算比较返回 `within / above / unknown`。
- `intakes.funding` 保存奖学金、fellowship、RA/TA、学费减免、stipend、期限和续资助条件。
- `curriculum` 与 `outcomes` 保留课程、实践、班级画像、就业和学术 placement 的事实及统计口径。
- `analyses` 保存岭南适配、准备建议、风险和推荐分析，并记录依据、作者类型和审核状态。
- `caseRecords.programId` 是确认关联，`candidateProgramId` 是候选关联，二者不得同时填写。案例重叠标记保留，不能汇总成录取人数。

## 来源与证据

- `sources` 以 URL 去重并保留所有地区外部 ID、发布者类型和检查日期。
- `evidence` 保存原文摘录、章节/页码、语言、核验状态和对应原始记录。
- 所有规则、费用、事实和分析通过 `sourceRecordIds`、`evidenceIds` 或 `sourceIds` 回源。
- URL fragment 可能定位 PDF 页码，不做粗暴清除。原 URL 与展示用规范化 URL 可并存。

## PostgreSQL 映射与索引

后续 DDL 将顶层集合映射为同名语义的 snake_case 关系表；嵌入式角色、专业、别名、排名和资助可拆为子表或 JSONB，查询语义不变。

优先索引：

- program 的学位层级、培养路径、项目类型和主院校；
- institution 的国家/地区和覆盖地区；
- intake 的项目、学年、开放状态和学制；
- route 的 intake、途径和本科申请资格；
- rule 的 intake/route/track、审核、临时和冲突状态；
- cost 的 intake、类型、币种和金额；
- sourceRecord 的数据集、外部类型、外部键和发布状态；
- 名称/别名的全文检索与 trigram。

数据库外键保证基本关联，校验器再检查跨实体不变量，例如 route 与 rule 属于同一 intake、track 属于同一 program、所有规范链接都有目标实体。

## 发布视图与统计

- 默认候选：正式 program + 当前请求的 intake + 适用 route，排除 archive/review/derived_only。
- 分析层：岭南适配、风险提示、公开案例和合作线索单独返回。
- 审核队列：身份不确定、字段冲突、待核规则、hold 和无法映射记录。
- 归档层：剔除、停招、重复合并和排除记录，保留理由与替代项目。
- 派生检索：只从已发布规范事实重建，不回写事实表。

原始记录数、规范 program 数、route 数、确认 credential 关系数、来源数和审核/归档数分别报告。任何“项目总数”必须注明统计口径。

## 非目标

本期不实现完整 WebApp、爬虫平台、复杂权限后台、生产级通用规则引擎或录取概率模型。匹配接口契约和代表性验证只证明数据模型能够支持可解释定位。
