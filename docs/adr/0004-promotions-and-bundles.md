# Promotions never change Deal status, and a Bundle is a Product with contents

Coupon Codes, Retailer Cashback and Bundles must not be confused with an immediate, evidenced price reduction. Deal status therefore stays based only on the price evidence of ADR 0003: a Coupon Code's saving counts only when the source states the code, its reduction and where it was stated, every shopper can use it (anything but an explicit "everyone" is restricted), the price and code were checked within 24 hours, the price meets any minimum spend, and — when the price already includes a reduction — the source explicitly says the code combines with it; a counted coupon is then shown as a separately labelled "price with code X" (plus a combined saving against a Deal's comparison price), but it never makes an offer a Deal, changes its Verified Saving or affects ranking. Retailer Cashback is never taken off a price or counted in any saving. A Bundle's purchasable unit is recorded as a Product whose `bundle_items` list the Products and quantities it includes, so its Retailer Offers are compared only with offers for the same Bundle and their own Price Observations, and are listed on their items' Product pages apart from those items' comparison.

## Considered Options

- Letting a counted coupon contribute to Deal qualification ("Deal with code X"): rejected for now. Deal Rules are to be calibrated on pilot-feed price drops, we only observe a source's claim about a code rather than a checkout accepting it, and codes change or fail silently. Adding it later is additive: the coupon saving is already computed separately (`assessOfferPromotions`).
- Treating an unstated stackability or eligibility as permissive: rejected; unknown terms are shown as "Not stated" and never counted.
- Attaching Bundle contents to an offer of one of its items: rejected; the Bundle would sit in that item's comparison table and invite comparison with single-item prices.

## Consequences

- A Retailer Offer carries at most one Coupon Code and one Retailer Cashback (`retailer_offers.coupon` / `cashback`, JSON with the source's stated terms). Their evidence time is the offer's last check (an Import Run's fetch or an Editor's save), so a coupon stops counting when the offer goes unchecked for 24 hours.
- Bundles don't nest, and a Product included in a Bundle can't become one. An imported Bundle is held until every item it lists is a Product in the catalog; contents a source states differently from the Product's are flagged for match review.
