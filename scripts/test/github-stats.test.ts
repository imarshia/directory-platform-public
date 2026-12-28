import { describe, expect, it } from "vitest";
import {
  buildUpdateSql,
  isUpToDate,
  parseGithubRepo,
  persianMonthYear,
  relativeFa,
  repoAgeFa,
} from "../github-stats";

const GH = "https://github" + ".com";

describe("parseGithubRepo", () => {
  it("extracts owner/repo from a repository URL", () => {
    expect(parseGithubRepo(`${GH}/ollama/ollama`)).toBe("ollama/ollama");
    expect(parseGithubRepo(`${GH}/langgenius/dify.git`)).toBe("langgenius/dify");
    expect(parseGithubRepo(`${GH}/open-webui/open-webui/tree/main`)).toBe(
      "open-webui/open-webui",
    );
  });

  it("rejects non-GitHub and malformed URLs", () => {
    expect(parseGithubRepo("https://gitlab.com/a/b")).toBeNull();
    expect(parseGithubRepo(`${GH}/onlyowner`)).toBeNull();
    expect(parseGithubRepo("not a url")).toBeNull();
  });
});

describe("persianMonthYear", () => {
  it("formats like the panel seeds (month then year, Persian digits)", () => {
    expect(persianMonthYear(new Date("2026-12-27T00:00:00Z"))).toBe("دی ۱۴۰۵");
    expect(persianMonthYear(new Date("2026-11-15T00:00:00Z"))).toBe("آبان ۱۴۰۵");
  });
});

describe("buildUpdateSql", () => {
  it("writes stars as string and escapes quotes", () => {
    const sql = buildUpdateSql("tool'1", 191522, "دی ۱۴۰۵");
    expect(sql).toContain("'$.githubStars', '191522'");
    expect(sql).toContain("'$.lastUpdate', 'دی ۱۴۰۵'");
    expect(sql).toContain("WHERE id = 'tool''1';");
  });
});

describe("isUpToDate", () => {
  it("matches only when both stored values are identical", () => {
    const attrs = JSON.stringify({ githubStars: "191522", lastUpdate: "دی ۱۴۰۵" });
    expect(isUpToDate(attrs, 191522, "دی ۱۴۰۵")).toBe(true);
    expect(isUpToDate(attrs, 191523, "دی ۱۴۰۵")).toBe(false);
    expect(isUpToDate(attrs, 191522, "بهمن ۱۴۰۵")).toBe(false);
    expect(isUpToDate("{}", 1, "دی ۱۴۰۵")).toBe(false);
    expect(isUpToDate("broken", 1, "دی ۱۴۰۵")).toBe(false);
  });
});

describe("relativeFa / repoAgeFa", () => {
  const now = new Date("2026-12-27T00:00:00Z");
  it("formats the stats-card labels like the frame", () => {
    expect(relativeFa(new Date("2026-12-24T00:00:00Z"), now)).toBe("3 روز پیش");
    expect(relativeFa(now, now)).toBe("امروز");
    expect(repoAgeFa(new Date("2025-12-27T00:00:00Z"), now)).toBe("1 سال");
    expect(repoAgeFa(new Date("2026-09-27T00:00:00Z"), now)).toBe("3 ماه");
  });
  it("writes the extra card attributes when present", () => {
    const sql = buildUpdateSql("t1", 10, "دی ۱۴۰۵", {
      lastCommit: "3 روز پیش",
      repoAge: "1 سال",
      version: "v1.2.3",
    });
    expect(sql).toContain("'$.lastCommit', '3 روز پیش'");
    expect(sql).toContain("'$.repoAge', '1 سال'");
    expect(sql).toContain("'$.version', 'v1.2.3'");
  });
});
