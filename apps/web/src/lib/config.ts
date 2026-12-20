export const SITE = {
  nameZh: "问津",
  nameEn: "Masters Index",
  taglineZh: "往来东西，知所去向",
  taglineEn: "Global Graduate Admissions Monograph · 2027 Edition",
  edition: "ED. 2027 / 28",
  description:
    "为你核对全球商科院校的真实申请门槛，指引你从当前背景找到真正适合的下一站。",
} as const;

export const REGIONS = ["全部", "北美", "欧洲", "香港", "新加坡", "澳洲", "大陆"] as const;

export const DISCIPLINES = [
  "全部",
  "金融与投资",
  "经济学",
  "管理与商业",
  "商业分析与量化",
  "会计与税务",
  "信息与科技管理",
  "交叉商科/其他",
] as const;

export const DEFAULT_PROFILE_STORAGE_KEY = "wenjin_student_profile_v1";
export const COMPARE_STORAGE_KEY = "wenjin_compare_ids_v1";
export const HOME_FLOW_STORAGE_KEY = "wenjin_home_flow_v1";
