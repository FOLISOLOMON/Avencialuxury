# Avencia 2.0 — Complete File-by-File & Operational Documentation

**Package Name:** `avencia-2` (`v2.0.0`)  
**Repository Root:** `d:\Projects\Avencia Project`  
**Active Branch (Root):** `phase-2a-stabilization`  
**Related Worktree:** `.tmp/phase-2a-main-integration` (`phase-2b-3-4-advisory-lock-fail-closed`)  

---

## 1. System Overview & End-to-End Operational Lifecycle

**Avencia 2.0** is a full-stack retail business operating system built on **Next.js 15 (App Router)**, **React 19**, **TypeScript 5.7**, **Prisma 6**, and **Neon PostgreSQL**. It manages the entire commercial lifecycle of a fragrance/perfume retail business:

1. **Procurement & Batch Costing**:
   - The `OWNER` creates a **Batch** (`createBatch`) linked to a **Supplier**, recording `BatchItem` quantities, `unitCost`, `purchaseCost`, and `additionalCosts` (shipping/customs).
   - Stock is added to `BatchItem.quantityRemaining` and logged in `InventoryTransaction`.
2. **Dual-Client Point of Sale (POS)**:
   - **Desktop/Owner (`(op)`)** and **Mobile/Worker (`/mobile/sell`)** both record sales via `createSale` / `executeIdempotentSaleCreation`.
   - `allocateStockFIFO` deducts sold quantities from the **oldest active `BatchItem`s first** (by `purchaseDate` ascending), calculating exact batch-level `totalCost` and `grossProfit`.
   - Workers on `/mobile` can operate **offline**: sales, new customers, and debt payments are queued in IndexedDB (`avencia_mobile_db`) with `offlineId` idempotency keys and replayed automatically by `syncManager` when online.
3. **Credit, Receivables & FIFO Debt Settlement**:
   - Partial or unpaid sales set `paymentStatus` (`PARTIAL` / `UNPAID`) and `balanceDue`.
   - When a customer pays later (`recordDebtPayment`), `previewDebtPaymentAllocation` / `recordDebtPayment` allocates the payment across open invoices in **FIFO order** (oldest unpaid sale first), updating `Sale.amountPaid`, `Sale.balanceDue`, and `DebtPayment.allocationBreakdown`.
   - `runDebtReminderScan` and `/api/whatsapp/remind` send upcoming, due-today, and overdue reminders via Web Push and WhatsApp URLs/logs.
4. **Cash Custody & Bank Deposit Reconciliation**:
   - `recordBankDeposit` records physical cash/MoMo bank deposits (`BankDeposit`) and allocates them FIFO against collected cash/payment items (`DepositAllocation`) via `calculateDepositAllocations` and `buildCollectionsReport`.
5. **Expenses, Net Profit & 50/30/20 Profit Allocation**:
   - Operational expenses (`createExpense`) are deducted from `grossProfit` to yield **Net Profit** (`calculateNetProfit`).
   - `allocateProfit50_30_20` / `allocateProfit` distributes available cash-backed profit (`calculateCashBackedSummary`) into **50% Savings**, **30% Needs**, and **20% Wants** (`ProfitAllocation` + `SavingsTransaction`).
6. **Event-Driven Automation, AI & Feedback**:
   - Domain mutations emit `BusinessEvent`s (`BusinessEventType`) to `automationEngine`, triggering in-app `Notification`s, Web Push (`sendPushNotification`), and scheduled summaries (`runDailySummary`, `runWeeklySummary`).
   - **Ask Avencia** (`askAvencia` / `processAIChat`) connects to Google Gemini (`@google/genai`) with function-calling tools (`AVENCIA_TOOLS`), gated by the `ALLOW_REAL_DATA_AI_TRANSMISSION` privacy guard.
   - `CustomerFeedback` records post-sale or general product feedback and computes sentiment/category insights (`calculateProductInsights`).

---

## 2. Technology Stack

Verified from [`package.json`](./package.json) and [`tsconfig.json`](./tsconfig.json):

| Layer | Technology | Version / Configuration |
| :--- | :--- | :--- |
| **Framework** | Next.js (App Router) | `^15.1.7` |
| **UI Runtime** | React / React DOM | `^19.0.0` |
| **Language** | TypeScript | `^5.7.3` (`strict: true`, path alias `@/*` -> `./src/*`) |
| **Styling** | Tailwind CSS, PostCSS, Autoprefixer | `^3.4.17`, `^8.5.2`, `^10.4.20` |
| **ORM & DB** | Prisma (`@prisma/client`, `prisma`) + Neon PostgreSQL | `^6.4.1` |
| **Auth** | `next-auth` (`5.0.0-beta.25`), `@auth/prisma-adapter` (`^2.7.4`), custom `avencia_session` JWT + DB `Session`, `bcryptjs` (`^3.0.2`) |
| **Validation** | Zod | `^3.24.2` |
| **Client State** | SWR | `^2.5.1` |
| **AI SDK** | `@google/genai` | `^2.30.0` (default `gemini-3.8-flash`) |
| **Barcode** | `@zxing/browser` (`^0.2.1`), `@zxing/library` (`^0.23.0`) | Camera & image decoding |
| **Messaging** | `web-push` (`^3.6.7`), `nodemailer` (`^8.0.11`) | VAPID Push & SMTP Email |
| **Icons & CSS** | `lucide-react` (`^0.475.0`), `clsx` (`^2.1.1`), `tailwind-merge` (`^3.0.1`) | |

