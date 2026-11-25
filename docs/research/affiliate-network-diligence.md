# Due-diligence decision record: first affiliate network and feed access

**Issue:** prasanjitmohanty/saveora#3, "Verify the first affiliate network and feed access"
**Status:** Pending account verification — no network has been approved or committed
**Evidence date:** 2026-11-25. Official primary sources only (network sites, publisher and developer docs, API specs).

> **Publicly documented capability is not account access or approval.** Nothing below shows that any advertiser has accepted Saveora, that a feed will be released to us, or that a given advertiser populates a given field. Marketing logos were not treated as advertiser availability. Anything not confirmed by an official source is marked **Not confirmed publicly**.

## 1. Scope reminder

- UK-only consumer deals site, free to shoppers. Affiliate commission is the only revenue.
- Launch categories: technology (phones, computers, TVs); home & garden (home appliances, tools); fashion (clothing, shoes, accessories). New items only.
- Platform needs: approved feeds only (no scraping), timestamped price observations with provenance, England/Scotland/Wales/Northern Ireland delivery availability, a first-party redirect to affiliate deep links, and pending/approved/reversed commission reconciliation.

## 2. Requirements checklist

Key: **Confirmed** = documented by an official source. **Partly** = documented with gaps. **NC** = Not confirmed publicly. Source IDs are listed in section 7.

