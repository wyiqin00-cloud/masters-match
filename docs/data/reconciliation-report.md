# 三地统一数据对账报告

> 历史快照。当前统计见[仓库说明](../../README.md)，复核时以重新构建的 manifest.json 为准。

## 实际运行

本报告来自以下真实命令，而非设计估算：

```bash
python scripts/build_unified_data.py --output build/unified
python scripts/validate_unified_data.py --input build/unified --report build/unified/validation.json
python scripts/build_unified_data.py --output build/unified-second
diff -qr --exclude=validation.json build/unified build/unified-second
python -m unittest discover -s tests -v
```

结果：统一构建与关系校验 `ok=true`、错误数 0；两次构建的所有集合文件和 manifest 完全一致；当前 112 项全北美与美国基准对齐、费用解析、补采生成、统一 Schema、适配器、构建器、DDL、接口契约、地区校验兼容、缺失清单和真实场景测试全部通过。

## 原始记录对账

| 数据集 | 核心原始记录 | 其他保留记录 |
| --- | --- | --- |
| 北美 | 59 schools、306 masters、132 doctoral、76 archives、1761 sources | 13 scope、12 summary，以及 manifest/taxonomies/data_quality/field_mapping 各 1 |
| 欧洲 | 59 schools、234 masters、16 doctoral、51 archives、885 rules、213 cases/partnerships、602 sources | 11 scope、15 summary，以及 manifest/taxonomies/data_quality/field_mapping 各 1 |
| 亚太 | 363 entry paths、285 tracks、392 names、183 evidence、62 hold、28 school hints、101 units | 85 discovery、4 CEIBS rounds、5 pilot routes、36 pilot scope、101+363 coverage 派生行 |

原始发布去向：

| 数据集 | formal | analysis | review | archive | derived_only |
| --- | ---: | ---: | ---: | ---: | ---: |
| 北美 | 2258 | 25 | 0 | 76 | 4 |
| 欧洲 | 1796 | 239 | 0 | 51 | 4 |
| 亚太 | 1294 | 0 | 209 | 5 | 500 |

formal 只表示记录进入正式规范结构，不表示其所有规则已获准自动执行。欧洲 885 条规则虽保留在正式事实层，仍全部 provisional 且不可执行。

## 规范实体计数

| 实体 | 数量 | 口径说明 |
| --- | ---: | --- |
| 院校 | 148 | 联合覆盖条目拆分、合作院校复用后的规范院校；不等于三地院校条目简单相加 |
| 行政单位 | 438 | 包括学院、部门、研究院和合作入口 |
| 规范项目 | 1046 | 北美 438 + 欧洲 250 + 亚太 358 |
| 硕士层级项目 | 836 | `degreeLevel=master` |
| 博士层级项目 | 189 | 包括本科直博培养项目 |
| 学位层级待核项目 | 21 | 主要为亚太硕博连续路径，未强行分类 |
| intake | 1046 | 当前每个规范项目一个已记录入学版本；未知年份保留原标签 |
| 申请路径 | 539 | 亚太 391 条正式路径，加北美/欧洲 148 条本科直申范围记录；后者正式网申途径仍可为 unknown |
| 方向 | 269 | 亚太同方向跨路径去重后的规范 track |
| 学位/证书记录及项目关系 | 235 / 235 | 仅记录原数据给出的学位名称或 CEIBS 双学位关系，不代表 235 个独立发证学位 |
| 费用记录 | 1638 | 1037 条含数值、601 条仅文本/待核；含学费、申请费、生活、保险、预算等，详见[费用结构化报告](structured-cost-report.md) |
| 申请规则 | 9802 | 全部为 provisional/pending review，可执行数为 0 |
| 来源 / 证据 | 2720 / 1068 | 来源跨地区 URL 去重；证据含 885 条欧洲规则与 183 条亚太详情 |
| 分析 / 案例合作 | 1916 / 213 | 与官方事实、硬门槛分开 |
| 审核项 / 归档项 | 209 / 132 | 不进入默认候选 |

