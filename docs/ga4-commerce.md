# GA4 Studio Editions review and setup

The website retains explicit opt-in, production-only collection, Global Privacy Control and Do Not Track. Advertising settings stay denied. Browser events include `view_item`, `select_print_size`, `begin_checkout`, `coa_record_open`, `ar_launch`, `ar_camera_start`, and `ar_target_found`. Camera and target events come from the embedded viewer. The payload uses public artwork IDs and contains no certificate references or camera media.

## Google Analytics setup

1. Open **Admin → Data streams**, select the existing website stream, and verify its Measurement ID is `G-0S3J4CK8RP`.
2. In that stream, open **Measurement Protocol API secrets**, review Google's terms if shown, and create a secret named **Studio Editions webhook**. Keep the value in a password manager.
3. Validate the purchase schema before enabling it. From the repository root in macOS Zsh, run the following. The script prints only HTTP status, validation codes, or a pass message. It submits a mock fixture exclusively to Google's debug endpoint, which does not record transactions.

   ```zsh
   (
     read -rs 'ga4_secret?GA4 Measurement Protocol secret: '
     printf '\n'
     printf '%s\n' "$ga4_secret" | node scripts/validate-ga4-purchase.mjs
   )
   ```

4. After explicit deployment approval, set `GA4_MEASUREMENT_PROTOCOL_SECRET` in Netlify with **Functions** scope and **Production** context only. Mark it secret. Without it, the server skips purchase reporting and checkout remains available. Do not put the secret in Vite variables.
5. GA4 recognizes the standard commerce events and item fields. To report on custom certificate or AR events, filter by event name and optionally register the event-scoped `artwork_id` custom dimension. Keep real-time and purchase checks for an approved real order.

## Campaign URLs

Use the following exact source and medium pairs with `utm_campaign=forest-flowers-2026`. City campaigns can use `forest-flowers-2026-pittsburgh` or `forest-flowers-2026-philadelphia`. Additional cities require deliberate additions to the allowlist.

| Channel | Source | Medium |
| --- | --- | --- |
| Instagram | `instagram` | `social` |
| TikTok | `tiktok` | `social` |
| General email | `email` | `email` |
| Gallery or collector outreach | `gallery-outreach` or `collector-outreach` | `email` |
| Exhibition QR | `exhibition` | `qr` |
| Affiliate | `affiliate` | `referral` |
| Retail partner | `retail-partner` | `referral` |

Only legacy outreach accepts its existing bounded `gallery-NNN` or `outreach-NNN` content tags. Use these for shared campaign placements. Do not assign them to individual recipients. New channels do not accept content tags. Campaign attribution for a purchase relies on GA4 joining the consented client and session identifiers. Verify the resulting attribution in GA4 before relying on it for campaign reports.

## Delivery and consent limits

Purchase data comes from the verified Square order. GA4 receives merchandise value, shipping, tax, currency, public catalog fields, a hashed order transaction ID, and GA pseudonymous client and session IDs. Checkout, payment callbacks, and fulfillment can continue when analytics is unavailable.

Order analytics context is eligible for up to 24 hours. Browser withdrawal attempts to revoke its opaque token on the server and retries on later page activity if the request fails. A withdrawal received after Google has accepted the event cannot recall it. If a browser goes offline, server-side withdrawal takes effect when the browser can deliver it. Analytics identifiers in the internal order record remain subject to the order store's retention policy even after delivery eligibility expires.

A conditional Blob claim allows one Google delivery attempt per verified order. A timeout or ambiguous response keeps the claim and is not retried. This favors avoiding duplicate reporting. Google accepting an HTTP request does not establish that the event appeared in reports.