| # | Requirement | Awin | CJ | impact.com |
|---|---|---|---|---|
| 1 | UK advertisers in each launch subcategory | **NC** [A1] | **NC** [C4] | **NC** [I4] |
| 2 | Advertiser directory exists | **Confirmed** (public UK directory page; entries are JS-rendered and were not reviewed) [A1] | **Partly** (Advertiser Lookup API, account-gated; no country field documented) [C4] | **Partly** (Programs and Marketplace APIs, account-gated) [I4][I6] |
| 3 | Feed format and how it is obtained | **Confirmed** (CSV download URL; feed list CSV; JSONL "Google format" via API) [A2][A3][A5] | **Confirmed** (GraphQL Product Feed API, streaming subscription; a "Publisher Product Export" file is mentioned but its format is NC) [C1] | **Confirmed** (Catalog API JSON; catalog file download and FTP locations) [I1] |
| 4 | Product identifiers (id, GTIN/EAN, MPN) | **Confirmed** [A4][A6] | **Confirmed** [C1] | **Confirmed** [I1] |
| 5 | Variant attributes (size, colour, group id) | **Confirmed** (fashion `size`, `colour`; Google-format `item_group_id`, `size`, `color`) [A4][A6] | **Partly** (`itemGroupId`, `size`, `color` documented as apparel-only) [C1] | **Confirmed** (`ItemGroupId`, `ParentSku`, `Size`, `Colors`) [I1] |
| 6 | Current price and currency | **Confirmed** [A4][A6] | **Confirmed** (price, sale price, currency per feed) [C1] | **Confirmed** [I1] |
| 7 | "Was" or RRP price | **Confirmed** (`rrp_price`, `product_price_old`, `saving`; Google `price` plus `sale_price`) [A4][A6] | **Confirmed** (`price` plus `salePrice`, with effective dates) [C1] | **Confirmed** (`OriginalPrice`, `DiscountPercentage`) [I1] |
| 8 | Stock and availability | **Confirmed** (`in_stock`, `stock_quantity`; Google `availability` enum) [A4][A6] | **Confirmed** (`availability`: IN_STOCK, OUT_OF_STOCK, PREORDER, BACKORDER) [C1] | **Confirmed** (`StockAvailability`) [I1] |
| 9 | Delivery cost | **Confirmed** (`delivery_cost`; Google `shipping.price`) [A4][A6] | **Confirmed** (`shipping.price`) [C1] | **Partly** (`ShippingRate`; no service or region detail) [I1] |
| 10 | Delivery regions (England, Scotland, Wales, NI) | **Partly** (free-text `delivery_restrictions`; Google `shipping.country` plus optional `region` or `postal_code`; UK-nation granularity NC) [A4][A6] | **Partly** (`serviceableAreas` as country codes; `shipping.region` and `postalCode`; UK-nation granularity NC) [C1] | **Partly** (catalog `ServiceAreas`, program `ShippingRegions`; country level only) [I1][I4] |
| 11 | Promotion and voucher data | **Confirmed** (Offers API covers promotions and voucher codes, including for non-joined advertisers; feed `promotext`) [A7] | **Partly** (Link Search documents `promotion-type`, `coupon-code`; Promotional Properties API not inspected) [C3] | **Confirmed** (Promotions API; Deals API; per-item `Promotions`) [I5] |
| 12 | Expiry and last-updated timestamps | **Partly** (legacy `valid_from`, `valid_to`, `last_updated`; Google `expiration_date`; per-feed "Last Imported" in the feed list; per-item timestamp in Google format NC) [A3][A4][A6] | **Confirmed** (per-product `lastUpdated`, `expirationDate`; per-feed `lastUpdated`) [C1] | **Partly** (`ExpirationDate` per item; catalog `DateLastUpdated`; Marketplace offer `LastUpdated`) [I1][I6] |
| 13 | Image, description, deep-link fields | **Confirmed** (`aw_deep_link`, `imgurl`, `desc`) [A4][A6] | **Confirmed** (`imageLink`, `description`, `link`, `linkCode`; tracking URL not shown in product fields) [C1] | **Confirmed** (`Url` is a partner-specific tracking URL; `ImageUrl`, `Description`) [I1] |
| 14 | Image and description usage permissions | **Partly** (Publisher Terms cl. 10.1 sublicence, see §3) [A8] | **NC** (API terms found do not address advertiser content) [C5] | **NC** |
| 15 | Per-advertiser approval and new-site requirements | **Partly** [A8][A9] | **NC** (only joined/notjoined relationship status documented) [C4] | **Partly** (new media properties must be verified; per-brand approval details NC) [I7][I3] |
| 16 | Deep-link creation | **Confirmed** (Link Builder API, single or batch of 100; `aw_deep_link` in feeds) [A10] | **Partly** (`allow-deep-linking` flag and `clickUrl` in Link Search; API to build an arbitrary deep link NC) [C3] | **Confirmed** (Tracking Links API with `DeepLink`, `AdId`, sub-IDs) [I2] |
| 17 | Link validation | **Partly** (advertiser-side accepted-domain check, "Awin Classic" only; no publisher validation API) [A11] | **NC** | **Partly** (`AllowsDeeplinking` and `DeeplinkDomains` allow a pre-check; no validation endpoint) [I4] |
| 18 | Click-level reporting | **NC** (aggregate performance reports only) [A12] | **NC** (Click Events API is not in the public docs index; commission records carry `clickDate`) [C1][C2] | **Confirmed** (Retrieve Click; ClickExport limited to 10 requests per day) [I8] |
| 19 | Transaction reporting with pending/approved/reversed states | **Confirmed** (`pending`, `approved`, `declined`, `deleted`) [A13] | **Confirmed** (`validationStatus`: PENDING, ACCEPTED, DECLINED, AUTOMATED; corrections arrive as delta records) [C2] | **Confirmed** (`State`: PENDING, APPROVED, REVERSED) [I9] |
| 20 | Stable ids for idempotent import | **Partly** (a by-ids endpoint exists; response field schema not captured) [A13] | **Confirmed** (`commissionId`, `orderId`, `originalActionId`; cursor `sinceCommissionId`) [C2] | **Confirmed** (Action `Id`, `Oid`; filter by last-updated `StartDate`/`EndDate`) [I9] |

## 3. Per-network findings

### Awin (first priority)

- **Coverage and directory.** A public UK Advertiser Directory page says it lets you "Browse the profiles of every advertiser on the network" [A1]. Its entries are JS-rendered and were not reviewed here. UK advertisers in our subcategories are **NC**.
- **Feed access.**
  - Feeds are downloaded as CSV through Toolbox > Create-a-Feed, which gives a URL with a data feed key. The key is not the Publisher API key [A2][A3].
  - A feed-list CSV carries Advertiser ID, Primary Region, Membership Status, Datafeed Format, Feed ID, Language, Vertical, Last Imported, Last Checked and product count. It lists feeds for joined advertisers and for advertisers that let you promote before you join [A3].
  - Awin recommends polling the feed list and downloading a feed only when "Last Imported" changes [A5].
  - Retail advertisers can supply feeds in Google Shopping format. These are retrieved as JSONL through `GET https://api.awin.com/publishers/{publisherId}/awinfeeds/download/{advertiserId}-retail-{locale}.jsonl` with a Bearer token [A6].
  - Feeds in the legacy format include only columns the advertiser filled in [A3].
