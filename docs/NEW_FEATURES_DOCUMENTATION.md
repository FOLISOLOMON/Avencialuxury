# Avencia 2.0 — New Features, Architecture, Flows & Revenue Generation Playbook

> **Scope:** Comprehensive operational, technical, and commercial documentation for the **Hybrid Luxury Storefront**, **Avencia Marketing Studio**, **Storefront Growth & Retention Engine (Milestones 1–4)**, **Payment-on-Delivery Online Order Lifecycle**, and **WhatsApp Storefront Integration** built on top of Avencia 2.0.

---

## Table of Contents
1. [Executive Summary & System Architecture](#1-executive-summary--system-architecture)
2. [Feature-by-Feature Flows & Technical Mechanics](#2-feature-by-feature-flows--technical-mechanics)
   - [2.1 Hybrid Luxury Storefront & Digital Connect](#21-hybrid-luxury-storefront--digital-connect)
   - [2.2 Avencia Marketing Studio](#22-avencia-marketing-studio)
   - [2.3 AOV Incentives: Free Delivery Progress Bar & Gift Wrap](#23-aov-incentives-free-delivery-progress-bar--gift-wrap)
   - [2.4 Promo Codes, Influencer Attribution & Scent Circle Referrals](#24-promo-codes-influencer-attribution--scent-circle-referrals)
   - [2.5 Restock Waitlist ("Notify Me") & Customer Intelligence](#25-restock-waitlist-notify-me--customer-intelligence)
   - [2.6 Verified Reviews & Moderation System](#26-verified-reviews--moderation-system)
   - [2.7 Online Orders & Payment-on-Delivery (POD) Lifecycle](#27-online-orders--payment-on-delivery-pod-lifecycle)
   - [2.8 WhatsApp & Storefront Link Integration](#28-whatsapp--storefront-link-integration)
3. [Commercial Playbook: How These Features Generate Customers & Revenue](#3-commercial-playbook-how-these-features-generate-customers--revenue)
4. [Quick Reference: Database Models & API Surface](#4-quick-reference-database-models--api-surface)

---

## 1. Executive Summary & System Architecture

Avencia 2.0 has evolved from an internal POS, inventory, and financial ledger system into a **full-stack omnichannel luxury fragrance platform**. Public shoppers can discover fragrances, take a scent-matching quiz, read verified buyer reviews, apply promo or referral codes, unlock free delivery, request gift wrapping, and place orders—all without disrupting Avencia's existing **Owner OP Dashboard (`/`)**, **Worker Mobile PWA (`/mobile`)**, **FIFO batch costing**, or **double-entry financial ledger**.

### Core Architectural Principles
- **Zero Route & Auth Collisions:**
  - `/` remains the authenticated Owner OP Dashboard; `/mobile` remains the Worker PWA.
  - All public storefront pages live under `src/app/(storefront)/` (`/store`, `/shop`, `/shop/[slug]`, `/collections`, `/fragrance-finder`, `/cart`, `/checkout`, `/order-confirmation`, `/order-status`, `/account`, `/review/[token]`, `/contact`, `/about`, `/faq`, `/shipping-returns`, `/privacy`, `/terms`) plus `/connect`.
  - `STOREFRONT_PUBLIC_PREFIXES` in [`src/lib/storefront/routes.ts`](file:///d:/Projects/Avencia%20Project/src/lib/storefront/routes.ts) is shared by `src/middleware.ts` and client providers so public visitors never trigger staff session checks.
  - Customer accounts use an isolated cookie (`avencia_customer_session`), table (`StorefrontCustomerSession`), and JWT claim (`scope: "storefront_customer"`), which staff `verifySessionToken` explicitly rejects.
- **Data Minimization & Server Authority:**
  - Public DTOs (`toPublicStorefrontProduct`) expose only retail fields (`sellingPrice`, scent profile, availability). Supplier IDs, `unitCost`, `defaultCostPrice`, and profit margins are never queried or serialized.
  - Cart totals, promo discounts, referral discounts, gift wrap fees, free-delivery eligibility, and stock checks are **always recomputed authoritatively on the server** inside PostgreSQL transactions using `pg_advisory_xact_lock`.
- **Single Source of Truth for Revenue & Inventory:**
  - Incoming online orders are stored as `OnlineOrder` (`AWAITING_REVIEW`) and **do not** affect revenue, profit, or physical stock until the owner confirms and converts them via `convertOnlineOrderToSale()`, which delegates directly to Avencia's authoritative `createSale()` FIFO engine.

---

## 2. Feature-by-Feature Flows & Technical Mechanics

### 2.1 Hybrid Luxury Storefront & Digital Connect

#### End-to-End Customer Flow
1. **Discovery (`/connect` & `/store`):**
   - Visitors arriving from social media, QR codes, or WhatsApp land on `/connect` (Digital Connect card with primary contact `0557513558` and secondary `0556703281`, vCard download, and discovery links) or `/store` (Hero, Featured Fragrances, Most Requested Index, Olfactory Chapters, and Brand Story).
2. **Catalogue & Product Detail (`/shop`, `/collections`, `/shop/[slug]`):**
   - Live search and filters by fragrance family (`Fresh & Citrus`, `Woody & Spicy`, `Sweet & Gourmand`, `Floral`, `Oud & Oriental`), concentration (`Eau de Parfum`, `Extrait de Parfum`, etc.), gender (`MEN`, `WOMEN`, `UNISEX`), and budget.
   - Product Detail Pages (PDPs) show real-time availability, recorded scent notes, longevity/sillage metadata, verified buyer reviews, and a "Notify Me" waitlist card if out of stock.
3. **Accurate Fragrance Finder (`/fragrance-finder`):**
   - Shoppers answer preferences (gender, fragrance family, occasion, intensity/concentration, budget). `recommendFragrances()` scores only real, active, in-stock products using `src/lib/storefront/fragrance-taxonomy.ts` and explains *why* each scent matched.
4. **Persistent Bag & Guest/Account Checkout (`/cart`, `/checkout`, `/order-confirmation`, `/order-status`):**
   - Bag state persists in `localStorage` (`StorefrontCartProvider.tsx`) and revalidates prices/stock via `POST /api/storefront/cart/validate`.
   - Shoppers can check out as **guests** (no forced registration) or sign in to an optional `/account` to save delivery addresses, scent preferences, and view order history.
   - Submitting checkout generates a unique reference (`AV-ORD-YYYYMMDD-...`) and lets the customer track live progress on `/order-status` using their order reference + normalized phone number.

#### Key Technical Files
- **Pages:** `src/app/(storefront)/store/page.tsx`, `shop/page.tsx`, `shop/[slug]/page.tsx`, `fragrance-finder/page.tsx`, `checkout/page.tsx`, `order-status/page.tsx`, `account/page.tsx`
- **Core Libraries:** [`src/lib/storefront/catalog.ts`](file:///d:/Projects/Avencia%20Project/src/lib/storefront/catalog.ts), [`src/lib/storefront/fragrance-taxonomy.ts`](file:///d:/Projects/Avencia%20Project/src/lib/storefront/fragrance-taxonomy.ts), [`src/lib/storefront/customer-auth.ts`](file:///d:/Projects/Avencia%20Project/src/lib/storefront/customer-auth.ts), [`src/lib/connect/config.ts`](file:///d:/Projects/Avencia%20Project/src/lib/connect/config.ts)

---

### 2.2 Avencia Marketing Studio

#### How It Flows
1. **Campaign Creation (`/marketing`):**
   - The owner creates a campaign with a type (`SEASONAL_PROMOTION`, `DISCOUNT_PROMOTION`, `NEW_ARRIVALS`, `FEATURED_COLLECTION`, `PRODUCT_SPOTLIGHT`, `SPECIAL_OFFER`, `GENERAL_ANNOUNCEMENT`), headline, message, announcement bar text, CTA button text, and destination (`SHOP_ALL`, `PRODUCT`, `COLLECTION`, `INTERNAL_PAGE`, or `NONE`).
   - Images are uploaded directly to Cloudinary via signed upload (`POST /api/marketing/image-upload-signature`), with automatic orphan cleanup (`POST /api/marketing/image-cleanup`).
2. **Accra-Timezone Scheduling & Priority:**
   - Using `AccraDateTimePicker.tsx`, the owner schedules `startsAt` and `endsAt` in **Africa/Accra** time, which converts cleanly to UTC (`parseAccraDateTimeInputToUtc`).
   - Each campaign is assigned a `priority` (`1–1000`) and placements (`HOMEPAGE_BANNER`, `ANNOUNCEMENT_BAR`).
3. **Live Storefront Rendering & Click Telemetry:**
   - `GET /api/storefront/marketing` evaluates active/scheduled campaigns against current time, picks the highest-priority winner per placement, and resolves safe destination URLs (falling back gracefully if a linked product becomes inactive).
   - Storefront visitors see `MarketingAnnouncementBar.tsx` and `MarketingCampaignBanner.tsx`. Every CTA click increments `ctaClicks` and `lastClickedAt` via `POST /api/storefront/marketing/click`.

#### Key Technical Files
- **UI:** [`src/app/(op)/marketing/page.tsx`](file:///d:/Projects/Avencia%20Project/src/app/(op)/marketing/page.tsx), `src/components/marketing/CampaignEditorSheet.tsx`, `src/components/marketing/AccraDateTimePicker.tsx`
- **Service & Rules:** [`src/lib/marketing/service.ts`](file:///d:/Projects/Avencia%20Project/src/lib/marketing/service.ts), `src/lib/marketing/marketing-core.ts`

---

### 2.3 AOV Incentives: Free Delivery Progress Bar & Gift Wrap

#### How It Flows
1. **Owner Configuration (`/settings` -> Storefront Incentives):**
   - In `StorefrontIncentivesCard.tsx`, the owner enables/disables:
     - **Free Delivery Threshold:** Minimum qualifying subtotal (e.g., `GH₵ 500`) and eligible delivery zones (e.g., `Accra`, `Tema`, `Kumasi`).
     - **Luxury Gift Wrap:** Toggle and flat fee (e.g., `GH₵ 25`).
2. **Real-Time Cart Gamification (`FreeDeliveryProgressBar.tsx`):**
   - Inside `CartDrawer.tsx`, `CartPageClient.tsx`, and `CheckoutClient.tsx`, shoppers see a dynamic progress bar showing how much more they need to spend to unlock free delivery (e.g., *"Add GH₵ 120.00 more to unlock Free Delivery"*).
3. **Gift Wrap & Checkout Calculation (`GiftWrapSelector.tsx`):**
   - At checkout, shoppers select their delivery zone (which validates `freeDeliveryQualified`) and optionally toggle Luxury Gift Wrap + enter a personalized `giftMessage` (up to 300 characters).
   - `createOnlineOrder()` verifies zone eligibility and recalculates `giftWrapFee` and `orderTotal` on the server. When converted to a POS sale, `giftWrapFee`, `giftMessage`, and `freeDeliveryQualified` carry directly into `Sale`.

#### Key Technical Files
- **Core Logic:** [`src/lib/storefront/incentives-core.ts`](file:///d:/Projects/Avencia%20Project/src/lib/storefront/incentives-core.ts), `src/lib/storefront/incentives.ts`
- **UI:** `src/components/settings/StorefrontIncentivesCard.tsx`, `src/components/storefront/FreeDeliveryProgressBar.tsx`, `src/components/storefront/GiftWrapSelector.tsx`

---

### 2.4 Promo Codes, Influencer Attribution & Scent Circle Referrals

#### How Promo & Influencer Codes Flow
1. **Creation (`/marketing` -> Promo Codes Tab):**
   - Owner creates either a `GENERAL` promo or an `INFLUENCER` code (tagging `influencerName` and `influencerHandle` for ROI tracking).
   - Rules support `PERCENTAGE` or `FIXED_AMOUNT`, `minOrderAmount`, `maxDiscountAmount` cap, start/expiry dates, global `maxUses` (or unlimited), `perCustomerLimit`, and product/category restrictions.
2. **Checkout Validation & Reservation:**
   - Entering a code at `/checkout` calls `POST /api/storefront/promos/validate` to preview the exact discount.
   - Placing the order atomically creates a `PromoRedemption` in `RESERVED` status (incrementing `currentReservations`) so limits cannot be bypassed by concurrent checkouts.
3. **Settlement or Release:**
   - Converting the order to a `Sale` moves `PromoRedemption` to `COMPLETED`. Cancelling/rejecting the order moves it to `CANCELLED` and releases the reservation.

#### How Scent Circle Referrals Flow
1. **Program Setup (`/marketing` -> Referrals Tab):**
   - Owner configures `ReferralProgramSetting`: friend's welcome discount (`PERCENTAGE` or `FIXED_AMOUNT`), referrer's reward (`FIXED_CREDIT` or `PERCENTAGE_CREDIT`), eligibility rule (`FIRST_PAID_ORDER` or `ANY_PAID_ORDER`), minimum order amount, and max uses per code.
2. **Sharing (`/account` -> `ScentCircleCard.tsx`):**
   - Logged-in storefront customers receive a unique `ReferralCode` and a one-click share link (`/store?ref=CODE`) or WhatsApp share button.
3. **Attribution & Credit Issuance:**
   - When a friend checks out with a referral code (note: promo and referral codes are mutually exclusive per order to protect margins), a `ReferralAttribution` record is created in `PENDING` status.
   - Once the order is converted to a `Sale` **and** `paymentStatus === "PAID"` (with verified batch cost), `issueReferralRewardForSale()` transitions the attribution to `REWARDED` and credits the referrer's `CustomerCreditEntry` balance—which can be applied to future purchases.

#### Key Technical Files
- **Core Logic:** [`src/lib/marketing/promotions-core.ts`](file:///d:/Projects/Avencia%20Project/src/lib/marketing/promotions-core.ts), `src/lib/marketing/promotions.ts`, [`src/lib/marketing/referrals.ts`](file:///d:/Projects/Avencia%20Project/src/lib/marketing/referrals.ts)
- **API:** `/api/marketing/promos`, `/api/marketing/referrals`, `/api/storefront/promos/validate`, `/api/storefront/account/referrals`

---

### 2.5 Restock Waitlist ("Notify Me") & Customer Intelligence

#### How It Flows
1. **Demand Capture on Out-of-Stock PDPs (`NotifyMeWaitlistCard.tsx`):**
   - When a product has `0` available units across `ACTIVE` batches, the PDP replaces "Add to Bag" with a **"Notify Me When Back in Stock"** card.
   - The shopper submits their name, Ghana phone number, and explicit WhatsApp restock consent (`POST /api/storefront/restock-requests`).
2. **Safe CRM Deduplication & Waitlist Storage:**
   - `registerPublicRestockInterest()` uses advisory locks and `areCustomerNamesCompatible()` to link or safely create a `Customer` record, and writes a `CustomerInterestedProduct` row with `notifyOnRestock: true` and `source: STOREFRONT_WAITLIST`.
3. **Stock Arrival Matching & 1-Click WhatsApp Outreach:**
   - When the owner receives new inventory via a Batch (`createBatch` / `addBatchItems` in `src/lib/services/batches.ts`), Avencia automatically detects active interest matches, creates a `StockArrivalEvent` and `CustomerStockMatch` records, and notifies the owner.
   - On `/customer-intelligence`, the owner views matched waitlist customers and opens `MatchWhatsAppSheet.tsx`, which generates a personalized WhatsApp message (`getNewStockMatchWhatsAppUrl`) containing the exact product name and direct storefront PDP link (`/shop/[slug]`).

#### Key Technical Files
- **Service:** [`src/lib/storefront/restock-requests.ts`](file:///d:/Projects/Avencia%20Project/src/lib/storefront/restock-requests.ts), `src/lib/storefront/restock-requests-core.ts`, `src/lib/services/batches.ts`
- **UI:** `src/components/storefront/NotifyMeWaitlistCard.tsx`, `src/app/(op)/customer-intelligence/page.tsx`, `src/components/customer-intelligence/MatchWhatsAppSheet.tsx`

---

### 2.6 Verified Reviews & Moderation System

#### How It Flows
1. **Eligibility Gate:**
   - Only `SaleItem` records belonging to a `COMPLETED`, fully `PAID` sale (`balanceDue <= 0`) linked to a real `Customer` with net unrefunded quantity `> 0` are eligible (`isSaleItemEligibleForVerifiedReview()`).
2. **Token Generation & Outreach (`/feedback` -> `VerifiedReviewsPanel.tsx`):**
   - The owner views eligible purchases, clicks **Request Review**, and Avencia generates a 32-byte cryptographically random token (stored as a SHA-256 hash in `CustomerFeedback.reviewTokenHash`, valid for `30` days).
   - The owner clicks **Send on WhatsApp** to send the customer their private `/review/[token]` link. Tokens can also be reissued or revoked at any time.
3. **Customer Submission (`/review/[token]`):**
   - `VerifiedReviewFormClient.tsx` collects: Star Rating (`1–5`), Longevity (`UNDER_4_HOURS` to `OVER_12_HOURS`), Projection (`SOFT`, `MODERATE`, `STRONG`), and written review comments. Submission sets `reviewStatus = SUBMITTED`.
4. **Owner Moderation & Storefront Display:**
   - The owner approves or rejects submitted reviews in `VerifiedReviewsPanel.tsx`.
   - Approved reviews (`APPROVED`) appear on the product's PDP (`ProductReviewsSection.tsx`) with a **Verified Purchase** badge, longevity/projection breakdown, and privacy-safe display name (e.g., `"Ama M."` via `formatReviewerDisplayName()`).

#### Key Technical Files
- **Service:** [`src/lib/services/verified-reviews-core.ts`](file:///d:/Projects/Avencia%20Project/src/lib/services/verified-reviews-core.ts), `src/lib/services/verified-reviews.ts`
- **UI & API:** `src/app/(storefront)/review/[token]/page.tsx`, `src/components/feedback/VerifiedReviewsPanel.tsx`, `/api/feedback/verified-reviews/*`, `/api/storefront/reviews/[token]`

---

### 2.7 Online Orders & Payment-on-Delivery (POD) Lifecycle

Avencia's order workflow is specifically designed for **Payment-on-Delivery (Cash / Mobile Money upon arrival)** so inventory is reserved accurately without prematurely booking uncollected cash into financial reports.

#### State Machine & Operational Flow
```text
[Customer Submits Checkout]
        │
        ▼
  AWAITING_REVIEW  (No stock deducted, no Sale created, no revenue booked)
        │
        ├──► REJECTED / CANCELLED (Releases any reserved PromoRedemption)
        │
        ▼ (Owner clicks "Confirm Order" in /online-orders)
    CONFIRMED  ──►  PROCESSING  ──►  READY_FOR_DELIVERY
                                            │
        ┌───────────────────────────────────┘
        ▼ (Owner clicks "Convert to Sale" — defaults to Unpaid / GH₵ 0 paid)
  AWAITING_PAYMENT  (Sale created via createSale(); FIFO stock deducted; balanceDue = orderTotal)
        │
        ├──► PARTIALLY_PAID (If partial payment recorded on delivery)
        │
        ▼ (Rider collects Cash/MoMo -> Owner clicks "Mark Paid" -> /api/online-orders/[id]/mark-paid)
    COMPLETED  (recordSalePayments() settles Sale to PAID, posts ledger, issues Referral Reward & Review eligibility)
```

#### Key Safeguards
- **Default Unpaid Conversion:** In `/online-orders`, the "Convert to Sale" modal defaults to **Payment on Delivery (Unpaid, `amountPaid = 0`)** so stock is deducted via FIFO as soon as the rider leaves, while `Sale.paymentStatus` remains `UNPAID` until cash/MoMo actually arrives.
- **Auto-Complete on Mark Paid:** Calling `POST /api/online-orders/[id]/mark-paid` invokes `markOnlineOrderPaid()`, which records the payment via `recordSalePayments()` (with idempotency key `pod_${orderId}_...`) and automatically transitions the `OnlineOrder` to `COMPLETED` once `balanceDue === 0`.
- **Single-Conversion Guarantee:** `OnlineOrder.convertedSaleId` is `@unique` and `createSale` receives `idempotencyKey: "online-order-" + order.id`, making duplicate conversions impossible.

#### Key Technical Files
- **Core & Service:** [`src/lib/storefront/order-core.ts`](file:///d:/Projects/Avencia%20Project/src/lib/storefront/order-core.ts), [`src/lib/storefront/orders.ts`](file:///d:/Projects/Avencia%20Project/src/lib/storefront/orders.ts)
- **UI & API:** [`src/app/(op)/online-orders/page.tsx`](file:///d:/Projects/Avencia%20Project/src/app/(op)/online-orders/page.tsx), `src/app/api/online-orders/[id]/convert-to-sale/route.ts`, [`src/app/api/online-orders/[id]/mark-paid/route.ts`](file:///d:/Projects/Avencia%20Project/src/app/api/online-orders/[id]/mark-paid/route.ts)

---

### 2.8 WhatsApp & Storefront Link Integration

Every customer touchpoint now embeds canonical, validated storefront links (`NEXT_PUBLIC_STORE_URL` / `DEFAULT_STOREFRONT_ORIGIN = "https://avencialuxury.vercel.app"`) via [`src/lib/storefront/urls.ts`](file:///d:/Projects/Avencia%20Project/src/lib/storefront/urls.ts) and [`src/lib/mobile/whatsapp.ts`](file:///d:/Projects/Avencia%20Project/src/lib/mobile/whatsapp.ts):
- **POS & Mobile Receipts (`ReceiptModal.tsx`, `mobile/sales`):** `getSaleReceiptWhatsAppUrl()` includes direct `/shop/[slug]` links for active, positively priced items purchased—turning every receipt into a reorder/referral link.
- **Customer Directory (`/customers` & `mobile/more`):** `getStoreIntroductionWhatsAppUrl()` and `getShareStoreWhatsAppUrl()` let staff share the storefront `/store` link with one tap.
- **Restock Alerts (`MatchWhatsAppSheet.tsx`):** `getNewStockMatchWhatsAppUrl()` sends a personalized back-in-stock message with the direct product URL.

---

## 3. Commercial Playbook: How These Features Generate Customers & Revenue

| Growth Lever | Mechanism in Avencia | How It Drives Customers & Revenue |
| :--- | :--- | :--- |
| **1. Customer Acquisition** | **Digital Connect (`/connect`) + WhatsApp Link Injection + SEO/Trust Pages** | Every WhatsApp chat, receipt, and social bio links directly to `/store` or `/shop/[slug]`. Trust pages (`/about`, `/faq`, `/shipping-returns`) and real scent metadata reduce buyer hesitation for first-time online shoppers. |
| **2. Influencer & Viral Marketing** | **Influencer Promo Codes + Scent Circle Referrals** | Influencers get trackable codes (`INFLUENCER` sourceType) with measurable `applicationCount` and revenue attribution. Existing buyers share their Scent Circle code for store credit, turning happy clients into a zero-upfront-CAC sales channel. |
| **3. Higher Conversion Rate (CRO)** | **Fragrance Finder + Verified Reviews + Guest Checkout + POD** | Shoppers who don't know what to buy use `/fragrance-finder` for personalized matches. Verified reviews showing real **Longevity** and **Projection** eliminate blind-buy anxiety. Guest checkout + Payment-on-Delivery removes friction for Ghanaian mobile shoppers. |
| **4. Higher Average Order Value (AOV)** | **Free Delivery Progress Bar + Luxury Gift Wrap + Min-Order Promos** | Customers at `GH₵ 380` see they are `GH₵ 120` away from Free Delivery and add a second bottle or travel size. Gift Wrap adds high-margin ancillary revenue (`GH₵ 25+`) on every gifting order. |
| **5. Zero Lost Demand (Waitlist)** | **Notify Me Waitlist + Stock Arrival WhatsApp Match** | Out-of-stock fragrances no longer equal lost sales. Demand is captured in `CustomerInterestedProduct` and converted into immediate cashflow the moment a new batch arrives via 1-click WhatsApp outreach. |
| **6. Repeat Purchase & LTV** | **Customer Accounts + Referral Credits + Post-Delivery Review Loop** | Referrers earn `CustomerCreditEntry` store credit that pulls them back for their next bottle. Saved scent profiles in `/account` and post-delivery review requests keep Avencia top-of-mind. |
| **7. Margin & Cashflow Protection** | **Promo Caps + Paid-Gated Rewards + Unpaid POD Conversion** | `maxDiscountAmount` and `minOrderAmount` prevent margin erosion. Referral rewards only fire once a sale is `PAID` and batch cost is verified. POD orders don't inflate cash/profit reports until the rider collects payment. |

---

## 4. Quick Reference: Database Models & API Surface

### New & Extended Prisma Models (`prisma/schema.prisma`)
- **Storefront & Orders:** `StorefrontCustomerAccount`, `StorefrontCustomerSession`, `OnlineOrder`, `OnlineOrderItem`, `OnlineOrderStatus` enum
- **Marketing Studio:** `MarketingCampaign`, `MarketingCampaignType`, `MarketingCampaignStatus`, `MarketingDestinationType`, `MarketingPlacement`
- **Promos & Referrals:** `PromoCode`, `PromoRedemption`, `ReferralProgramSetting`, `ReferralCode`, `ReferralAttribution`
- **Verified Reviews:** Extended `CustomerFeedback` (`isVerifiedPurchase`, `reviewStatus`, `longevity`, `projection`, `reviewerDisplayName`, `reviewTokenHash`, `reviewTokenExpiresAt`, `reviewTokenRevokedAt`)
- **Waitlist & Incentives:** `CustomerInterestedProduct` (waitlist consent fields) & `Setting` (free delivery threshold, eligible zones, gift wrap price)

### Key API Endpoints
| Area | Endpoints | Auth |
| :--- | :--- | :--- |
| **Public Storefront** | `/api/storefront/products`, `/api/storefront/products/[slug]`, `/api/storefront/fragrance-finder`, `/api/storefront/cart/validate`, `/api/storefront/incentives`, `/api/storefront/marketing`, `/api/storefront/marketing/click` | Public (Rate-limited) |
| **Checkout, Promos & Tracking** | `/api/storefront/promos/validate`, `/api/storefront/orders`, `/api/storefront/orders/status`, `/api/storefront/restock-requests`, `/api/storefront/reviews/[token]` | Public (Rate-limited / Tokenized) |
| **Customer Account** | `/api/storefront/auth/register`, `/login`, `/logout`, `/me`, `/api/storefront/account/referrals` | `avencia_customer_session` |
| **Owner Operations** | `/api/online-orders`, `/api/online-orders/[id]/status`, `/convert-to-sale`, `/mark-paid`, `/api/marketing/campaigns/*`, `/api/marketing/promos/*`, `/api/marketing/referrals`, `/api/feedback/verified-reviews/*`, `/api/customer-intelligence/waitlist` | Owner (`avencia_session`) |
