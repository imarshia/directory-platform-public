-- Tool discovery extension. Additive only; rollback = drop new tables in reverse order.
CREATE TABLE tool_profiles(
 listing_id TEXT PRIMARY KEY REFERENCES listings(id) ON DELETE CASCADE,
 documentation_url TEXT, pricing_model TEXT NOT NULL DEFAULT 'unknown' CHECK(pricing_model IN ('free','freemium','paid','free_trial','usage_based','unknown')),
 pricing_url TEXT, pricing_notes TEXT, pricing_verified_at TEXT,
 is_open_source INTEGER CHECK(is_open_source IN (0,1)), license TEXT, repository_url TEXT,
 self_hosting INTEGER CHECK(self_hosting IN (0,1)), deployment_model TEXT,
 platforms_json TEXT NOT NULL DEFAULT '[]', languages_json TEXT NOT NULL DEFAULT '[]',
 api_available INTEGER CHECK(api_available IN (0,1)), origin_country TEXT,
 iran_availability TEXT NOT NULL DEFAULT 'not_verified' CHECK(iran_availability IN ('available','limited','unavailable','not_verified')),
 persian_support INTEGER CHECK(persian_support IN (0,1)), payment_accessibility TEXT,
 registration_limitations TEXT, regional_restrictions TEXT, iran_notes TEXT, iran_verified_at TEXT,
 verification_status TEXT NOT NULL DEFAULT 'draft' CHECK(verification_status IN ('draft','needs_review','verified')),
 last_verified_at TEXT, verification_notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX idx_tool_profiles_filters ON tool_profiles(pricing_model,is_open_source,iran_availability,verification_status);
CREATE TABLE tool_sources(
 id TEXT PRIMARY KEY, listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
 url TEXT NOT NULL, title TEXT NOT NULL,
 source_type TEXT NOT NULL CHECK(source_type IN ('official_website','official_documentation','official_pricing','official_repository','official_announcement','independent_review','other')),
 checked_at TEXT, notes TEXT, fields_json TEXT NOT NULL DEFAULT '[]',
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX idx_tool_sources_listing ON tool_sources(listing_id,status);
CREATE TABLE tool_alternatives(
 tool_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
 alternative_tool_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
 reason TEXT, use_case TEXT, differences TEXT, sort_order INTEGER NOT NULL DEFAULT 0,
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(tool_id,alternative_tool_id), CHECK(tool_id<>alternative_tool_id));
CREATE INDEX idx_tool_alt_reverse ON tool_alternatives(alternative_tool_id,status,sort_order);
CREATE TABLE article_tools(
 article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
 tool_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
 relation TEXT NOT NULL CHECK(relation IN ('reviewed','compared','recommended','alternative','mentioned')),
 sort_order INTEGER NOT NULL DEFAULT 0, note TEXT,
 PRIMARY KEY(article_id,tool_id,relation));
CREATE INDEX idx_article_tools_tool ON article_tools(tool_id,relation);
CREATE TABLE tool_comparisons(
 id TEXT PRIMARY KEY, article_id TEXT REFERENCES articles(id) ON DELETE SET NULL,
 title TEXT NOT NULL, introduction TEXT, preferred_use_cases TEXT, limitations TEXT,
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
 last_reviewed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE tool_comparison_tools(
 comparison_id TEXT NOT NULL REFERENCES tool_comparisons(id) ON DELETE CASCADE,
 tool_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
 sort_order INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(comparison_id,tool_id));
CREATE TABLE tool_comparison_criteria(
 id TEXT PRIMARY KEY, comparison_id TEXT NOT NULL REFERENCES tool_comparisons(id) ON DELETE CASCADE,
 criterion_key TEXT NOT NULL, label TEXT NOT NULL, note TEXT, sort_order INTEGER NOT NULL DEFAULT 0,
 UNIQUE(comparison_id,criterion_key));
CREATE TABLE tool_comparison_values(
 criterion_id TEXT NOT NULL REFERENCES tool_comparison_criteria(id) ON DELETE CASCADE,
 tool_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
 value TEXT, PRIMARY KEY(criterion_id,tool_id));
CREATE INDEX idx_comparisons_status ON tool_comparisons(status,updated_at DESC);
