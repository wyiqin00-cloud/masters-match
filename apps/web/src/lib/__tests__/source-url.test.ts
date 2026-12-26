import { describe, it, expect } from "vitest";
import programs from "../../data/canonical/programs.json";
import { extractSourceUrls } from "../utils";

describe("extractSourceUrls", () => {
  it("keeps a single URL unchanged", () => {
    expect(extractSourceUrls("https://example.edu/program/")).toEqual([
      "https://example.edu/program/",
    ]);
  });

  it("splits two URLs separated by spaces", () => {
    expect(
      extractSourceUrls("https://example.edu/a/ https://example.edu/b/")
    ).toEqual(["https://example.edu/a/", "https://example.edu/b/"]);
  });

  it("splits URLs separated by newlines or semicolon delimiters", () => {
    expect(
      extractSourceUrls("https://example.edu/a/\nhttps://example.edu/b/")
    ).toEqual(["https://example.edu/a/", "https://example.edu/b/"]);
    expect(
      extractSourceUrls("https://example.edu/a/ ; https://example.edu/b/")
    ).toEqual(["https://example.edu/a/", "https://example.edu/b/"]);
  });

  it("falls back to the original string when no URL can be extracted", () => {
    expect(extractSourceUrls("官网暂未找到")).toEqual(["官网暂未找到"]);
  });
});

describe("canonical multi-source URLs", () => {
  it("extracts clean, ordered URLs for all 72 multi-URL programs", () => {
    const multi = programs.filter(
      (p) => extractSourceUrls(p.provenance.sourceUrl).length > 1
    );
    expect(multi).toHaveLength(72);

    for (const p of multi) {
      const raw = p.provenance.sourceUrl;
      const urls = extractSourceUrls(raw);
      const expectedCount = (raw.match(/https?:\/\//gi) ?? []).length;
      expect(urls).toHaveLength(expectedCount);
      expect(urls[0]).toBe(raw.match(/https?:\/\/[^\s]+/i)![0]);
      for (const url of urls) {
        expect(url).toMatch(/^https?:\/\/[^\s]+$/);
        expect(url.slice(url.indexOf("://") + 3)).not.toMatch(/https?:\/\//i);
        expect(url).not.toMatch(/[;,，；、]$/);
      }
    }
  });

  it("splits the NUS MSc in Finance sample into admission and application links", () => {
    const nus = programs.find((p) => p.id === "ao.89f006538485");
    expect(nus).toBeDefined();
    const urls = extractSourceUrls(nus!.provenance.sourceUrl);
    expect(urls).toEqual([
      "https://mscfin.nus.edu.sg/admissions/admission-requirements/",
      "https://mscfin.nus.edu.sg/admissions/application-process/",
    ]);
  });
});
