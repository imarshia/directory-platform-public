import type { Env } from "./env";

export type DispatchResult = "triggered" | "not_configured" | "failed";

/**
 * Trigger the public publishing workflow through GitHub repository_dispatch.
 * The token stays server-side in a Worker secret and is never sent to the
 * browser. The workflow always exports the full published snapshot, so rapid
 * consecutive publishes converge on the latest content.
 */
export async function dispatchPublish(
  env: Env,
  runId: string,
): Promise<DispatchResult> {
  const token = env.GITHUB_ACTIONS_TOKEN?.trim();
  const owner = env.GITHUB_OWNER?.trim();
  const repo = env.GITHUB_REPOSITORY?.trim();
  if (!token || !owner || !repo) return "not_configured";

  const apiBase =
    env.ENVIRONMENT === "production"
      ? "https://api.github.com"
      : (env.GITHUB_API_BASE_URL?.trim().replace(/\/$/, "") ||
        "https://api.github.com");

  try {
    const response = await fetch(
      `${apiBase}/repos/${owner}/${repo}/dispatches`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/vnd.github+json",
          "content-type": "application/json",
          "user-agent": "directory-platform-admin",
          "x-github-api-version": "2022-11-28",
        },
        body: JSON.stringify({
          event_type: "publish-public",
          client_payload: { run_id: runId },
        }),
      },
    );
    if (response.status !== 204) console.error("publish dispatch failed", response.status);
    return response.status === 204 ? "triggered" : "failed";
  } catch {
    return "failed";
  }
}