- **Documented fields.**
  - Legacy standard format [A4]:
    - Identifiers: `product_id`, `ean`, `mpn`, `upc`, `isbn`, `model_number`.
    - Prices: `price`, `rrp_price`, `product_price_old`, `saving`, `currency`.
    - Stock and delivery: `in_stock`, `stock_quantity`, `delivery_cost`, `delivery_time`, `delivery_restrictions`, whose example text is "Not available in Northern Ireland".
    - Dates and condition: `valid_from`, `valid_to`, `last_updated`, `condition`.
    - Content and links: `promotional_text`, `deep_link`, `image_url`, `description`.
    - Fashion vertical: `size`, `material`, `pattern`, `suitable_for`.
    - `parent_product_id` is documented as the "Product ID of other bundled product(s)", so do not assume it is a variant key.
  - Google format [A6]:
    - Identifiers: `id`, `gtin`, `mpn`, `brand`, `identifier_exists`.
    - Variants: `item_group_id`, `size`, `size_system` (includes UK), `color`.
    - Prices and availability: `price`, `sale_price`, `sale_price_effective_date`, `availability`, `availability_date`, `expiration_date`.
    - Links and shipping: `aw_deep_link`, `link`, `shipping` (country, optional region or postal_code, price, handling and transit times).
    - Other: `condition`, `energy_efficiency_class`.
  - Awin's legacy field definitions say it does not validate GTIN or EAN [A4].
- **Content permissions.** The Awin Ltd Publisher Terms (2026, UK English) define "Advertiser Materials" as including images, text and data [A8].
  - Cl. 10.1 grants a revocable, non-exclusive, royalty-free sublicence to publish them "without modification" on the Publisher Service, "to the extent necessary to enable the Publisher to market the respective Advertiser", subject to Programme Terms.
  - Cl. 4.6 requires removal on request, and cl. 9.2.11 requires accurate reproduction.
  - Awin offers an image resize and caching service [A5]. Whether resizing, cropping or caching images or descriptions is permitted per advertiser is **NC**.
  - The sign-up page does not state whether storing price history is permitted. **NC**.
- **Approval.**
  - Application is submitted via the Awin application form. Acceptance is at Awin's sole discretion, and a refundable sign-up deposit may be required (cl. 1.2, 1.3, 7.1) [A8].
  - Each programme sets its own acceptance criteria [A9]. A publisher may market an advertiser only with that advertiser's continued approval (cl. 4.1) [A8].
  - Awin applies a "soft membership" rule: for advertisers with auto-join and a valid feed, a feed download is possible without joining, and sales via that feed are credited [A14]. This is not a substitute for approval.
  - Specific requirements for brand-new sites are **NC**. The Partner help centre section is "Coming soon" [A15].
- **Deep links.** `POST /publishers/{id}/linkbuilder/generate` takes `advertiserId`, optional `destinationUrl`, click parameters `clickref` to `clickref6`, and `shorten`. It supports batches of up to 100 and returns `url`. Some advertisers disallow the link builder [A10]. Whether a first-party redirect in front of an Awin link is allowed is **NC**; this must be checked against Programme Terms.
- **Reporting.**
  - Transactions are listed with `GET /publishers/{id}/transactions/`. Status filters are `pending`, `approved`, `declined`, `deleted`. Date types are `transaction`, `validation`, `amendment`. The maximum range is 31 days. `clickRef` is returned, so our own click id can be carried [A13].
  - Aggregate advertiser, campaign and creative performance reports exist [A12].
  - Rate limits: 20 calls per minute on the legacy API [A16].
  - **Not captured:** the transaction response field schema, including the id field name.

### CJ (second priority)