---

## 3. Edge Middleware, Auth & Security Layer

### `src/middleware.ts`
- **Public Assets**: Bypasses `/_next`, `/logo/`, `/icons/`, and dotted static files.
- **Public APIs**: Allows `/api/auth/*`, `/api/team/accept-invite`, and `/api/automation/cron`.
- **Public Pages**: Allows `/login`, `/setup`, `/forgot-password`, `/invite/[token]`, `/reset-password/[token]`, and PWA assets (`/manifest.json`, `/manifest-mobile.json`, `/favicon.ico`, `/sw.js`). Authenticated users visiting `/login` or `/setup` are redirected to `/` (`OWNER`) or `/mobile` (`WORKER`).
- **Session Gate**: Reads `avencia_session` cookie and verifies it with `verifySessionToken`. Missing/invalid tokens return `401` for `/api/*` or redirect to `/login` (with `?mobile=true` for `/mobile*`).
- **Role Isolation**: Users with `role === "WORKER"` are strictly redirected to `/mobile` if they request any non-`/mobile`, non-`/api/` route.
- **Header Injection**: Injects `x-user-id` and session context headers for downstream handlers.

### `src/lib/auth/`
| File | Exported Functions & Constants | Responsibility |
| :--- | :--- | :--- |
| `password.ts` | `hashPassword`, `verifyPassword` | `bcryptjs` password hashing and verification. |
| `token.ts` | `SessionPayload`, `bufferToBase64Url`, `base64UrlToUint8Array`, `utf8ToBase64Url`, `base64UrlToUtf8`, `signSessionToken`, `verifySessionToken`, `hashToken` | Edge-compatible WebCrypto HMAC-SHA256 JWT signing/verification and SHA-256 token hashing. |
| `session.ts` | `SESSION_COOKIE_NAME` (`"avencia_session"`), `SESSION_MAX_AGE_SECONDS` (30d), `INACTIVITY_TIMEOUT_MS` (7d), `AuthContext`, `createDatabaseSession`, `revokeSession`, `revokeAllUserSessions`, `extractTokenFromRequest`, `getAuthenticatedUser`, `requireAuth`, `requireServerActionAuth` | Authoritative DB `Session` creation, 7-day inactivity & revocation checks, and API/Server Action auth guards. |

### `src/lib/validation/schemas.ts`
Zod schemas & inferred types: `createProductSchema`, `updateProductSchema`, `batchItemSchema`, `createBatchSchema`, `saleItemSchema`, `createSaleSchema`, `createExpenseSchema`, `allocateProfitSchema`, `allocateProfit503020Schema`, `createCustomerSchema`, `updateCustomerSchema`, `reportDateFilterSchema`.

---

## 4. Domain Services (`src/lib/services/`)

Every business operation lives in a dedicated service module:

