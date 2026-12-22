# 北美硕士项目数据集（2027 Fall）

本目录是从飞书多维表格导出的北美院校与硕士项目数据，面向“硕士项目定位与决策智能体”。当前数据覆盖 **59 所院校、306 个硕士项目、132 个本科直博项目、76 条剔除归档记录**，共 1761 个去重来源 URL。

## 结构设计

采用**规范化 JSON 事实主库 + 来源登记表 + 数据质量报告 + 派生 JSONL 检索分块**的结构：

1. **规范化 JSON 主库**是唯一事实源，适合做硬门槛过滤、规则推理和后续 PostgreSQL 导入。
2. **来源登记表**把每个 URL 与引用它的项目关联起来，保证结论可回查。
3. **数据质量报告**集中暴露待核验项目、信息缺口和归档原因。
4. **JSONL 检索分块**由主库派生，只用于全文检索或后续 RAG/向量化，不回写主库，归档项目也不进入索引。

官网未公开、待核验的字段统一保留为明确的缺口文本，不猜测、不补造，也不计算录取率。

## 文件清单

| 文件 | 内容 | 记录数 |
| --- | --- | ---: |
| `manifest.json` | 数据集版本、来源表、统计口径、文件字节数与 SHA-256 | — |
| `schema.json` | JSON Schema Draft 2020-12 结构定义 | — |
| `schools.json` | 院校池、排名资格与统计口径 | 59 |
| `programs.json` | 硕士项目主数据 | 306 |
| `doctoral_programs.json` | 本科直博项目主数据 | 132 |
| `archived_programs.json` | 剔除归档项目及原因 | 76 |
| `sources.json` | 去重 URL 来源及其引用实体 | 1761 |
| `scope_and_sources.json` | 项目范围与排名/数据来源说明 | 13 |
| `base_summary.json` | 飞书 Base 汇总页快照 | 12 |
| `taxonomies.json` | 国家、学位、培养类型、专业方向等枚举 | — |
| `data_quality.json` | 待核验清单、统计与不确定字段计数 | — |
| `field_mapping.json` | 飞书字段到 JSON 路径的映射说明 | — |
| `us_benchmark_alignment.json` | 美国硕士对欧洲首批 26 项目的通用字段对齐、状态与缺失列表 | 289 |
| `application_rules.json` | 与欧洲基准同构的美国申请规则，全部 provisional 且不可自动淘汰 | 7198 |
| `us_benchmark_summary.json` | 对齐范围、规则类别与缺失字段统计 | — |
| `us_benchmark_schema.json` | 美国基准对齐与申请规则的独立 JSON Schema | — |
| `north_america_benchmark_alignment.json` | 全北美硕士与直博基准对齐，含美国 289、加拿大 17、博士 132 | 438 |
| `north_america_application_rules.json` | 全北美同构申请规则，全部 provisional 且不可自动淘汰 | 8947 |
| `north_america_benchmark_summary.json` | 全北美分区、规则类别与缺失字段统计 | — |
| `manual_cost_checks.json` | 人工核对或定向补采的费用与生活/住宿检查，保留官方 URL、年度、状态和原文 | 256 |
| `cost_enrichment.json` | 去重后的官方费用与生活/住宿证据及其 costItems 关联 | 615 |
| `retrieval/manifest.json` | 检索分块清单、块数与哈希 | — |
| `retrieval/school_chunks.jsonl` | 院校资格分块 | 59 |
| `retrieval/master_chunks.jsonl` | 硕士项目分块（每项目 3 块：定位/录取/就业） | 918 |
| `retrieval/doctoral_chunks.jsonl` | 直博项目分块（每项目 2 块：申请/资助与去向） | 264 |

检索索引合计 1241 个分块。

上述 615 条证据关联 1923 条 costItems。Rutgers Camden MBS 的 10 条错误人工 fee 检查已移除，10 个非 MBS 项目不再挂接对应的 20 条 published costItems；同 URL 的 living 记录保留。Issue #5 的 147 条费用核验标记和 216 条生活/住宿原始缺口仍保持开放。

