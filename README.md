# The Old Light

Light from a star 25 light-years away left it 25 years ago. The Old Light takes a date that matters, such as a birth, a wedding or a move, and finds the real star whose light set out around then and is arriving tonight. It also shows where to look for it from where you are standing.

It works the other way too. **Earth's echo** takes any star and shows which moment of Earth's history is arriving there now, what the sky looks like from that star, and how far our light has spread.

A hobby, non-commercial project. Static site, works offline, no accounts, no tracking.

## Run it

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # type-check, build to dist/, generate the offline service worker
npm run preview      # serve dist/ locally
npm run demo:match   # print sample matches from Mumbai in the terminal
```

The processed data (`public/data/*.json`, `public/img/milkyway.jpg`) is committed, so a fresh clone builds without downloading anything.

## Deploy

- **Vercel:** import the GitHub repo. `vercel.json` sets the build command, output folder and headers. Every push to `main` then redeploys.
- **GitHub Pages:** set Pages → Source to "GitHub Actions" in the repo's settings, then run the "Deploy to GitHub Pages" workflow by hand from the Actions tab.
- **Netlify:** connect the repo. `netlify.toml` sets the build command and headers.

The build uses a relative base, so it works from a domain root or a sub-path.

## How a date becomes a star

1. **Elapsed time = distance.** Both use the Julian year (365.25 days), which is how the light-year is defined. Light that left on 15 June 2001 has travelled exactly as many light-years as years have passed.
2. **Candidates** are stars within ±1 ly of that distance. If no naked-eye star is there, the window widens to ±2 ly, then binocular stars (to magnitude 9) are considered, and the app says so plainly.
3. **Ranking:** naked-eye first, then stars with a proper name, then brightness band (city / suburb / village / dark site), then up tonight from your location, then closeness to the day, then magnitude. The star whose light left closest to the day itself is always offered as an alternative, marked "Closest to the day".
4. **Stars in one system** (α Centauri A and B, for example) count as one. Saved moments never share a star or a system.

### Precision: as exact as the measurements allow

A distance error of 0.1 light-year is about five weeks of light travel. The app works out each star's own uncertainty and says exactly that much, no more:

| Distance source | Typical precision | Example |
|---|---|---|
| Gaia DR3 parallax (most stars fainter than mag ~5) | days to a few weeks | Lacaille 8760: ± 1 day |
| Hipparcos 2007 parallax (bright stars, too bright for Gaia) | weeks to months | Vega: ± 25 days |
| Akeson et al. 2021 (α Centauri) | ± 1 day | |
| Older catalogue distances | a year or more, labelled as estimated | |

Of the 610 naked-eye stars within 120 ly, 35 date to the day or week, 147 to within a few weeks, 177 to about a month, and the rest to a season or a few years.

The wording follows the precision. Examples: "in the week around 4 January 2014", "in late March 2010, three months before Meera was born", "within a month or two of the day you were married", "between 1998 and 2003".

Dates under about 2.3 years ago get a short explanation of where that light is now (past Neptune, beyond Voyager 1, in the Oort cloud) and when the nearest visible star's light from that day will arrive. Future dates are handled the same way.

## Earth's echo

Light takes as long to go as to come, so the light reaching a star today left Earth exactly one distance ago. Vega is 25.04 light-years away, so it is now receiving our light from early December 2001. The date carries the same margin as in the other direction.

- **Pick a star** by tapping it in the sky, tapping it in the light bubble, or searching ("tau Ceti", "61 Cygni", "HIP 70890").
- **The events** are a hand-written list of 227, from 1054 to 2025. 190 fall after 1880, with at least one for every year, and 99 are Indian. The panel shows the event nearest the date and its neighbours, and says whether each has passed the star, is arriving about now, or is still on its way. Your saved moments get the same treatment.
- **From the star:** the sky as it would look from there. Every star with a known distance is placed in 3D and seen again from the new position, with a new direction and brightness. The constellation figures are tied to their real stars, so they bend. The Sun is marked. From Alpha Centauri it is a magnitude 0.5 star in Cassiopeia, a well-known result the code reproduces.
- **How it sees us:** the Sun's brightness from there, the greatest gap between Earth and Sun, and the orbits of the inner planets at their true tilt, with Earth where it was on that date. Earth is only placed when the date is good to about six weeks.
- **Light bubble:** a map to scale of the star systems within 200 light-years, with a shell for any year since the 1820s and a dotted one for the first scheduled radio (KDKA, November 1920).

Limits: the view from a star uses only catalogue stars, so faint neighbours of that star are missing, and from stars hundreds of light-years away many are. Close companions of the chosen star are left out. Where a distance is too uncertain to name a year (Deneb, for example), the app says so.

## The sky

WebGL2, rendered from the real catalogue and the real time and place.

- **Positions:** J2000 catalogue positions are rotated to your horizon each frame using astronomy-engine's precession and nutation matrix. Atmospheric refraction (Bennett) lifts stars near the horizon.
- **Star colour:** B–V index → temperature (Ballesteros 2012) → Planckian locus (Kim et al.) → sRGB, then desaturated to the subtle colours the eye sees at night.
- **Brightness:** point size and intensity follow magnitude on a log scale. Roughly the 20 brightest stars get a soft halo.
- **Sky brightness model:** twilight (by sun altitude), light pollution (City ≈ Bortle 8–9 … Dark site ≈ Bortle 2) and moonlight are added as flux to give a limiting magnitude. Stars fade in brightest-first as twilight deepens. The city default shows the few dozen stars you'd really see from an Indian city rooftop.
- **Extinction:** Kasten–Young air mass with a haze coefficient that rises with pollution. Low stars dim and warm slightly.
- **Scintillation:** only below about 28° altitude, and barely.
- **Moon** at its real position and phase, with the bright limb facing the sun. It brightens the sky, and a half moon is enough to hide the Milky Way, as it does in reality.
- **Planets** (Mercury to Saturn) at their real positions and magnitudes.
- **Milky Way:** ESO's all-sky panorama, mapped through galactic coordinates. Its point stars were removed so they don't double up with the catalogue. It only appears under genuinely dark, moonless skies.
- A low skyline silhouette with compass labels, and a time scrubber marking sunset, darkness, dawn, and the chosen star's rise and set.
- **Performance:** stars are stored brightest-first, so weaker devices simply draw the first 3,500–7,000. The pixel ratio is capped. The view redraws at a low rate when reduced motion is on.

## Where to look

Directions use plain words and fist-widths at arm's length (one fist ≈ 10°). An example: "Low in the west, about a fist-width above the horizon, right now." Times are found by sampling the next 24 hours against the same sky-brightness model. So "after 9:05 pm" means when the star is actually visible from your sky, not just above the horizon. Rise, highest point and set come from astronomy-engine. Stars that are only up in daylight say when they return to the evening sky.

## Pointing your phone

On phones, "Point your phone at the sky" uses device orientation: absolute heading on Android, the compass heading after a permission tap on iOS. Compasses are noisy, so the heading is smoothed, the target cone is generous (12°), and a guide arrow says "Turn left, and raise the phone".

## Privacy and storage

Moments and settings live in `localStorage`. Every access is wrapped so private mode or a full quota never breaks the app. Use **Export** and **Import** (JSON) to move them between devices. Location stays on the device. Nothing is sent anywhere.

## Testing and screenshot URLs

URL parameters set the scene for one visit and are never saved:
`?place=Mumbai&t=2026-12-17T16:00:00Z&sky=city|suburb|village|dark&az=180&alt=35&fov=90&panel=0&red=1&q=My birth|2001-06-15`.
For the other direction: `?echo=Vega&view=star|bubble&year=1969`.
Add `&card=preview` with `q` or `echo` to show the share card on screen instead of downloading it.

## Rebuilding the data (optional)

The Gaia archive cuts results at 50,000 rows without an error, so keep the queries below that size.

```bash
# HYG v4.1 (~34 MB)
curl -L -o data/raw/hygdata_v41.csv https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv

# Hipparcos new reduction parallaxes, from the ESA Gaia archive (TAP)
curl -o data/raw/hip2.csv --data-urlencode REQUEST=doQuery --data-urlencode LANG=ADQL --data-urlencode FORMAT=csv \
  --data-urlencode "QUERY=SELECT hip, plx, e_plx FROM public.hipparcos_newreduction WHERE plx > 15 OR (plx > 0 AND hp_mag < 7.1)" \
  https://gea.esac.esa.int/tap-server/tap/sync

# Gaia DR3 parallaxes for Hipparcos stars
curl -o data/raw/gaia_hip.csv --data-urlencode REQUEST=doQuery --data-urlencode LANG=ADQL --data-urlencode FORMAT=csv \
  --data-urlencode "QUERY=SELECT n.original_ext_source_id AS hip, g.parallax, g.parallax_error, g.ruwe, g.radial_velocity, g.phot_g_mean_mag FROM gaiadr3.hipparcos2_best_neighbour AS n JOIN gaiadr3.gaia_source AS g ON g.source_id = n.source_id WHERE g.parallax > 15 OR (g.parallax > 0 AND g.phot_g_mean_mag < 7.1)" \
  https://gea.esac.esa.int/tap-server/tap/sync

# Constellation lines (d3-celestial)
mkdir -p data/raw/ext && curl -L -o data/raw/ext/lines.json https://raw.githubusercontent.com/ofrohn/d3-celestial/master/data/constellations.lines.json

npm run build:data   # → public/data/stars.json (~1.4 MB), public/data/lines.json
npm run check:events   # compare the dates in public/data/events.json with Wikipedia
```

For each star, the build keeps whichever measured parallax is more precise. Gaia values are used only when RUWE < 1.4. Members of a multiple system share their system's best distance.

## Project layout

```
scripts/build-stars.mjs   HYG + Gaia + Hipparcos → public/data/stars.json
scripts/build-lines.mjs   constellation figures → public/data/lines.json
scripts/check-events.mjs  checks event dates against Wikipedia (development only)
public/data/events.json   the hand-written events
scripts/gen-sw.mjs        post-build offline service worker
scripts/demo-match.ts     terminal check of the matcher
src/engine/               catalogue, matching, precision and story copy, "where to look"
src/sky/                  WebGL renderer, shaders, sky-brightness model, colour, overlay
src/app/                  sky view and gestures, light bubble, storage, phone pointing, share card
src/data/cities.ts        offline city list (India + world) with time zones
src/main.ts               the page: panel, results, moments, time scrubber, settings
```

## Credits

- Star data: [HYG Database v4.1](https://github.com/astronexus/HYG-Database), David Nash / astronexus, **CC BY-SA 4.0**.
- Parallaxes: ESA [Gaia](https://www.cosmos.esa.int/gaia) DR3 (ESA/Gaia/DPAC, **CC BY-SA 3.0 IGO**). Hipparcos new reduction, van Leeuwen 2007 (via the ESA Gaia archive). α Centauri: Akeson et al. 2021, AJ 162, 14.
- Constellation lines: [d3-celestial](https://github.com/ofrohn/d3-celestial), © Olaf Frohn, **BSD-3-Clause**.
- Milky Way: [ESO/S. Brunier, eso0932a](https://www.eso.org/public/images/eso0932a/), **CC BY 4.0**. Downscaled, with point stars and a planet removed.
- Astronomy: [astronomy-engine](https://github.com/cosinekitty/astronomy), Don Cross, **MIT**.
- Fonts: Newsreader (Production Type) and IBM Plex Sans and Mono, **SIL OFL 1.1**, bundled via Fontsource.

Because the star data is CC BY-SA, the derived `public/data/stars.json` is shared under CC BY-SA 4.0 as well.