| File | Main Exported Functions & Types | Operational Responsibility |
| :--- | :--- | :--- |
| `sales.ts` | `normalizePaymentMethod`, `createSale`, `voidSale`, `getSales`, `editSale`, `requestSaleCancellation`, `reviewSaleCancellation`, `getCancellationRequests` | Transactional POS sale creation with FIFO batch deduction, sale voiding & stock restoration, owner sale editing, and worker-to-owner cancellation request/approval workflow. |
| `sales-idempotency-auth.ts` | `buildIdempotencyMarker`, `extractIdempotencyMarker`, `stripIdempotencyMarker`, `mergeNotesPreservingIdempotencyMarker`, `hasActiveDebtPaymentsForSale`, `validateSaleEditAuthorization`, `validateSaleCancellationRequestAuthorization`, `executeIdempotentSaleCreation` | Prevents duplicate offline/retry sale submissions via `[IDEMPOTENCY:...]` markers and enforces edit/cancellation authorization rules. |
| `batches.ts` | `createBatch`, `getActiveBatches`, `getBatches`, `toggleBatchStatus`, `closeBatch`, `syncBatchStatus`, `updateBatchAdditionalCosts` | Procurement batch creation, `BatchItem` stock initialization, additional cost updates, and batch lifecycle (`ACTIVE` / `COMPLETED` / `CLOSED`). |
| `inventory.ts` | `adjustStock`, `getInventorySummary`, `getInventoryLedger` | Manual stock adjustments (`InventoryTransaction`), current stock aggregation across active batches, and full inventory ledger. |
| `products.ts` | `createProduct`, `getProducts`, `getProductById`, `getProductByBarcode`, `updateProduct`, `deleteProduct` | Product catalog CRUD, SKU/barcode lookup, and soft deactivation. |
| `suppliers.ts` | `createSupplier`, `getSuppliers`, `getSupplierById`, `updateSupplier`, `deleteSupplier` | Supplier directory CRUD and linked batch history. |
| `customers.ts` | `createCustomer`, `getCustomers`, `getCustomerById`, `updateCustomer`, `deleteCustomer`, `getCustomerPurchaseHistory`, `getCustomerSpendingMetrics` | Customer CRM, purchase history, and spending/receivables metrics. |
| `debt.ts` | `isDebtPaymentReversed`, `emitCustomerDebtCreated`, `previewDebtPaymentAllocation`, `recordDebtPayment`, `reverseDebtPayment`, `getDebtorsList`, `getDebtDashboardSummary` | FIFO debt payment allocation across unpaid/partial sales, payment reversal, debtor aging list, and receivables summary. |
| `debt-reminder.ts` | `runDebtReminderScan`, `updateSaleDueDate` | Scans sales with upcoming/due-today/overdue `dueDate`s and triggers push/WhatsApp reminders; updates invoice due dates. |
| `collections.ts` | `getWeeklyCollectionsReport`, `recordBankDeposit`, `getBankDeposits` | Weekly cash/MoMo collections breakdown and FIFO `BankDeposit` -> `DepositAllocation` reconciliation. |
| `expenses.ts` | `createExpense`, `getExpenses`, `updateExpense`, `voidExpense` | Operational expense logging, editing, and voiding by `ExpenseCategory`. |
| `profit.ts` | `getFinancialSummary`, `allocateProfit50_30_20`, `allocateProfit`, `getAllocations` | Computes gross/net/cash-backed allocatable profit and records `ProfitAllocation` (50% Savings, 30% Needs, 20% Wants) + `SavingsTransaction`s. |
| `savings.ts` | `recordSavingsTransaction`, `getSavingsSummary`, `getSavingsTransactions` | Savings vault deposits, withdrawals, and balance ledger. |
| `reports.ts` | `getSalesReport`, `getProductReport`, `getBatchReport`, `getExpenseReport`, `getProfitReport` | Aggregated analytical reports for sales, product performance, batch ROI, expenses, and P&L. |
| `feedback.ts` | `createFeedback`, `getFeedbackList`, `getFeedbackById`, `updateFeedback`, `deleteFeedback`, `getProductInsightsService`, `getFeedbackFormData` | Customer feedback CRUD, status management, and product-level sentiment/category insights. |
| `notifications.ts` | `createNotification`, `getNotifications`, `getUnreadCount`, `markNotificationAsRead`, `markAllNotificationsAsRead`, `deleteNotification`, `evaluateInventoryTransitions` | In-app notification center with deduplication (`dedupeKey`) and low-stock/out-of-stock transition detection. |
| `push.ts` | `getPublicVapidKey`, `registerPushSubscription`, `unregisterPushSubscription`, `getDeviceSubscriptions`, `sendPushNotification` | Web Push VAPID subscription management and delivery logging (`PushDeliveryLog`). |
| `whatsapp.ts` | `buildWhatsAppMessage`, `sendOrQueueWhatsAppMessage`, `getWhatsAppLogs` | Generates and logs WhatsApp debt/receipt messages (`WhatsAppLog`). |
| `email.ts` | `sendWorkerInvitationEmail`, `sendPasswordResetEmail`, `testEmailConnection` | Nodemailer SMTP transactional emails for worker onboarding and password resets. |
| `team.ts` | `getWorkersList`, `getPendingInvitations`, `createWorkerInvitation`, `revokeWorkerInvitation`, `resendWorkerInvitation`, `deactivateWorker`, `activateWorker`, `acceptWorkerInvitation` | Worker invitation tokens, activation/deactivation (revoking sessions), and role management. |
| `profile.ts` | `getProfile`, `updateBusinessProfile`, `updateOwnerProfile` | Business metadata and owner profile updates. |
| `settings.ts` | `getSettings`, `updateSettings` | Business `Setting` (`lowStockThreshold`, `currency`, `defaultPaymentMethod`) and `NotificationSetting`. |
| `audit.ts` | `logAudit`, `getAuditLogs` | Immutable `AuditLog` recording IP, user agent, entity, and action details. |

---

## 5. Pure Calculation & Inventory Engines