## 数据模型

### 院校 `schools.json`

```json
{
  "id": "bentley-university",
  "name": "Bentley University",
  "country": "美国",
  "rankings": {
    "qs2027World": {"listed": false, "rank": null, "displayRank": "未入前50", "source": null},
    "usNews2027National": {"listed": false, "rank": null, "displayRank": "未入前50", "source": null},
    "ft2026MiM": {"listed": false, "rank": null, "displayRank": "未上榜", "source": null},
    "ft2026MiFPreExperience": {
      "listed": true,
      "rank": 53,
      "displayRank": "53",
      "program": "Master of Science in Finance",
      "source": "https://rankings.ft.com/rankings/3045/masters-in-finance-pre-experience-2026"
    }
  },
  "qualification": {
    "basis": ["FT 2026 MiF pre-experience"],
    "status": "符合",
    "verifiedAt": "2026-12-15",
    "notes": "..."
  },
  "counts": {"programsTotal": 7}
}
```

- `qualification.basis` 记录满足 QS 2027 Top 50、U.S. News 2027 National Top 50、FT 2026 MiM 或 MiF pre-experience 榜单中的哪一条。
- `rankings.*.listed` 区分“未入榜/不适用”与榜单名次，避免把空值误解为 0。
- `counts` 以实际项目集合重新计算，不沿用旧快照。

### 硕士项目 `programs.json`

```json
{
  "id": "masters.<来源 record_id>",
  "kind": "master",
  "schoolId": "bentley-university",
  "name": "Master of Science in Accounting (MSA)",
  "identity": {},
  "delivery": {},
  "curriculum": {},
  "admissions": {},
  "outcomes": {},
  "recommendation": {"level": "重点关注", "infoStatus": "已核验", "riskNotes": "..."},
  "provenance": {"sourceUrl": "...", "pageVerifiedAt": "2026-12-17"}
}
```

重点字段分组：

- `identity`：学院、学位类型、培养类型、专业领域、职业方向。
- `delivery`：校区、授课形式、时长、入学季、STEM、2027 学费与费用。
- `curriculum`：课程与量化强度、实践/Capstone、班级画像。
- `admissions`：`gpa` 分为 `hardRequirement` 和 `competitiveReference`；另含论文科研、实习工作、推荐信、先修课、岭南适配与补课、本科专业限制、GREGMAT、英语、国际生资格、2027 申请轮次、其他材料、官方来源与证据摘录。
- `outcomes`：就业证据类型、报告届别、重点就业去向、行业、岗位、雇主、地区、就业结果、薪资口径、国际生就业证据与来源。
- `recommendation`：推荐等级、信息状态、风险提示。
- `provenance`：来源 URL、来源说明、核验日期、原表 `lineageId`、来源记录 ID 与变更说明。

状态语义：

- `recommendation.infoStatus`：`已核验` 240 条，`待核验` 66 条。
- `recommendation.level`：`重点关注` 95 条，`有条件关注` 145 条，`待核验` 66 条。
- 学位类型：`授课型硕士` 295 条，`授课型硕士／可选研究方向` 5 条，`研究型硕士` 6 条。

### 直博项目 `doctoral_programs.json`

每条记录均为 `kind: "doctoral"`，`cultivationType` 统一为 `本科直博（PhD）`。字段覆盖申请要求（GPA、科研与写作、先修课、推荐信、标化、英语、导师联系规则、2027 截止、岭南科研适配）、资助、学术去向、风险与来源。

共 132 条：`已核验` 108 条，`待核验` 24 条。

### 归档项目 `archived_programs.json`

保留原记录 ID、原项目名、归类、剔除原因、替代项目（如有）和证据 URL。归档类别与数量：

- 纯线上／在职：36
- 工作经验硬门槛：15
- 身份或本校生限制：10
- MBA／EMBA／Executive：7
- 项目停招／不存在：4
- 重复合并：3
- 非北美路径：1

