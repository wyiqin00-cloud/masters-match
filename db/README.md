# PostgreSQL 统一核心

## 当前状态

`migrations/001_unified_core.sql` 已提供完整 DDL，静态契约测试位于 `tests/test_unified_ddl.py`。当前执行环境没有 `psql`、PostgreSQL 服务工具或 Docker，因此尚未执行真实 PostgreSQL 建库；不能把静态测试通过表述为数据库实测通过。

## 建库命令

在已安装并启动本地 PostgreSQL 的环境中，从仓库根目录执行：

```bash
createdb masters_match_unified
psql -d masters_match_unified -v ON_ERROR_STOP=1 -f db/migrations/001_unified_core.sql
```

`pg_trgm` 用于学校、项目和方向别名搜索。迁移在单个事务中执行，`ON_ERROR_STOP=1` 可在任一 DDL 失败时停止。

## 结构分组

- 版本与谱系：`datasets`、`source_records`、`source_record_links`、`entity_source_records`。
- 院校与项目：`institutions`、`admin_units`、`programs`、合作/单位/专业关系、别名和排名。
- 学位与年度：`tracks`、`credentials`、`program_credentials`、`intakes`、`intake_funding`。
- 招生：`admission_routes`、`admission_route_tracks`、`admission_events`、`admission_rules`。
- 费用与证据：`costs`、`sources`、`evidence`。
- 分析与发布：`program_analyses`、`case_records`、`archived_records`、`review_items`、`retrieval_chunks`。
- `published_programs` 只保留具有 formal 原记录链接的项目。

统一 JSON 中的 `sourceRecordIds` 进入 `entity_source_records`，`canonicalLinks` 进入 `source_record_links`。角色、专业、别名、排名和资助使用关系表；课程、结果、地区扩展和原始记录使用 JSONB。

## 关键约束

- `source_records` 的数据集、集合和外部键唯一。
- `admission_rules(route_id, intake_id)` 与 `costs(route_id, intake_id)` 复合外键引用 `admission_routes(id, intake_id)`，阻止规则或路径级费用跨 intake 错挂。
- 只有 official hard、approved、非 provisional 且无 conflict/snapshot_review 的规则可为 executable。
- 候选案例关联与确认项目关联不得同时存在。
- 费用上下限、学位层级、培养路径、事实状态和发布状态均有 CHECK。
- 跨表 track/program 一致性、多态链接目标和发布泄漏由 `scripts/validate_unified_data.py` 补充检查。

## 后续加载与验证

本期交付数据库结构和统一中间数据生成器，尚未实现批量 JSON→PostgreSQL loader。后续 loader 应先写 datasets/source records，再按外键依赖加载规范实体和关系，最后在真实数据库执行三地代表性记录及错误约束回滚测试。
