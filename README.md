# Pulse

Pulse is a live NBA and NFL sports desk for scores, player box scores, team search, and a personal prop tracker.

## What it does

- Shows games for a selected local date, with league, live, upcoming, final, team search, and favorite filters.
- Refreshes score feeds every 30 seconds and surfaces feed health, the most recent check, and delay notices.
- Opens game details with the player box score available from the feed.
- Lets users save a prop line and optional American price that they entered, then compare the line with live box-score progress.
- Saves preferences, favorites, and tracked props in this browser on this device.
- Supports dark/light appearance, adjustable zoom, keyboard navigation, and small screens.

## Data and odds

The site reads the public ESPN score and box-score endpoints. Vercel API routes provide short edge caching and validate league, date, and game identifiers. When previewed on a static local server, the browser falls back to the same public feed. Data can be delayed or unavailable, and this is not a guaranteed commercial data service. Confirm data rights and use an appropriately licensed provider before offering Pulse commercially.

Pulse does not supply sportsbook prices, betting recommendations, or probability projections. Prices in the personal tracker are optional values entered by the user; the displayed implied probability is the raw American-odds conversion and does not remove the sportsbook margin.

## Run and deploy

Open `index.html` locally or serve the folder with a static web server. Vercel runs the `api/` functions automatically. No build step or API secret is currently required. Use the **Other** framework preset and the repository root as the output directory.

## Product limits

Saved data is local to one browser and does not sync between devices. The tracker follows the box score and does not estimate an eventual result. A production release needs a licensed live stats source, a licensed odds provider if book prices are shown, monitoring for provider failures, and user accounts if cross-device sync is required.

## Attribution

Created collaboratively with OpenAI Codex.
