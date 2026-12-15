# File map

Selective structural map. Keep it structural, not exhaustive.

## Root
```text
AGENTS.md              coding-agent rules
CLAUDE.md              points to AGENTS.md
README.md              project overview
next.config.mjs        basePath /shop
package.json           scripts/dependencies
docs/                  project decisions/conventions
tests/                 Node test-runner suites
scripts/               import/migration/bootstrap utilities; includes dry-run-first Service-link backfill
migrations/            migration/import artifacts
```

## Public routes
```text
app/
  layout.js                         root HTML + Inter
  globals.css                       global base + token import
  styles/tokens.css                 single design-token source
  sitemap.xml/route.js              runtime public Shop sitemap at /shop/sitemap.xml

  (shop)/
    layout.js                       wraps public pages in ShopShell
    page.js                         Shop home/catalog entry
    [brand]/page.js                 Brand page server route, metadata, and catalog loading
    [brand]/[device]/page.js        Model/device page
    product/[slug]/page.js          canonical Product detail
    checkout/
      page.js
      CheckoutClient.js
      CheckoutAuthGate.js              retained auth modal surface (not required for guest checkout)
      checkout.module.css
    guest-order/
      access/page.js                     signed link landing page
      access/GuestOrderAccessClient.js   fragment token exchange form
      [orderId]/page.js                  guest order summary via scoped cookie
    account/
      page.js
      AccountActions.js
      AccountProfileForm.js             Account Profile defaults editor
      account.module.css
```

## Public shared UI
```text
app/components/
  AuthControl.js
  Catalog.js
  ProductCard.js
  ProductImage.js

  shop/
    AddToCartButton.js
    AddToCartButton.module.css
    BrandModelDirectory.js           Brand hero and in-memory Series/Model directory search
    BrandModelDirectory.module.css   Brand-page-only layout and directory styling
    Breadcrumbs.js
    CartContext.js
    CartDrawer.js
    ContactPanel.js
    PartInquiryContext.js             Shared opener for Product availability inquiries
    ShopCheckoutActionContext.js  minimal shared Checkout submitting state for fixed dock
    HomepageDiscovery.js
    ShopBenefits.js                  Shared homepage/Brand-page service-benefits strip
    ShopBenefits.module.css
    ServiceLinkCard.js                Shared server-rendered, locale-aware contextual Shop → Service links
    ServiceLinkCard.module.css
    ServiceLocaleProvider.js          Client-only Service language memory and URL cleanup
    SiteSwitcher.js                   Header Service link honoring the remembered Service locale
    DeviceProducts.js
    PartInquiryCard.js                 Shared Brand/Model/Search inquiry content and Product availability trigger/panel content
    PartInquiryCard.module.css
    ProductPurchase.js
    SearchContext.js
    SearchPanel.js
    ShopSettingsContext.js
    ShopCtaDock.js
    ShopModal.js                         native modal lifecycle, focus, shared scroll lock and usable viewport
    ShopDrawer.js                        light Account/Cart/Contact sidebar shell, fixed header/footer and scrolling body
    ShopFullscreenPanel.js               fullscreen Search/inquiry presentation; drawer variant delegates to ShopDrawer
    ShopHeader.js
    ShopShell.js
    WholesaleNetPrice.js
    WholesaleNetPrice.module.css
```

## Admin
```text
app/admin/
  layout.js
  page.js
  products/
    page.js
    ProductsManager.js
  catalog/
    page.js
    DevicesSection.js
    ProductTypesSection.js
  orders/
    page.js
    OrdersManager.js
  inquiries/
    page.js
    InquiriesManager.js
    inquiries.module.css
  users/
    page.js
    UsersManager.js
  settings/
    page.js
    SettingsManager.js

  components/
    AdminShell.js
    AdminNav.js
    AdminPageHeader.js
    AdminLogin.js
    AdminAccordionRow.js
    AdminButton.js
    AdminCombobox.js
    AdminEditorActions.js
    AdminFeedback.js
    AdminForm.js
    AdminStatusBadge.js
    ConfirmationDialog.js
    useAdminEditorAccordion.js
    useConfirmationDialog.js
```

## API routes
```text
app/api/auth/session/route.js
app/api/users/me/route.js
app/api/partner-applications/route.js

app/api/products/route.js
app/api/catalog/search-data/route.js
app/api/cart/resolve/route.js
app/api/cart/account/route.js              Session-owned Cart GET and transactional identity mutations
app/api/orders/route.js
app/api/orders/[orderId]/route.js
app/api/orders/[orderId]/confirmation/route.js
app/api/guest-orders/access/route.js
app/api/guest-orders/request-access/route.js
app/api/guest-orders/[orderId]/invoice/route.js
app/api/inquiries/route.js                 Public server-stored inquiry submission only
app/api/invoices/[orderId]/route.js

app/api/admin/check/route.js
app/api/admin/products/...
app/api/admin/product-images/route.js
app/api/admin/devices/...
app/api/admin/service-targets/route.js  Authorized normalized Service destination options
app/api/admin/product-types/...
app/api/admin/users/...
app/api/admin/orders/...
app/api/admin/inquiries/route.js           Authorized Admin list
app/api/admin/inquiries/[id]/route.js      Authorized status update
app/api/admin/settings/route.js
```

## Lib — Auth
```text
lib/auth/
  roles.mjs
  userModel.mjs
  userProfiles.js                      Profile defaults, registration, Partner workflows, and admin user mutations
  serverAuth.js
  sessionAuth.js
  clientSession.js
  adminMutationAuth.js
  requestOrigin.mjs
```

