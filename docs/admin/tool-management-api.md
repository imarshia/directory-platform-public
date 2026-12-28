# Tool management API

All routes require existing admin session/role and mutation guards.

- `GET|PUT /api/admin/tools/:id/profile`
- `GET|POST /api/admin/tools/:id/sources`, `DELETE .../sources/:sourceId`
- `GET|POST /api/admin/tools/:id/alternatives`, `PUT|DELETE .../alternatives/:alternativeId`
- `GET|PUT /api/admin/articles/:id/tools`
- `GET|POST /api/admin/tool-comparisons`, `PUT|DELETE /api/admin/tool-comparisons/:id`

Strict Zod inputs reject unknown fields, invalid enums and non-https/credential URLs. Referenced records must be tools/articles as appropriate. Duplicate alternative returns 409; self-alternative 400. Future Figma screens: tool profile form, source list, alternative picker/order, article relation picker, comparison matrix, stale-review queue. No final UI was designed here.