| File | Exported Functions | Mathematical / Algorithmic Behavior |
| :--- | :--- | :--- |
| `src/lib/inventory/fifo.ts` | `allocateStockFIFO(availableBatches, quantityRequested)` | Sorts `AvailableBatchStock` by `purchaseDate` ascending (oldest first), deducts sequentially, and returns `allocations`, `totalCost` (2dp), `isFullyAllocated`, and `unfulfilledQuantity`. |
| `src/lib/calculations/financial.ts` | `calculateSaleItemProfit`, `calculateSaleTotals`, `calculateNetProfit`, `calculate50_30_20Allocation`, `validateProfitAllocation`, `calculateSaleCashRealization`, `calculateCashBackedSummary` | Pure 2-decimal financial math: item revenue/cost/profit, discount-validated sale totals, net profit (`grossProfit - totalExpenses`), 50/30/20 split (Wants = remainder to avoid rounding drift), and cash-backed profit realization. |
| `src/lib/calculations/collections.ts` | `roundToTwoDecimals`, `extractCollectionItems`, `calculateDepositAllocations`, `buildCollectionsReport` | Extracts cash/MoMo collections from sales & debt payments, allocates `BankDeposit`s FIFO against unallocated collections, and builds daily/period summaries. |
| `src/lib/calculations/feedback.ts` | `FEEDBACK_SOURCES`, `FEEDBACK_CATEGORIES`, `FEEDBACK_STATUSES`, `isPositiveFeedback`, `isConcernFeedback`, `calculateProductInsights` | Classifies feedback items and aggregates per-product ratings, concern counts, and business-wide insights. |
| `src/lib/barcode/decoder.ts` | `normalizeBarcode`, `decodeBarcodeFromImageFile` | Normalizes scanned codes and decodes barcodes from uploaded image files using `@zxing`. |
| `src/lib/utils.ts` | `cn`, `formatCurrency`, `serializePlainObject`, `formatGhanaPhoneNumber`, `generateProductSku`, `getBusinessDayBounds`, `parseNaturalDateRange` | Tailwind class merging, currency formatting, Ghana phone normalization, SKU generation, and business-day date bounds. |

---

## 6. AI Assistant & Automation Engine

### AI Assistant (`src/lib/ai/`)
| File | Exports | Role |
| :--- | :--- | :--- |
| `gemini.ts` | `getGeminiApiKey`, `getGeminiModel`, `isGeminiConfigured`, `isRealDataTransmissionAllowed`, `getGeminiClient`, `formatGeminiError` | Manages Gemini SDK singleton, defaults to `gemini-3.8-flash`, formats quota/timeout errors, and enforces `ALLOW_REAL_DATA_AI_TRANSMISSION === "true"`. |
| `tools.ts` | `AVENCIA_TOOLS`, `executeAITool` | Declares and executes read-only business intelligence tools for Gemini function calling. |
| `provider.ts` | `processAIChat` | Orchestrates multi-turn Gemini conversation with tool execution loop. |
| `service.ts` | `askAvencia` | Entry point for `/api/ai/chat`, enforcing owner auth and privacy guard. |
| `types.ts` | `ChatMessage`, `AIToolDefinition`, `AIToolResult`, `AuthUserContext`, `AIChatRequest`, `AIChatResponse` | Shared AI TypeScript contracts. |

### Automation Engine (`src/lib/automation/`)
| File | Exports | Role |
| :--- | :--- | :--- |
| `events.ts` | `BusinessEventType` (29 event types), `BusinessEvent` | Defines events across Sales, Inventory, Batches, Customer/Debt, Expense/Finance, and System. |
| `actions.ts` | `ActionType`, `AutomationAction`, `ActionExecutionResult`, `executeAction` | Executes automation side effects (notifications, push, etc.). |
| `engine.ts` | `ProcessResult`, `AutomationEngine`, `automationEngine` | Processes emitted `BusinessEvent`s, checks `NotificationSetting` & `dedupeKey`, and logs `AutomationExecution`. |
| `scheduler.ts` | `getISOWeekString`, `runDailySummary`, `runWeeklySummary`, `scanDormantCustomers`, `cleanupExpiredNotifications`, `runDebtReminders` | Scheduled jobs invoked by `/api/automation/cron`. |

---

## 7. Offline-First Mobile PWA & Sync (`src/lib/mobile/`, `public/`)

- **Dual Manifests**:
  - [`public/manifest.json`](./public/manifest.json): `"Avencia OP"`, `start_url: "/"`, `scope: "/"`, `display: "standalone"`.
  - [`public/manifest-mobile.json`](./public/manifest-mobile.json): `"Avencia Mobile"`, `start_url: "/mobile"`, `scope: "/mobile"`, `orientation: "portrait-primary"`.
