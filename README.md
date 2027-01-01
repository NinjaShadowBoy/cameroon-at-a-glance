# Cameroon at a glance (prototype)

Cameroon's history as a flight through space: depth is time, today is in front of you and 1884 far behind it.
Three timelines sit side by side (bright, dark, grey; `positive`, `negative`, `neutral` in the code); swipe sideways to change. Bigger events are bigger and bend the grid.

## Run

    bun install
    bun run dev          # http://localhost:3000
    bun run collect      # fetch today's news, rebuild the data (run every 2-4 hours)
    bun run backfill     # historical import, one-off; finished downloads stay in data/raw
    bun run photos       # free-licence Wikimedia pictures; stops when throttled, run again to continue
    bun run review       # items waiting for a decision; then: bun run review approve|reject <id>
    bun test
    bun run generate     # static site in .output/public

## How it fits together

    pipeline/collect.ts   feeds in sources.json -> data/articles.json (obeys robots.txt, skips sites that refuse AI crawlers)
    pipeline/backfill.ts  Wikipedia, Wikidata, World Bank, OpenAlex, UCDP -> data/history.json
    pipeline/rules.ts     keyword lanes and the "hold for a person" list; the piece an AI classifier replaces
    pipeline/build.ts     groups articles into events, scores them -> public/data/events.json
    data/seed.json        60 major events, bilingual, chosen and scored with AI; not yet reviewed by a person
    pipeline/photos.ts    matches events to pictures (data/photo_articles.json), minus data/photo_skip.json;
                          data/photo_topics.json illustrates the rest by subject, captioned with what the picture really shows
    shared/themes.ts      the themes of the filter; data/themes.json corrects single events
    app/space/place.ts    where each event sits; world.ts draws it (Three.js, GSAP); shaders.ts stars, photo planets, lightning, grid
    app/components/SpaceTime.vue  gestures, labels, time rail

Stack: Nuxt 4 in Nuxt 5 compatibility mode, Nuxt UI, Three.js, GSAP, feedsmith, wtf_wikipedia. Nuxt asks for Node 22.22.3 or newer, so the scripts run it with Bun.

`data/raw/ucdp_ged_cameroon.csv` is the Cameroon part of UCDP GED 26.1 (CC BY 4.0) and is not downloaded by the scripts.

## Publishing

Every push to `main` runs the tests, builds the site and puts it on GitHub Pages (`.github/workflows/pages.yml`).
The site shows whatever `public/data/events.json` holds: run `collect` locally, then commit that file.

`data/history.json`, `data/articles.json` and `data/held.json` are not in the repo, because they contain unreviewed
accusations and press excerpts. In a fresh clone, run `bun run backfill` and `bun run collect` before rebuilding the data,
otherwise `build.ts` writes an almost empty timeline.

## Credits

Photos: Wikimedia Commons, credited on each event. Conflict data: UCDP GED 26.1 (CC BY 4.0). Projects: World Bank (CC BY 4.0).
Research: OpenAlex. Text: Wikipedia (CC BY-SA 4.0), Wikidata.

## Still to do

- Replace the keyword rules with an AI classifier and measure it on hand-labelled local articles.
- Get legal advice (France and Cameroon): see held topics in rules.ts.
- Headlines are shown as published, so a private person named in one is not filtered out yet.
- The site sends `noindex`; remove it in nuxt.config.ts when ready.
