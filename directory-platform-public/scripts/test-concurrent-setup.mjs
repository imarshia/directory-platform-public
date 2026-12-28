// Genuine concurrent first-admin setup test against the production Worker
// endpoint running in Miniflare (wrangler dev) with a fresh local D1
// database and the real migrations applied. Two setup requests are sent
// concurrently; exactly one must return 201, the other 409, and exactly
// one user and one credential account must exist afterward.
//
// The setup token is a dedicated local-only value passed to this test's
// Wrangler process via --var. It is not a production secret, is not
// committed anywhere else, and the production endpoint still rejects
// every request when SETUP_TOKEN is missing.
//
// Run with: pnpm test:concurrent-setup (after pnpm build:admin)
// This verifies local D1/Miniflare behavior only. Remote D1 remains
// unverified until the controlled first deployment.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const apiDir = join(root, "apps", "api");
const wrangler = join(apiDir, "node_modules", ".bin", "wrangler");
const SETUP_TOKEN = "local-only-setup-token-0123456789abcdef";
const persist = mkdtempSync(join(tmpdir(), "directory-setup-test-"));

function run(args) {
  return execFileSync(wrangler, args, { cwd: apiDir, encoding: "utf8" });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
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
let failure;
try {
  if (!existsSync(join(root, "apps", "admin", "dist"))) {
    throw new Error(
      "apps/admin/dist is missing. Run pnpm build:admin before this test; CI builds the admin before this step.",
    );
  }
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

  const setup = (email) =>
    fetch(`${base}/api/setup/admin`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-setup-token": SETUP_TOKEN,
      },
      body: JSON.stringify({
        name: "Admin",
        email,
        password: "a-long-password-12+",
      }),
      signal: AbortSignal.timeout(15000),
    });
  const [first, second] = await Promise.all([
    setup("one@example.com"),
    setup("two@example.com"),
  ]);
  const [firstBody, secondBody] = await Promise.all([
    first.text(),
    second.text(),
  ]);
  const statuses = [first.status, second.status].sort();
  if (statuses[0] !== 201 || statuses[1] !== 409) {
    throw new Error(
      `Expected one 201 and one 409, got ${first.status} and ${second.status}.\n` +
        `First response body: ${firstBody}\nSecond response body: ${secondBody}`,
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
    'SELECT (SELECT COUNT(*) FROM "user") AS users, (SELECT COUNT(*) FROM "account" WHERE "providerId" = \'credential\') AS accounts',
  ]);
  const rows = JSON.parse(output)[0].results;
  if (rows[0].users !== 1 || rows[0].accounts !== 1) {
    throw new Error(
      `Expected exactly one user and one credential account, got ${JSON.stringify(rows[0])}.`,
    );
  }
  console.log(
    "Concurrent setup test passed: one 201, one 409, exactly one user and one credential account.",
  );
} catch (error) {
  failure = error;
} finally {
  try {
    await stopServer(server);
    rmSync(persist, { recursive: true, force: true });
  } catch (cleanupError) {
    failure = failure ?? cleanupError;
  }
}
if (failure) {
  console.error(failure.message);
  process.exit(1);
}
