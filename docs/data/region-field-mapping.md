# 三地字段映射与发布规则

## 已实现范围

`scripts/build_unified_data.py` 已能全量读取三地数据并生成统一中间文件；`scripts/validate_unified_data.py` 校验 Schema、关系、来源、发布边界和计数。默认输出到 Git 忽略的 `build/unified/`，原始地区文件不被修改。

```bash
python scripts/build_unified_data.py --output build/unified
python scripts/validate_unified_data.py --input build/unified
```

统一字段定义见[数据库设计](unified-database-design.md)和 `schemas/unified-data.schema.json`。以下“原始谱系”指 `sourceRecords`，所有原记录均保留完整 `rawPayload` 和 SHA-256。

## 北美与欧洲公共 JSON

| 原文件/字段组 | 统一目标 | 发布与转换规则 |
| --- | --- | --- |
| `schools.json` | `institutions`、排名、别名、地区扩展 | 原学校 ID 是外部键；排名按榜单记录；资格和原 counts 留在 details，规范统计另行计算 |
| `programs.json.identity` | `programs`、admin unit、major | `degreeType` 映射项目培养类型，不推断大陆学术/专业学位 |
| `programs.json.delivery` | `intakes` 与地区扩展 | 目标入学季进入 intake label；北美复杂费用原文保留，金额无法可靠拆分时为 null |
| `curriculum`、`outcomes` | `intakes.curriculum/outcomes` | 原字段及统计口径保留，不把竞争参考变成硬门槛 |
| `admissions` | intake 扩展与叙事规则 | GPA、英语、先修、科研等生成 display-only 规则；全部 provisional、待审核、不可执行 |
| `recommendation`、岭南适配、风险 | `analyses` | 与官方事实分离，记录来源分析类型和审核状态 |
| `provenance` | `sourceRecords`、URL 来源 | 原 record/lineage/changeNote 完整保留 |
| `doctoral_programs.json` | 同一 `programs/intakes` 集合 | `degreeLevel=doctorate`、`cultivationPath=direct_bachelor_doctorate`；资助进入 funding |
| 博士 `admission` | 本科直申范围 route + 叙事规则 | 正式网申途径未明确时 `routeType=unknown`，不虚构申请方式 |
| `archived_programs.json` | `archivedRecords` | 发布状态 archive；理由、替代项目和来源原样保留 |
| `sources.json` | `sources` 与原始谱系 | URL 跨地区去重，所有原 `src.*` 外部 ID 保留 |
| `scope_and_sources.json`、`base_summary.json` | 原始谱系 metadata item | analysis，不成为招生硬规则 |
| `manifest/taxonomies/data_quality/field_mapping.json` | 原始谱系 metadata | derived_only；继续用于审计和原地区校验 |
| `retrieval/*.jsonl` | 不重新导入 | 原派生文件保留；统一检索后续从规范数据重建 |

## 欧洲扩展

| 原字段 | 统一目标 | 约束 |
| --- | --- | --- |
| `europe.intakeYear/intakeAvailability/durationMonths` | `intakes` | 未识别开放状态统一为 unknown；不自动显示正在开放 |
| `europe.costs` | `costs` | 保留原币金额、total 周期、估算标记、汇率日期与来源；人民币估算不覆盖原币 |
| `applicationProcess` | intake 地区扩展 | 原轮次、材料、押金等文本完整保留，未核事实不自动生成可执行日期 |
| `workVisa` | intake 地区扩展 | 与美国 STEM 语义分开 |
| `application_rules.json` | `admissionRules`、evidence、sources | 885 条全部保留阈值、替代组、适用范围、阶段和 reconciliation；provisional/conflict/snapshot_review 不可执行 |
| `cases_and_partnerships.json` | `caseRecords` | 确认 programId 与 candidateProgramId 分离；合作与第三方案例分类，原始重叠标记保留 |
| `legacyProgram/legacyFields/sourceFields` | `sourceRecords.rawPayload` | 不省略历史字段；部分公共字段同时进入规范结构 |

欧洲 `university-of-zurich-joint-eth-zurich` 是联合覆盖条目，适配为 University of Zurich 与 ETH Zurich 两个规范院校，原条目 ID、合并排名和来源完整保留。项目通过 institutionRoles 关联两方。

## 亚太路径型数据

