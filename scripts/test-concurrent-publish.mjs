// Genuine concurrent publish test against the production Worker endpoint
// running in Miniflare (wrangler dev) with a fresh local D1 database and
// the real migrations applied, including 0004_publish_guard.sql. An admin
// is created through the setup endpoint and signed in; three publish
// requests are then sent simultaneously. Exactly one must return 202,
// the others 409, and exactly one active publish run must exist afterward.
//
// All tokens are dedicated local-only values passed via --var. They are
// not production secrets. Local Miniflare only; remote D1 remains
// unverified until the controlled first deployment.
//
// Run with: pnpm test:concurrent-publish (after pnpm build:admin)
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const apiDir = join(root, "apps", "api");
const wrangler = join(apiDir, "node_modules", ".bin", "wrangler");
const SETUP_TOKEN = "local-only-setup-token-0123456789abcdef";
const persist = mkdtempSync(join(tmpdir(), "directory-publish-test-"));

function run(args) {
  return execFileSync(wrangler, args, { cwd: apiDir, encoding: "utf8" });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createNetServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function exited(server) {
  return server.exitCode !== null || server.signalCode !== null;
}

async function waitForHealth(server, base, output, spawnError) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (spawnError()) {
      throw new Error(
        `Wrangler failed to start: ${spawnError().message}\n${output()}`,
      );
    }
    if (exited(server)) {
      throw new Error(
        `Wrangler exited early (code ${server.exitCode}, signal ${server.signalCode}). Output:\n${output()}`,
      );
    }
    try {
      const response = await fetch(`${base}/api/health`, {
        signal: AbortSignal.timeout(2000),
      });
      if (response.ok) return;
    } catch {
      // Server not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(
    `Worker did not become healthy in time. Output:\n${output()}`,
  );
}

// Bounded shutdown: SIGTERM, wait up to 5s, SIGKILL, wait up to 5s more.
// Throws if termination cannot be confirmed, so storage is never removed
// while the process may still be using it.
async function stopServer(server) {
  if (!server || exited(server)) return;
  const exitPromise = new Promise((resolve) => server.once("exit", resolve));
  const waitBounded = (ms) =>
    Promise.race([
      exitPromise.then(() => true),
      new Promise((resolve) => setTimeout(() => resolve(false), ms)),
    ]);
  server.kill("SIGTERM");
  if (await waitBounded(5000)) return;
  server.kill("SIGKILL");
  if (await waitBounded(5000)) return;
  throw new Error(
    "Wrangler process did not terminate after SIGTERM and SIGKILL; " +
      "temporary D1 storage was left in place.",
  );
}

