# Studio Print launch checklist

This is the clean implementation from production commit `3060ae2`. The five
unsigned Studio Prints are Mother Nature, Ethereal Bloom, Tiger Lily, 75 Leaves,
and A Forest Forgotten. Prices and the catalog SKUs live in
[studio-catalog.json](../server/commerce/studio-catalog.json). Collector’s Editions
have no checkout mapping.

The reviewed order contains the address, one artwork/size, a quantity of one, and
itemized print, shipping, and tax amounts. The server only accepts configured
contiguous-U.S. state/ZIP pairs. It uses approved shipping rates and tax policy
rather than exposing a supplier quote as customer shipping. Before issuing the
Square link it verifies the selected Lustre 240gsm catalogue variant, master
availability, current Standard USD supplier quote, customer cap, and supplier
cap. A Square event must authenticate and independently match a completed,
unrefunded payment and the stored order to open one Prodigi draft. Fulfillment is a
separate operator action in the Prodigi dashboard. The application rechecks
payment, draft contents, approved cost and artwork access before preparing the
draft for dashboard submission. It never submits or edits supplier items.

## Setup, in order

1. Leave all deploys **off** while reviewing the code. The checked-in launch
   policy has the confirmed Square seller and location IDs and no approved
   destinations. Nothing can be purchased with the checked-in defaults.
2. Obtain the Production access token and active U.S. Square location ID from
   the existing Square Developer Console app. Obtain the corresponding seller’s
   merchant ID from Square. Confirm real payment processing is enabled at that
   location. Get the v5 live key from Prodigi’s live dashboard, prefix it with
   `live_` once, and confirm the billing method in Prodigi. The same provider key
   is used with the documented v4 Standard quote endpoint and the v5 order API.
