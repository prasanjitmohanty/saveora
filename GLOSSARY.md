# Deal Discovery

The platform helps UK consumers discover retailer offers that qualify as worthwhile deals.

## Language

**Retailer Offer**:
A purchasable offer for a **Product** from one retailer, with its own price, stock, purchase conditions, and delivery availability.

**Deal**:
A qualification on a **Retailer Offer** that meets a category-specific value threshold based on verified relative and absolute savings. A comparison price must have a traceable source and timestamp; without that evidence, show the current price without a savings claim.

**Product**:
A distinct item or variant that may be available through multiple **Retailer Offers**. Treat offers as the same **Product** only when stable identifiers and compatible variant attributes establish an exact match; title similarity alone is insufficient.

**Coupon Code**:
A code and eligibility condition attached to a **Retailer Offer** that a shopper must enter or apply to receive a promotion, distinct from a reduction already reflected in the displayed price.

**Bundle**:
A **Retailer Offer** whose purchase combines multiple products or quantities as one purchasable unit.

**Retailer Cashback**:
A retailer-funded amount returned to a shopper under stated eligibility and redemption terms, distinct from an immediate price reduction.

**Affiliate Disclosure**:
A notice that the platform may earn commission when a shopper follows an affiliate link.

**Affiliate Link**:
A retailer-bound URL associated with a **Retailer Offer** and affiliate program that attributes a shopper's purchase to the platform's affiliate relationship.

**Direct Retailer Link**:
A retailer-bound URL that does not attribute a shopper's purchase to an affiliate relationship.

**Affiliate Click**:
An anonymous record of a shopper following an **Affiliate Link**, associated with its **Retailer Offer**, retailer, network, and time.

**Affiliate Commission**:
A commission attributed by an affiliate network to a shopper's purchase; it may be pending, approved, or reversed.

**Confirmed Affiliate Earnings**:
Approved **Affiliate Commissions** after later reversals have been subtracted.

**Price Observation**:
A price recorded for a **Retailer Offer** at a particular time, together with the source that provided it.

**Comparison Price**:
An earlier price a **Retailer Offer**'s current price is compared with to claim a saving. It counts as evidence only when it comes from the platform's own **Price Observations** of that offer or from an **Editor**'s record of its source and observation time; a retailer- or feed-supplied "was" or RRP price alone never does.

**Verified Saving**:
The difference between a **Comparison Price** with traceable evidence and a current price observed within the last 24 hours, in pounds and as a percentage of the comparison price.

**Deal Rule**:
A **Category**'s minimum relative and absolute **Verified Saving** for a **Deal**, calibrated from pilot-feed data and approved by the platform owner. A subcategory without its own rule uses its parent's; a **Category** with neither has no **Deals**.

**Stale Offer**:
A **Retailer Offer** that has not been revalidated within 24 hours. It is excluded from active deal discovery and may remain visible only as explicitly unverified.

**Expired Offer**:
A **Retailer Offer** that its source reports as expired or unavailable and that is no longer presented as active.

**Merchant Reliability**:
How consistently a retailer's **Retailer Offers** pass the platform's checks: the share of its published or held-back offers that are published, still supplied and verified within the last 24 hours. One input to the recommended order of **Deals**; commission never is.

**Category**:
A node in the platform's controlled taxonomy (for example Technology › Phones) that organises **Products**; partner category labels are mapped into it rather than shown directly.

**Delivery Region**:
One of the four UK nations (England, Scotland, Wales, Northern Ireland) to which a **Retailer Offer** can be delivered. For each, an offer's source states that it delivers there, that it doesn't, or nothing (unknown); unknown is never treated as either.
_Avoid_: Location (the platform never infers where a shopper is)

**Delivered Total**:
A **Retailer Offer**'s item price (or its price with a counted **Coupon Code**) plus its delivery charge to the **Delivery Region** a shopper chose. Shown only when the offer is known to deliver there and the charge is stated; it never affects **Deal** status, **Verified Saving** or ranking.

**Editor**:
A staff member authorised to create, correct, and publish **Products** and **Retailer Offers**. Only Editors can publish; shoppers cannot submit offers.
_Avoid_: Admin, moderator

**Manual Offer**:
A **Retailer Offer** entered by an **Editor** rather than supplied by a feed. It must name its source and carry an expiry or recheck date before publication.

**Publication State**:
Whether a **Retailer Offer** is a draft, published (shown to shoppers), or unpublished (withdrawn from shoppers).

**Audit Trail**:
The append-only record of which **Editor** changed a **Product** or **Retailer Offer**, what changed, and when.

**Feed Source**:
A registered supply of **Retailer Offers** from an affiliate network's product feed (or a fixture standing in for one), with its own mappings to retailers and **Categories**. Its offers are imported, not entered by an **Editor**.
_Avoid_: Feed, integration, connector

**Import Run**:
One attempt to bring a **Feed Source**'s current data into the catalog, recording which **Retailer Offers** it created, updated or left unchanged, and which source records it rejected and why.
_Avoid_: Sync, job, batch

**Operator**:
A staff member authorised to inspect **Import Runs** and pause or resume **Feed Sources**, without editing **Products** or **Retailer Offers**.
_Avoid_: Admin