let server;
let dispatchServer;
let failure;
try {
  if (!existsSync(join(root, "apps", "admin", "dist"))) {
    throw new Error(
      "apps/admin/dist is missing. Run pnpm build:admin before this test; CI builds the admin before this step.",
    );
  }
  const dispatches = [];
  dispatchServer = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      dispatches.push({
        method: request.method,
        url: request.url,
        authorization: request.headers.authorization,
        body: JSON.parse(body || "{}"),
      });
      // Hold the first publish active while the competing requests arrive.
      setTimeout(() => { response.writeHead(204); response.end(); }, 750);
    });
  });
  await new Promise((resolve) => dispatchServer.listen(0, "127.0.0.1", resolve));
  const dispatchBase = `http://127.0.0.1:${dispatchServer.address().port}`;

  run([
    "d1",
    "migrations",
    "apply",
    "directory-db",
    "--local",
    "--persist-to",
    persist,
  ]);
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  server = spawn(
    wrangler,
    [
      "dev",
      "--port",
      String(port),
      "--ip",
      "127.0.0.1",
      "--persist-to",
      persist,
      "--var",
      "ENVIRONMENT:development",
      "--var",
      `SETUP_TOKEN:${SETUP_TOKEN}`,
      "--var",
      "BETTER_AUTH_SECRET:local-only-auth-secret-at-least-32-chars",
      "--var",
      `BETTER_AUTH_URL:${base}`,
      "--var",
      "GITHUB_ACTIONS_TOKEN:local-test-token",
      "--var",
      "GITHUB_OWNER:local-owner",
      "--var",
      "GITHUB_REPOSITORY:local-repo",
      "--var",
      `GITHUB_API_BASE_URL:${dispatchBase}`,
    ],
    { cwd: apiDir, stdio: ["ignore", "pipe", "pipe"] },
  );
  let spawnFailure = null;
  server.once("error", (error) => {
    spawnFailure = error;
  });
  let serverOutput = "";
  const collect = (chunk) => {
    serverOutput = (serverOutput + chunk).slice(-8000);
  };
  server.stdout.on("data", collect);
  server.stderr.on("data", collect);
  await waitForHealth(
    server,
    base,
    () => serverOutput,
    () => spawnFailure,
  );

  const setupResponse = await fetch(`${base}/api/setup/admin`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-setup-token": SETUP_TOKEN,
    },
    body: JSON.stringify({
      name: "Admin",
      email: "admin@example.com",
      password: "a-long-password-12+",
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (setupResponse.status !== 201) {
    throw new Error(
      `Admin setup failed: ${setupResponse.status} ${await setupResponse.text()}`,
    );
  }
  const signIn = await fetch(`${base}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({
      email: "admin@example.com",
      password: "a-long-password-12+",
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!signIn.ok) {
    throw new Error(`Sign-in failed: ${signIn.status} ${await signIn.text()}`);
  }
  const cookie = (signIn.headers.getSetCookie?.() ?? [])
    .map((value) => value.split(";")[0])
    .join("; ");
  if (!cookie) throw new Error("Sign-in returned no session cookie.");

  const publish = () =>
    fetch(`${base}/api/admin/publish`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie, origin: base },
      body: "{}",
      signal: AbortSignal.timeout(15000),
    });
  const responses = await Promise.all([publish(), publish(), publish()]);
  const bodies = await Promise.all(responses.map((r) => r.text()));
  const statuses = responses.map((r) => r.status).sort();
  if (statuses.join(",") !== "202,409,409") {
    throw new Error(
      `Expected one 202 and two 409, got ${statuses.join(", ")}. Bodies: ${bodies.join(" | ")}`,
    );
  }

  const output = run([
    "d1",
    "execute",
    "directory-db",
    "--local",
    "--persist-to",
    persist,
    "--json",
    "--command",
    "SELECT COUNT(*) AS active FROM publish_runs WHERE status IN ('requested', 'in_progress')",
  ]);
  const rows = JSON.parse(output)[0].results;
  if (rows[0].active !== 1) {
    throw new Error(
      `Expected exactly one active publish run, got ${JSON.stringify(rows[0])}.`,
    );
  }
  if (dispatches.length !== 1) {
    throw new Error(`Expected exactly one GitHub dispatch, got ${dispatches.length}.`);
  }
  const dispatch = dispatches[0];
  if (
    dispatch.method !== "POST" ||
    dispatch.url !== "/repos/local-owner/local-repo/dispatches" ||
    dispatch.authorization !== "Bearer local-test-token" ||
    dispatch.body.event_type !== "publish-public" ||
    !dispatch.body.client_payload?.run_id
  ) {
    throw new Error(`Unexpected GitHub dispatch: ${JSON.stringify(dispatch)}`);
  }
  console.log(
    "Concurrent publish test passed: one 202, two 409, exactly one active publish run, exactly one dispatch.",
  );
} catch (error) {
  failure = error;
} finally {
  try {
    await stopServer(server);
    if (dispatchServer) await new Promise((resolve) => dispatchServer.close(resolve));
    rmSync(persist, { recursive: true, force: true });
  } catch (cleanupError) {
    failure = failure ?? cleanupError;
  }
}
if (failure) {
  console.error(failure.message);
  process.exit(1);
}
