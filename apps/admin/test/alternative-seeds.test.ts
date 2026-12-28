import { describe, expect, it } from "vitest";
import { alternativeSeeds } from "../src/alternative-seeds";
import { aiAlternativeSeeds } from "../src/alternative-seeds-ai";
import { alternativeLongDescriptions } from "../src/alternative-long-descriptions";

describe("alternative seeds", () => {
  it("has 12 verified alternatives mixing Iranian and open source", () => {
    expect(alternativeSeeds).toHaveLength(12);
    expect(alternativeSeeds.filter((s) => s.kind === "ir")).toHaveLength(3);
    expect(alternativeSeeds.filter((s) => s.kind === "oss")).toHaveLength(9);
  });
  it("has unique slugs and a famous tool for every card", () => {
    const slugs = alternativeSeeds.map((s) => s.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const seed of alternativeSeeds) {
      expect(seed.famous.slug).not.toBe(seed.slug);
      expect(seed.logo).toMatch(/\.(png|jpg)$/);
      expect(seed.famous.logo).toMatch(/\.(png|jpg)$/);
    }
  });
  it("keeps card copy plain and free of hype", () => {
    for (const seed of alternativeSeeds) {
      const copy = `${seed.summary} ${seed.description}`;
      expect(copy).not.toMatch(/بهترین|بی‌نظیر|فوق‌العاده|انقلابی|—/);
      expect(seed.summary.length).toBeLessThan(90);
    }
  });
  it("has a 3-paragraph long description for every OSS and AI tool", () => {
    const slugs = [
      ...alternativeSeeds.filter((s) => s.kind === "oss").map((s) => s.slug),
      ...aiAlternativeSeeds.map((s) => s.slug),
    ];
    expect(slugs).toHaveLength(58);
    expect(Object.keys(alternativeLongDescriptions).sort()).toEqual(
      [...slugs].sort(),
    );
    for (const slug of slugs) {
      const text = alternativeLongDescriptions[slug];
      expect(text.split(/\n{2,}/)).toHaveLength(3);
      expect(text.length).toBeGreaterThan(300);
      expect(text.length).toBeLessThanOrEqual(6000);
      expect(text).not.toContain("—");
    }
  });
  it("carries license and stars for open source cards", () => {
    for (const seed of alternativeSeeds.filter((s) => s.kind === "oss")) {
      expect(seed.license).toBeTruthy();
      expect(Number(seed.githubStars)).toBeGreaterThan(0);
      expect(seed.repositoryUrl).toContain("github.com");
    }
  });
});
