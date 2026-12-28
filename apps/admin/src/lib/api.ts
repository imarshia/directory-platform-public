import type {
  ArticleTool,
  PageSeoOverride,
  PageSeoOverrideInput,
  SitePage,
  ToolAlternative,
  ToolComparison,
  ToolComparisonInput,
  ToolProfile,
  ToolSource,
} from "@directory/shared";

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  twoFactorEnabled?: boolean;
}

export interface SignInResult {
  twoFactorRedirect?: boolean;
  twoFactorMethods?: string[];
}

export interface RegisteredUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: string;
  createdAt: string;
  comments: number;
}

export interface Overview {
  listings: number;
  publishedListings: number;
  articles: number;
  categories: number;
  cities: number;
  pendingReviews?: number;
  pendingArticleComments?: number;
  pendingToolQa?: number;
  lastPublish: PublishRun | null;
}

export interface PublishRun {
  id: string;
  status: "requested" | "in_progress" | "succeeded" | "failed";
  requestedAt: string;
  finishedAt: string | null;
  detail: string | null;
}

export interface ListingRow {
  id: string;
  type: "business" | "place" | "tool";
  name: string;
  slug: string;
  status: "draft" | "published" | "archived";
  updatedAt: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly suggestion: string | undefined;
  constructor(status: number, message: string, code?: string, suggestion?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.suggestion = suggestion;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: "same-origin",
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
      code?: string;
      message?: string;
      suggestion?: string;
    } | null;
    throw new ApiError(
      response.status,
      body?.message ?? body?.error ?? `خطای ${response.status}`,
      body?.code ?? body?.error,
      body?.suggestion,
    );
  }
  return (await response.json()) as T;
}

