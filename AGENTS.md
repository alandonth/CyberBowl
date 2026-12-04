# CyberBowl project notes

- Keep the product name `CyberBowl` in UI, PWA metadata, package and deployment configuration.
- Maintain the mobile-first retro 8-bit arcade visual style and generous touch targets.
- The Cloudflare Worker in `worker/index.js` owns the game rules, match state, timer handling, and shared dice rolls. Keep authoritative outcomes on the server.
- `drizzle/` contains D1 migrations. Add a new migration for schema changes rather than rewriting an applied migration.
- `wrangler.toml` binds the D1 database as `DB`; replace its example database ID before remote migration or deploy.
- Keep guest names and invite codes as the only identity flow in this first version. Do not add accounts or a friends system without a product request.
- Only use the city names and power-card rules supplied for the game. Ask for missing team-specific card rules instead of inventing them.
- Do not add NFL team logos or branded artwork.
