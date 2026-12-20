# 欧洲硕士项目定位与本科直博数据集（2027/28）

本数据包供岭南学院本科生升学规划项目使用。覆盖英国、欧洲大陆及已核实的联合培养项目。院校池依据 QS 2027 世界排名、FT 2026 管理学与职前金融硕士榜单、岭院公开合作与本科升学记录，以及经济、金融、计量、管理、数据等学科相关性建立。59 个院校条目包括一个 UZH/ETH 联合项目归属条目，不能简单解释为59个独立法人学校的排名统计。

## 本次交付

- 59 个院校、234 条硕士项目记录、16 条本科直接申请博士路径（10 条明确本科申请、6 条例外本科申请），51 条博士归档。
- 硕士保留原表全部234条，含已结束当届申请的项目，项目存在与当届开放是独立概念。141条仅达官方目录核验；其余仍存在逐项信息缺口。
- 博士只收录本科毕业可申请完整博士培养路径的项目。整合式博士须有同一申请下的连续博士培养资格，附条件升读仍须核实条件。硕士硬门槛、独立硕士后重新申请和资格未知路径归档；SSE经济学和工商管理依据官方FAQ及2027项目招生页补入；经济学四年本科属优秀候选例外口径，工商管理须核对四年本科与硕士层次等价课程及论文要求。EPFL一般博士例外条款不足以确认EDFI的专门招生资格，保留归档待核验。
- 同一博士培养项目中的不同申请路径（例如帝国理工三个学术方向或LSE管理系不同方向）保留稳定原记录ID；计数是可比较的路径数，不能当作独立发证学位、招生名额或录取概率。
- 26条旧项目资料、885条申请规则、62条旧案例/合作证据完整继承，另保留Excel原有公开来源摘要。案例条目可能覆盖相同公开资料，数量不能视作独立录取人数；`overlapWithLegacyCaseIds` 标记同一院校共享公开来源的摘要，不能据此推断是同一申请人。

## 文件与读取顺序

| 文件 | 用途 |
|---|---|
| `schools.json` | 院校、排名、入选依据、重算项目数 |
| `programs.json` | 234个硕士事实记录 |
| `doctoral_programs.json` | 正式本科直博路径，含先硕后博排除逻辑产生的筛选结果 |
| `archived_programs.json` | 未入库博士原始路径、原因及来源 |
| `sources.json` | URL唯一登记，`src.`加URL UTF-8 SHA-1前12位，关联实体和字段 |
| `application_rules.json` | 单条旧申请规则，映射新ID，保留阈值、阶段、适用条件和替代组 |
| `cases_and_partnerships.json` | 脱敏的公开案例、院校合作及Excel有源摘要 |
| `schema.json` | JSON Schema Draft 2020-12，分别验证各种数据数组/元数据/检索块 |
| `field_mapping.json` | 116项Excel北美字段对照与欧洲扩展说明 |
| `data_quality.json` | 源表对账、资格筛选、缺口、状态分布和规则冲突 |
| `manifest.json` | 当次数据文件大小、SHA-256、记录数和范围 |
| `scope_and_sources.json` / `base_summary.json` / `taxonomies.json` | 范围、统计和字典 |
| `retrieval/*.jsonl` | 可全文检索的派生块，均可追溯实体和来源 |

## 与北美数据兼容

参照北美1.0.0的 `schools`、`masterProgram`、`doctoralProgram`、`archivedProgram`、`source` 数据模型，共同字段保留原命名、类型和层级，学校ID及硕士/博士ID沿用Excel。共同的博士 `cultivationType` 仍为 `本科直博（PhD）`；欧洲真实路径名称及条件见 `europe.routeType` 和 `europe.qualificationEvidence`。规则与案例使用独立、稳定的 `rule.eu-*` / `case.eu-*` ID。美国US News与STEM/OPT在欧洲不适用，显示明确说明。排名 `listed=false` 且 `displayRank` 为待核验时表示尚未确认上榜情况，取值不能用于推断校方未上榜。

