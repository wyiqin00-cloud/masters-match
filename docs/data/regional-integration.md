# 三地成果整合基线

## 当前状态

本文记录 `integration/unified-data` 分支的地区成果整合基线。三个地区分支已通过独立 merge commit 整合，原始事实、来源、文档和校验脚本均保留。后续统一模型、适配器、DDL、接口与验证结果见统一设计和[对账报告](reconciliation-report.md)。

本地 `main` 已恢复到 `origin/main` 的 `998e422ee8afd8cc11a4649c8b8823587ae64650`，待整合分支完成并验证后再合并。没有删除地区分支、改写远程历史或推送远程。

## 分支与合并记录

| 地区 | 集成分支及 commit | 本地 merge commit |
| --- | --- | --- |
| 北美 | `origin/data/nor_am` `0c3ca4266ab12bc16918db71d5c99ad60eb47dd9` | `c5e894d570936219c848012f5cfe82948531c9fd` |
| 欧洲 | `origin/data/europe` `8763ca6ef3687d7bca9ad9fd920bf76884f0198e` | `d0a122d6b48b8f0425288ff1babf93b37d755dfe` |
| 亚太 | `origin/data/asia-oceania` `3b206e640fa0f3072907eb86f2f3e42afa8f5f58` | `c9388c458801eddeff4312beee1e7faa4100a8be` |

远程 heads 已通过 `git fetch origin '+refs/heads/*:refs/remotes/origin/*'` 和 `git ls-remote --heads origin` 核对。除 `main` 外，远程只有上述三个地区分支。

## 文件去向与保留策略

逐一分支比较了源 tree 与整合后 HEAD 的文件路径和 blob：

| 分支 | 源文件数 | 整合后缺失 | 内容不同 |
| --- | ---: | ---: | --- |
| 北美 | 25 | 0 | 仅根 `README.md` |
| 欧洲 | 27 | 0 | 仅根 `README.md` |
| 亚太 | 77 | 0 | 仅根 `README.md` |

根 README 合并为三地统一入口，地区说明仍在各数据目录和 `docs/` 下。没有移动或删除地区文件。

- `data/north-america/`、`data/europe/`、`data/entry/`、`data/details/`：正式地区事实与来源继续作为审计基线。
- `data/entry/hold.csv`：隔离待审记录，不进入默认推荐。
- `data/discovery/`、`data/pilot/`：发现与试点资料只用于追溯和既有校验，不进入正式候选集。
- 三地 `retrieval/`：保留现有派生文件，以维持原 manifest、哈希和校验链；统一检索层后续从统一规范库另行派生。
- `validation_report.json`：保留欧洲原交付报告。重新运行欧洲校验会更新执行时间，本次未把该运行时间戳混入合并提交。
- 各地区导出、检索构建和检查脚本全部保留，统一适配器不替代这些原始校验能力。

## 已执行校验

| 校验 | 实际结果 |
| --- | --- |
| `python scripts/validate_north_america.py` | 通过；59 院校、306 硕士、132 直博、76 归档、1694 来源，1241 个检索块，原始 492 条记录对账唯一 |
| `python scripts/check_entry.py` | 通过；363 条路径，28 所学校，92 个有主表路径的入口，101 个已识别入口 |
| `python scripts/check_profiles.py` | 通过；28 所学校、392 条名称、285 条按路径关联的方向/培养选项 |
| `python scripts/check_details.py` | 通过；183 个证据块，覆盖 12 校的 113/363 条路径 |
| `python scripts/check_pilot.py` | 退出码 0；36 条试点记录，仍输出既有资格/当前性提醒 |
| `python scripts/validate_europe.py --offline` | 清理运行环境缓存后 9 项通过、1 项失败、1 项跳过；详见下方既有缺口 |

## 既有校验缺口

1. 欧洲 `data/europe/README.md` 的实际大小为 7291 字节、SHA-256 为 `0653786fb3b13966a2e53b03fcccff72fc74ab7b1b91194e487040025a0d6d1c`，manifest 登记为 8715 字节、`10b1333df3da40484baf7c14a84a41b1c384f3d1325b205514f4ba8fb6d6452e`。因此 manifest 哈希检查失败。该问题在欧洲源分支已存在，本次未修改 README 或 manifest 来掩盖它。
2. 欧洲外部工作簿和三份历史 CSV 未随公开数据包提供，`--offline` 跳过直接输入对账；内部 JSON、Schema、来源、规则、检索和计数检查已执行。
3. 欧洲原隐私扫描会把整合后的亚太公开 CSV 和 `build/` 派生日志误判为私人物件。现已显式允许这些公开/忽略目录，同时继续拦截未批准的 CSV、Excel、密钥和 `__pycache__`；回归测试通过后，该项恢复通过。扫描范围调整不涉及招生事实。

这些结果区分了地区原始成果与后续统一工作，不能据此声称欧洲完整校验已全部通过。