- **Coverage and directory.** The Advertiser Lookup API searches by name, URL or keyword and supports `joined` and `notjoined`. It returns category and language but no country field [C4]. Link Search accepts `targeted-country` [C3]. UK subcategory coverage is **NC**. The portal docs are served through a developer-portal login for key areas [C6].
- **Feed access.**
  - The GraphQL Product Feed API (`https://ads.api.cj.com/query`) supports a feed summary query (`productFeeds`: `adId`, `productCount`, `lastUpdated`, `advertiserCountry`, `currency`), product search (`shoppingProducts` with `gtin`, `serviceableAreas`, `availability`, `lowPrice`/`highPrice` arguments) and a streaming subscription for one feed at a time. Feeds marked private in CJ are excluded [C1].
  - Authentication is a Personal Access Token from the developer portal [C6].
  - The documented Shopping format follows Google Shopping.
  - Product fields: `id`, `title`, `description`, `link`, `imageLink`, `additionalImageLink`, `price`, `salePrice` with start and end dates, `availability`, `expirationDate`, `lastUpdated`, `gtin`, `mpn`, `brand`, `condition`, `itemGroupId`, `size`, `color`, `shipping` (price, region, postal code, handling and transit), `serviceableAreas`, `targetCountry`, `linkCode`, `isDeleted`.
  - There is no per-item delivery cost by UK nation.
- **Content permissions.** NC. The CJ API Terms of Use [C5] prohibit, without CJ's written permission, to "derive income from the use or provision of the CJ APIs". This is a **possible conflict with an affiliate-funded site using the APIs** and must be clarified with CJ before use.
- **Approval and new sites.** NC beyond `relationship-status` (`joined`/`notjoined`).
- **Deep links.** Link Search returns `allow-deep-linking`, `clickUrl`, `link-code-html`, `destination`, `last-updated`, `coupon-code`. The `link-code-*` fields are blank for non-joined advertisers. The docs say Link Search "cannot be used to access product" links. A programmatic arbitrary deep-link builder is **NC** [C3].
- **Reporting.**
  - GraphQL `publisherCommissions` returns `commissionId`, `orderId`, `originalActionId`, `original`, `actionStatus`, `validationStatus`, `postingDate`, `eventDate`, `lockingDate`, `correctionReason`, `clickDate`, `pubCommissionAmountPubCurrency`, `saleAmountPubCurrency`, `items`, `shopperId` [C2].
  - Corrections are delta records. A cancellation is a second record with `original=false` and negative amounts under the same `orderId` but a new `commissionId`. Final amounts must be summed [C2].
  - Pagination is by `sinceCommissionId` and `payloadComplete`. Limits are 31-day ranges, 10,000 records per payload, and 200 calls per 5 minutes [C2].
  - Legacy `actionStatus` values are `new`, `locked`, `extended`, `closed` [C7]. The current GraphQL enumeration was not read.
  - Click-level reporting is **NC**: a "Click Events API" appears only under non-public contents in the portal index [C8].

### impact.com (third priority)

- **Coverage and directory.** Programs API lists joined programs with `ShippingRegions` and `AllowsDeeplinking`. The Marketplace Products API searches across brands including `NOT_JOINED` and returns offers with `LastUpdated` and a `GlobalIdentifiers` array [I4][I6]. UK subcategory coverage is **NC**. A marketing page says "Apply to partner with brands directly from their product pages" [I3].
- **Feed access.**
  - Catalog API: `GET /Mediapartners/{AccountSID}/Catalogs` and `.../Catalogs/{id}/Items` (filter expressions such as `CurrentPrice > 50`), plus cross-catalog `.../Catalogs/ItemSearch` (up to 3,000 requests per hour) [I1][I10].
  - The catalog object has `Currency`, `ServiceAreas`, `DateLastUpdated`, `Locations` (download paths) and `FTPLocations` [I1].
  - Item fields:
    - Identifiers: `CatalogItemId`, `Gtin`, `GtinType`, `Mpn`, `Asin`.
    - Prices and availability: `CurrentPrice`, `OriginalPrice`, `DiscountPercentage`, `Currency`, `StockAvailability`, `ExpirationDate`.
    - Delivery and variants: `ShippingRate`, `ItemGroupId`, `ParentSku`, `Size`, `Colors`, `Condition`.
    - Links, images, promotions: `Url` (partner tracking URL), `ImageUrl`, `Promotions`.
  - No per-item "last updated" is documented in the catalog item; the Marketplace offer has `LastUpdated`.
  - Whether the brand's catalog format and field completeness meet our needs is account-dependent.