欧洲扩展 `europe` 记录原始学位名称、培养分类证据、学费原币与人民币估计（金额字段单位元）、汇率日期、预算依据、奖学金、申请细则、留位费、合作与公开案例、工作签证及原始数据字段。缺失数字用`null`，同时保留原口径的说明；其它缺失内容有明确文本标记。`counts.masterUnclassified` 表示培养类型尚待独立核验。课程描述推定的培养类型在 `cultivationBasis` 记录分析依据。

参考北美数据集：https://github.com/wyiqin00-cloud/masters-match/tree/data/nor_am/data/north-america 。原字段对照保留初次映射原文，诸如 `identity.name` 在北美实际主库中实际存储为顶层 `name`，事实主库以Schema为准。

## 证据和规则

原Excel为当前主数据，历史CSV原字段存于 `legacyProgram`、`legacyFields`。`programId`是已确认关联；`candidateProgramId`是方向级/院校级匹配线索，不能当成正式录取或合作资格。案例中保留脱敏背景及公开出处。所有强度和岭南适配度分析只作背景规划建议；竞争性GPA、第三方案例不作为录取硬门槛。

目前885条结构化规则仅覆盖旧CSV的26个项目。其余208条主记录有申请叙述和缺口，需逐字段核验后再制作原子规则。`application_rules` 中 `requirementLevel` 为原CSV的必需、建议、待核实，`evidenceClass`区分来源性质。`reconciliation.status` 的 `consistent` 表示明确数值同口径，`conflict` 表示发现当届明确数值不同，`snapshot_review`表示时效/路径需复核，`retained`表示未找到可精确比较项（非全面复核）。发现冲突时保留旧值供审计，当前Excel优先，停止自动执行冲突或快照规则。`reconciliation.isAdmissionGate` 只表示可作为匹配引擎的候选门槛，所有旧规则均有 `provisional=true`。执行必须先判断申请阶段、适用范围、替代组和数据核验状态，未知返回未知。

来源优先学校官网、招生文件、官方资金和就业资料、排名机构、移民机构和岭院公开资料。来源登记保留原URL及已知字段归属；目录证据不自动证明当届全部规则。档案与当前录取状态须在实际申请时回查。无来源/无证据字段仍待核验。本仓库不包含原Excel/CSV私人文件、未匿名案例、API密钥、完整AI聊天记录，也不提供录取概率。

## Python 使用、更新与验证

Python 3.10+，数据读取使用标准库；重新导出需安装 `openpyxl`，完整Schema验证需 `jsonschema`。

```bash
python -m pip install openpyxl jsonschema
python scripts/validate_europe.py
```

读取后仅将符合情景的记录交给业务规则做判断，例如筛选英国、金融领域项目和明确本科直申博士。

```python
from pathlib import Path
import json
p = Path('data/europe')
schools = {s['id']: s for s in json.loads((p/'schools.json').read_text())}
masters = json.loads((p/'programs.json').read_text())
for m in masters:
    if schools[m['schoolId']]['country'] == '英国' and '金融／会计' in m['identity']['careerTracks']:
        print(m['name'], m['recommendation']['infoStatus'], m['europe']['intakeAvailability'])
phds = json.loads((p/'doctoral_programs.json').read_text())
for d in phds:
    if d['europe']['qualificationEvidence']['classification'] == 'explicit':
        print(d['name'], d['admission']['directBachelorEligibility'])
```

在保有原始本地数据的情况下，从交付目录运行如下命令；也可通过参数显式指定文件位置。导出脚本不会回写输入文件。重新导出后应重新生成检索和全部校验结果。

```bash
python scripts/export_europe.py --workbook '../硕士升学项目总表（岭院通用版）.xlsx' --legacy-dir '../LSE 2027-28 三表导入'
python scripts/build_europe_retrieval_index.py
python scripts/validate_europe.py --workbook '../硕士升学项目总表（岭院通用版）.xlsx' --legacy-dir '../LSE 2027-28 三表导入'
```

