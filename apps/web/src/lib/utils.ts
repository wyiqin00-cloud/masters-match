import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatShortDate(d: string): string {
  if (!d) return "待核";
  return d.slice(0, 10);
}

export function extractSourceUrls(sourceUrl: string): string[] {
  const matches = (sourceUrl.match(/https?:\/\/[^\s]+/gi) ?? [])
    .map((u) => u.replace(/[,;，；、]+$/, ""))
    .filter(Boolean);
  return matches.length > 0 ? matches : [sourceUrl];
}
