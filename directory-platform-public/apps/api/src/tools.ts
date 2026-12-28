import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  articleToolsInputSchema,
  toolAlternativeInputSchema,
  toolComparisonInputSchema,
  toolProfileInputSchema,
  toolSourceInputSchema,
  type ToolComparison,
  type ToolComparisonInput,
} from "@directory/shared";
import {
  mapArticleTool,
  mapToolAlternative,
  mapToolProfile,
  mapToolSource,
} from "./db";
import type { AppBindings, Env } from "./env";
import { newId, nowIso } from "./security";

type Row = Record<string, unknown>;
const err = (
  c: Context<AppBindings>,
  status: number,
  error: string,
  message: string,
) => c.json({ error, message }, status as 400);
const json = async (c: Context<AppBindings>) => c.req.json().catch(() => null);
const bool = (v: boolean | null | undefined) =>
  v === null || v === undefined ? null : v ? 1 : 0;

async function isTool(env: Env, id: string) {
  return !!(await env.DB.prepare(
    "SELECT id FROM listings WHERE id=? AND type='tool'",
  )
    .bind(id)
    .first());
}
async function exists(env: Env, table: string, id: string) {
  return !!(await env.DB.prepare(`SELECT id FROM ${table} WHERE id=?`)
    .bind(id)
    .first());
}

export async function loadComparisons(
  env: Env,
  publishedOnly: boolean,
): Promise<ToolComparison[]> {
  const comps = (
    await env.DB.prepare(
      `SELECT * FROM tool_comparisons ${publishedOnly ? "WHERE status='published'" : ""} ORDER BY updated_at DESC`,
    ).all<Row>()
  ).results;
  const out: ToolComparison[] = [];
  for (const r of comps) {
    const tools = (
      await env.DB.prepare(
        `SELECT ct.tool_id FROM tool_comparison_tools ct JOIN listings l ON l.id=ct.tool_id
         WHERE ct.comparison_id=? ${publishedOnly ? "AND l.status='published' AND l.type='tool'" : ""} ORDER BY ct.sort_order`,
      )
        .bind(r.id)
        .all<Row>()
    ).results.map((x) => String(x.tool_id));
    if (publishedOnly && tools.length < 2) continue;
    const criteriaRows = (
      await env.DB.prepare(
        "SELECT * FROM tool_comparison_criteria WHERE comparison_id=? ORDER BY sort_order",
      )
        .bind(r.id)
        .all<Row>()
    ).results;
    const criteria = [];
    for (const cr of criteriaRows) {
      const vals = (
        await env.DB.prepare(
          "SELECT tool_id,value FROM tool_comparison_values WHERE criterion_id=?",
        )
          .bind(cr.id)
          .all<Row>()
      ).results;
      criteria.push({
        key: String(cr.criterion_key),
        label: String(cr.label),
        note: cr.note ? String(cr.note) : null,
        sortOrder: Number(cr.sort_order),
        values: Object.fromEntries(
          vals
            .filter((v) => tools.includes(String(v.tool_id)))
            .map((v) => [
              String(v.tool_id),
              v.value === null ? null : String(v.value),
            ]),
        ),
      });
    }
    out.push({
      id: String(r.id),
      articleId: r.article_id ? String(r.article_id) : null,
      title: String(r.title),
      introduction: r.introduction ? String(r.introduction) : null,
      toolIds: tools,
      criteria,
      preferredUseCases: r.preferred_use_cases
        ? String(r.preferred_use_cases)
        : null,
      limitations: r.limitations ? String(r.limitations) : null,
      status: String(r.status) as ToolComparison["status"],
      lastReviewedAt: r.last_reviewed_at ? String(r.last_reviewed_at) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    });
  }
  return out;
}

