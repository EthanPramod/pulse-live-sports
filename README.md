# Pulse

Pulse is a live NBA and NFL sports desk for scores, player box scores, team search, and a personal prop tracker.

## What it does

- Shows games for a selected local date, with league, live, upcoming, final, team search, and favorite filters.
- Refreshes scoreboard feeds every 30 seconds and surfaces connection health, last checked time, and feed-delay notices.
- Opens game details with the available player box score.
- Lets you save a prop line and optional American price that you entered yourself, then compare the line with live box-score progress.
- Saves preferences, favorites, and tracked props in this browser on this device.
- Supports dark/light appearance, adjustable zoom, keyboard navigation, and small screens.

## Data and odds

The current version reads the public ESPN score and box-score endpoints. This feed is external, may be delayed or unavailable, and is not a guaranteed commercial data service. Confirm data rights and use an appropriately licensed provider before offering Pulse commercially.

Pulse does not supply sportsbook prices, betting recommendations, or probability projections. Prices in the personal tracker are optional values entered by the user; the displayed implied probability is the raw American-odds conversion and does not remove the sportsbook margin.

## Run and deploy

This is a static site with no build step. Open `index.html` locally or serve the folder with a static web server. For Vercel, use the **Other** framework preset and the repository root as the output directory.

## Product limits

Saved data is local to one browser and does not sync between devices. The tracker follows the box score and does not estimate an eventual result. A production release needs a licensed live stats source, a licensed odds provider if book prices are shown, server-side caching and monitoring, and user accounts if cross-device sync is required.

## Attribution

Created collaboratively with OpenAI Codex.
