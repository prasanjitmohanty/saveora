// Public interface of the catalog module. Code outside the module (pages,
// scripts, other modules, tests) imports from here, never from internal files.
// The only other entry point is `./fixtures`, for dev seeding and tests.
export {
  getProductPage,
  listProducts,
  productDisplayName,
  saveProduct,
  saveRetailer,
  saveRetailerOffer,
  variantAttributeEntries,
  variantSummary,
  type ProductDetails,
  type ProductInput,
  type ProductPage,
  type ProductSummary,
  type RetailerInput,
  type RetailerOfferInput,
  type RetailerOfferView,
  type StockStatus,
} from "./catalog";