async function saveComparison(
  env: Env,
  id: string,
  data: ToolComparisonInput,
  create: boolean,
) {
  const now = nowIso();
  const stmts: D1PreparedStatement[] = [];
  if (create) {
    stmts.push(
      env.DB.prepare(
        "INSERT INTO tool_comparisons(id,article_id,title,introduction,preferred_use_cases,limitations,status,last_reviewed_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
      ).bind(
        id,
        data.articleId ?? null,
        data.title,
        data.introduction ?? null,
        data.preferredUseCases ?? null,
        data.limitations ?? null,
        data.status,
        data.lastReviewedAt ?? null,
        now,
        now,
      ),
    );
  } else {
    stmts.push(
      env.DB.prepare(
        "UPDATE tool_comparisons SET article_id=?,title=?,introduction=?,preferred_use_cases=?,limitations=?,status=?,last_reviewed_at=?,updated_at=? WHERE id=?",
      ).bind(
        data.articleId ?? null,
        data.title,
        data.introduction ?? null,
        data.preferredUseCases ?? null,
        data.limitations ?? null,
        data.status,
        data.lastReviewedAt ?? null,
        now,
        id,
      ),
      env.DB.prepare(
        "DELETE FROM tool_comparison_tools WHERE comparison_id=?",
      ).bind(id),
      env.DB.prepare(
        "DELETE FROM tool_comparison_criteria WHERE comparison_id=?",
      ).bind(id),
    );
  }
  data.toolIds.forEach((toolId: string, i: number) =>
    stmts.push(
      env.DB.prepare(
        "INSERT INTO tool_comparison_tools(comparison_id,tool_id,sort_order) VALUES(?,?,?)",
      ).bind(id, toolId, i),
    ),
  );
  for (const cr of data.criteria ?? []) {
    const cid = newId("tcc");
    stmts.push(
      env.DB.prepare(
        "INSERT INTO tool_comparison_criteria(id,comparison_id,criterion_key,label,note,sort_order) VALUES(?,?,?,?,?,?)",
      ).bind(cid, id, cr.key, cr.label, cr.note ?? null, cr.sortOrder ?? 0),
    );
    for (const [toolId, value] of Object.entries(cr.values)) {
      if (!data.toolIds.includes(toolId)) continue;
      stmts.push(
        env.DB.prepare(
          "INSERT INTO tool_comparison_values(criterion_id,tool_id,value) VALUES(?,?,?)",
        ).bind(cid, toolId, value),
      );
    }
  }
  await env.DB.batch(stmts);
}