美国原始数据另有 289 条欧洲首批基准字段对齐和 7198 条同构申请规则；全北美扩展另有 438 条对齐和 8947 条规则。这些是北美审计/对齐产物，不加入上述规范实体计数，全部 provisional 且不可自动淘汰。美国审计文件与全北美文件分别保留。

issue #5 的北美补采生成 615 条官方页面证据，关联 1923 条 costItems，53 所清单学校均逐项目覆盖原始缺口。自动提取的金额统一保留 `pending_verification`；历史费率、估算和待批金额均保留原状态。Rutgers Camden MBS 的 10 条错误人工 fee 映射已退役，10 个非 MBS 项目的 20 条对应 published costItems 已从两个 alignment 文件中移除；同 URL 的 living 记录保留。补采证据和对齐产物不纳入上述规范费用记录统计；新增来源登记 URL 已计入原始来源和统一来源数。Issue #5 仍保持开放，原始 147 条费用核验标记和 216 条生活/住宿缺口尚未关闭。

## 亚太路径转换对账

- 363 条入口原始路径全部保留并有规范链接。
- 同学位、同培养路径的多路径行合并后得到 358 个规范项目，减少的 5 个重复项目对应真实的推免/统考分组。
- 含“推免及统考”等合并标签的原始行拆成多个正式 route，最终得到 391 条正式申请路径。
- 硕士与本科直博不因同名专业合并；21 条无法可靠确定学位层级的硕博连续路径保留 unknown。
- 279 条正式 track 原记录关联路径，6 条待核 track 进入审核；规范 track 为 269，差异来自同方向跨路径复用。
- 340 条名称记录关联正式项目，52 条仅待核线索的名称记录进入审核。
- 183 条详情证据全部按复合键关联正式路径。

因此，原始路径数、规范项目数和正式路径数分别解释，不能把 363 或 391 称为独立学位数量。

## 规则、费用与学位覆盖缺口

费用数值只衡量统一中间层的结构化解析覆盖，不等于原始数据或官网的费用缺失率。需要补采/核验的原始缺口，以及已有原文待解析项，已拆分到[数据缺失 Checklist](missing-data-checklist.md)。

1. 9802 条规则目前均不可自动执行，其中 196 条欧洲规则为 snapshot_review。系统可展示事实和未知原因，但在人工审核前不能据此广泛自动淘汰学生。
2. 已有费用原文已完成本轮保守解析，生成 1638 条记录，其中 1037 条含数值、601 条仅文本/待核；14 条数值仍待批/待核，35 条亚太数值全部按路径关联。预算筛选仍须尊重周期、学年、估算和未知状态，不得把 null 当作零或直接求和。
3. 235 条学位关系均仍有授予安排/名称待核说明；811 个规范项目没有 credential 关系。培养类型不能代替实际授予学位。
4. 亚太详情只覆盖原报告中的 113/363 条路径，52 条名称和 6 条方向记录仍在审核；未覆盖不等于无项目或无要求。
5. 北美原有 66 条硕士和 24 条直博待核验；欧洲原有 141 条硕士仅目录核验、153 条培养类型未分类，这些历史缺口继续影响定位可靠性。

## 校验边界

- 本次统一 Schema、全量关系、来源、发布边界、真实路径隔离、硕博统一、联合双学位、费用原币和幂等验证均已通过。
- 欧洲地区原有校验仍有 README/manifest 哈希不一致和外部工作簿对账跳过，详见[整合基线](regional-integration.md)；本次未改动地区事实来消除它们。
- PostgreSQL DDL 已通过 9 项静态契约测试，但当前环境没有 psql/PostgreSQL/Docker，真实建库与数据加载尚未验证。OpenAPI 契约及 4 组真实数据示例已通过独立校验；Next.js 服务尚未实现。