- **Service Worker ([`public/sw.js`](./public/sw.js))**: Handles offline asset caching and incoming Web Push events.
- **IndexedDB (`src/lib/mobile/db.ts`)**: Database `avencia_mobile_db` (v2) with stores: `products`, `customers`, `pendingSales` (indexed by `status`, `createdAt`), `pendingCustomers`, `pendingDebtPayments`, and `metadata`. Exports `getDB`, `cacheProducts`, `getCachedProducts`, `cacheCustomers`, `putCachedCustomer`, `getCachedCustomers`, `addPendingCustomer`, `getPendingCustomers`, `removePendingCustomer`, `addPendingSale`, `getPendingSales`, `updatePendingSale`, `removePendingSale`, `addPendingDebtPayment`, `getPendingDebtPayments`, `updatePendingDebtPayment`, `removePendingDebtPayment`, `setMeta`, `getMeta`, `clearAllOfflineData`.
- **Sync & Idempotency**:
  - `src/lib/mobile/sync.ts` (`syncManager`): Replays queued offline customers, sales, and debt payments to the server when online.
  - `src/lib/mobile/draft-idempotency.ts` (`createDraftIdempotencyKey`, `DraftSubmissionController`, `createDraftSubmissionController`, `canUserEditPriceOrDiscount`, `resolveAuthoritativeCartUnitPrice`, `resolveAuthoritativeDiscount`, `buildServerConfirmedSaleReceipt`, `buildServerConfirmedDebtReceipt`): Prevents double-submit and enforces authoritative server pricing/receipts.
  - `src/lib/mobile/hooks.ts` (`useOnlineStatus`, `useSyncStatus`, `useMobileProducts`, `useMobileCustomers`, `usePendingQueue`): React hooks for offline-aware mobile UI.
  - `src/lib/mobile/whatsapp.ts` (`cleanPhoneForWhatsApp`, `getDebtReminderWhatsAppUrl`, `getCustomerGreetingWhatsAppUrl`, `getSaleReceiptWhatsAppUrl`, `getPaymentReceiptWhatsAppUrl`, `getInvoiceDebtReminderWhatsAppUrl`): Deep-link WhatsApp message builders.
  - `src/lib/sync/client-sync.ts` (`SyncEntity`, `triggerClientSync`): Cross-tab/client cache invalidation.

---

## 8. Server Actions (`src/lib/actions/`)

| File | Exported Actions |
| :--- | :--- |
| `batch-actions.ts` | `createBatchAction`, `getActiveBatchesAction`, `closeBatchAction`, `updateBatchAdditionalCostsAction` |
| `customer-actions.ts` | `createCustomerAction`, `updateCustomerAction`, `getCustomersAction`, `getCustomerByIdAction`, `deleteCustomerAction`, `getCustomerPurchaseHistoryAction`, `getCustomerSpendingMetricsAction` |
| `expense-actions.ts` | `createExpenseAction`, `getExpensesAction`, `updateExpenseAction`, `voidExpenseAction` |
| `product-actions.ts` | `createProductAction`, `updateProductAction`, `getProductsAction`, `getProductByIdAction`, `getProductByBarcodeAction`, `deleteProductAction` |
| `profit-actions.ts` | `allocateProfitAction`, `allocateProfit503020Action`, `getFinancialSummaryAction` |
| `report-actions.ts` | `getSalesReportAction`, `getProductReportAction`, `getBatchReportAction`, `getExpenseReportAction`, `getProfitReportAction` |
| `sale-actions.ts` | `createSaleAction`, `voidSaleAction` |
| `savings-actions.ts` | `recordSavingsTransactionAction`, `getSavingsSummaryAction`, `getSavingsTransactionsAction` |

---

## 9. Complete REST API Reference (`src/app/api/`)

