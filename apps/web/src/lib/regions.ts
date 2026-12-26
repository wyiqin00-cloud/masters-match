export function matchesRegions(regions: readonly string[], item: { region: string; country: string }) {
  return !regions.length || regions.includes("全球") || regions.includes(item.region)
    || (item.region === "欧洲" && regions.includes(item.country === "英国" ? "英国" : "欧陆"));
}
