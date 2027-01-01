export interface Env {
  DB: D1Database;
  MEDIA?: R2Bucket;
  // Google Drive media storage. OAuth client and refresh token are set
  // only as Worker secrets, never in chat or in the repository.
  GOOGLE_DRIVE_CLIENT_ID?: string;
  GOOGLE_DRIVE_CLIENT_SECRET?: string;
  GOOGLE_DRIVE_REFRESH_TOKEN?: string;
  GOOGLE_DRIVE_FOLDER_ID?: string;
  // Public Google sign-in for reviews. Separate OAuth client from Drive;
  // social login is only enabled when both are set as Worker secrets.
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  // Public site origin, e.g. https://arshiasdrl.ir. Enables credentialed
  // CORS for exactly this origin and trusts it for auth redirects.
  PUBLIC_SITE_URL?: string;
  ASSETS: Fetcher;
  ENVIRONMENT?: string;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL?: string;
  CONTENT_EXPORT_TOKEN: string;
  // Agent API + remote MCP bearer token. Worker secret only, min 32 chars.
  // Unset/short = agent API and /mcp fail closed (503). See AGENT_DOCS.md.
  AGENT_API_TOKEN?: string;
  SETUP_TOKEN?: string;
  GITHUB_ACTIONS_TOKEN?: string;
  GITHUB_OWNER?: string;
  GITHUB_REPOSITORY?: string;
  // Local integration tests only. Ignored in production, where dispatch
  // always goes to api.github.com.
  GITHUB_API_BASE_URL?: string;
}

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: "admin" | "user";
}

export type AppBindings = {
  Bindings: Env;
  Variables: { adminUser: AdminUser };
};
