# 香港项目学制与申请时间核对

2026-12-27 按学校和项目全名核对 [59 条来源记录](../../data/details/hk-study-dates.csv)。两个网站生成器均读取此表。表中的月份用于比较全日制常规学制，兼读、可提前完成、适用人群及轮次另列。项目专页的来源序号对应学制页和申请页。

| 核对项 | 原数据 | 本次生成 |
| --- | ---: | ---: |
| 无可比较的当届学制 | 58 | 1 |
| 申请状态待核 | 33 | 2 |
| 有明确申请截止日，可在截止日后自动更新 | — | 45 |
| 只有下一轮日期，过期后须再查 | — | 12 |

- 港大商学院的 12 项采用[学院常规学制](https://masters.hkubs.hku.hk/faqs/)，全日制通常两学年，可选一年完成。[学院首页](https://masters.hkubs.hku.hk/)只给出下一轮时间，不作为最终截止。已过该日期则恢复待核。
- 港中文体验经济领导力仅有 [2026 届资料](https://masters.bschool.cuhk.edu.hk/programmes/msclee/)，下一届日期尚未采集，保留往届文字，不将往届时长用于当届筛选。经济学独立采用[社科学院三轮申请](https://admission.econ.cuhk.edu.hk/pg/master-economics/)，不沿用商学院普通轮。
- 港科大国际管理 [2027/28 校历](https://prog-crs.hkust.edu.hk/pgprog/2027-28/msc-imt) 与[项目申请页](https://mimt.hkust.edu.hk/admissions/application-deadlines-procedures)给出的末轮日期相差一天。两者均展示，暂不自动判定截止。
- 理大和城大按非本地申请口径。滚动审理可能提前满额。截止日按香港当地日期计算，明确时刻保留在说明中，过完截止日才自动折叠。校方未公布须有明确依据才标为 unpublished，未采集用 missing。

更新时先复查表中每一列的来源及适用年度，再运行 `python scripts/build_canonical.py` 和 `python -X utf8 -m unittest tests.test_apac_web`，核对分轮顺序、来源链接、项目数及待核原因。