- **Content permissions.** NC.
- **Approval.** NC for the per-brand process. New media properties "need to be verified by impact.com before they are fully approved" [I7].
- **Deep links.** `POST /Programs/{ProgramId}/TrackingLinks` accepts `DeepLink`, `AdId`, `MediaPartnerPropertyId`, `subId1`–`subId3`, `sharedId`. Programs expose `DeeplinkDomains` [I2][I4].
- **Reporting.**
  - Actions carry `State` PENDING / APPROVED / REVERSED, `Payout`, `Amount`, `Currency`, `EventDate`, `LockingDate`, `Oid`, `SubId1`–`SubId3`, `SharedId`, `DeltaPayout` [I9].
  - The list default window is 7 days, and the maximum range is 45 days. Filtering is by last-updated `StartDate`/`EndDate`, `ActionDateStart`/`ActionDateEnd` and `LockingDateStart`/`LockingDateEnd`.
  - Click export is available (10 requests per day) [I8]. Detail endpoints are limited to 500 requests per hour [I10].
  - Note: the v16 reference lists Actions without sub-pages. Action field details were read from the v15 reference [I9] and should be re-checked in v16.

## 4. Recommended pilot candidate

**Awin, conditionally.** The public evidence does not separate the networks on UK subcategory coverage (all NC). Awin is preferred for these reasons:

- It has a UK-contracting entity with a published publisher agreement that grants an explicit, bounded content sublicence for Advertiser Materials (§3).
- It has a public advertiser directory.
- Its feed docs list GTIN/EAN/MPN, was/RRP price, stock, delivery cost and `last_updated`.
- It documents transaction states and a link-builder API.

**Weaknesses to resolve.** No click-level reporting. The transaction schema is not yet reviewed. UK-nation delivery granularity is free text or optional.

**Strongest technical fallback:** impact.com. Its documented API is the most complete for ingestion and reconciliation (§2 rows 6–9, 18–20). Its main gap is the lack of public terms and approval detail.

**CJ is third.** Its API terms contain an income-from-API clause that needs written clarification, and its per-advertiser approval and content permissions are NC.

**Conditions that must be verified through an actual publisher account before committing to Awin:**

1. Saveora's account is accepted, and the sign-up deposit and Publisher Terms are acceptable.
2. At least 3 UK advertisers in each of the 3 categories (8 subcategories) approve Saveora and provide a feed or API access.
3. Those feeds include GTIN/EAN or MPN, and a price and was/RRP price convention that distinguishes "current" from "regular". Under the Google format, `price` is regular and `sale_price` is current.
4. Delivery data is usable for England, Scotland, Wales and Northern Ireland (structured, not only free text), or a fallback rule is agreed with each advertiser.
5. Programme Terms permit: price history storage, display of images and descriptions (including resize or caching), and a first-party redirect in front of the Awin tracking link. Promotion and voucher displays must also be permitted.
6. Transaction API returns a stable id per transaction, plus pending/approved/declined/deleted, and `clickRef` passes our click id through.
7. Click-level reporting: either accepted as unavailable (use first-party click logs only) or confirmed with Awin support.

If conditions 2, 3 or 5 fail for Awin, repeat the same checks on impact.com before considering CJ.

## 5. Human verification steps

- [ ] Sign up for an Awin publisher account for the Saveora site; record any deposit, review time and rejection reasons.
- [ ] Sign up for CJ and impact.com accounts in parallel if Awin approval is slow (does not commit to any network).
- [ ] In Awin's directory, shortlist UK advertisers per launch subcategory (phones, computers, TVs, home appliances, tools, clothing, shoes, accessories); apply to each and record approval status and Programme Terms.
- [ ] Request feed access: Create-a-Feed, feed-list CSV, and (where offered) the Google-format JSONL feed with a Bearer token.
- [ ] Download a sample feed for each of the 8 subcategories; save raw files with fetch timestamps.
- [ ] Confirm field presence and population rates against §6 (GTIN/EAN/MPN, variants, was-price, stock, delivery, last-updated, expiry).
- [ ] Confirm a feed row for a sample product keeps its price and stock current at the advertised refresh rate (compare feed "Last Imported" with the live page).
- [ ] Ask Awin support and the advertisers in writing about image, description, caching and resizing permissions, the first-party redirect, and "new items only" filtering.
- [ ] Generate test deep links (UI and Link Builder API) and check that the redirect lands on the intended product page.
- [ ] Obtain API credentials; run the transactions endpoint and confirm statuses, the transaction id, `clickRef` pass-through and the 31-day window.
- [ ] Place a test order or ask the advertiser for a sandbox to see pending, approved and declined transitions.
- [ ] Repeat the key checks for impact.com (Catalog API sample, Marketplace search, Actions `State`, ClickExport).
- [ ] Obtain written clarification from CJ on the API "derive income" clause before any CJ use.
- [ ] Record the outcome in this record and update the status line.