归档记录不进入 `retrieval/` 索引。

### 来源 `sources.json`

每个来源由 URL 哈希生成稳定 ID `src.<12位sha1>`，包含 `url`、`host` 与 `references`（引用它的院校/硕士/直博实体）。`sourcesWithoutReference` 校验结果为 0。

## ID 规则

| 实体 | 格式 | 示例 |
| --- | --- | --- |
| 院校 | ASCII slug | `bentley-university` |
| 硕士 | `masters.<原表 record_id>` | `masters.reczz28lQgITsgbf` |
| 直博 | `phd.<原表 record_id>` | `phd.reczz28...` |
| 归档 | `archived.<原表 record_id>` | `archived.reczz28lQgITsgj2` |
| 来源 | `src.<url sha1 前12位>` | `src.8a4e27854ada` |
| 检索块 | `<实体ID>::<section>` | `masters.reczz28lQgITsgbf::admissions` |

保留 `provenance.lineageId`、`provenance.recordOrigin` 与 `provenance.sourceRecordId`，便于与飞书原表逐条对账。

## 数据缺口

- **硕士待核验 66 条**：集中在官网访问受限、项目疑似更名/停招、F-1 资格待确认、2027 学费或截止日期未公布等情况，完整名单与风险说明见 `data_quality.json` → `unresolvedPrograms`。
- **直博待核验 24 条**：主要是导师、资助或申请细节未能从官方页面确认。
- `data_quality.json` 的 `uncertainValueCounts` 按字段统计含“官网未公开/未核验/未获取”等标记的文本，用于发现缺口分布；它可能包含“已核验项目中个别字段未公开”的情况。
- 官网未公开不等于不要求。申请决策前必须回查对应项目的官方来源。

## 读取示例

```bash
# 查看所有重点关注项目
jq -r '.[] | select(.recommendation.level == "重点关注") | [.schoolId, .name] | @tsv' data/north-america/programs.json

# 筛选量化与商业分析方向的项目
jq -r '.[] | select(.identity.careerTracks | index("量化与商业分析")) | [.schoolId, .name] | @tsv' data/north-america/programs.json

# 查看某项目来源
jq '.[] | select(.id == "masters.reczz28lQgITsgbf") | .admissions.sources' data/north-america/programs.json
```

Python 读取：

```python
import json
from pathlib import Path

programs = json.loads(Path("data/north-america/programs.json").read_text(encoding="utf-8"))
schools = {s["id"]: s for s in json.loads(Path("data/north-america/schools.json").read_text(encoding="utf-8"))}

for p in programs:
    if p["recommendation"]["level"] == "重点关注":
        print(schools[p["schoolId"]]["name"], p["name"])
```

检索分块读取：

```python
import json
from pathlib import Path

chunks = [
    json.loads(line)
    for line in Path("data/north-america/retrieval/master_chunks.jsonl").read_text(encoding="utf-8").splitlines()
]
```

每个检索块包含 `chunkId`、`documentId`、`entityType`、`entityId`、`section`、`title`、`text`、`sourceIds` 和用于过滤的 `metadata`。归档数据不会出现在检索层。

## 美国硕士欧洲首批基准对齐

`us_benchmark_alignment.json` 仅覆盖美国 289 个硕士项目，17 个加拿大硕士和 132 个博士不纳入。基准为欧洲最初 26 个带 `legacyProgram` 和 `application_rules` 的项目，只复用通用字段与规则语义，不照搬 GBP、GSS 等英国专属内容。

每条对齐记录包含完整字段包、逐字段状态、缺失列表、原费用解析项和原始谱系。`application_rules.json` 使用欧洲基准的规则结构与类别，从现有美国原文提取英语替代、GPA、材料、日期和费用等信息；全部 `provisional=true`、`isAdmissionGate=false`，不能据此自动淘汰学生。

```bash
python scripts/align_us_to_europe_benchmark.py
python scripts/validate_us_benchmark.py
```

