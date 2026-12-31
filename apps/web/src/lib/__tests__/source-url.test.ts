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

describe("legacy multi-source URL defense (pre-split fixture)", () => {
  // Fixture uses legacy concatenated strings so it still passes after the
  // canonical snapshot splits multi-URL source fields at the source (#131/#197).
  const legacyCases: Array<[string, string[]]> = [
    [
      "https://mscfin.nus.edu.sg/admissions/admission-requirements/ https://mscfin.nus.edu.sg/admissions/application-process/",
      ["https://mscfin.nus.edu.sg/admissions/admission-requirements/", "https://mscfin.nus.edu.sg/admissions/application-process/"],
    ],
    [
      "https://example.edu/requirements; https://example.edu/dates",
      ["https://example.edu/requirements", "https://example.edu/dates"],
    ],
    [
      "https://example.edu/tuition\nhttps://example.edu/scholarships",
      ["https://example.edu/tuition", "https://example.edu/scholarships"],
    ],
  ];
  const legacyMultiUrls = legacyCases.map(([raw]) => raw);

  it("extracts clean, ordered URLs for legacy concatenated strings", () => {
    for (const [raw, expected] of legacyCases) {
      const urls = extractSourceUrls(raw);
      expect(urls).toEqual(expected);
      for (const url of urls) {
        expect(url).toMatch(/^https?:\/\/[^\s]+$/);
        expect(url.slice(url.indexOf("://") + 3)).not.toMatch(/https?:\/\//i);
        expect(url).not.toMatch(/[;,，；、]$/);
      }
    }
  });

  it("splits the NUS admission/application legacy sample into two clean links", () => {
    expect(extractSourceUrls(legacyMultiUrls[0])).toEqual([
      "https://mscfin.nus.edu.sg/admissions/admission-requirements/",
      "https://mscfin.nus.edu.sg/admissions/application-process/",
    ]);
  });

  it("keeps current canonical primary sourceUrl fields clean and linkable", () => {
    for (const p of programs) {
      if (!p.provenance.sourceUrl) continue;
      const urls = extractSourceUrls(p.provenance.sourceUrl);
      expect(urls).toHaveLength(1);
      expect(urls[0]).not.toMatch(/\s/);
    }
  });
});
