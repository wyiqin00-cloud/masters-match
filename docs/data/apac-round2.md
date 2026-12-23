# 亚太第二轮核验说明

2026-12-22 · 基线 22b715b · [补采任务](https://github.com/wyiqin00-cloud/masters-match/issues/4) · [审核状态](https://github.com/wyiqin00-cloud/masters-match/issues/8)

[逐校详情](../details/README.md) · [逐路径复核表](../../data/details/round2.csv) · [原始摘录](../../data/details/evidence.json) · [缺失清单](missing-data-checklist.md)

## 覆盖情况

按学校、单位、项目、路径四列去重。原始 183 块逐项保留，新增 1493 块。同一校级来源可覆盖多条适用路径，块数不等于独立官网数量。原资料沿用实际查阅日期，新增查阅日为 12 月 20 日至 22 日。学校项目页、公示、往届参考和校区预算均须结合 scope 阅读。

|项目|补充前|补充后|解释|
|---|---:|---:|---|
|至少一块详情|113|363|均为部分采集，353 条至少有一项 2027 证据|
|学费文本|35|282|其中 278 条标注 2027，4 条通用。38 条含待批或待核提示|
|住宿或生活口径|0|344|包括政策、历史及校外示例，不等于获得宿舍或已知租金|
|生活费记录|0|147|可能包含房租，不能重复相加|
|医保记录|0|174|含投保要求和人群限制，不一定有保费|
|生活、住宿、医保均有记录|0|133|未验证同年、同身份、同周期，不能自动形成总预算|

剩余 81 条无统一学费字段。50 条只有方向、上限、历史、其他渠道或学院估算等线索，31 条在当前表里未定位其他费用线索。复旦 24 条、中大 11 条、人大 9 条优先核对。19 条无住宿或生活记录，其中 UNSW Master of Analytics 和 UQ Master of Business Analytics 为线上或签证特殊路径，不自动套用在澳预算。

逐路径表最后的待补栏按字段名保守初筛，未读取所有复合字段的含义。355 条未命中结果字段，317 条未命中课程字段，不能由此推定官网没有公布。就业个案、职业支持或课程示例不能替代当届就业统计或必修要求。详情覆盖全部路径仍不足以勾选整校验收。

## 提交前核对

- 新增 1493 块对应 376 个不同的原始 URL，含片段标记。707 块为 2027，785 块为通用，悉尼经济学 1 块限定 2026。来源相同且路径与字段内容相同的新增重复为 0。
- 1483 块进入正式路径展示，10 块只供复核。后者包括人大 9 条统考目录对照、港科大 Global Operations 旧宣传册 1 条（原链接 404）。保留线索后仍有 363 条路径具备正式关联。正式关联只代表匹配成功。
- 北大 6 块和复旦 40 块按字段隔离统考科目。央财金融学院 01–04 两类路径均可，05–06 限推免。岭南本院不得套用外校及本校非岭院的排名要求。
- 上海纽约大学医保按身份列取值。上财滴水湖 A 组 61–64 与 B 组 65 按方向保留，不生成统一学费。修正两条“杂费另计”的学费分类，68 条有明确依据的国际生学费保留 international。其余费用须回查原始适用范围，空身份不能理解为所有人。

## PR #12 审核修订（2026-12-22）

[港城大商学院学费表](https://www.cb.cityu.edu.hk/en/masters/admissions/tuition-fees-scholarship)与 2027 项目页交叉核对，8 个项目采用官网明列总额。6 条学分单价保留在证据和路径说明，不再作为项目报价。Business Information Systems 的分方向费用仍待核。年费和 EFTSL 保留原文，网页不按总额参与预算筛选。

两个网页生成脚本均将推免或多路径要求放在分路径栏目。展示仅使用适用路径的字段和事件。公共学费选择逻辑由 PR #11 维护，亚太在进入选择前限定计费周期和可用范围。

## 复核顺序

1. [香港大学](https://masters.hkubs.hku.hk/admissions/) 12 个项目、[港中文经济学](https://admission.econ.cuhk.edu.hk/pg/master-economics/)和央财金融学院两条路径先找最终审批公告。留位款、注册款是否抵扣单独判断。
2. [上海纽约大学](https://stern.shanghai.nyu.edu/tuition-financial-aid)按 2027–28 学年中国内地及港澳台预算，USD 76,968 以入学学年正式价格为准。18 个月项目核第二年学分和额外医保。
3. [上财硕士简章](https://gs.sufe.edu.cn/Home/Detail/6783)核滴水湖 22.8 万与 30.8 万对应方向。会计同价但学制不同。[直博方案](https://gs.sufe.edu.cn/Home/Detail/8083)按博士收费，不能使用硕士标准。[人大统考目录](https://pgs.ruc.edu.cn/info/1041/3636.htm)仅作为相关推免路径的交叉核验线索。
4. 核澳洲国际生身份与实际选课量。ANU 的年费不能直接当项目价。UNSW 的十条首年估算保留待核。[墨尔本大学](https://students.unimelb.edu.au/__data/assets/pdf_file/0007/5665147/2027-International-Course-Tuition-Fees-OF_20261216.pdf)按 EFTSL 计费，不能默认等于项目总额。
5. 港中文体验经济领导力和悉尼大学经济学的骨架仍为 2026。下一年度须另核招生与分项适用期。对通用页关联的 2027 证据，只使用当项年度，不能将整条路径升级为当届。

## 统一转换及产品交接

- 282 个原始学费字段形成 296 条费用记录，推免与统考拆分会增加行数。解析为年价 154 条、项目价 135 条、未知周期 7 条。38 条为 pending_verification。published 仅表示解析器没有识别待核词，不能替代人工复核。
- 三条路径的四块证据已按字段人工核验，详见 S02、S27、S09 详情。1676 块均未进行整块审核，整块状态为 pending。显式审核规则见[字段说明](../../data/details/README.md)。年度由 cycle 保存，查阅日期进入 checkedAt。复合路径中 41 条新增专属证据使用 routeType，5 条旧版“仅推免”同样限定推免。未确定时区的时间线保留文本，不能自动触发提醒。
- 提请产品确认 program 和 route 按“当届”映射 verified 的原有行为。建议将招生年度、证据人工复核和费用是否正式公布独立展示。目前共有 253 个项目和 286 条拆分后途径因当届标记为 verified，不能据此推定人工复核。
- 统一 Schema 未改，网页新增可选 routeRequirements。建议费用层单列 EFTSL、首年、校区和申请人身份，生活、住宿和医保目前在 evidenceFields 中展示。前端应按路径、费用类型、周期、待核状态取数，禁止把学分单价或首年价当成总价筛选。历史费用报告属于早期版本，本轮以本页和原始表为准。
- 合并前请接收方实际导入，逐条抽查上述案例。未确认的来源不可直接用于硬筛。

## 检查

在仓库根目录执行。生成物放在临时目录。更新数据后先运行 python3 scripts/check_details.py --write 再检查。

```sh
python3 scripts/check_pilot.py
python3 scripts/check_entry.py
python3 scripts/check_profiles.py
python3 scripts/check_details.py
python3 -m unittest discover -s tests
out=$(mktemp -d)
python3 scripts/build_unified_data.py --output "$out"
python3 scripts/validate_unified_data.py --input "$out" --report "$out/report.json"
python3 scripts/build_missing_data_checklist.py --unified-input "$out/report.json" --output "$out/checklist.md"
```

本轮 98 项测试通过，统一构建、Schema 与关系检查无错误。测试仅验证程序与已录入数据的一致性。