## 6. Data needed by ingestion

| Normalized field | Awin (legacy / Google format) | CJ (GraphQL) | impact.com (Catalog) |
|---|---|---|---|
| network, advertiser_id, feed_id | Feed list: Advertiser ID, Feed ID | `advertiserId`, `adId` | `AdvertiserId`, `CampaignId`, catalog `Id` |
| merchant_product_id | `product_id` / `id` | `id` | `CatalogItemId` |
| variant_group_id | Google `item_group_id` | `itemGroupId` | `ItemGroupId`, `ParentSku` |
| gtin, mpn, brand | `ean`/`upc`, `mpn`, `brand_name` / `gtin`, `mpn`, `brand` | `gtin`, `mpn`, `brand` | `Gtin`, `Mpn`, `Manufacturer` |
| title, description | `product_name`, `description` / `title`, `description` | `title`, `description` | `Name`, `Description` |
| image_url(s) | `image_url`, `alternate_image` / `image_link`, `additional_image_link` | `imageLink`, `additionalImageLink` | `ImageUrl`, `AdditionalImageUrls` |
| product landing URL | Google `link` | `link` | `OriginalUrl` (Marketplace) |
| network tracking link | `deep_link` / `aw_deep_link` | `linkCode`; `clickUrl` (Link Search) | `Url` |
| size, colour | `size`, `colour` / `size`, `color` | `size`, `color` | `Size`, `Colors` |
| condition (filter to new) | `condition` / `condition` | `condition` | `Condition` |
| current_price | `price` / `sale_price` if set, else `price` | `salePrice` if set, else `price` | `CurrentPrice` |
| was_price | `rrp_price`, `product_price_old` / `price` | `price` | `OriginalPrice` |
| currency | `currency` / ISO 4217 in price | in price amount | `Currency` |
| stock_status, stock_qty | `in_stock`, `stock_quantity` / `availability` | `availability` | `StockAvailability` |
| delivery_cost | `delivery_cost` / `shipping.price` | `shipping.price` | `ShippingRate` |
| delivery_regions (E/S/W/NI) | `delivery_restrictions` (text) / `shipping.country`, `region`, `postal_code` | `serviceableAreas`, `shipping.region`, `shipping.postalCode` | `ServiceAreas`, program `ShippingRegions` (country level) |
| delivery_time | `delivery_time` / handling and transit times | min/max handling and transit time | NC |
| promo / voucher | `promotional_text`; Offers API | NC in feed; Link Search `coupon-code` | `Promotions`; Promotions and Deals APIs |
| offer_expiry | `valid_to` / `expiration_date` | `expirationDate`, `salePriceEffectiveDateEnd` | `ExpirationDate` |
| source_last_updated | `last_updated` (legacy); feed-level "Last Imported" | `lastUpdated` | catalog `DateLastUpdated`; offer `LastUpdated` |
| observed_at, fetched_at, provenance (feed id, URL, file hash) | **Platform-generated**, not from the network | same | same |

**Commission records**

| Field | Awin | CJ | impact.com |
|---|---|---|---|
| network_transaction_id | transaction `id` (field name not captured) | `commissionId` (+ `originalActionId`) | Action `Id` |
| order_id | `orderRef` (if shared) | `orderId` | `Oid` |
| state | pending / approved / declined / deleted | `validationStatus` + `actionStatus`; corrections as negative delta records | PENDING / APPROVED / REVERSED |
| amounts, currency | not captured | `saleAmountPubCurrency`, `pubCommissionAmountPubCurrency` | `Amount`, `Payout`, `Currency` |
| event / lock dates | transaction and validation dates | `eventDate`, `postingDate`, `lockingDate` | `EventDate`, `LockingDate`, `ClearedDate` |
| our click id passthrough | `clickref`–`clickref6` | `shopperId` (publisher-only) | `SubId1`–`SubId3`, `SharedId` |

Import design implications from the documentation: CJ needs delta-record netting. impact.com and Awin are polled by last-updated or validation date windows (impact 45 days, Awin 31 days).

## 7. Sources