未从现有数据确认的字段保持 null，并在 `missingFields` 和 `us_benchmark_summary.json` 中列明；不会用项目名称推断学位、用历史日期补当前截止或把多轮日期压成单日。

## 全北美基准扩展

在美国 289 个硕士对齐基础上，`align_north_america_to_europe_benchmark.py` 使用同一字段包和规则结构纳入加拿大 17 个硕士与 132 个本科直博项目，共 438 个。美国已有 `us_*` 审计产物保持不变，全北美使用独立的 `north_america_*` 文件。

加拿大费用按 CAD 处理；博士保留直博培养路径、资助、导师/套磁、科研与申请要求。若博士原 `sources/sourceIds` 为空，只使用原记录已有的 `sourceUrl/primarySourceId` 回退，不补造来源。

```bash
python scripts/align_north_america_to_europe_benchmark.py
python scripts/validate_north_america_benchmark.py
```

## 费用核验与生活/住宿补采

对应 GitHub issue #5。`research_north_america_costs.py` 读取现有官方费用与项目页面，记录访问结果、页面年份、候选费用和原文；`augment_north_america_research.py` 合并人工核对与定向补采结果；`enrich_north_america_costs.py` 将有效结果写入现有 `costItems`、申请规则和 `cost_enrichment.json`，不改字段结构。

当前生成 615 条去重证据，关联 1923 条 costItems；issue 清单中的 53 所学校均已逐项目补齐证据，58 所学校至少有一类补采证据。

- 有明确金额时保留数值、币种、周期、学年和估算/待批状态；自动提取的金额在逐条人工复核前统一标为 `pending_verification`。
- 官方费用页没有可提取金额时，仅记录 `pending_verification`，不推断未公布或无要求。历史费率保留原学年，不写成 2027–28 当届正式费率。
- 生活/住宿只有官方指引时，保留指引，不补造预算；通用住宿信息不套用其他项目的专项生活预算。
- 加拿大自动提取的 `$` 金额按 CAD 处理，人工记录中的明确 USD 保持不变；博士人工证据通过现有 `doctoral_as_master` 适配器接入全北美对齐。
- `missing-data-checklist.md` 按学校每个原始缺口是否都有证据更新完成状态。重复生成会清理旧派生费用、规则和来源引用，避免重复累计。

```bash
python scripts/research_north_america_costs.py
python scripts/augment_north_america_research.py
python scripts/enrich_north_america_costs.py
python scripts/build_missing_data_checklist.py --unified-input build/unified/validation.json
```

## 更新与验证

导出依赖本机已登录的 `lark-cli`，飞书 Base 与表 ID 在 `scripts/export_north_america.py` 中配置：

```bash
python scripts/export_north_america.py
python scripts/build_retrieval_index.py
python scripts/align_us_to_europe_benchmark.py
python scripts/validate_north_america.py
```

校验项包括：

- JSON Schema Draft 2020-12；
- manifest 中文件字节数与 SHA-256；
- 实体 ID 唯一性与院校关联；
- 来源引用完整性；
- 原始 492 条记录（284 条保留硕士 + 132 条直博 + 76 条归档）对账；另有 22 条新增硕士；
- 信息状态与归档类别统计；
- 直博培养类型统一为 `本科直博（PhD）`；
- 检索文件哈希、块数、`chunkId` 唯一性、`isActive=true` 与正文非空。

## 后续 PostgreSQL 映射建议

当前只导出 JSON，未创建数据库表结构。后续可把主库拆成以下关系表：

- `schools`
- `programs`（`identity` / `delivery` / `recommendation` 可保留 JSONB）
- `program_admissions`
- `program_outcomes`
- `doctoral_programs`
- `archived_programs`
- `sources` 与 `entity_sources`
- `retrieval_chunks`（由派生层导入，不作为事实源）

过滤条件优先使用结构化列（国家、学位类型、培养类型、职业方向、STEM、信息状态、推荐等级），全文检索使用 PostgreSQL `tsvector`/`pg_trgm`；后续确有语义检索需要再引入向量列。