| Route Path | Methods | Purpose |
| :--- | :--- | :--- |
| `/api/auth/login` | `POST` | Authenticate user & create DB `Session` + `avencia_session` cookie |
| `/api/auth/logout` | `POST` | Revoke current DB session & clear cookie |
| `/api/auth/me` | `GET` | Return current authenticated user & business context |
| `/api/auth/setup` | `POST` | Initial owner & business bootstrap |
| `/api/auth/sessions` | `GET`, `DELETE` | List or revoke active user sessions |
| `/api/auth/forgot-password` | `POST` | Generate `PasswordResetToken` & send email |
| `/api/auth/reset-password` | `POST` | Verify token, update password, revoke all sessions |
| `/api/team` | `GET`, `POST` | List workers/invitations; create worker invitation |
| `/api/team/[id]` | `PATCH` | Activate/deactivate worker |
| `/api/team/accept-invite` | `GET`, `POST` | Validate & accept `WorkerInvitation` |
| `/api/team/invitations/[id]` | `DELETE`, `POST` | Revoke or resend worker invitation |
| `/api/team/test-email` | `POST` | Test SMTP email configuration |
| `/api/products` | `GET`, `POST` | List/search products; create product |
| `/api/products/[id]` | `GET`, `PATCH` | Get or update product |
| `/api/products/barcode` | `GET` | Lookup product by barcode |
| `/api/batches` | `GET`, `POST` | List batches; create procurement batch |
| `/api/batches/[id]` | `GET`, `PATCH` | Get batch details; update batch/additional costs |
| `/api/batches/[id]/items` | `POST` | Add items to batch |
| `/api/batches/[id]/close` | `POST` | Close batch |
| `/api/inventory` | `GET` | Get inventory summary & ledger |
| `/api/inventory/adjust` | `POST` | Record manual stock adjustment |
| `/api/suppliers` | `GET`, `POST` | List or create suppliers |
| `/api/suppliers/[id]` | `GET`, `PATCH`, `DELETE` | Get, update, or delete supplier |
| `/api/sales` | `GET`, `POST`, `DELETE` | List sales, create FIFO sale (idempotent), void sale |
| `/api/sales/[id]/edit` | `PATCH` | Owner edit of sale details |
| `/api/sales/[id]/cancel-request` | `POST` | Worker submits `SaleCancellationRequest` |
| `/api/sales/cancellations` | `GET`, `POST` | List cancellation requests; owner approve/reject |
| `/api/customers` | `GET`, `POST` | List/search customers; create customer |
| `/api/debt` | `GET`, `POST`, `PATCH`, `DELETE` | Debtors list, record FIFO debt payment, update due date, reverse payment |
| `/api/debt/preview` | `POST` | Preview FIFO debt allocation before committing |
| `/api/deposits` | `GET`, `POST` | List or record `BankDeposit` with FIFO allocation |
| `/api/reports/collections` | `GET` | Weekly collections & bank deposit reconciliation report |
| `/api/expenses` | `GET`, `POST`, `PATCH`, `DELETE` | List, create, update, or void expenses |
| `/api/profit` | `GET`, `POST` | Get financial summary; execute 50/30/20 or custom profit allocation |
| `/api/feedback` | `GET`, `POST` | List or create `CustomerFeedback` |
| `/api/feedback/[id]` | `GET`, `PATCH`, `DELETE` | Get, update, or delete feedback |
| `/api/feedback/form-data` | `GET` | Load customers/products/sales/batches for feedback form |
| `/api/feedback/insights` | `GET` | Aggregated product & business feedback insights |
| `/api/ai/chat` | `POST` | "Ask Avencia" Gemini AI chat endpoint |
| `/api/automation/cron` | `GET`, `POST` | Cron trigger for daily/weekly summaries, dormant scan, debt reminders, cleanup |
| `/api/automation/history` | `GET` | View `AutomationExecution` logs |
| `/api/notifications` | `GET` | List user/business notifications |
| `/api/notifications/unread-count` | `GET` | Unread notification count |
| `/api/notifications/read-all` | `PATCH` | Mark all notifications as read |
| `/api/notifications/[id]/read` | `PATCH` | Mark single notification as read |
| `/api/notifications/[id]` | `DELETE` | Delete notification |
| `/api/push/vapid-public-key` | `GET` | Return public VAPID key |
| `/api/push/subscribe` | `POST` | Register Web Push subscription |
| `/api/push/unsubscribe` | `POST` | Unregister Web Push subscription |
| `/api/push/devices` | `GET` | List subscribed devices |
| `/api/push/test` | `POST` | Send test push notification |
| `/api/whatsapp/remind` | `POST` | Build/log WhatsApp debt reminder |
| `/api/settings` | `GET`, `POST` | Read or update business & notification settings |
| `/api/profile` | `GET`, `PATCH` | Read or update owner/business profile |
| `/api/audit` | `GET` | Query `AuditLog` entries |
| `/api/data/export` | `GET` | Export business data |
| `/api/sync/status` | `GET` | Mobile/client sync health & status |

---

## 10. UI Pages & Components

### App Router Pages (`src/app/`)
- **Root**: `layout.tsx`, `globals.css`, `not-found.tsx`
- **Auth Pages**: `login/page.tsx`, `setup/page.tsx`, `forgot-password/page.tsx`, `reset-password/[token]/page.tsx`, `invite/[token]/page.tsx`
- **Owner (`(op)/`)**: `layout.tsx`, `page.tsx` (Dashboard), `sales/page.tsx`, `batches/page.tsx`, `batches/[id]/page.tsx`, `inventory/page.tsx`, `products/page.tsx`, `suppliers/page.tsx`, `customers/page.tsx`, `expenses/page.tsx`, `profit/page.tsx`, `reports/page.tsx`, `feedback/page.tsx`, `ai/page.tsx`, `settings/page.tsx`, `settings/[category]/page.tsx`, `profile/page.tsx`
- **Mobile Worker (`mobile/`)**: `layout.tsx`, `page.tsx`, `sell/page.tsx`, `sales/page.tsx`, `products/page.tsx`, `customers/page.tsx`, `more/page.tsx`

