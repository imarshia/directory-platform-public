#!/usr/bin/env node
/**
 * Directory platform MCP server (stdio transport, zero dependencies).
 *
 * Wraps the Agent API: every tool in packages/shared/agent-tools.json maps
 * to one /api/agent/* call. The same tool list is served by the remote
 * Streamable HTTP MCP endpoint (POST /mcp on the admin Worker); use this
 * stdio server for local clients (Claude Code, Cursor, ...) and the remote
 * endpoint for hosted connectors. See AGENT_DOCS.md.
 *
 * Env:
 *   DIRECTORY_AGENT_API_BASE_URL  e.g. https://example-admin.workers.dev
 *   DIRECTORY_AGENT_TOKEN         the AGENT_API_TOKEN Worker secret value
 *                                 (entered by the owner in the client config,
 *                                 never committed to the repository)
 */
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const tools = JSON.parse(
  readFileSync(join(here, "../../../packages/shared/agent-tools.json"), "utf8"),
).tools;

const baseUrl = (process.env.DIRECTORY_AGENT_API_BASE_URL ?? "").replace(/\/$/, "");
const token = process.env.DIRECTORY_AGENT_TOKEN ?? "";

export function toolRequest(tool, args = {}) {
  const remaining = { ...args };
  const path = tool.path.replace(/\{(\w+)\}/g, (_m, key) => {
    const value = remaining[key];
    delete remaining[key];
    return encodeURIComponent(String(value ?? ""));
  });
  if (tool.method === "GET") {
    const query = new URLSearchParams(
      Object.entries(remaining)
        .filter(([, v]) => v !== undefined && v !== null)
        .map(([k, v]) => [k, String(v)]),
    ).toString();
    return { method: "GET", path: query ? `${path}?${query}` : path };
  }
  return { method: tool.method, path, body: remaining };
}

export async function callTool(name, args, fetchImpl = fetch) {
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw new Error(`Unknown tool: ${name}`);
  if (!baseUrl || !token)
    throw new Error(
      "Set DIRECTORY_AGENT_API_BASE_URL and DIRECTORY_AGENT_TOKEN in the MCP client config.",
    );
  const request = toolRequest(tool, args ?? {});
  const response = await fetchImpl(`${baseUrl}${request.path}`, {
    method: request.method,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    ...(request.body !== undefined
      ? { body: JSON.stringify(request.body) }
      : {}),
  });
  const text = await response.text();
  return { text, isError: response.status >= 400 };
}

export async function handleRpc(rpc, fetchImpl = fetch) {
  const id = rpc.id ?? null;
  const reply = (result) => ({ jsonrpc: "2.0", id, result });
  const error = (code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
  switch (rpc.method) {
    case "initialize":
      return reply({
        protocolVersion: "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "directory-agent", version: "1.0.0" },
        instructions:
          "Directory platform agent tools. New content is draft; publishing always needs an explicit publish:true. FAQ-only fix: directory_set_article_faqs.",
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({
        tools: tools.map(({ name, description, inputSchema }) => ({
          name,
          description,
          inputSchema,
        })),
      });
    case "tools/call": {
      try {
        const { text, isError } = await callTool(
          rpc.params?.name,
          rpc.params?.arguments ?? {},
          fetchImpl,
        );
        return reply({ content: [{ type: "text", text }], isError });
      } catch (e) {
        return reply({
          content: [{ type: "text", text: String(e?.message ?? e) }],
          isError: true,
        });
      }
    }
    default:
      if (String(rpc.method).startsWith("notifications/")) return null;
      return error(-32601, `Method not found: ${rpc.method}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rl = createInterface({ input: process.stdin });
  rl.on("line", async (line) => {
    if (!line.trim()) return;
    let rpc;
    try {
      rpc = JSON.parse(line);
    } catch {
      return;
    }
    const response = await handleRpc(rpc);
    if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
  });
}