## Lib — Commerce/public
```text
lib/commerce.mjs
  commerce constants, applicable price, cart normalization/line resolution

lib/accountCartModel.mjs
  pure account Cart operations, MAX merge, idempotency receipts and purchased-quantity subtraction
lib/shopAccountCart.js
  server-owned shopCarts/{verifiedUid} reads/transactional mutations
lib/cartSync.mjs
  existing CartProvider I/O coordinator: guest association, account mirrors, retry outboxes and identity-race guards

lib/shopCatalog.js
  public hierarchy/Product/Search catalog reads/serialization and sitemap data read

lib/shopSitemap.mjs
  pure canonical URL generation, active hierarchy validation, deduplication, and timestamp normalization

lib/shopServiceLinks.mjs               Pure safe-link validation, destination resolution, and Product deduplication
lib/serviceLocale.mjs                  Pure Service-locale validation, priority resolution, and query cleanup
lib/serviceTargets.js                  Server-only Service route target loader and mutation verification
lib/serviceLinkBackfill.mjs            Pure matching/planning for one-time Service-link backfill

lib/shopProducts.js
  public paginated Product API data

lib/searchCatalog.mjs
  in-memory Search normalization/index/ranking

lib/homepagePresentation.mjs
  pure homepage Brand grouping, asset mapping, and Product Type query resolution

lib/brandCatalogPresentation.mjs
  pure Brand logo mapping, Model counting, local directory filtering, and Model href creation

lib/shopHeaderNavigation.mjs
  pure public Header Brand validation, first-five/overflow splitting, and active-route matching

lib/shopOrders.js
  Cart resolution, account/guest Checkout validation, Order/Invoice transaction, history/admin updates
lib/guestOrderAccess.js                    Signed guest links, versioned access records, scoped sessions
lib/guestOrderAccess.mjs                   Guest access token/cookie and keyed rate-limit helpers
lib/orderConfirmationEmail.js              Resend confirmations, PDF attachment, and delivery state

lib/shopInquiries.js                       Server-only inquiry context resolution, Firestore writes/list/status/count
lib/partInquiry.mjs                        Pure inquiry validation, safe source-path normalization, Admin filtering

lib/orderDisplay.mjs
  shared human Order reference, customer/fulfillment summary, compact date, and local Admin list filtering

lib/checkoutValidation.mjs
  pure Checkout payload validation and normalized Order customer snapshot
  pure fulfillment fee, method label, and legacy-safe order display helpers

lib/checkoutNavigation.mjs
  pure Checkout route detection for the persistent CTA dock

lib/orderSubmission.mjs
  Order-first orchestration and non-fatal optional Profile-default save

lib/invoices/invoiceModel.mjs
  pure invoice numbering, VAT snapshot, Latvian formatting, amount words

lib/invoices/invoicePdf.js
  server PDF template/renderer using embedded Inter and the existing logo paths

lib/invoices/invoiceService.js
  private Storage upload/read, PDF status and self-healing regeneration

lib/shopSettings.js
  server-only Firestore settings reads/writes and public serialization

lib/shopSettingsDefaults.mjs
  centralized pure fallback values

lib/shopSettingsModel.mjs
  pure normalization, validation, and active-location filtering
```

## Lib — Firebase
```text
lib/firebaseClient.js
lib/firebaseAdmin.js
```

## Lib — Admin
```text
lib/adminProducts.js
lib/adminProductValidation.mjs
lib/adminProductCatalog.mjs
lib/adminProductCompatibility.mjs
lib/adminProductImages.js
lib/adminProductHttp.js

lib/adminDevices.js
lib/adminDeviceTree.mjs

lib/adminProductTypes.js
lib/adminProductTypeCatalog.mjs

lib/adminUsers.js
lib/adminUserCatalog.mjs

lib/adminDashboard.js
  bounded server-side Dashboard queries
lib/adminDashboardMetrics.mjs
  Europe/Riga month windows and pure Dashboard aggregation

lib/adminCatalogHttp.js
lib/adminCatalogValidation.mjs
lib/adminEditingState.mjs
```

Keep private/admin serializers separate from public serializers.

## Tests
```text
tests/admin-catalog-validation.test.mjs
tests/admin-dashboard-metrics.test.mjs
tests/admin-device-tree.test.mjs
tests/admin-editing-state.test.mjs
tests/admin-product-catalog.test.mjs
tests/admin-product-compatibility.test.mjs
tests/admin-product-types.test.mjs
tests/admin-product-validation.test.mjs
tests/admin-user-catalog.test.mjs
tests/admin-user-management.test.mjs
tests/authorization.test.mjs
tests/brand-catalog-presentation.test.mjs
tests/commerce.test.mjs
tests/homepage-presentation.test.mjs
tests/public-search.test.mjs
tests/request-origin.test.mjs
tests/shop-settings.test.mjs
tests/shop-header-navigation.test.mjs
tests/shop-service-links.test.mjs
tests/part-inquiry.test.mjs
tests/service-link-backfill.test.mjs
tests/service-locale.test.mjs
```

## Placement rules
S2.1 additions: `lib/checkoutRecovery.mjs` owns durable checkout-reference storage/validation; `app/api/orders/[orderId]/route.js` exposes the owner-only recovery read. `firebase.emulators.json`, `firebase/`, `scripts/run-emulator-tests.mjs` and `tests/emulator/` contain isolated demo-project testing/proposed rules, not deployed configuration. See `docs/shop-s2-1/` for release gates and rollout.

```text
public page route           -> app/(shop)/...
public reusable UI          -> app/components/shop/ or app/components/
admin page/feature UI       -> app/admin/...
admin reusable editor UI    -> app/admin/components/
route handler               -> app/api/...
shared server/business      -> lib/
pure shared helper          -> lib/*.mjs when browser/server reuse is intended
design token                -> app/styles/tokens.css
project decision docs       -> docs/
```

Do not create a new top-level folder for a concern already represented here without a clear reason.
