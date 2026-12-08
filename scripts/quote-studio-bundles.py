"""Read-only Prodigi v5 quotes. Run interactively with Python 3."""
import getpass
import json
import sys
import urllib.error
import urllib.request
import warnings

warnings.simplefilter("error", getpass.GetPassWarning)
DESTINATIONS = (
    ("4141 Fifth Avenue", "Pittsburgh", "PA", "15213"),
    ("111 South Michigan Avenue", "Chicago", "IL", "60603"),
    ("1717 North Harwood Street", "Dallas", "TX", "75201"),
    ("111 South Grand Avenue", "Los Angeles", "CA", "90012"),
)

def main():
    key = getpass.getpass("Prodigi live API key: ").strip()
    if not key.startswith("live_"):
        sys.exit("Use the unmodified live dashboard key beginning with live_.")
    failures = 0
    for street, city, state, zip_code in DESTINATIONS:
        address = dict(line1=street, townOrCity=city, stateOrCounty=state,
                       postalOrZipCode=zip_code, countryCode="US")
        for sku in ("GLOBAL-PAP-9X12", "GLOBAL-PAP-12X16"):
            body = dict(shippingAddress=address, shippingMethod="standard", currencyCode="USD",
                        items=[dict(catalogueVariantId=sku, quantity=1) for _ in range(5)])
            request = urllib.request.Request(
                "https://api.prodigi.com/v5/quotes/order",
                data=json.dumps(body).encode(), method="POST",
                headers={"X-API-Key": key, "Content-Type": "application/json"},
            )
            try:
                with urllib.request.build_opener(NoRedirect()).open(request, timeout=25) as response:
                    quote = json.load(response)["data"]
                    lines = quote["lineItems"]
                    shipments = quote["shipments"]
                    if not isinstance(lines, list) or not isinstance(shipments, list):
                        raise ValueError("Unexpected shipment or quote lines")
                    fields = {name: quote.get(name) for name in ("items", "shipping", "tax", "total")}
                    fields["lines"] = [{k: line.get(k) for k in ("id", "catalogueVariantId", "quantity", "unitPrice", "lineTotal")} for line in lines]
                    fields["shipments"] = [{k: shipment.get(k) for k in ("carrier", "service", "fulfillmentLocation", "itemIds")} for shipment in shipments]
                    print(state, zip_code, sku, response.status, json.dumps(fields), flush=True)
            except urllib.error.HTTPError as error:
                print(state, zip_code, sku, "HTTP", error.code, flush=True)
                failures += 1
            except (OSError, ValueError, KeyError, TypeError, AttributeError):
                print(state, zip_code, sku, "Could not verify quote response", flush=True)
                failures += 1
    return failures != 0

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

if __name__ == "__main__":
    try:
        sys.exit(main())
    except (KeyboardInterrupt, EOFError, getpass.GetPassWarning):
        sys.exit("Cancelled or unable to prompt privately.")
