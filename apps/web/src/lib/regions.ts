export function matchesRegions(regions: readonly string[], item: { region: string; country: string }) {
  return !regions.length || regions.includes("全球") || regions.includes(item.region)
    || (item.region === "欧洲" && regions.includes(item.country === "英国" ? "英国" : "欧陆"));
}

export const PROFILE_REGIONS = ["英国", "欧陆", "北美", "香港", "新加坡", "澳洲", "大陆"] as const;

export function profileRegions(values: readonly string[]) {
  return [...new Set(values.flatMap(r => r === "欧洲" ? ["英国", "欧陆"] : r === "全球" ? [] : [r]))];
}