### Component Modules (`src/components/`)
- **`ui/`**: Reusable design system primitives (`Badge`, `Button`, `Card`, `ConfirmDialog`, `DateRangeBar`, `EmptyState`, `FilterChips`, `FilterTabs`, `IconButton`, `Input`, `LoadingSkeleton`, `MetricCard`, `Money`, `PageHeader`, `SearchField`, `Select`, `Sheet`, `StatGrid`, `StatusBadge`, `SvgCharts`, `Textarea`, `ToastProvider`).
- **`layout/`**: `AppShell`, `AppHeader`, `Header`, `DesktopSidebar`, `Sidebar`, `SideDrawer`, `MobileNav`, `MobileBottomNav`, `MoreSheet`, `FloatingActionButton`, `ProfileDropdown`, `AiFloatingOrb`.
- **`mobile/`**: `MobileHeader`, `MobileNavBar`, `MobileAiOrb`, `DesktopOpBanner`, `InlineCustomerModal`, `RecordPaymentModal`, `SyncStatusBadge`, `PwaInstallBanner`, `PwaInstallModal`, `PwaSettingsCard`.
- **`dashboard/`**: `InteractiveDashboard`, `AttentionRequired`.
- **`sales/`**: `CancellationQueueCard`, `ReceiptModal`.
- **`feedback/`**: `RecordFeedbackSheet`, `FeedbackHistoryList`, `FeedbackDetailSheet`, `ProductInsightsView`.
- **`notifications/`**: `NotificationBell`, `NotificationCenter`, `NotificationSettingsCard`.
- **`settings/`**: `SettingsContext`, `SettingsSidebar`, `categories.ts`, `UnsavedChangesModal`.
- **`providers/`**: `ClientProviders`, `LiveSyncProvider`, `ServiceWorkerRegister`, `SessionMonitor`.
- **Feature Components**: `AuditLogCard` (`audit/`), `QuickPinLock` (`auth/`), `WeeklyCollectionsSection` (`reports/`), `CameraScanner` (`scanner/`), `TeamManagementCard` (`team/`), `ThemeProvider` (`theme/`).
- **Hooks (`src/lib/hooks/`)**: `usePwaInstall.ts` (`detectIsStandalone`, `detectPlatform`, `detectIsSafari`, `usePwaInstall`), `useWebPush.ts` (`urlBase64ToUint8Array`, `detectDeviceName`, `useWebPush`).

---

## 11. Database Layer & Schema Reference (`prisma/schema.prisma`)

Database client singleton in [`src/lib/db/prisma.ts`](./src/lib/db/prisma.ts) exports `prisma`, `DEFAULT_BUSINESS_ID` (`"biz_default_avencia"`), and `ensureDefaultBusiness()`.

### Enums (15)
`Role` (`OWNER`, `WORKER`), `BatchStatus`, `InventoryTransactionType`, `PaymentStatus`, `SaleStatus`, `PaymentMethod`, `ExpenseCategory`, `AllocationType`, `SavingsTransactionType`, `CancellationStatus`, `WhatsAppDeliveryStatus`, `WhatsAppMessageType`, `FeedbackSource`, `FeedbackCategory`, `FeedbackStatus`.

