# Where to ski

A phone-first web app that tells you **where to ski in the French Alps within about 3 hours of Annecy, and on which day**. It ranks 61 resorts with a 0–100 powder score built from fresh snow, wind, visibility, avalanche risk, snow depth, open lifts and snow quality. It checks whether a nearby day would be clearly better, and can push alerts to your Android phone.

Live site: **https://echoplayer.github.io/ski-dashboard/**

Everything runs for free: GitHub Actions fetches the data on a schedule and GitHub Pages hosts the app. No server, and no API keys in the browser.

---

## Contents

1. [How it works](#how-it-works)
2. [Deploy it step by step](#deploy-it-step-by-step)
3. [Install it on your phone](#install-it-on-your-phone)
4. [Set up phone notifications](#set-up-phone-notifications)
5. [Change the score weights and the best-day threshold](#change-the-score-weights-and-the-best-day-threshold)
6. [Add or remove a resort](#add-or-remove-a-resort)
7. [Data sources](#data-sources)
8. [When something goes wrong](#when-something-goes-wrong)
9. [Working on the code](#working-on-the-code)

---

## How it works

```
 GitHub Actions, "Update ski data" (8 times a day, more often early morning)
 ┌───────────────────────────────────────────────────────────────────────┐
 │ 1. fetch    Open-Meteo forecasts (summit + base of each resort)       │
 │             ECMWF ensemble (forecast confidence)                      │
 │             Météo-France avalanche bulletins (one per massif)         │
 │             SkiRadar + open-piste (lifts open, resort snow depth)     │
 │             school and public holidays                                │
 │ 2. combine  our own rain/snow split, daily summaries, cross-checks    │
 │ 3. score    powder score per resort per day, recommendations,         │
 │             best-day suggestions                                      │
 │ 4. alert    ntfy push to your phone if a followed resort qualifies    │
 │ 5. publish  data → "data" branch;  app + data → GitHub Pages          │
 └───────────────────────────────────────────────────────────────────────┘
                     │
                     ▼
 The app (Svelte, installable): reads data/latest.json, shows the pick,
 the ranking, resort pages with charts, the map and the data status.
```

- **If a source fails**, the job keeps that source's last good data, marks it stale and carries on. The app shows how old every piece of data is, and turns amber or red when it gets old.
- **If Open-Meteo refuses a GitHub runner** (its free limit is per IP address, and runners share addresses), the job starts itself again on another runner, up to twice.
- **Forecasts are only downloaded** when a weather model has published a new run, which keeps well inside Open-Meteo's free limits.

Repository layout:

| Path | What it is |
|---|---|
| `config/scoring.yaml` | Score weights, curves, crowd penalties, best-day threshold, stale limits |
| `config/alerts.yaml` | Resorts you follow and alert thresholds |
| `config/pipeline.yaml` | Data settings (models, rain/snow split, schedule-related limits) |
| `resorts/resorts.yaml` | The resort list |
| `pipeline/` | The data job (Node.js) and its tests |
| `pipeline/scoring/score.mjs` | The scoring rules, shared by the data job and the app |
| `app/` | The web app (Svelte + Vite) |
| `.github/workflows/update.yml` | The scheduled job: fetch, score, alert, deploy |
| `.github/workflows/build-resorts.yml` | Builds a candidate resort list (run by hand) |
| `.github/workflows/probe.yml` | Calls every source once and saves the raw replies (diagnostics) |
| `.github/workflows/keepalive.yml` | Stops GitHub switching the schedule off after 60 days |

---

## Deploy it step by step

These steps rebuild the whole setup, for example in a new repository. If you are using the existing repository, it is already set up.

### 1. Get the code into a public GitHub repository

On github.com, create a new **public** repository and push this code to it. The repository must be public: GitHub Pages and unlimited Actions minutes are free only for public repositories. Your keys stay private as secrets.

### 2. Get a Météo-France API key (avalanche bulletins)

1. Create a free account at <https://portail-api.meteofrance.fr/>.
2. Find the **DonneesPubliquesBRA** API (avalanche bulletin) and subscribe to it.
3. Open its configuration page and choose **API Key** as the token type. Under **Duration**, enter `31536000` (one year, in seconds). Click **Generate Token** and copy the long key that starts with `eyJ`.
4. In your GitHub repository: **Settings → Secrets and variables → Actions → New repository secret**. Name it `METEOFRANCE_API_KEY` and paste the key as the value.

The key's expiry date appears in the app under **Data status**. You get a phone alert 30 days before it expires (see [notifications](#set-up-phone-notifications)).

### 3. Switch on GitHub Pages

**Settings → Pages → Build and deployment → Source: GitHub Actions.**

### 4. Run the first update

**Actions → Update ski data → Run workflow**. Tick "Download everything" for the first run. It takes about 2 minutes. When it is green, the site is live at `https://<your-user>.github.io/<repository>/`.

The schedule then runs by itself at 05:37, 06:37, 07:37, 08:37, 11:07, 14:07, 17:07 and 20:37 Paris time in winter. Cron runs in UTC, so from late March every run is one hour later in Paris time. GitHub sometimes starts scheduled runs a few minutes late, or skips one when it is busy. The app always shows the real age of the data.

Every push to `main` that changes the app, the pipeline, the config or the resort list also runs the job and redeploys.

---

## Install it on your phone

On Android, open the site in **Chrome**, then either tap **Install the app on this device** at the bottom of the page, or use Chrome's menu **⋮ → Add to home screen / Install app**.

Once installed:
- It opens full-screen from its own icon, like an app.
- It always fetches the latest data when you open it or switch back to it.
- With no signal, it still opens and shows the last saved conditions, with a clear "You are offline" note and the age of the data.
- New versions install themselves the next time you open it.

---

## Set up phone notifications

Alerts use [ntfy](https://ntfy.sh), which is free, needs no account, and uses no extra battery on Android.

1. **Pick a private topic name**, long and random, for example `ski-annecy-` followed by 20 random letters and digits. Anyone who knows the name can read or send messages to it, so keep it private.
2. **Phone:** install **ntfy** from the Play Store, tap **+** and subscribe to your topic name, with the server left as `ntfy.sh`.
3. **GitHub:** add a repository secret named `NTFY_TOPIC` with the topic name as its value (Settings → Secrets and variables → Actions).
4. **Test it:** Actions → Update ski data → Run workflow → tick **Send a test notification to the phone**.

### Choose what triggers an alert

Edit `config/alerts.yaml` on github.com (the pencil icon), then commit:

```yaml
follow:                     # resort ids (the id is in the resort page address: #/resort/<id>)
  - la-clusaz
  - flaine
fresh_snow_24h_cm: 20       # fell at the summit in the last 24 h
forecast_overnight_cm: 20   # forecast overnight before tomorrow or the day after
score_jump: 15              # a day's score rose this much in about a day…
score_jump_min_score: 60    # …and is now at least this
quiet_hours: ['22:00', '06:30']
```

- **Favourites:** these are saved per device. To alert on them, open **Data status** in the app, tap **Copy my favourites for alerts**, and paste the result over the `follow:` list. The page also links straight to the file on GitHub.
- **One notification per run at most,** combining everything that triggered, with the biggest snowfall first. Tapping it opens the resort in the app.
- **No repeats:** the same alert is never sent twice. What has been sent is remembered in `alerts-state.json` on the `data` branch.
- **Quiet hours:** alerts due at night wait for the first run after 06:30.
- **Data problems are alerted too:** the Météo-France key expiring soon or being rejected, forecast downloads failing for 12 hours, and any update that crashes.

---

## Change the score weights and the best-day threshold

Everything is in **`config/scoring.yaml`**, with comments. Edit it on github.com and commit. The site updates about 2 minutes later.

### How the score is made

Each factor is turned into a value from 0 to 1 by a curve, multiplied by its weight, and the results are added up. Weights are scaled to add up to 100.

| Factor | Default weight | What is measured for the ski day |
|---|---|---|
| `fresh_snow` | 30 | Snow at the summit, weighted by when it fell: overnight ×1.0, the day before ×0.6, 2 days before ×0.4, 3 days before ×0.2, falling 09:00–13:00 on the day ×0.5 |
| `wind` | 15 | Strongest gust at the summit 09:00–16:00, taking the highest of the model gust, the free-air wind × 1.3 and the avalanche forecasters' wind × 1.4 |
| `visibility` | 15 | 70% sunshine hours, 30% low/mid cloud, lowered when it snows during the day |
| `avalanche` | 15 | Météo-France level for the resort's upper altitude band (1 → 1.0 … 4 → 0.2, 5 → 0) |
| `snow_depth` | 10 | 70% top, 30% bottom: the resort's report, otherwise the bulletin, otherwise the model |
| `open_terrain` | 10 | % of lifts open; 0.7 when the resort does not publish lift status |
| `snow_quality` | 5 | Rain on the snow in the last 48 h, or a freezing level above mid-mountain |

The app shows this breakdown for every resort and day: tap a resort in the list, or open its page.

### Common changes

```yaml
weights:            # you ski mostly on piste? avalanche risk matters less, open terrain more:
  fresh_snow: 30
  avalanche: 5
  open_terrain: 20

fresh_snow:
  curve: [[0, 0], [5, 0.15], [10, 0.35], [20, 0.65], [30, 0.85], [40, 1]]   # cm → 0..1

wind:
  curve: [[25, 1], [40, 0.7], [60, 0.3], [80, 0]]    # km/h → 0..1
```

### The best-day suggestion

```yaml
best_day:
  days_either_side: 2            # compare with up to 2 days before and after
  top_resorts_compared: 3        # a day's value = average of its 3 best day scores
  threshold: 10                  # suggest another day only if it is this much better…
  threshold_low_confidence: 20   # …or this much when that day's forecast is uncertain
  never_suggest_from_avalanche_level: 4

crowds:                          # points taken off when comparing days
  weekend_day: 5
  per_zone_on_holiday: 3         # school zones A, B, C
  public_holiday: 5
  max_penalty: 15

confidence:                      # forecast confidence by days ahead, lowered when the
  by_lead_day: {0: high, 1: high, 2: medium, 3: medium, 4: low, 5: low, 6: low}
  ensemble_spread_cm: 15         # ensemble members disagree by more than this…
  model_disagreement_cm: 10      # …or the models disagree by more than this
```

- A day that beats yours by the normal threshold but has an uncertain forecast still gets a tentative note ("may be better, but its forecast is uncertain").
- With favourites or filters on, the app redoes the comparison using only those resorts.

---

## Add or remove a resort

The list is **`resorts/resorts.yaml`**. Each entry looks like this:

```yaml
- id: la-clusaz                    # unique, lower case, used in addresses and alerts.yaml
  name: La Clusaz
  area: Aravis                     # linked ski area (for grouping and filters)
  massif: {id: 2, name: Aravis}    # Météo-France avalanche massif
  drive: {minutes: 41, km: 31}     # rough road time from Annecy, no traffic
  village: {lat: 45.90417, lon: 6.42306, alt: 1100}
  summit: {lat: 45.89664, lon: 6.50152, alt: 2476}   # where the top weather is read: highest lift top
  base: {lat: 45.90377, lon: 6.42293, alt: 1028}     # where the bottom weather is read: lowest lift
  lifts: 33
  piste_km: 89                     # km of pistes (area_km: the whole linked area)
  links: {official: http://www.laclusaz.org, snow_report: http://www.laclusaz.org, skiradar: https://skiradar.fr/stations/la-clusaz}
  feeds: {skiradar: la-clusaz, openpiste: la-clusaz}   # ids in the two lift-status feeds
  includes: [Manigod]              # linked villages covered by this entry (optional)
```

**To remove a resort:** add `enabled: false` to its entry, or delete the entry.

**To add a resort**, the easy way:

1. **Actions → Build resort list → Run workflow.** About a minute later, the `bootstrap` branch contains `candidates.yaml`: every resort within the drive limit, with summit and base points already worked out from real lift positions, altitudes, the avalanche massif and the feed ids. `candidates.md` is a readable summary with warnings, such as summits that don't match the listed altitude.
2. Copy the resort's entry from `candidates.yaml` into `resorts/resorts.yaml` and commit.

By hand: copy an existing entry and change the values. Summit and base coordinates should sit on the top and bottom lift stations. Altitudes in metres. Massif ids: 1 Chablais, 2 Aravis, 3 Mont-Blanc, 4 Bauges, 5 Beaufortain, 6 Haute-Tarentaise, 7 Chartreuse, 8 Belledonne, 9 Maurienne, 10 Vanoise, 11 Haute-Maurienne, 12 Grandes Rousses, 13 Thabor, 14 Vercors, 15 Oisans, 16 Pelvoux, 18 Dévoluy.

To change how far the list reaches, edit `max_drive_minutes` in `config/pipeline.yaml` before running "Build resort list".

---

## Data sources

| Source | Used for | Terms | Notes |
|---|---|---|---|
| [Open-Meteo](https://open-meteo.com) | Hourly forecasts at each summit and base (Météo-France AROME/ARPEGE for the first ~4.5 days, ECMWF after), freezing level (DWD ICON), ECMWF ensemble for confidence | Free for non-commercial use, CC BY 4.0, limits per IP | Open-Meteo adjusts temperature to the altitude but not the rain/snow split, so the job splits precipitation itself. Checked against Météo-France's measured 25–30 cm on 20 Dec 2026, this gave 29–33 cm, against 5–17 cm from the raw model snowfall. |
| [Météo-France avalanche bulletins](https://portail-api.meteofrance.fr/) (BRA) | Avalanche level by altitude, 2-day outlook, snow depth by altitude, measured fresh snow, forecasters' wind | Licence Ouverte, free account + key | Issued about 16:00, valid the next day. Covers terrain away from marked, open pistes. |
| [SkiRadar](https://skiradar.fr) | Lifts and pistes open, resort-reported snow depth, resort details | Reuse with credit to skiradar.fr and a link | Comes from resorts' Lumiplan bulletins. |
| [open-piste](https://open-piste.raed.workers.dev) | Second lift-status source, per-lift lists | CC BY 4.0 | Also from Lumiplan, so it catches a broken feed rather than a resort's own error. |
| [Ministère de l'Éducation nationale](https://data.education.gouv.fr/explore/dataset/fr-en-calendrier-scolaire/) | School holidays, zones A, B, C | Licence Ouverte 2.0 | |
| [calendrier.api.gouv.fr](https://calendrier.api.gouv.fr) | Public holidays | French government open API | |
| [OpenSkiData / OpenStreetMap](https://openskidata.org) | Lift positions for summit and base points (resort list builder only) | ODbL | |
| OpenStreetMap tiles | Map background | ODbL, © OpenStreetMap contributors | |

**Known gaps:**
- **No lift status** from either feed for the Portes du Soleil resorts (Avoriaz, Morzine, Les Gets, Châtel), Les Houches, Combloux, Montgenèvre, Villard-de-Lans, La Grave and a few small resorts. Their open-terrain value assumes a typical day, and their cards say so.
- **Snow depth:** model snow depth is only a last resort. The resort's report is used first, then the avalanche bulletin's depth at that altitude.
- **Language:** the app is in English. Bulletin texts are shown in French, as published.

---

## When something goes wrong

**Start with the Data status page in the app** (tap "Updated … ago"). It shows each source's state and when it last worked.

| What you see | What to do |
|---|---|
| "Updated" turns amber/red, or the banner says the update may have stopped | Look at **Actions** on GitHub. If scheduled runs stopped, open **Update ski data** and click **Enable workflow** if offered. The keep-alive job normally prevents this. |
| Avalanche levels missing, "Météo-France rejected the API key" | Generate a new key (step 2 of deployment) and replace the `METEOFRANCE_API_KEY` secret. |
| Weather forecast "failed" several runs in a row | Usually Open-Meteo refusing busy GitHub IP addresses. The job already retries on another runner; it normally clears within a few runs. If it persists for days, a free Cloudflare Worker can act as a proxy (Open-Meteo recommends this for shared hosts). |
| A resort's lifts show "not published" | That resort is not in either lift feed. Nothing to fix; the score uses a neutral value. |
| No phone alerts | Check the `NTFY_TOPIC` secret matches the topic in the ntfy app exactly, then run the workflow with **Send a test notification**. The Data status page lists recent alerts and any sending error. |

The raw output of every run is on the **`data` branch**: `report.md` is a readable summary of sources and resorts, `latest.json` is what the app reads.

---

## Working on the code

You need Node.js 22.

```bash
npm ci          # install
npm test        # 19 tests on real saved replies and hand-made cases

# Run the data job (needs the internet; the avalanche part needs the key):
METEOFRANCE_API_KEY=... node pipeline/run.mjs out prev

# Re-score without downloading, from the published data:
git fetch origin data && git worktree add prev data
OFFLINE=1 node pipeline/run.mjs out prev

# Run the app locally with that data:
mkdir -p app/public/data && cp -r out/latest.json out/status.json out/resorts app/public/data/
npm run dev     # http://localhost:5173
```

Useful settings for the data job:
- `FORCE_REFRESH=1` downloads everything even if unchanged.
- `TEST_ALERT=1` with `NTFY_TOPIC=...` sends a test notification.

App structure: `app/src/App.svelte` handles the screens (list, map, resort page, status). The components are in `app/src/components/`. The app uses `pipeline/scoring/score.mjs` directly, so the browser and the data job always score the same way.

---

Weather data by [Open-Meteo.com](https://open-meteo.com) (CC BY 4.0). Avalanche bulletins by Météo-France (Licence Ouverte). Resort reports via [skiradar.fr](https://skiradar.fr) and open-piste (CC BY 4.0, from Lumiplan). School calendar by the Ministère de l'Éducation nationale (Licence Ouverte). Map and lift data © OpenStreetMap contributors (ODbL), OpenSkiData.