export const api = {
  me: () => request<{ user: AdminUser }>("/api/admin/me"),
  signIn: (email: string, password: string) =>
    request<SignInResult>("/api/auth/sign-in/email", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  verifyTotp: (code: string) =>
    request("/api/auth/two-factor/verify-totp", {
      method: "POST",
      body: JSON.stringify({ code }),
    }),
  verifyBackupCode: (code: string) =>
    request("/api/auth/two-factor/verify-backup-code", {
      method: "POST",
      body: JSON.stringify({ code }),
    }),
  enableTwoFactor: (password: string) =>
    request<{ totpURI: string; backupCodes: string[] }>(
      "/api/auth/two-factor/enable",
      { method: "POST", body: JSON.stringify({ password }) },
    ),
  disableTwoFactor: (password: string) =>
    request("/api/auth/two-factor/disable", {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
  generateBackupCodes: (password: string) =>
    request<{ status: boolean; backupCodes: string[] }>(
      "/api/auth/two-factor/generate-backup-codes",
      { method: "POST", body: JSON.stringify({ password }) },
    ),
  signOut: () => request("/api/auth/sign-out", { method: "POST", body: "{}" }),
  overview: () => request<Overview>("/api/admin/overview"),
  users: () => request<{ users: RegisteredUser[] }>("/api/admin/users"),
  newsletter: () =>
    request<{ subscribers: { id: string; email: string; source: string; status: string; createdAt: string }[] }>(
      "/api/admin/newsletter",
    ),
  listings: () =>
    request<{ items: ListingRow[] }>("/api/admin/listings?limit=50"),
  publish: () =>
    request<{ run: PublishRun; dispatch: string }>("/api/admin/publish", {
      method: "POST",
      body: "{}",
    }),
};

export interface AdminReview {
  id: string;
  listingId: string;
  listingName: string;
  authorName: string;
  authorEmail: string;
  rating: number;
  body: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
  updatedAt: string;
}

export const pagesApi = {
  list: () =>
    request<{ items: SitePage[]; total: number }>("/api/admin/pages"),
  saveSeo: (body: PageSeoOverrideInput) =>
    request<{ ok: boolean; override: PageSeoOverride | null }>(
      "/api/admin/pages/seo",
      { method: "PUT", body: JSON.stringify(body) },
    ),
};

export const reviewsApi = {
  list: (status?: string) =>
    request<{ items: AdminReview[] }>(
      `/api/admin/reviews${status ? `?status=${status}` : ""}`,
    ),
  moderate: (id: string, status: AdminReview["status"]) =>
    request(`/api/admin/reviews/${id}`, {
      method: "PUT",
      body: JSON.stringify({ status }),
    }),
  remove: (id: string) =>
    request(`/api/admin/reviews/${id}`, { method: "DELETE" }),
};

export interface AdminArticleComment {
  id: string;
  articleId: string;
  articleTitle: string;
  articleSlug: string;
  displayName: string;
  authorName: string;
  authorEmail: string;
  authorImage: string | null;
  rating: number;
  body: string;
  status: "pending" | "approved" | "rejected";
  adminReply: string | null;
  replyAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const articleCommentsApi = {
  list: (status?: string) =>
    request<{ items: AdminArticleComment[] }>(
      `/api/admin/article-comments${status ? `?status=${status}` : ""}`,
    ),
  moderate: (
    id: string,
    body: {
      status?: AdminArticleComment["status"];
      adminReply?: string | null;
    },
  ) =>
    request(`/api/admin/article-comments/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  remove: (id: string) =>
    request(`/api/admin/article-comments/${id}`, { method: "DELETE" }),
};

export interface AdminToolQa {
  id: string;
  listingId: string;
  listingName: string;
  listingSlug: string;
  pageType: "tool" | "alternatives";
  parentId: string | null;
  parentBody: string | null;
  parentDisplayName: string | null;
  displayName: string;
  authorName: string;
  authorEmail: string;
  authorImage: string | null;
  body: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
  updatedAt: string;
}

export const toolQaApi = {
  list: (status?: string) =>
    request<{ items: AdminToolQa[] }>(
      `/api/admin/tool-qa${status ? `?status=${status}` : ""}`,
    ),
  moderate: (id: string, status: AdminToolQa["status"]) =>
    request(`/api/admin/tool-qa/${id}`, {
      method: "PUT",
      body: JSON.stringify({ status }),
    }),
  remove: (id: string) =>
    request(`/api/admin/tool-qa/${id}`, { method: "DELETE" }),
};

export type Row = Record<string, unknown> & { id: string };

export const crud = {
  list: (resource: string) =>
    request<{ items: Row[]; nextCursor?: string | null }>(
      `/api/admin/${resource}`,
    ),
  create: (resource: string, body: Record<string, unknown>) =>
    request(`/api/admin/${resource}`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  update: (resource: string, id: string, body: Record<string, unknown>) =>
    request(`/api/admin/${resource}/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  remove: (resource: string, id: string) =>
    request(`/api/admin/${resource}/${id}`, { method: "DELETE" }),
  checkArticleSlug: (slug: string, excludeId?: string) =>
    request<{ slug: string; available: boolean; suggestion: string }>(
      `/api/admin/articles/slug-check?slug=${encodeURIComponent(slug)}${excludeId ? `&excludeId=${encodeURIComponent(excludeId)}` : ""}`,
    ),
  publishHistory: () =>
    request<{ items: PublishRun[] }>("/api/admin/publish/history"),
  uploadMedia: async (file: File, altText: string) => {
    const form = new FormData();
    form.set("file", file);
    if (altText) form.set("altText", altText);
    const response = await fetch("/api/admin/media", {
      method: "POST",
      credentials: "same-origin",
      body: form,
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        message?: string;
      } | null;
      throw new ApiError(response.status, body?.message ?? "آپلود ناموفق بود.");
    }
    return (await response.json()) as { item: Row };
  },
};

export type ToolProfileInput = Omit<
  ToolProfile,
  "listingId" | "createdAt" | "updatedAt"
>;
export type ToolSourceInput = Omit<
  ToolSource,
  "id" | "listingId" | "createdAt" | "updatedAt"
>;
export type ToolAlternativeInput = Omit<
  ToolAlternative,
  "toolId" | "createdAt" | "updatedAt"
>;
export type ArticleToolInput = Omit<ArticleTool, "articleId">;

const enc = encodeURIComponent;

export const toolsApi = {
  getProfile: (toolId: string) =>
    request<{ profile: ToolProfile | null }>(
      `/api/admin/tools/${enc(toolId)}/profile`,
    ),
  saveProfile: (toolId: string, body: ToolProfileInput) =>
    request<{ profile: ToolProfile | null }>(
      `/api/admin/tools/${enc(toolId)}/profile`,
      { method: "PUT", body: JSON.stringify(body) },
    ),
  listSources: (toolId: string) =>
    request<{ items: ToolSource[] }>(`/api/admin/tools/${enc(toolId)}/sources`),
  addSource: (toolId: string, body: ToolSourceInput) =>
    request<{ id: string }>(`/api/admin/tools/${enc(toolId)}/sources`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  removeSource: (toolId: string, sourceId: string) =>
    request(`/api/admin/tools/${enc(toolId)}/sources/${enc(sourceId)}`, {
      method: "DELETE",
    }),
  listAlternatives: (toolId: string) =>
    request<{
      alternatives: ToolAlternative[];
      alternativeFor: ToolAlternative[];
    }>(`/api/admin/tools/${enc(toolId)}/alternatives`),
  addAlternative: (toolId: string, body: ToolAlternativeInput) =>
    request(`/api/admin/tools/${enc(toolId)}/alternatives`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateAlternative: (toolId: string, body: ToolAlternativeInput) =>
    request(
      `/api/admin/tools/${enc(toolId)}/alternatives/${enc(body.alternativeToolId)}`,
      { method: "PUT", body: JSON.stringify(body) },
    ),
  removeAlternative: (toolId: string, alternativeId: string) =>
    request(
      `/api/admin/tools/${enc(toolId)}/alternatives/${enc(alternativeId)}`,
      { method: "DELETE" },
    ),
  getArticleTools: (articleId: string) =>
    request<{ items: ArticleTool[] }>(
      `/api/admin/articles/${enc(articleId)}/tools`,
    ),
  saveArticleTools: (articleId: string, tools: ArticleToolInput[]) =>
    request<{ ok: boolean; count: number }>(
      `/api/admin/articles/${enc(articleId)}/tools`,
      { method: "PUT", body: JSON.stringify({ tools }) },
    ),
  listComparisons: () =>
    request<{ items: ToolComparison[] }>("/api/admin/tool-comparisons"),
  createComparison: (body: ToolComparisonInput) =>
    request<{ id: string }>("/api/admin/tool-comparisons", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateComparison: (id: string, body: ToolComparisonInput) =>
    request(`/api/admin/tool-comparisons/${enc(id)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  removeComparison: (id: string) =>
    request(`/api/admin/tool-comparisons/${enc(id)}`, { method: "DELETE" }),
};
