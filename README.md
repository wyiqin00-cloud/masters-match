# Masters Match

硕士项目信息收集与定位：根据个人背景，使用可解释规则匹配硕博项目，并提供来源、信息缺口和背景提升建议。

## 当前状态

三个地区的远程成果已真实拉取并整合到本地 `integration/unified-data` 分支，原始数据、文档、来源和校验能力均保留。统一数据结构、数据库和数据接口正在该分支设计与验证；WebApp 和完整推荐功能尚未实现。

整合完成后，需经审查再将整合分支合入本地 `main`。所有工作均为本地提交，未经明确批准不推送远程。

## 数据资产

| 地区 | 位置 | 当前规模与说明 |
| --- | --- | --- |
| 北美 | `data/north-america/` | 59 所院校、306 个硕士项目、132 个本科直博项目、76 条归档、1694 个去重来源 |
| 欧洲 | `data/europe/` | 59 个院校条目、234 个硕士项目、16 条本科可申博士路径、51 条归档、885 条申请规则、213 条案例/合作记录 |
| 亚太 | `data/entry/`、`data/details/` | 28 个学校 ID、363 条申请路径、285 条方向/培养选项、392 条名称记录、183 条详情证据 |

亚太一行代表一条申请路径，不能直接解释为独立项目或学位数量。`data/entry/hold.csv`、`data/discovery/` 和 `data/pilot/` 不进入默认候选集。

## 文档入口

- [三地成果整合基线与校验结果](docs/data/regional-integration.md)
- [北美数据集说明](data/north-america/README.md)
- [欧洲数据集说明](data/europe/README.md)
- [亚太路径主表说明](data/entry/README.md) · [申请详情与证据](data/details/README.md)
- [学校与项目数据模型](docs/data-model.md)
- [申请途径与背景要求规则](docs/admissions-and-requirements.md)
- [项目交接文档](docs/handoff.md)

## 核心任务

用户输入个人背景，系统依据有来源的项目数据和明确规则，输出：

1. 匹配项目；
2. 申请资格为符合、不符合或未知及理由；
3. 可回查的来源；
4. 信息缺口、背景提升建议和下一步行动。

系统不生成录取率，不把历史案例或 insider 主观经验直接作为官方门槛。

## 地区数据校验

```bash
python scripts/validate_north_america.py
python scripts/validate_europe.py --offline
python scripts/check_entry.py
python scripts/check_profiles.py
python scripts/check_details.py
python scripts/check_pilot.py
```

欧洲校验会重写根目录 `validation_report.json`。当前既有结果和缺口见[整合基线](docs/data/regional-integration.md)，不能把跳过或未通过项表述为完整通过。

## 协作方式

- 地区个人工作通过 Pull Request 审核；本次三地整合在本地 `integration/unified-data` 分支进行。
- 每个可独立检查的成果单独提交，提交信息说明实际变化。
- PR 或整合说明应包含目的、文件、来源、已执行检查、已知缺口和审核重点。
- 个人 AI 交互日志不放入公开仓库，按课程要求单独提交。

## 环境与运行

项目拟采用 Next.js、TypeScript、Tailwind CSS、本地 PostgreSQL 和 Python 数据处理工具。WebApp 的安装和启动命令待功能实现并验证后补充。
