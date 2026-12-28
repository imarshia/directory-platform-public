import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";

/**
 * Weekly GitHub stats refresh for alternative tools.
 *
 * Reads every tool profile that carries a GitHub repository URL from
 * production D1 (through wrangler, same secrets pattern as backup.yml),
 * fetches stargazers_count + pushed_at from the GitHub API, and writes
 * the fresh values back into listings.attributes_json as githubStars
 * (string, matching the seed format) and lastUpdate (Persian month,
 * e.g. «دی ۱۴۰۵»).
 *
 * Idempotent: tools whose stored values already match are skipped.
 * Fail-soft: one unreachable repository never kills the run; the run
 * only fails when every single tool failed. This script never
 * publishes the public site; fresh numbers appear on the next manual
 * publish from the panel.
 */

const execFileAsync = promisify(execFile);

export interface ToolRow {
  id: string;
  slug: string;
  name: string;
  attributesJson: string;
  repositoryUrl: string;
}

export interface RepoStats {
  stars: number;
  pushedAt: string;
  createdAt?: string;
  latestVersion?: string;
}

/** «3 روز پیش» relative label for the stats card, Latin digits like the frame. */
export function relativeFa(from: Date, now = new Date()): string {
  const days = Math.max(
    0,
    Math.floor((now.getTime() - from.getTime()) / 86_400_000),
  );
  if (days === 0) return "امروز";
  if (days === 1) return "دیروز";
  if (days < 30) return `${days} روز پیش`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} ماه پیش`;
  return `${Math.floor(months / 12)} سال پیش`;
}

/** «1 سال» repository age label for the stats card. */
export function repoAgeFa(from: Date, now = new Date()): string {
  const days = Math.max(
    0,
    Math.floor((now.getTime() - from.getTime()) / 86_400_000),
  );
  if (days < 30) return `${Math.max(1, days)} روز`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} ماه`;
  return `${Math.floor(months / 12)} سال`;
}

/** Extract owner/repo from a GitHub repository URL, or null. */
export function parseGithubRepo(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.hostname !== "github.com" && parsed.hostname !== "www.github.com") {
    return null;
  }
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const repo = parts[1].replace(/\.git$/, "");
  if (!parts[0] || !repo) return null;
  return `${parts[0]}/${repo}`;
}

/** Persian month + year label like the panel seeds, e.g. «دی ۱۴۰۵». */
export function persianMonthYear(date: Date): string {
  const parts = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    month: "long",
    year: "numeric",
    timeZone: "Asia/Tehran",
  }).formatToParts(date);
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  const year = parts.find((p) => p.type === "year")?.value ?? "";
  return `${month} ${year}`.trim();
}

function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/** One UPDATE statement refreshing a tool's card attributes in place. */
export function buildUpdateSql(
  id: string,
  stars: number,
  lastUpdate: string,
  extra: { lastCommit?: string; repoAge?: string; version?: string } = {},
): string {
  const pairs = [
    `'$.githubStars', ${sqlString(String(stars))}`,
    `'$.lastUpdate', ${sqlString(lastUpdate)}`,
  ];
  if (extra.lastCommit)
    pairs.push(`'$.lastCommit', ${sqlString(extra.lastCommit)}`);
  if (extra.repoAge) pairs.push(`'$.repoAge', ${sqlString(extra.repoAge)}`);
  if (extra.version) pairs.push(`'$.version', ${sqlString(extra.version)}`);
  return (
    `UPDATE listings SET attributes_json = json_set(attributes_json, ` +
    pairs.join(", ") +
    `) WHERE id = ${sqlString(id)};`
  );
}

/** True when stored attributes already carry exactly these values. */
export function isUpToDate(
  attributesJson: string,
  stars: number,
  lastUpdate: string,
  extra: { lastCommit?: string; repoAge?: string; version?: string } = {},
): boolean {
  try {
    const attrs = JSON.parse(attributesJson) as Record<string, unknown>;
    return (
      String(attrs.githubStars ?? "") === String(stars) &&
      String(attrs.lastUpdate ?? "") === lastUpdate &&
      (extra.lastCommit === undefined ||
        String(attrs.lastCommit ?? "") === extra.lastCommit) &&
      (extra.repoAge === undefined ||
        String(attrs.repoAge ?? "") === extra.repoAge) &&
      (extra.version === undefined ||
        String(attrs.version ?? "") === extra.version)
    );
  } catch {
    return false;
  }
}

