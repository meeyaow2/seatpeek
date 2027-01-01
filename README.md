# Seatpeek

Get a peek before you take your seat.

A concert seating explorer for two moments: comparing sections before buying a ticket, and finding a section afterwards. It covers the Singapore Indoor Stadium and the National Stadium, with illustrative 3D views. It is an independent personal project, not an official venue map.

**Live site:** https://meeyaow2.github.io/seatpeek/

## Features

- Venue and event-layout picker. Permanent seating and event stages are separate data files.
- Side-by-side comparison of up to three sections, from the same or different layouts, with an illustrative picture of each and plain trade-offs. There is no "best seat" score.
- Saved sections, kept on the visitor's device.
- Links that restore the venue, layout, section, view and comparison. A link always shows the comparison it was sent with, never the recipient's saved one, which stays stored and can be brought back. Links from the first version still open.
- 3D detail is Auto by default: phones start lighter, and it steps down when measured frames stay slow. It waits until the picture is still and never steps back up. High, Balanced and Smoothest can be set by hand and are never overridden. Smoothest shows fewer people, chairs and lights.
- 3D overview, 2D seating plan and section view, with a small map showing where the camera is and looks.
- Section finder with optional row and seat notes, viewer height, seated or standing eye level, and people on or off. Concert mode makes the crowd stand but leaves your own posture alone.
- Normal and Concert modes. Motion can be paused and starts paused when the device asks for reduced motion.
- A 29-song EXO playlist through a visible YouTube player at the bottom right.
- Without WebGL, the seating plan and comparison still work.

## Run locally

No build step or dependency installation is required. From the repository root, run:

```sh
python3 -m http.server 8000 --directory dist
```

Open http://localhost:8000. Use an HTTP server rather than opening `index.html` directly, because the page loads JavaScript modules and data files.

With Node.js 22 installed, check the JavaScript and run the data and logic tests:

```sh
npm run check
```

The browser checks need [Playwright](https://playwright.dev) with Chromium, and optionally axe-core:

```sh
AXE=path/to/axe.min.js npm run test:browser
```

They replace YouTube with a stand-in player, so they do not show that real songs play.

## Deploy

GitHub Pages publishes the repository's `main` branch from `/ (root)`.

- Live URL: https://meeyaow2.github.io/seatpeek/
- The root `index.html` opens the application in `dist/`, preserving shared URL parameters.
- `.nojekyll` keeps the site static and prevents README-to-homepage generation.
- Changes pushed to `main` publish through GitHub's built-in Pages deployment.
- `.github/workflows/pages.yml` checks JavaScript and entry points only; it does not run a competing deployment.
- In Settings → Pages, keep Source set to **Deploy from a branch**, branch **main**, folder **/ (root)**.

The existing ChatGPT-hosted site is separate. The optional `vercel.json` supports static hosting on Vercel.

## Project structure

```text
dist/
  index.html             Page structure and accuracy notes
  style.css              Interface and responsive styles
  data/index.json        List of venues and layouts
  data/venues/           Permanent tiers, sections, facts and sources
  data/layouts/          One event's stage, floor, categories and sources
  js/model.js            Rules with no page code: links, comparison, descriptions
  js/plan.js             2D plan and small map (SVG)
  js/arena.js            3D arena, camera and preview pictures (Three.js)
  js/show.js             Stage screen artwork and simulated performers
  js/app.js              Page controls
  crowd.js               Detailed people near the camera
  tracks.js, playlist.js Playlist and YouTube player
  three.min.js           Vendored Three.js, fetched when a 3D view opens
  *.png / *.jpg          Supplied venue and concert reference images
tests/                   Data and logic tests, and browser checks
```

`sections.js`, `sections.json` and some reference images are kept from the first export and are not used.

## Add a venue or an event

No application code needs to change.

1. For a new venue, add `dist/data/venues/<id>.json` with `tiers` (rows, base height, rise), `sections` (`id`, `tier`, `outward` direction, `polygon` in plan units), `facts`, `sources` and `look`.
2. For each event, add `dist/data/layouts/<id>.json` with the `venue`, `stage` (outline, `main` point, `facing`, optional `runway`), floor `areas`, `closed` sections, ticket `categories` and `sources`.
3. List both in `dist/data/index.json`, with the same `name`, `kind` and `date` as the layout file. The picker adds the year, "past" or "Illustrative layout" itself. Then run `npm run check`.

Rules for the data:

- Mark each fact `verified`, `approximate` or `unknown`, and give every source a link or file, a check date and what it supports.
- Leave out what no source gives. The page then says "Not provided".
- Set `categoryStatus` to `documented` only when the plan prints the category clearly, otherwise `unverified`, which words categories, prices and restricted views as possible rather than certain. List sections whose number or category was worked out from context in `inferred`.
- Use `"kind": "illustrative"` for a made-up stage. It must not contain categories or prices.

## Accuracy and limits

- **Singapore Indoor Stadium.** Section outlines follow a supplied concert plan that is not to scale. EXhOrizon categories are unverified readings of a low-resolution image. For 208, 209, 214, 215, 218, 224, 227, 228, 233 and 234, the number and category are inferred. SUPER SHOW 9 categories and prices are printed clearly on its supplied plan.
- **National Stadium.** Section numbers and their order come from the venue operator's seat viewer. The bowl is redrawn as regular rings. Both stages are made up, because no organiser's plan was available, so there are no categories or prices.
- Heights, rows, chairs, people and stage dressing are estimated. There is no reliable scale, so Seatpeek gives no distances or angles in numbers.
- Section views are drawn from the middle of a section, never a seat. Row and seat entries are notes only.
- Accessible seating is not in the sources, so it is marked unknown.

The soundtrack follows a chosen playlist, not a verified Singapore setlist. MAMA uses the official **MAMA (Rearranged)** audio. YouTube controls embedding, ads, regional availability and autoplay. − and × hide the player in a small tab while the music continues, and reopening it does not restart the song. Only Stop ends playback. Moving to another browser tab pauses the music until you return.

## Credits and rights

Created by Amanda Teo as a personal design and AI-assisted development project. Independent and unaffiliated with the venue, event organiser, ticketing provider, EXO or SM Entertainment.

Three.js is distributed under its included MIT licence. Reference photographs, seating plans, logos, music and artist materials belong to their respective rights holders; their inclusion does not grant redistribution rights. Music is embedded through YouTube rather than downloaded or hosted here. Google Fonts and the YouTube player require internet access.

No blanket licence is granted for the project or third-party assets by this README.