export function registerToolRoutes(app: Hono<AppBindings>) {
  app.get("/api/admin/tools/:id/profile", async (c) => {
    if (!(await isTool(c.env, c.req.param("id"))))
      return err(c, 404, "not_found", "Tool not found.");
    const row = await c.env.DB.prepare(
      "SELECT * FROM tool_profiles WHERE listing_id=?",
    )
      .bind(c.req.param("id"))
      .first<Row>();
    return c.json({ profile: row ? mapToolProfile(row) : null });
  });
  app.put(
    "/api/admin/tools/:id/profile",
    bodyLimit({ maxSize: 64 * 1024 }),
    async (c) => {
      const id = c.req.param("id");
      if (!(await isTool(c.env, id)))
        return err(c, 404, "not_found", "Tool not found.");
      const parsed = toolProfileInputSchema.safeParse(await json(c));
      if (!parsed.success)
        return err(c, 400, "invalid_input", "Invalid tool profile.");
      const d = parsed.data;
      const now = nowIso();
      await c.env.DB.prepare(
        `INSERT INTO tool_profiles(listing_id,documentation_url,pricing_model,pricing_url,pricing_notes,pricing_verified_at,is_open_source,license,repository_url,self_hosting,deployment_model,platforms_json,languages_json,api_available,origin_country,iran_availability,persian_support,payment_accessibility,registration_limitations,regional_restrictions,iran_notes,iran_verified_at,verification_status,last_verified_at,verification_notes,created_at,updated_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(listing_id) DO UPDATE SET documentation_url=excluded.documentation_url,pricing_model=excluded.pricing_model,pricing_url=excluded.pricing_url,pricing_notes=excluded.pricing_notes,pricing_verified_at=excluded.pricing_verified_at,is_open_source=excluded.is_open_source,license=excluded.license,repository_url=excluded.repository_url,self_hosting=excluded.self_hosting,deployment_model=excluded.deployment_model,platforms_json=excluded.platforms_json,languages_json=excluded.languages_json,api_available=excluded.api_available,origin_country=excluded.origin_country,iran_availability=excluded.iran_availability,persian_support=excluded.persian_support,payment_accessibility=excluded.payment_accessibility,registration_limitations=excluded.registration_limitations,regional_restrictions=excluded.regional_restrictions,iran_notes=excluded.iran_notes,iran_verified_at=excluded.iran_verified_at,verification_status=excluded.verification_status,last_verified_at=excluded.last_verified_at,verification_notes=excluded.verification_notes,updated_at=excluded.updated_at`,
      )
        .bind(
          id,
          d.documentationUrl ?? null,
          d.pricingModel,
          d.pricingUrl ?? null,
          d.pricingNotes ?? null,
          d.pricingVerifiedAt ?? null,
          bool(d.isOpenSource),
          d.license ?? null,
          d.repositoryUrl ?? null,
          bool(d.selfHosting),
          d.deploymentModel ?? null,
          JSON.stringify(d.platforms),
          JSON.stringify(d.languages),
          bool(d.apiAvailable),
          d.originCountry ?? null,
          d.iranAvailability,
          bool(d.persianSupport),
          d.paymentAccessibility ?? null,
          d.registrationLimitations ?? null,
          d.regionalRestrictions ?? null,
          d.iranNotes ?? null,
          d.iranVerifiedAt ?? null,
          d.verificationStatus,
          d.lastVerifiedAt ?? null,
          d.verificationNotes ?? null,
          now,
          now,
        )
        .run();
      const row = await c.env.DB.prepare(
        "SELECT * FROM tool_profiles WHERE listing_id=?",
      )
        .bind(id)
        .first<Row>();
      return c.json({ profile: row ? mapToolProfile(row) : null });
    },
  );

  app.get("/api/admin/tools/:id/sources", async (c) => {
    if (!(await isTool(c.env, c.req.param("id"))))
      return err(c, 404, "not_found", "Tool not found.");
    const { results } = await c.env.DB.prepare(
      "SELECT * FROM tool_sources WHERE listing_id=? ORDER BY created_at DESC",
    )
      .bind(c.req.param("id"))
      .all<Row>();
    return c.json({ items: results.map(mapToolSource) });
  });
  app.post(
    "/api/admin/tools/:id/sources",
    bodyLimit({ maxSize: 32 * 1024 }),
    async (c) => {
      const id = c.req.param("id");
      if (!(await isTool(c.env, id)))
        return err(c, 404, "not_found", "Tool not found.");
      const parsed = toolSourceInputSchema.safeParse(await json(c));
      if (!parsed.success)
        return err(c, 400, "invalid_input", "Invalid source.");
      const d = parsed.data;
      const sid = newId("src");
      const now = nowIso();
      await c.env.DB.prepare(
        "INSERT INTO tool_sources(id,listing_id,url,title,source_type,checked_at,notes,fields_json,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      )
        .bind(
          sid,
          id,
          d.url,
          d.title,
          d.sourceType,
          d.checkedAt ?? null,
          d.notes ?? null,
          JSON.stringify(d.fields),
          d.status,
          now,
          now,
        )
        .run();
      return c.json({ id: sid }, 201);
    },
  );
  app.delete("/api/admin/tools/:id/sources/:sourceId", async (c) => {
    const r = await c.env.DB.prepare(
      "DELETE FROM tool_sources WHERE id=? AND listing_id=?",
    )
      .bind(c.req.param("sourceId"), c.req.param("id"))
      .run();
    return r.meta.changes
      ? c.json({ ok: true })
      : err(c, 404, "not_found", "Source not found.");
  });

  app.get("/api/admin/tools/:id/alternatives", async (c) => {
    const id = c.req.param("id");
    if (!(await isTool(c.env, id)))
      return err(c, 404, "not_found", "Tool not found.");
    const [outgoing, incoming] = await Promise.all([
      c.env.DB.prepare(
        "SELECT * FROM tool_alternatives WHERE tool_id=? ORDER BY sort_order",
      )
        .bind(id)
        .all<Row>(),
      c.env.DB.prepare(
        "SELECT * FROM tool_alternatives WHERE alternative_tool_id=? ORDER BY sort_order",
      )
        .bind(id)
        .all<Row>(),
    ]);
    return c.json({
      alternatives: outgoing.results.map(mapToolAlternative),
      alternativeFor: incoming.results.map(mapToolAlternative),
    });
  });
  app.post(
    "/api/admin/tools/:id/alternatives",
    bodyLimit({ maxSize: 32 * 1024 }),
    async (c) => {
      const id = c.req.param("id");
      const parsed = toolAlternativeInputSchema.safeParse(await json(c));
      if (!parsed.success)
        return err(c, 400, "invalid_input", "Invalid alternative.");
      if (parsed.data.alternativeToolId === id)
        return err(
          c,
          400,
          "invalid_input",
          "Tool cannot be its own alternative.",
        );
      if (
        !(await isTool(c.env, id)) ||
        !(await isTool(c.env, parsed.data.alternativeToolId))
      )
        return err(c, 404, "not_found", "Tool not found.");
      const d = parsed.data;
      const now = nowIso();
      try {
        await c.env.DB.prepare(
          "INSERT INTO tool_alternatives(tool_id,alternative_tool_id,reason,use_case,differences,sort_order,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
        )
          .bind(
            id,
            d.alternativeToolId,
            d.reason ?? null,
            d.useCase ?? null,
            d.differences ?? null,
            d.sortOrder,
            d.status,
            now,
            now,
          )
          .run();
      } catch {
        return err(c, 409, "conflict", "Alternative already exists.");
      }
      return c.json({ ok: true }, 201);
    },
  );
  app.put(
    "/api/admin/tools/:id/alternatives/:alternativeId",
    bodyLimit({ maxSize: 32 * 1024 }),
    async (c) => {
      const parsed = toolAlternativeInputSchema.safeParse(await json(c));
      if (
        !parsed.success ||
        parsed.data.alternativeToolId !== c.req.param("alternativeId")
      )
        return err(c, 400, "invalid_input", "Invalid alternative.");
      const d = parsed.data;
      const r = await c.env.DB.prepare(
        "UPDATE tool_alternatives SET reason=?,use_case=?,differences=?,sort_order=?,status=?,updated_at=? WHERE tool_id=? AND alternative_tool_id=?",
      )
        .bind(
          d.reason ?? null,
          d.useCase ?? null,
          d.differences ?? null,
          d.sortOrder,
          d.status,
          nowIso(),
          c.req.param("id"),
          d.alternativeToolId,
        )
        .run();
      return r.meta.changes
        ? c.json({ ok: true })
        : err(c, 404, "not_found", "Alternative not found.");
    },
  );
  app.delete("/api/admin/tools/:id/alternatives/:alternativeId", async (c) => {
    const r = await c.env.DB.prepare(
      "DELETE FROM tool_alternatives WHERE tool_id=? AND alternative_tool_id=?",
    )
      .bind(c.req.param("id"), c.req.param("alternativeId"))
      .run();
    return r.meta.changes
      ? c.json({ ok: true })
      : err(c, 404, "not_found", "Alternative not found.");
  });

  app.get("/api/admin/articles/:id/tools", async (c) => {
    if (!(await exists(c.env, "articles", c.req.param("id"))))
      return err(c, 404, "not_found", "Article not found.");
    const { results } = await c.env.DB.prepare(
      "SELECT * FROM article_tools WHERE article_id=? ORDER BY sort_order",
    )
      .bind(c.req.param("id"))
      .all<Row>();
    return c.json({ items: results.map(mapArticleTool) });
  });
  app.put(
    "/api/admin/articles/:id/tools",
    bodyLimit({ maxSize: 64 * 1024 }),
    async (c) => {
      const id = c.req.param("id");
      if (!(await exists(c.env, "articles", id)))
        return err(c, 404, "not_found", "Article not found.");
      const parsed = articleToolsInputSchema.safeParse(await json(c));
      if (!parsed.success)
        return err(c, 400, "invalid_input", "Invalid article tools.");
      for (const t of parsed.data.tools)
        if (!(await isTool(c.env, t.toolId)))
          return err(c, 404, "not_found", "Tool not found.");
      const stmts = [
        c.env.DB.prepare("DELETE FROM article_tools WHERE article_id=?").bind(
          id,
        ),
        ...parsed.data.tools.map((t) =>
          c.env.DB.prepare(
            "INSERT INTO article_tools(article_id,tool_id,relation,sort_order,note) VALUES(?,?,?,?,?)",
          ).bind(id, t.toolId, t.relation, t.sortOrder, t.note ?? null),
        ),
      ];
      await c.env.DB.batch(stmts);
      return c.json({ ok: true, count: parsed.data.tools.length });
    },
  );

  app.get("/api/admin/tool-comparisons", async (c) =>
    c.json({ items: await loadComparisons(c.env, false) }),
  );
  const validateComparison = async (env: Env, data: ToolComparisonInput) => {
    if (data.articleId && !(await exists(env, "articles", data.articleId)))
      return false;
    for (const id of data.toolIds) if (!(await isTool(env, id))) return false;
    return true;
  };
  app.post(
    "/api/admin/tool-comparisons",
    bodyLimit({ maxSize: 128 * 1024 }),
    async (c) => {
      const parsed = toolComparisonInputSchema.safeParse(await json(c));
      if (!parsed.success)
        return err(c, 400, "invalid_input", "Invalid comparison.");
      if (!(await validateComparison(c.env, parsed.data)))
        return err(c, 404, "not_found", "Referenced record not found.");
      const id = newId("cmp");
      await saveComparison(c.env, id, parsed.data, true);
      return c.json({ id }, 201);
    },
  );
  app.put(
    "/api/admin/tool-comparisons/:id",
    bodyLimit({ maxSize: 128 * 1024 }),
    async (c) => {
      if (!(await exists(c.env, "tool_comparisons", c.req.param("id"))))
        return err(c, 404, "not_found", "Comparison not found.");
      const parsed = toolComparisonInputSchema.safeParse(await json(c));
      if (!parsed.success)
        return err(c, 400, "invalid_input", "Invalid comparison.");
      if (!(await validateComparison(c.env, parsed.data)))
        return err(c, 404, "not_found", "Referenced record not found.");
      await saveComparison(c.env, c.req.param("id"), parsed.data, false);
      return c.json({ ok: true });
    },
  );
  app.delete("/api/admin/tool-comparisons/:id", async (c) => {
    const r = await c.env.DB.prepare("DELETE FROM tool_comparisons WHERE id=?")
      .bind(c.req.param("id"))
      .run();
    return r.meta.changes
      ? c.json({ ok: true })
      : err(c, 404, "not_found", "Comparison not found.");
  });
}