### Models (29)
- **`User`**: `id, name, email, passwordHash, role, isActive, businessId, createdAt, updatedAt`
- **`Business`**: `id, name, phone, address, description, currency, ownerId, createdAt, updatedAt`
- **`Product`**: `id, businessId, name, sku, barcode, description, category, brand, size, sellingPrice, defaultCostPrice, lowStockThreshold, isActive, createdAt, updatedAt`
- **`Supplier`**: `id, businessId, name, contactPerson, phone, email, address, notes, createdAt, updatedAt`
- **`Batch`**: `id, businessId, supplierId, reference, purchaseDate, status, purchaseCost, additionalCosts, totalInvestment, notes, createdAt, updatedAt`
- **`BatchItem`**: `id, batchId, productId, quantityPurchased, unitCost, totalCost, quantityRemaining, createdAt, updatedAt`
- **`InventoryTransaction`**: `id, businessId, productId, batchId, type, quantity, referenceId, note, createdAt`
- **`Customer`**: `id, businessId, name, phone, email, notes, isActive, createdAt, updatedAt`
- **`Sale`**: `id, businessId, customerId, creatorId, lastEditorId, lastEditedAt, saleDate, subtotal, discount, totalAmount, totalCost, grossProfit, paymentMethod, paymentStatus, amountPaid, balanceDue, dueDate, status, notes, editHistory, createdAt, updatedAt`
- **`SaleItem`**: `id, saleId, productId, batchId, quantity, unitPrice, unitCost, revenue, cost, profit, createdAt`
- **`DebtPayment`**: `id, businessId, customerId, collectorId, saleId, amount, paymentMethod, idempotencyKey, allocationBreakdown, notes, paymentDate, createdAt`
- **`SaleCancellationRequest`**: `id, businessId, saleId, requesterId, reason, status, reviewerId, reviewedAt, rejectionReason, createdAt, updatedAt`
- **`BankDeposit`**: `id, businessId, createdById, amount, depositDate, reference, notes, idempotencyKey, createdAt, updatedAt`
- **`DepositAllocation`**: `id, businessId, depositId, amount, collectionType, collectionId, collectionDate, createdAt`
- **`Expense`**: `id, businessId, batchId, category, description, amount, expenseDate, notes, createdAt, updatedAt`
- **`ProfitAllocation`**: `id, businessId, amount, type, source, allocationDate, notes, createdAt`
- **`SavingsTransaction`**: `id, businessId, type, amount, referenceId, description, createdAt`
- **`Setting`**: `id, businessId, lowStockThreshold, currency, defaultPaymentMethod, createdAt, updatedAt`
- **`Notification`**: `id, businessId, userId, type, category, severity, title, message, actionLabel, actionUrl, entityType, entityId, metadata, dedupeKey, isRead, readAt, createdAt, expiresAt`
- **`NotificationSetting`**: `id, businessId, lowStockEnabled, outOfStockEnabled, stockRestoredEnabled, saleCompletedEnabled, partialPaymentEnabled, unpaidSaleEnabled, paymentReceivedEnabled, batchCreatedEnabled, batchCompletedEnabled, expenseEnabled, largeExpenseThreshold, batchNearCompletionThreshold, dormantCustomerDays, dailySummaryEnabled, weeklySummaryEnabled, profitAllocatedEnabled, securityEnabled, pushEnabled, upcomingRemindersEnabled, upcomingDaysAdvance, dueTodayEnabled, overdueEnabled, overdueIntervalDays, showCustomerDetailsInPush, quietHoursStart, quietHoursEnd, timezone, createdAt, updatedAt`
- **`AutomationExecution`**: `id, businessId, eventType, eventId, actionType, status, dedupeKey, error, metadata, createdAt, executedAt`
- **`WhatsAppLog`**: `id, businessId, customerId, messageType, phone, message, status, error, dedupeKey, sentAt, deliveredAt, createdAt`
- **`PushSubscription`**: `id, businessId, userId, endpoint, p256dh, auth, userAgent, deviceName, isActive, createdAt, updatedAt`
- **`PushDeliveryLog`**: `id, businessId, notificationType, entityType, entityId, customerId, saleId, scheduledDate, dedupeKey, title, body, status, recipientCount, error, sentAt, createdAt`
- **`Session`**: `id, userId, tokenHash, expiresAt, revokedAt, userAgent, ipAddress, createdAt, lastActiveAt`
- **`WorkerInvitation`**: `id, businessId, email, name, tokenHash, expiresAt, usedAt, revokedAt, invitedById, createdAt`
- **`AuditLog`**: `id, businessId, userId, action, entityType, entityId, details, ipAddress, userAgent, createdAt`
- **`PasswordResetToken`**: `id, email, tokenHash, expiresAt, usedAt, createdAt`
- **`CustomerFeedback`**: `id, businessId, customerId, productId, saleId, batchId, createdById, source, category, comments, rating, feedbackDate, status, internalNotes, createdAt, updatedAt`

---

## 12. Environment, Scripts & Testing

### Environment Variables ([`.env.example`](./.env.example))
- `DATABASE_URL` — Neon PostgreSQL connection string (`?sslmode=require`)
- `AUTH_SECRET` — Strong 32+ character secret for JWT signing
- `NEXTAUTH_URL` — Application base URL
- `GEMINI_API_KEY` — Google Gemini API key
- `GEMINI_MODEL` — Default `gemini-3.8-flash`
- `ALLOW_REAL_DATA_AI_TRANSMISSION` — `"false"` (default) or `"true"`
- Runtime secrets also used by services: `CRON_SECRET`, SMTP configuration, and VAPID keys.

### Operational Scripts (`execution/`)
- `execution/check_sales_and_stock.mjs` — Verifies sales and stock consistency
- `execution/verify_cancellation_flow.mjs` — Tests `createSale`, `requestSaleCancellation`, `reviewSaleCancellation`, `getCancellationRequests`
- `execution/clear_business_data.mjs` — Wipes transactional data while preserving `User`, `Business`, `Session`, `Setting`, `NotificationSetting`, `PushSubscription`
- `execution/restore_stock_and_clear_sales.mjs` — Quarantined stock restoration utility
- `execution/remove_workers.mjs` — CLI utility (requires `--confirm`) to remove worker accounts

### Test Suites
- **Unit/Service Tests (`src/lib/`)**: `src/lib/calculations/financial.test.ts`, `src/lib/inventory/fifo.test.ts`, `src/lib/services/business_logic_qa.test.ts`, `src/lib/services/sales_debt_automation.test.ts`
- **Integration & QA Suites (`tests/` & `test/`)**: `phase_2a_stabilization.test.mjs`, `phase_2a_conditional_remediation.test.mjs`, `qa_authorization_security.test.js`, `qa_business_logic.test.js`, `qa_ai_assistant.test.js`, `cash_backed_allocation.test.js`, `weekly_collections_and_bank_deposits.test.mjs`, `customer_feedback_and_insights.test.mjs`, `ai_gemini_integration.test.mjs`, `pwa_installation.test.js`, `settings_navigation_architecture.test.js`, `test_payment_due_date_system.js`, `test/test_debt_push_system.js`