3. The confirmed Square merchant ID and location ID are set in [studio-policy.json](../server/commerce/studio-policy.json).
   The configured private-test origin is [Deploy Preview #103](https://deploy-preview-103--vudi-phothisuk-art.netlify.app).
   Keep production bound to the existing website origin. Verify the existing **Production
   environment** Square webhook is set for `payment.created` and `payment.updated`
   at that approved origin plus `/api/studio-print/webhook`. Copy the signature
   key directly to Netlify. A live test uses Square’s production provider
   environment even though the website stays on a Deploy Preview. When
   separately approved for public launch, update the subscription to the exact
   production URL and use its current signature key. No Prodigi webhook is needed.
4. In **Netlify → Project configuration → Environment variables**, use
   **Functions → Deploy Previews** for the private test. Add no Production value
   until explicitly approved. Mark the five credential/key variables as secrets.

   | Variable | Value |
   | --- | --- |
   | `STUDIO_MODE` | Omit or use `off` while preparing. Use `live-test` only with explicit authorization, on the fixed preview. `live` is accepted only on a trusted production deploy and requires separate authorization. |
   | `SQUARE_ACCESS_TOKEN` | Production access token for the configured seller. |
   | `SQUARE_WEBHOOK_SIGNATURE_KEY` | Exact subscription’s signature key. |
   | `PRODIGI_API_KEY` | Live-issued key, with the `live_` prefix. |
   | `STUDIO_MASTER_KEY` | Generate with `openssl rand -hex 32`. Separate keys are derived for recipient encryption, artwork signing, and test invites. Keep this key stable for existing records, and separate between contexts. |
   | `STUDIO_ADMIN_TOKEN` | Generate independently with `openssl rand -hex 32`. Use from a trusted operator terminal. |

5. With `STUDIO_MODE=off`, invoke the authenticated, read-only `preflight` admin
   action below on Deploy Preview #103. No mode change or destination
   configuration is needed. It checks the Square seller and active
   USD location, both Prodigi SKU dimensions and paper, available U.S. Standard
   quote/currency and fulfillment countries, and the existence of all five
   verified private masters. This checks that webhook configuration is present. Authenticating an actual
   Square delivery remains a separate test. Do not paste keys or share invite links in chat or Git.
6. Review and record the actual approved shipping rates and landed supplier
   allowances for **each size** in each permitted ZIP. Have the applicable sales
   tax policy approved first, including whether shipping is taxable. The
   approved test policy contains only `PA-15024`, with $12.85 customer-paid
   shipping, 7% sales tax including shipping, and supplier allowances of $25.85
   and $26.85 for the two sizes. Each `destinations` entry has
   `shippingCents` and `approvedSupplierCents` maps containing `9x12` and
   `12x16`, a `taxBps` integer, and a boolean `taxShipping`. A quote issued
   for U.S. shipping is country-level; verify supported destinations and all-in
   supplier charges before approving their rules.

## Diagnose Prodigi authentication

Preflight uses two Prodigi versions. v5 calls `GET /v5/catalogue/variants/{sku}`
on `api.prodigi.com` with the complete live-prefixed key in `X-API-Key`. v4
calls `POST /v4.0/quotes` on that same live host with the prefix stripped from
the configured key. The v4 docs select live vs. sandbox by host. v5 selects it
by key prefix. Both calls are read-only for fulfillment purposes.

If you see a generic 502, select Deploy Preview #103 and the `studio-print`
function under Netlify **Cloud compute → Functions**. Filter for
`[studio-print provider]`. A catalogue rejection is logged as a v5 GET with
its catalog SKU. A quote rejection is logged as a v4 POST. The log contains
only the fixed endpoint, public SKU where applicable, and HTTP status. If v5
passes and v4 rejects, the key used by v4 needs separate verification with
Prodigi support. Keep credentials out of log excerpts and tickets.

## Operator commands and controlled test

Run in Bash. Enter the approved preview URL without its trailing slash, then
paste the admin token at the hidden prompt.

```bash
read -r -p 'Studio Print origin: ' STUDIO_ORIGIN
read -r -s -p 'Studio Print admin token: ' STUDIO_OPERATOR_TOKEN
printf '\n'
studio_admin() {
  printf 'header = "Authorization: Bearer %s"\n' "$STUDIO_OPERATOR_TOKEN" |
    curl --config - --fail-with-body -sS "$STUDIO_ORIGIN/api/studio-print/admin" \
      -H 'Content-Type: application/json' --data "$1"
}
studio_admin '{"action":"preflight"}' | jq -e '
  if (.artwork | length == 5 and all(.[]; .ready == true)) then .artwork
  else error("Expected five ready private artwork masters") end
'
```

- Verify the configured provider results and private files first. If any SKU,
  cost, download, or currency is unsupported, leave checkout off. Receipt and
  paid webhook behavior require a real authorized checkout. Draft URL fetch,
  draft cost response, and approval/submit behavior require a real provider
  draft. Delivery and tracking require actual fulfillment.
- With separate permission to test a card, request
  `studio_admin '{"action":"test-invite"}'`. Privately open
  `/studio-editions/mother-nature/#studio-test=<invite>` on the approved preview.
  The browser removes the fragment and keeps the invite in memory. Use your
  approved address. The mode allows one Mother Nature 9 × 12 print at $45, with
  a **$65 customer total cap** and **$35 supplier cap**. An atomic test claim
  allows one reviewed order per test run, and retries of that order reuse the
  Square idempotency key. Reconcile an uncertain link in Square before trying
  again. An issued Square link can outlive a site pause or browser review, so
  deactivate it in Square if the test is abandoned.
- Use `studio_admin '{"action":"list"}'` to find the Square order ID. Run
  `view` with that ID to check the payment and linked draft.
- With authorization to prepare fulfillment, run
  `studio_admin '{"action":"prepare-dashboard","orderId":"<Square order ID>","confirm":"prepare-dashboard-fulfillment"}'`.
  This checks the order and gives the verified supplier amount and artwork
  expiry in Unix milliseconds. Compare the returned draft ID and total
  against Prodigi. A successful result is not a submission. With separate
  submission authorization, use **Send to production** on that existing draft
  in Prodigi. Do not issue a second submission if the outcome is unclear.
- Run `studio_admin '{"action":"refresh","orderId":"<Square order ID>"}'`
  after dashboard submission to store the live supplier status and tracking.
  `view` is read-only. A paused or held supplier order requires review before
  fulfillment. A local checkout pause does not stop a manual dashboard action.
  Reconcile issued Square links separately. For a paid missing draft, use
  `retry-draft` with the Square payment ID.
- Clear the local operator token with `unset STUDIO_OPERATOR_TOKEN STUDIO_ORIGIN`
  and close the test. Decide separately whether to enable the public store.

The existing private `studio-print-masters-sandbox` site-wide Blob store is
reused without copying, overwriting, or publishing the originals. The optional
local uploader `scripts/upload-studio-masters.mjs` is only for a missing original.
Supply a local `NETLIFY_SITE_ID` and short-lived `NETLIFY_AUTH_TOKEN` if needed;
these are not deployment variables. New drafts carry a stable, per-order
artwork URL backed by a 48-hour access lease. Dashboard preparation can extend that lease
without changing the URL, up to a hard deadline 30 days after creation. At
least 24 hours must remain when preparing a draft. For the recovered preview
draft only, preparation can reauthorize its exact, validly signed legacy URL
without changing Prodigi, within the same 30-day lifetime from signing.
These are operational windows, not a guarantee of Prodigi fetch timing.
Do not put a
whole-preview password in front of the webhook or signed artwork routes, as
Square and Prodigi must be able to reach them.

## Recover the controlled test draft

Draft `75431017083608576` has already had its line repaired. Use the read-only
`view` action and Prodigi GET first. The expected active item is
`75448401795763712`, one `GLOBAL-PAP-9X12` at a `$25.85 USD` supplier total.
Prodigi support ticket #392619 confirmed ignored items are neither fulfilled
nor billed, and draft artwork may show `NotYetDownloaded`. Once the updated
preview is deployed and verified, use the dashboard preparation action above
to restore its existing URL. Keep the preview and its artwork access active
until Prodigi has downloaded the file. The one-off script that added a replacement
and removed the damaged line has been retired. Keep the existing ignored line
for historical reconciliation.

Prodigi support confirmed that direct item edits now preserve product
configuration and pricing. For a separately authorized edit to a draft with an
intact SKU, use the [Prodigi v5 item PATCH endpoint](https://www.prodigi.com/print-api/docs/)
at `PATCH /v5/orders/{orderId}/items/{itemId}`. Read the draft before and after
the edit. Verify the same item ID, SKU, and product configuration, and reconcile
unit pricing and the recalculated totals against the authorized change. A draft
whose SKU is already missing requires provider reconciliation.

Studio Print dashboard preparation still requires the supplier quantity and
artwork to match the verified Square order. Renew the existing signed artwork
grant through dashboard preparation when applicable. Dashboard preparation
does not PATCH the supplier item or submit the draft.

## Local checks

```sh
npm ci
npm run test:studio
npm test
npm run build
npm run test:seo
npm run test:coa
npm run test:ar
npm audit
```

The integration suite stubs all provider calls and uses an in-memory Blob store.
It does not contact Square or Prodigi, mint live checkout links, or create orders.

## Contiguous-US production candidate

The approved Standard pass-through is $12.85. Production review and checkout
each verify the exact address, Standard shipping, one US/prodigi_us shipment,
and the verified supplier item amount using a Prodigi v5 quote. The production
allowances are $30 for 9 × 12 and $31 for 12 × 16, under the unchanged $35
global cap. Store the verified draft quote separately from this allowance and
from actual supplier costs. No post-submission tax variance triggers a retry.
Preview test settings remain independent.

The seller confirmed Pennsylvania as the only retail sales tax collection
state for direct online print sales. Verify the delivery address state and ZIP with
the U.S. Census Geocoder. For Pennsylvania resolve the delivery county and apply 6%,
7% for Allegheny County, or 8% for Philadelphia County, including shipping.
Unmatched addresses require review. Outside Pennsylvania the
configured policy collects no retail sales tax. Reassess before changing the
seller's registrations or nexus. Square calculates and verifies the amount
sent to its Orders API. No TaxJar account or credential is required.

One print per order remains in production. Buy 4, Get 1 Free bundles are
displayed as Coming Soon at $180 and $380. Five-print quote baselines are
$77.85 and $82.85, respectively, before any post-submit supplier tax.
Proposed landed allowances of $90 and $95 require separate approval and
are not active. Verify five separate artwork lines before enabling bundles.

## FOREST40 promotion

The code applies to one Studio Print in live checkout through the end of
December 31, 2026 Eastern time. New discounted Square links stop at midnight
Eastern on January 1, 2027. The server rechecks the promotion when a reviewed
order proceeds to Square. Size prices on the site remain $45 and $95.

Use the existing authenticated `studio_admin` helper with the **production**
origin and its admin token. Disable the promotion without redeploying with
`studio_admin '{"action":"promotion-disable"}'`. Confirm the response says
`"enabled":false`. Before the cutoff, `{"action":"promotion-enable"}` restores
it. This control does not stop regular checkout.

An already-issued Square payment link can remain payable after the promotion
closes. Use the authenticated `list` action to identify FOREST40 orders with
unpaid links and reconcile or deactivate those links in Square when a hard
cutoff is needed. A valid payment on an existing link is still verified and
fulfilled at the amount already quoted.

### Promotional contribution and donation reconciliation

FOREST40 requires at least $5 projected contribution after the Square fee
reserve, approved landed supplier allowance, and donation. Only the
75 Leaves 9 × 12 campaign combination uses a $1 floor. New links stop at the
campaign cutoff. An order keeps its saved $1 floor after the cutoff only when
Square verifies the payment as completed and its card payment timeline shows
capture before the cutoff. A late capture or missing capture timestamp uses
the $5 floor and may require manual review. Square's payment creation and
update timestamps do not establish capture time. Existing non-promotional
orders continue through their normal safeguards.

The Square fee reserve is 4.8% of the full card charge plus $0.30, rounded up.
It is a planning allowance, not a confirmed account ceiling. Supplier reserves
are $30 and $31, inclusive of any supplier tax. Dashboard preparation checks
the draft's USD item, shipping and tax breakdown against a fresh destination
quote and both allowances. It recalculates contribution and uses the larger of
the current reserve, the saved reserve, and verified Square processing fees
when available. A required hold means do not submit directly in Prodigi.
Compare the current draft, any final tax estimate, and available funds before
every manual submission. Quotes are estimates. Known post-submission tax has
exceeded a $0 tax quote in the past.

Use merchandise and customer shipping, minus processing fees and landed
supplier costs, as the donation basis. Exclude customer sales tax. Apply the
existing donation percentage to positive contribution and round up to a cent.
After shipping and settlement, use final statements, including the Prodigi
invoice, to reconcile the donation through the authenticated admin endpoint.
The recorded reconciliation does not pay a donation or change either provider.

```sh
studio_admin '{"action":"reconcile-promotion","confirm":"reconcile-settled-promotion","orderId":"<Square order ID>","settledSquareFeeCents":155,"finalSupplierInvoiceCents":2766}'
```

The cents above are examples. Use the actual settled amounts and verify the
order has no refund or dispute before recording. Reconcile later adjustments
against the statements and donation ledger manually. Do not remit based on
the projected amount or a draft supplier total.

## Multi-print cart readiness

The cart is opt-in with `STUDIO_CART_ENABLED=true` in Netlify production Functions. Leave the variable unset until authenticated supplier quotes and an end-to-end Square test are reviewed and activation is authorized. The existing single-print flow and previously issued links remain available independently. Leave the separate bundle gate off.

Run `python3 scripts/quote-studio-bundles.py --volume` in a trusted interactive terminal. It prompts privately for a Prodigi live key and sends only read-only Standard quote requests. Check the quantity returned for each SKU and the shipment count, carrier, and lab. Repeated same-size lines model distinct artwork items without sending artwork. An HTTP rejection or a changed shipping rate at one sampled quantity alone does not establish a provider limit.

The cart charges $12.85 once only when Prodigi confirms the exact SKU totals in one domestic Standard shipment from `prodigi_us` at that rate. Prodigi v5 quote line IDs are local to the quote and link to shipment item IDs. The checkout accepts grouped or separate quote rows only when quantity and unit price reconcile per SKU and the parcel references every quote row. Artwork binds to the saved cart and is verified against the private artwork URL, SKU, and quantity on the draft. Launch with a provisional consumer threshold of 10 prints per cart. Larger or unquotable carts go to bulk inquiry. The threshold is an operating policy, not a provider limit, and does not prove $12.85 shipping for any volume. The cart has no fixed $150 customer or $35 supplier cap. Its projected landed allowance is the verified unit production cost times quantity, plus the single shipping charge, plus a 10% supplier tax reserve. Review that reserve against actual landed costs before activating. The promotion floor applies per print on each artwork and size line, and the existing exception is restricted to eligible captures. Customer sales tax is excluded from revenue.

An operator prepares a paid cart with the existing authenticated `prepare-dashboard` action. Include `confirm: "prepare-dashboard-fulfillment"`, `confirmFunds: "verified-available-funds"`, and `availableFundsCents` verified independently. Verify the draft in Prodigi before manual submission. After shipping or completion, use `reconcile-cart` with `confirm: "reconcile-settled-cart"`, `settledSquareFeeCents`, `finalSupplierInvoiceCents`, and `actualLineCosts` in the saved cart line order (artwork ID and then size), as integer cents. Include all landed supplier charges in the invoice total. Shared costs and the settled processing fee are allocated deterministically and donations are recalculated on realized contribution.

The product page describes the confirmed 240gsm lustre stock and unframed presentation. Confirm these SKUs' ink set, printing method and rolled packaging by destination and package size before adding those claims.

### Regal Studio Print master staging

The supplier mappings for Sahara, Navy, and Carnations are recorded in
`server/commerce/regal-pending-masters.json`. Each 4,687 × 6,249 JPEG is
used for 9 × 12 (`GLOBAL-PAP-9X12`) and 12 × 16 (`GLOBAL-PAP-12X16`).
Use the supplied JPEGs byte for byte. The storefront WebPs are display
derivatives only.

From the checkout of the Regal review branch, set `NETLIFY_SITE_ID` to the
production site's Project ID and provide `NETLIFY_AUTH_TOKEN` through a private
shell prompt. Run:

```sh
node scripts/upload-studio-masters.mjs "/absolute/path/to/private/Regal JPEGs" --regal
```

The uploader verifies all three files before writing, stores by artwork and
checksum in the existing private Blob store, and reads each file back to verify
the stored bytes. The Regal manifest registers the private artwork by checksum. The server
requires `STUDIO_REGAL_ENABLED=true` in live Production before it accepts
Regal reviews or creates payment links. Uploading these files alone cannot open checkout.


After the approved release is deployed, keep `STUDIO_REGAL_ENABLED` unset
and run the production preflight from a trusted terminal:

```sh
python3 - <<'PYTHON'
import getpass
import json
import urllib.error
import urllib.request

token = getpass.getpass("Studio admin token: ")
request = urllib.request.Request(
    "https://vudiphothisukart.com/api/studio-print/admin",
    data=b'{"action":"preflight-regal"}',
    headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"},
)
try:
    response = urllib.request.urlopen(request, timeout=60)
except urllib.error.HTTPError as error:
    response = error
with response:
    result = json.load(response)
    print("HTTP", response.status)
    print(json.dumps(result, indent=2))
    if response.status != 200 or not result.get("ok") or len(result.get("checks", [])) != 6:
        raise SystemExit(1)
PYTHON
```

This action reads the private artwork without returning bytes or asset URLs, validates the
Prodigi catalogue variants and Standard quote for a Pennsylvania destination, and calls
Square's calculation endpoint without creating an order or payment link. Verify all six
rows before requesting activation. The code rejects FOREST40 on any order containing
a Regal print, including mixed carts.
