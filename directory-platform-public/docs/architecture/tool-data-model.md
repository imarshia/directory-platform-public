# Tool data model

- `tool_profiles`: 1:1 listing; pricing, docs/repository, license/open-source/self-hosting/platforms/languages/API/origin, Iran availability/Persian/payment/registration/restrictions, verification and dates. Unknowns are null or `not_verified`/`unknown`, never inferred.
- `tool_sources`: many per tool; https URL, type, checked date, fields, notes, publish status.
- `tool_alternatives`: directed many-to-many, PK pair, self-check, reason/use-case/differences/order/status, cascade delete.
- `article_tools`: article/tool/relation PK; reviewed, compared, recommended, alternative, mentioned.
- `tool_comparisons` plus tools, criteria and values tables; missing value is null and rendered as not verified.
  Indexes cover filters, reverse alternatives, article tools and comparison status. Rollback: drop values, criteria, comparison tools, comparisons, article_tools, alternatives, sources, profiles in that order; existing listings remain.
