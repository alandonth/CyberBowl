# CyberBowl

CyberBowl is a mobile-first, 8-bit arcade football card game. It is an installable PWA backed by one Cloudflare Worker and a D1 database. This folder is the source project to open in VS Code, initialize as a Git repository, and push to your GitHub account.

## Open and push the local project

1. Extract the `CyberBowl` folder and open that folder in VS Code.
2. In the integrated terminal, run `git init -b main`, `git add .`, and `git commit -m "Initial CyberBowl game"`.
3. Create an empty GitHub repository, then follow GitHub's instructions to add it as `origin` and push `main`.

The included `AGENTS.md` gives Codex project-specific guidance when you open this folder.

## Run locally

1. Install Node.js, then run `npm install`.
2. Run `npm run db:migrate:local` to create the local D1 table.
3. Run `npm run dev` and open the local URL Wrangler prints.

## Deploy the multiplayer game

GitHub stores the code; the Worker and D1 host the shared game. GitHub Pages alone cannot run the multiplayer API.

1. Install Wrangler and sign in with `npx wrangler login`.
2. Run `npm run db:create`.
3. Copy the database ID Wrangler returns into `wrangler.toml`, replacing the example UUID under `[[d1_databases]]`.
4. Run `npm run db:migrate:remote`.
5. Run `npm run deploy`. Wrangler prints the HTTPS `workers.dev` URL. Share that URL and a match code with the other player.

After code changes, push them to GitHub and run `npm run deploy` again to publish the update.

## What's implemented

- Create a two-player match and join with a five-character code; guest names require no account.
- Select one of the city teams and two of three example power cards.
- Secret 20-second play selection, with automatic picks if the timer expires.
- The supplied 4×4 defense/offense matchup table and the exact six-sided blue, red, yellow, and passing die faces.
- Shared server-generated dice results, so both players see the same roll and outcome.
- First downs, four downs, touchdowns, safeties, field goals, punts, quarters, and a scoreboard.
- Add to a phone's home screen from the browser menu.

The UI uses original 8-bit-inspired styling and city names. It does not use NFL logos. Play results refresh between devices about once per second.

## Current limits

The three example power cards (Run Stuffed, QB Sack, and Big Catch) are available to every team. Team-specific power sets, overtime, a friends list, and push notifications are not included yet.
