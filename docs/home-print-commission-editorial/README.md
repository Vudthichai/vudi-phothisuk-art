# Homepage and Available Art editorial refinement

Dedicated branch: `feat/home-print-commission-editorial`, based on main `69e5cde`. Independent of open PR #127 (`forest40-studio-promotion`) and its financial safety audit. No commerce, catalog, promo, checkout, AR, analytics, certificate, or collection-page implementation changes.

## Implemented

- Preserve the signature, “Make some art today.” opening, Mother Nature component/photographs/controls, and accompanying Forest & Flowers narrative.
- Condense Oceans and Regal homepage features into Selected Collections, using unchanged authentic painting images and the same destination pages.
- Add “Bring a little nature home.” with the existing approved Mother Nature room mockup, complete authentic Studio Print designs for Mother Nature, Ethereal Bloom and Tiger Lily, centralized $45/$95 size pricing, an Explore Studio Editions link and framing disclaimer.
- Add “Something uniquely yours.” with residential, commercial and personal commission copy and a functional email invitation; no fixed prices or timelines.
- Organize the artist introduction, preserve its MSAT monogram plus existing footer branding, retain artist/contact links and the unchanged official Spotify component/Open in Spotify link.
- Add Studio Editions directly to shared desktop/mobile navigation.
- Move the unchanged StudioEditions listing before originals on Available Art. Add small category jump links so original paintings and earlier collections remain easy to reach. Preserve original ordering and prices.

## Opening-night photographs — source files still needed

All six images were visually reviewed in the chat. The message references Mac Photos paths under `/private/var/folders/...`; those files are not present in this Linux cloud workspace, attachments, `/tmp` or `/mnt/data`. Do not extract screen previews or generate substitute images.

| Photograph | Visual assessment | Selection |
| --- | --- | --- |
| 2687.jpeg | Stronger atmosphere view: readable room depth, visitors in conversation; excess ceiling can be cropped. | Supporting atmosphere |
| IMG_9253.jpeg | Mother Nature shirt is prominent, with the displayed paintings small in the background. | Omit from compact homepage feature |
| IMG_9602.jpeg | Busy, tightly framed conversation dominated by foreground clothing and partial subjects; limited artwork visibility. | Omit |
| IMG_9251.jpeg | Crowd and distant wall art, but ceiling dominates and the foreground is crowded/cut off. | Omit in favor of 2687 |
| IMG_5242.jpeg | Clear Dragon Lily and well-lit attendees; more posed than atmospheric. | Reserve third option |
| IMG_9241.jpeg | Strong clear 75 Leaves composition, people and the botanical setting. | Primary artwork/context image |

These filename/image associations must be checked against the originals on receipt. Proposed initial feature: IMG_9241 plus 2687, keeping the homepage compact. No relationship, purchase, or endorsement is inferred from the attendees pictured.

`HomeExhibition` renders only when at least two authentic photographs are configured. Its manifest is deliberately empty while originals are inaccessible; the current preview omits the feature rather than showing the Field Day exterior, empty frames or invented photographs.

Once the original JPEGs are uploaded as files/ZIP, run:

```sh
python tools/images/prepare-opening-night.py --source /workspace/path-to-original-jpegs
```

The tool preserves byte-identical copies of all six originals outside Git at `/workspace/forest-opening-night-originals`, with hashes. Only selected optimized WebP derivatives are published; EXIF orientation and embedded ICC profiles are handled, with a ceiling-only crop for the atmosphere shot. No generated pixels, crowd/artwork editing, exposure changes or artificial sharpening. Review derivatives before committing. Original masters are never copied into public assets.

## Validation

- 47 relevant homepage, navigation, original-art listings, Studio and Spotify tests passed.
- TypeScript/production build, SEO checks and all 15 COA routes passed.
- Browser checks at 1440, 768, 390 and 320px: preserved opening, both print prices, three approved print images, no public promotion copy, mobile Studio navigation/closing behavior, prints before originals, no horizontal overflow and no initial Spotify requests. No AR asset requests during homepage browsing.
- Screenshots and numeric checks: `/workspace/previews/home-print-commission-editorial/`.
- Existing source files under server, Netlify functions, AR, analytics, checkout, product pages, SEO, catalog data and dependencies have no changes.
- No additional Spotify development; playback restrictions remain Spotify-controlled.

## Review status

Draft PR and isolated HTTPS preview only. No production deployment or merge authorized. Opening-night photo ingestion is the outstanding asset-dependent work; keep the PR draft until original JPEGs are supplied and the exhibition feature is reviewed on desktop/mobile.
