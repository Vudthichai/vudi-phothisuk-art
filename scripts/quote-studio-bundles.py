"""Read-only Prodigi v5 quotes. Run interactively with Python 3."""
import argparse
from collections import Counter
from decimal import Decimal, InvalidOperation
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

SIZES = ("GLOBAL-PAP-9X12", "GLOBAL-PAP-12X16")
VOLUMES = (1, 2, 5, 10, 20, 25, 50, 100, 250, 500, 1000, 5000, 10000)

def split_lines(sku, quantity, count):
    if not quantity:
        return []
    count = min(count, quantity)
    base, remainder = divmod(quantity, count)
    return [dict(catalogueVariantId=sku, quantity=base + (index < remainder))
            for index in range(count)]

def scenarios(volume):
    if not volume:
        for sku in SIZES:
            yield sku, 5, split_lines(sku, 5, 5)
        return
    small, large = SIZES
    for quantity in VOLUMES:
        for sku in SIZES:
            yield sku + ":one-line", quantity, split_lines(sku, quantity, 1)
            if quantity > 1:
                yield sku + ":multi-line", quantity, split_lines(sku, quantity, 5)
        if quantity >= 2:
            small_count = (quantity + 1) // 2
            large_count = quantity - small_count
            yield "mixed:two-lines", quantity, split_lines(small, small_count, 1) + split_lines(large, large_count, 1)
            if quantity >= 3:
                yield "mixed:multi-line", quantity, split_lines(small, small_count, 3) + split_lines(large, large_count, 2)

def quote_metrics(quote, items, quantity):
    costs = {}
    for field in ("items", "shipping", "tax", "total"):
        money = quote[field]
        amount = Decimal(money["amount"])
        if money["currency"] != "USD" or not amount.is_finite() or amount < 0:
            raise ValueError("Invalid USD costs")
        costs[field] = amount
    if costs["items"] + costs["shipping"] + costs["tax"] != costs["total"]:
        raise ValueError("Quote costs do not reconcile")
    requested, returned = Counter(), Counter()
    for line in items:
        requested[line["catalogueVariantId"]] += line["quantity"]
    for line in quote["lineItems"]:
        count = line["quantity"]
        if type(count) is not int or count < 1:
            raise ValueError("Invalid returned quantity")
        returned[line["catalogueVariantId"].upper()] += count
    if requested != returned:
        raise ValueError("Quote quantities differ from request")
    shipping = costs["shipping"]
    return dict(quantity=quantity, requestedLines=len(items),
                returnedLines=len(quote["lineItems"]), shipments=len(quote["shipments"]),
                shipmentDetails=[{field: shipment.get(field) for field in ("carrier", "service", "fulfillmentLocation", "itemIds")}
                                 for shipment in quote["shipments"]],
                manufacturingUSD=str(costs["items"]), shippingUSD=str(shipping),
                supplierTaxUSD=str(costs["tax"]), totalUSD=str(costs["total"]),
                perPrintUSD=format(costs["total"] / quantity, ".4f"),
                shippingDeltaFromFlatUSD=str(shipping - Decimal("12.85")))

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--volume", action="store_true", help="Run the full volume and mixed-size matrix.")
    args = parser.parse_args()
    key = getpass.getpass("Prodigi live API key: ").strip()
    if not key.startswith("live_"):
        sys.exit("Use the unmodified live dashboard key beginning with live_.")
    failures = 0
    first_shipping_changes = {}
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    for street, city, state, zip_code in DESTINATIONS:
        address = dict(line1=street, townOrCity=city, stateOrCounty=state,
                       postalOrZipCode=zip_code, countryCode="US")
        for scenario, quantity, items in scenarios(args.volume):
            body = dict(shippingAddress=address, shippingMethod="standard", currencyCode="USD",
                        items=items)
            request = urllib.request.Request(
                "https://api.prodigi.com/v5/quotes/order",
                data=json.dumps(body).encode(), method="POST",
                headers={"X-API-Key": key, "Content-Type": "application/json"},
            )
            try:
                with opener.open(request, timeout=25) as response:
                    quote = json.load(response)["data"]
                    lines = quote["lineItems"]
                    shipments = quote["shipments"]
                    if not isinstance(lines, list) or not isinstance(shipments, list):
                        raise ValueError("Unexpected shipment or quote lines")
                    fields = {name: quote.get(name) for name in ("items", "shipping", "tax", "total")}
                    fields["lines"] = [{k: line.get(k) for k in ("id", "catalogueVariantId", "quantity", "unitPrice", "lineTotal")} for line in lines]
                    fields["shipments"] = [{k: shipment.get(k) for k in ("carrier", "service", "fulfillmentLocation", "itemIds")} for shipment in shipments]
                    if args.volume:
                        fields = quote_metrics(quote, items, quantity)
                        if Decimal(fields["shippingDeltaFromFlatUSD"]):
                            first_shipping_changes.setdefault((state, zip_code, scenario), fields)
                    print(state, zip_code, scenario, quantity, response.status, json.dumps(fields), flush=True)
            except urllib.error.HTTPError as error:
                print(state, zip_code, scenario, quantity, "HTTP", error.code, flush=True)
                if error.code in (401, 403, 429):
                    sys.exit("Stopped on an authentication, authorization or rate-limit response.")
                failures += 1
            except (OSError, ValueError, KeyError, TypeError, AttributeError, InvalidOperation):
                print(state, zip_code, scenario, quantity, "Could not verify quote response", flush=True)
                failures += 1
    if args.volume:
        for (state, zip_code, scenario), fields in first_shipping_changes.items():
            print("FIRST OBSERVED SHIPPING CHANGE", state, zip_code, scenario,
                  fields["quantity"], fields["shippingUSD"])
        print(f"Unverified requests: {failures}. HTTP errors alone do not establish a quantity limit.")
    return failures != 0

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

if __name__ == "__main__":
    try:
        sys.exit(main())
    except (KeyboardInterrupt, EOFError, getpass.GetPassWarning):
        sys.exit("Cancelled or unable to prompt privately.")