没有原始工作簿与CSV时，校验脚本仍可用交付数据与原始对账清单做内部一致性检查，并明确报告外部原表检查未执行。实际校验结果保存在交付目录根部 `validation_report.json`，该结果在清单之后写入，避免循环哈希。

## 信息缺口

重点缺口为官方班级画像、竞争性GPA、就业报告和精确统计分母、奖学金金额与申请节点、语言及申请材料、当届开放/尚未公布费用。培养类型未知仍须核验。博士资格为正式筛选依据，但校方科研证据、联系导师细则、逐项资助金额与续资助条件不完整时明确写待核验；不是无要求或零资助。逐项目未核字段、归档因由、申请规则冲突和对账数据见 `data_quality.json`。

## 费用补充（2026-12-19）

硕士项目费用更新采用2027/28公布的国际学生收费，未公布时保留最近可核验的历史或现行费用，并列明适用年份和来源。人民币换算采用法国央行2026-12-18欧元基准交叉汇率，原表明确费用及旧CSV历史快照仍可追溯。多学年费用在次年未知时按当前价估算，高预算额外留出价格变化预留。总预算涵盖学费、生活费、已识别的校方额外费用以及签证、保险、交通和安置预留，未扣奖学金，计入学费的押金不重复加总。学制尚不明确时明确标注预算使用的学制假设。未取得可靠学费时学费、总预算为null。`europe.costs`增加收费年份、状态、学费及预算来源、汇率来源与对应来源ID。`data_quality.json` 的 `feeCoverage` 逐项记录覆盖及缺口。

### 第二次交付的预算与缺口

从上一轮公开证据补录申请费，含零申请费与按申请路径收取的费用，原始金额和来源在 `europe.applicationProcess.applicationFeeOriginal`，独立的原币金额、币种、人民币估算及核验状态在 `europe.costs`。`budgetBreakdownCny` 记录整个项目的学费、已知单次申请费、额外校方费用、生活费用区间、跨境及安置预留和涨价预留。预算低值为上述已知费用和生活低值之和，高值采用生活高值及涨价预留，中值为两端平均后取整到100元。未知申请费暂不计入，部分申请费须复核完整路径。已经计入原额外校方费用的申请费扣除重复部分。生活估算含住宿，只有可追溯的独立住房报价才进入 `housingOriginal` 的金额记录。历史预算及原始申请政策仍可核对，实际申请费用从学校当届官方政策确认。`data_quality.json` 对照队友缺口统计，明确区分金额可用、历史或当前收费、待核学年、生活情景和单独住房证据。

整合层说明：申请费原文使用 ISO 币种前缀，便于现有适配器解析。欧洲原始字段中的 `applicationFeeCurrency` 独立于学费币种；统一适配器后续可直接采用该字段，并接入 `budgetBreakdownCny`、`totalBudgetCnyEstimate` 及 `housingOriginal`，以避免按学费币种推断申请费或遗漏生活和预算数据。此交付不修改跨区域适配器。

### 第二次提交前补充（2026-12-20）

补录海外项目学费、现行与历史申请费、大学官方住宿报价及生活费情景，核查项目学制、语言、成绩与学术背景、申请轮次和材料；部分项目补充官方就业调查。剑桥2027/28海外学费来自大学官方收费表接口，并以课程代码区分；伯明翰两项学费源于各自官网国际费率。Nova普通轨道按18个月估算，押金抵学费。所有历史收费资料应在当届提交前复核。Glasgow现行面向MBA的收费名单未列入本数据中的授课硕士，录入0为名单推断，最终以门户核对。KU Leuven两项目2027/28收费正在修订；emlyon旧称Business Analytics未核实与现行数据科学及AI项目的对应关系，仍保留缺口。

新增 `data_quality.json` 中 `masterFieldCoverage` 统计原表空值或明确待核字段；原 `uncertainValueCounts` 仍记录部分信息、混合信息以及待核字段，便于后续补录。新检出的就业结果注明届别和样本条件，最高薪酬与平均薪酬明确区分。
