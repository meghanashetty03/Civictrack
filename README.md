# CivicTrack

CivicTrack is a responsive civic issue reporting and accountability prototype configured for five selected Mangaluru wards. It uses the supplied GeoJSON outlines and may retain simulated sample records for demonstration, but simulated records are hidden from the public complaint list and excluded from scores and trends. New citizen reports drive the current displayed counts and scores. The app is not connected to Mangaluru City Corporation.

The website opens on a public welcome page with the CivicTrack tagline and Mangaluru, Karnataka label. **Explore Mangaluru** opens a focused, full-screen city map; **View ward leaderboard** opens a focused leaderboard. These views hide the dashboard sidebars and have a **← Welcome** control. **Sign in** offers Citizen and Ward Authority choices; these labels use the existing citizen and officer authentication flows. The Overview and role-specific dashboard navigation remain available in the signed-in app. The welcome page's two destination buttons use the title's dark green, while the account choices use the title-dot light green.

## The five wards

| Internal app ID | Official ward number | Display name |
|---:|---:|---|
| 1 | 1 | Surathkal (West) |
| 2 | 18 | Kavoor |
| 3 | 31 | Bejai |
| 4 | 48 | Kankanady-Valencia |
| 5 | 56 | Mangaladevi |

`public/mangaluru-5-wards.geojson` is the boundary file supplied for this project. The map joins the boundary feature to a ward by its `wardcode`; ward 48 is displayed as Kankanady-Valencia as requested. Ward selection is manual. The location button captures an incident point for the selected officer and never changes the selected ward. Coordinates can also be entered by hand.

## Run locally

```sh
npm install
npm start
```

Open <http://localhost:3000>. Node.js 24 or later is required. Without `DATABASE_URL`, the app uses local SQLite at `data/civictrack.sqlite`. With `DATABASE_URL`, it uses Supabase-hosted PostgreSQL. Photos are stored in Supabase Storage in the hosted database setup, and in the app's local state/database in demo mode. The app does not require ChatGPT sign-in.

## Supabase setup or upgrade

For a new Supabase database, run `supabase/migrations/20261117_init.sql` in the Supabase SQL Editor. To update an existing CivicTrack database, run **only** `supabase/migrations/20261205_mangaluru_five_wards.sql`. This is an additive/update migration: it keeps complaint, user, verification and status history rows; keeps existing officer account credentials and IDs; and hides any extra historic wards instead of deleting them. It clears coordinates only from records marked as simulated.

After the migration, confirm that there is one existing ward officer for each internal ward ID 1–5. The app keeps the existing officer account and password for each ward and labels the account for its new ward. Officers can only change complaints assigned to their ward. Do not run `npm run seed` against a database with data you need: that demo seed script truncates existing records before inserting sample data.

## Reports and repair verification

Citizens choose a ward from the five options. The report's incident coordinates and optional landmark details are sent to that ward's officer, but coordinates do not auto-assign or override the ward. A report cannot be closed by an officer: only its original reporter can confirm the repair or send it back for more work. Status changes remain in the hash-chained audit log.

Guests and citizens can browse all live complaints and their status history. A signed-in ward officer receives complaint and audit details for their assigned ward only; the map and leaderboard remain citywide. The navigation has no separate “How it works” page, and the report button appears only on Overview. The leaderboard displays current scores without the scoring formula.

The public map, leaderboard and score trends show the five selected wards. The nightly score calculation runs in the local server process and catches up when the server restarts. A hosted deployment needs a configured scheduled trigger for unattended nightly scoring.

## Checks

```sh
npm test
npm run build
```

The build embeds the app and supplied ward GeoJSON in the Cloudflare Worker output under `dist/`. No real city service integration is configured.
