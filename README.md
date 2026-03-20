# March Madness Survivor Pool Tracker

A lightweight Node-powered web app for running a March Madness survivor pool. The app proxies the official NCAA men's tournament scoreboard feed, limits pick choices to teams that are still alive, warns when an entrant re-uses a team, supports buy-back submissions, and keeps a grouped master list with automatic win/loss coloring.

## Run locally

```bash
npm start
```

Open <http://localhost:3000>.

## Test with bundled mock data

The live NCAA endpoint may reject requests from some restricted environments. To preview the app anyway, run:

```bash
USE_MOCK_DATA=1 npm start
```

## Features

- Pulls live tournament choices from the official NCAA scoreboard endpoint pattern at `https://data.ncaa.com/casablanca/scoreboard/basketball-men/d1/YYYY/MM/DD/scoreboard.json`.
- Only shows teams that have not been eliminated from the NCAA tournament.
- Lets users build a preview list on the right before they submit picks.
- Supports buy-back entries.
- Keeps a browser-local master list grouped by entrant.
- Automatically colors each saved pick green, red, or neutral based on the latest tournament result.
- Warns before submission if an entrant tries to use a team they already picked in an earlier entry.