| 原文件/字段 | 统一目标 | 发布与转换规则 |
| --- | --- | --- |
| `data/discovery/units.csv` | 院校、行政单位树、合作方 | 行政结构可供正式项目关联；原核查状态保留，不据此新增候选项目 |
| `data/entry/schools.csv` | 院校检索别名与核验提示 | 提示进入 details，不变成招生规则 |
| `data/entry/programs.csv` | program、intake、route、原记录链接 | 按学校+单位+项目/专业+学位层级+培养路径识别 program；同学位多路径合并，硕士/直博分开 |
| `路径` | 一个或多个正式 route | 推免/统考/网申分别映射；“推免及统考”拆两 route，共享同一原始行并标注 combinedSourcePath |
| `适用期/证据分组` | intake 与核验状态 | 非数字年份不补年份；当届只表示有当届证据，开放状态仍需 portal 核验 |
| `说明/来源/查阅日` | route/intake 扩展、来源 | 路径特定说明不上卷为整个项目共同要求 |
| `data/entry/names.csv` | 项目别名 | 匹配正式项目的记录为 formal；仅待核线索的 52 条进入 review |
| `data/entry/tracks.csv` | track、route.trackIds | 279 条匹配正式路径；6 条进入 review；同方向跨路径复用规范 track，不增加学位数 |
| `data/details/evidence.json` | route details、规则、事件、证据 | 按四段复合键精确挂 route；fields 生成 display-only 规则，不上卷到不同路径 |
| `events` | `admissionEvents` | 日期、时刻、时区分别保留；`未核` 时区为 null，不补 offset 或 23:59 |
| `data/entry/hold.csv` | review 或 archive | 57 条待核/隔离进入 review，5 条明确排除进入 archive |
| `data/discovery/programs.csv` | review | 85 条发现候选只供审核追溯 |
| `data/discovery/ceibs-rounds.csv` | review | 4 条轮次线索不直接成为正式事件 |
| `data/pilot/routes.json` | review | 5 条试点证据保留，不作为默认候选 |
| `data/entry/coverage.csv`、`data/details/coverage.csv`、`data/pilot/scope.csv` | 原始谱系 derived_only | 覆盖/范围派生表只用于审计，不重复生成项目 |
| `docs/profiles/`、`docs/details/`、`docs/entry.md` | 原样保留 | 生成/阅读文档继续用于人工核查，不作为另一套事实库导入 |

### 亚太项目去重边界

- 同一 school/unit/project 下，学位层级或 cultivationPath 不同就建立不同 program。
- `学硕推免转博培养` 保持硕士进入、后续转博，不等于本科直博。
- 未明确硕士或博士身份的硕博连续路径使用 `degreeLevel=unknown`，进入后续核验，不强行分类。
- 同一原始行的合并路径被拆分后，共性证据仍注明原路径是合并描述；分路径例外未核前不可执行。

## 联合项目与学位

- `S09` 项目保留上海纽约大学与 NYU Stern 的合作角色；合办本身不推断双学位。
- `S10 Global MiM` 保留中欧与 ESCP 的合作角色和 `awardType=double`。原始资料未分别给出两校正式授予名称，因此只建立一个名称为 Global Master in Management、授予机构为空的学位记录，并明确“各校授予名称与条件待逐项核验”。
- 欧洲仅在有 `awardTypeOriginal` 时记录学位名称；培养类型不生成 credential。
- 学位关系数不是独立发证学位数，也不是录取名额。

## 来源、分析与审核

- 所有 formal 原记录必须有规范实体链接；review/archive 记录不得链接并发布 program/intake/route/track。
- 所有实体 `sourceRecordIds` 必须存在；规则 route 必须属于同一 intake，track 必须属于同一项目。
- 来源 URL 统一去重，外部 ID 全部保留；亚太 URL 与北美/欧洲 URL 可复用同一规范 source。
- 分析、案例、审核和归档拥有独立集合，不进入官方硬门槛证据链。

## 当前未自动化的内容

- 未把自由文本 GPA、英语替代、例外和费用强行转换为可执行阈值。
- 未跨地区模糊合并同名项目；只有稳定业务键一致的院校（例如 ESCP）会合并并保留双方来源。
- 未生成统一检索分块、生产匹配引擎或 Next.js API 服务。
- 未修改原始招生事实、历史时间、成绩换算或费用口径。