async function d1Execute(sql: string): Promise<unknown> {
  const { stdout } = await execFileAsync(
    "pnpm",
    [
      "--filter",
      "@directory/api",
      "exec",
      "wrangler",
      "d1",
      "execute",
      "directory-db",
      "--remote",
      "--json",
      "--command",
      sql,
    ],
    { maxBuffer: 16 * 1024 * 1024 },
  );
  // Wrangler may print notices before the JSON payload.
  const start = stdout.indexOf("[");
  if (start === -1) throw new Error(`Unexpected wrangler output: ${stdout.slice(0, 200)}`);
  return JSON.parse(stdout.slice(start));
}

async function fetchToolRows(): Promise<ToolRow[]> {
  const payload = (await d1Execute(
    `SELECT l.id AS id, l.slug AS slug, l.name AS name, ` +
      `l.attributes_json AS attributesJson, p.repository_url AS repositoryUrl ` +
      `FROM listings l JOIN tool_profiles p ON p.listing_id = l.id ` +
      `WHERE l.type = 'tool' AND p.repository_url LIKE 'https://github.com/%' ` +
      `ORDER BY l.slug;`,
  )) as { results?: ToolRow[] }[];
  return payload[0]?.results ?? [];
}

async function fetchRepoStats(repo: string): Promise<RepoStats> {
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "user-agent": "directory-platform-stats",
  };
  // In GitHub Actions the workflow passes github.token, lifting the
  // rate limit far above the ~60 tools we query. Locally it also works
  // unauthenticated for a handful of repositories.
  if (process.env.GITHUB_TOKEN) {
    headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const response = await fetch(`https://api.github.com/repos/${repo}`, {
    headers,
  });
  if (!response.ok) {
    throw new Error(`GitHub API ${response.status} for ${repo}`);
  }
  const data = (await response.json()) as {
    stargazers_count?: number;
    pushed_at?: string;
    created_at?: string;
  };
  if (typeof data.stargazers_count !== "number" || !data.pushed_at) {
    throw new Error(`GitHub API returned incomplete data for ${repo}`);
  }
  // Latest release tag for the «نسخه» row; many repos have none, and a
  // missing release must never fail the stats refresh.
  let latestVersion: string | undefined;
  try {
    const release = await fetch(
      `https://api.github.com/repos/${repo}/releases/latest`,
      { headers },
    );
    if (release.ok) {
      const releaseData = (await release.json()) as { tag_name?: string };
      latestVersion = releaseData.tag_name || undefined;
    }
  } catch {
    latestVersion = undefined;
  }
  return {
    stars: data.stargazers_count,
    pushedAt: data.pushed_at,
    createdAt: data.created_at,
    latestVersion,
  };
}

async function main(): Promise<void> {
  const dryRun = process.env.DRY_RUN === "1";
  const rows = await fetchToolRows();
  console.log(`Tools with a GitHub repository: ${rows.length}`);

  const statements: string[] = [];
  let unchanged = 0;
  let failed = 0;

  for (const row of rows) {
    const repo = parseGithubRepo(row.repositoryUrl);
    if (!repo) {
      failed += 1;
      console.warn(`SKIP ${row.slug}: unparseable repository URL ${row.repositoryUrl}`);
      continue;
    }
    try {
      const stats = await fetchRepoStats(repo);
      const lastUpdate = persianMonthYear(new Date(stats.pushedAt));
      const extra = {
        lastCommit: relativeFa(new Date(stats.pushedAt)),
        repoAge: stats.createdAt
          ? repoAgeFa(new Date(stats.createdAt))
          : undefined,
        version: stats.latestVersion,
      };
      if (isUpToDate(row.attributesJson, stats.stars, lastUpdate, extra)) {
        unchanged += 1;
        continue;
      }
      statements.push(
        buildUpdateSql(row.id, stats.stars, lastUpdate, extra),
      );
      console.log(`UPDATE ${row.slug} (${repo}): ${stats.stars} stars, ${lastUpdate}`);
    } catch (error) {
      failed += 1;
      console.warn(
        `FAIL ${row.slug} (${repo}): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  if (statements.length > 0) {
    if (dryRun) {
      console.log(`DRY_RUN: would execute ${statements.length} UPDATE statement(s).`);
    } else {
      // Chunked so one oversized command never fails the whole batch.
      const CHUNK = 20;
      for (let i = 0; i < statements.length; i += CHUNK) {
        await d1Execute(statements.slice(i, i + CHUNK).join("\n"));
      }
    }
  }

  console.log(
    `Done. updated=${statements.length} unchanged=${unchanged} failed=${failed} total=${rows.length}`,
  );
  if (rows.length > 0 && failed === rows.length) {
    console.error("Every tool failed; treating the run as failed.");
    process.exit(1);
  }
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
