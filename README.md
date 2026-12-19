# Masters Match

硕士项目信息收集与定位：根据个人背景，使用可解释规则匹配硕士项目，并提供来源、信息缺口和背景提升建议。

## 当前状态

已有[亚洲与澳洲数据试点及运行说明](docs/pilot.md)。WebApp、数据库和完整推荐功能尚未实现；后续文档必须区分计划、已实现和已验证。

## 文档入口

- [岭院本科应届项目路径](docs/entry.md) · [范围与覆盖检查](data/entry/README.md)

- [项目交接文档](docs/handoff.md)
- [学校与项目数据模型](docs/data-model.md)
- [申请途径与背景要求规则](docs/admissions-and-requirements.md)
- [北京大学整理样例](docs/pku-profile.md)
- [亚洲及大洋洲范围长名单](docs/scope-asia-oceania.md)

## 核心任务

用户输入个人背景，系统依据有来源的项目数据和明确规则，输出：

1. 匹配项目；
2. 符合、不符合或信息未知及理由；
3. 可回查的来源；
4. 背景提升建议。

系统不生成录取率，不把 insider 主观经验直接作为官方门槛。

## 协作方式

- `main` 保存经审核的小组成果，不直接推送个人工作。
- 每位成员从最新 `main` 创建任务分支，通过 Pull Request 合并。
- PR 说明目的、文件、来源、已执行检查、已知缺口和审核重点。
- 个人 AI 交互日志不放入公开仓库，按课程要求单独提交。

## 数据资产

北美院校与硕士项目主数据已导出为规范化 JSON，位于 `data/north-america/`：59 所院校、306 个硕士项目、132 个本科直博项目、76 条归档记录和 1694 个去重来源。结构说明、字段语义与读取示例见 [`data/north-america/README.md`](data/north-america/README.md)。

当前提供：

- `schools.json`、`programs.json`、`doctoral_programs.json`、`archived_programs.json`：事实主库；
- `sources.json`、`data_quality.json`、`field_mapping.json`：来源登记、缺口与字段映射；
- `retrieval/*.jsonl`：由主库派生的只读检索分块，供全文检索或后续 RAG 使用。

更新与验证：

```bash
python scripts/export_north_america.py
python scripts/build_retrieval_index.py
python scripts/validate_north_america.py
```

## 环境与运行

拟采用 Next.js、TypeScript、Tailwind CSS、本地 PostgreSQL 和 Python 数据处理工具。实际安装、启动和测试命令在功能实现并验证后补充。
