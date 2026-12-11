# IndexNow

The canonical host is `vudiphothisukart.com`. The public proof is served at
`/cbf53fde5c2c49b08a7a7cc29614b176.txt`. This key is deliberately public.
The integration sends JSON batches to `https://api.indexnow.org/indexnow`.
See the [IndexNow protocol](https://www.indexnow.org/documentation).

## Automatic notifications

The sitemap and IndexNow manifest come from the same public route catalog.
The manifest holds only canonical paths, content hashes, and build identity.
The hashes use page metadata, structured data, meaningful main content, image
references, and the editorial sitemap date. They omit asset bundle names and
site-wide navigation. When replacing an image at the same URL, update the
affected page's editorial date or use a new asset URL so the revision changes.

Netlify's `deploy-succeeded` function reads the event's `payload` envelope
(`id`, `state: ready`, `context: production`, `branch: main`). It uses
the modern Request/Response runtime so Netlify initializes the uncached Blobs
endpoint for strong reads. The function checks that the deploy ID matches
the manifest currently served on the canonical host. A production-only job every 15 minutes
reconciles the live manifest and retries failures, including when the event
arrives before the new manifest is visible. The scheduler requires Netlify's
production context and checks the invocation deploy ID when provided. The
live manifest supplies the production branch and publication check. The jobs read the canonical
production site and never submit preview, dev, or private paths.

The first unapproved run records a baseline and sends nothing. Future runs
submit only new URLs, changed revisions and previously published URLs that have
left the sitemap. The state lives in the site-wide `indexnow-v1` Netlify Blobs
store. Conditional writes prevent overlapping jobs from submitting the same
batch. HTTP 200 and 202 record acceptance. Errors leave the previous inventory
intact. Transient failures back off for at least 15 minutes, other rejections
for six hours, and `Retry-After` can extend the interval. Logs include deploy
ID, batch size, HTTP status, and outcome. A transport timeout or crash after
remote acceptance but before the state write can cause a later replay.
IndexNow acceptance does not guarantee crawling or indexing.

## One-time initial submission

1. After the reviewed release is live, confirm `/build-info.json` matches
   the released commit. Fetch the root proof file and the canonical sitemap
   over HTTPS. Confirm the proof contains exactly the supplied key (a final
   newline is fine) and verify that the inventory is the intended set.
2. With approval still unset, confirm Netlify logs `outcome: baseline` and
   the expected page count. This run should make no IndexNow request.
3. Obtain explicit approval to send the initial sitemap batch. Then set
   `INDEXNOW_INITIAL_SUBMISSION=true` for the production Functions environment
   only. Publish a regular production build if needed for the variable to take
   effect. A deploy event or the scheduled job will send the current inventory
   after independently verifying the public proof.
4. Check the Netlify function logs for `outcome: accepted`, `initial: true`,
   the expected count, and HTTP 200 or 202. Remove the approval variable after
   confirmation. A persisted flag prevents repeating the initial batch even if
   the variable stays set. Preserve the Blobs state when rebuilding or rolling
   back. Do not delete it to retry an ambiguous submission.

Testing: `npm run build && npm run test:indexnow`. The tests use an in-memory
store and mock network responses. A separate test runs both handlers through
the installed Blobs SDK with a simulated uncached backend and checks the
HTTP conditional-write headers, conflict response, and approved 55-URL batch. Checkout and its Netlify function are
independent of this integration.