**Awin**
- [A1] https://www.awin.com/gb/search/advertiser-directory
- [A2] https://help.awin.com/developers/docs/downloading-feeds-using-create-a-feed.md
- [A3] https://help.awin.com/developers/docs/downloading-a-list-of-your-product-feeds.md
- [A4] https://help.awin.com/developers/docs/hosting-feeds.md
- [A5] https://help.awin.com/developers/docs/product-feed-publisher-guide-intro.md
- [A6] https://help.awin.com/developers/docs/enhanced-feeds-publisher-faq.md; https://help.awin.com/developers/docs/new-enhanced-google-feeds-faq.md; https://help.awin.com/apidocs/retail-publisher-productapidocumentation-1.md
- [A7] https://help.awin.com/apidocs/promotions.md
- [A8] https://www.awin.com/docs.awin.com/Legal/Publisher+Terms/2026/EN+(UK)_Awin+Ltd+Publisher+terms_2026.pdf (index: https://www.awin.com/gb/publisher-terms)
- [A9] https://www.awin.com/gb/publishers/content-creator-influencer
- [A10] https://help.awin.com/apidocs/generatelink.md
- [A11] https://help.awin.com/docs/deeplink-domain-verification.md
- [A12] https://help.awin.com/apidocs/get-advertiser-performance-report.md
- [A13] https://help.awin.com/apidocs/returns-a-list-of-transactions-for-a-given-publisher.md; https://help.awin.com/apidocs/returns-a-list-of-transactions-for-a-given-publisher-by-ids.md
- [A14] https://help.awin.com/developers/docs/faqs-for-publishers.md
- [A15] https://help.awin.com/llms.txt (Partners section: "Coming soon")
- [A16] https://help.awin.com/apidocs/introduction-to-awins-apis.md

**CJ**
- [C1] https://developers.cj.com/graphql/reference/Product%20Feed (spec at the portal's public docs asset bucket: `…/docs/api/graphql/public/Product Feed.json`)
- [C2] https://developers.cj.com/graphql/reference/Commission%20Detail (spec: `…/Commission Detail.json`)
- [C3] https://developers.cj.com/docs/rest-apis/link-search
- [C4] https://developers.cj.com/docs/rest-apis/advertiser-lookup
- [C5] https://www.cj.com/legal/ws-terms
- [C6] https://developers.cj.com/docs/rest-apis/overview
- [C7] https://developers.cj.com/docs/rest-apis/commission-detail-(legacy) (deprecated REST API)
- [C8] https://production-docs-assets.p.cjpowered.com/index.yaml (docs index; Click Events API under private contents)

**impact.com**
- [I1] https://integrations.impact.com/partner-api-reference/reference/catalogs/catalogs.md and .../catalogs/models.md
- [I2] https://integrations.impact.com/partner-api-reference/reference/tracking-links/tracking-links.md
- [I3] https://impact.com/partners/
- [I4] https://integrations.impact.com/partner-api-reference/reference/programs/programs.md
- [I5] https://integrations.impact.com/partner-api-reference/reference/promotions/promotions.md; .../deals/deals.md
- [I6] https://integrations.impact.com/partner-api-reference/reference/marketplace/marketplace.md
- [I7] https://integrations.impact.com/partner-api-reference/partner-v15/reference/media-properties/media-properties.md
- [I8] https://integrations.impact.com/partner-api-reference/reference/clicks/clicks.md; .../clicks/click-export.md; .../clicks/best-practices-for-exporting-clicks.md
- [I9] https://integrations.impact.com/partner-api-reference/partner-v15/reference/actions/actions.md; .../actions/models.md
- [I10] https://integrations.impact.com/partner-api-reference/readme/rate-limits.md

## 8. Gaps and limits of this review

- No network account was created. All findings are documentation-only.
- Awin's directory, impact.com's help centre and CJ's help centre are JS-rendered or account-gated, so advertiser lists and per-advertiser rules were not reviewed.
- Awin transaction response field names were not captured. CJ's GraphQL `actionStatus` values were not read. impact.com v16 Actions pages were not available; v15 was used.
- Awin's per-advertiser Programme Terms, plus CJ and impact.com's publisher agreements, were not reviewed. Content-permission findings for CJ and impact.com are therefore NC.
- Approval requirements for new sites at all three networks remain NC beyond what is cited above.
