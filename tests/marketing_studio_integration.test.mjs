import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);
const ts = require(path.join(REPO_ROOT, "node_modules/typescript"));
const PRISMA_CLIENT_ENTRY = require.resolve("@prisma/client");

const PRISMA_SHIM_URL = "mkt-int://prisma-shim";
const NEXT_SERVER_SHIM_URL = "mkt-int://next-server-shim";
const NEXT_CACHE_SHIM_URL = "mkt-int://next-cache-shim";
const NEXT_HEADERS_SHIM_URL = "mkt-int://next-headers-shim";

process.env.AUTH_SECRET = "marketing_integration_secret_at_least_32_bytes_long";
process.env.CLOUDINARY_URL = "cloudinary://123456:test_secret_key@avencia-test-cloud";

globalThis.__MKT_PRISMA__ = {};
globalThis.__MKT_REVALIDATED__ = [];

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@prisma/client") {
      return nextResolve(pathToFileURL(PRISMA_CLIENT_ENTRY).href, context);
    }
    if (specifier === "@/lib/db/prisma" || specifier.endsWith("/db/prisma")) {
      return { url: PRISMA_SHIM_URL, shortCircuit: true };
    }
    if (specifier === "next/server") {
      return { url: NEXT_SERVER_SHIM_URL, shortCircuit: true };
    }
    if (specifier === "next/cache") {
      return { url: NEXT_CACHE_SHIM_URL, shortCircuit: true };
    }
    if (specifier === "next/headers") {
      return { url: NEXT_HEADERS_SHIM_URL, shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      const target = path.join(REPO_ROOT, "src", specifier.slice(2));
      for (const candidate of [
        target + ".ts",
        target + ".tsx",
        path.join(target, "index.ts"),
        target,
      ]) {
        if (fs.existsSync(candidate)) {
          return nextResolve(pathToFileURL(candidate).href, context);
        }
      }
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !path.extname(specifier)) {
      const parentDir = context.parentURL
        ? path.dirname(fileURLToPath(context.parentURL))
        : REPO_ROOT;
      const target = path.resolve(parentDir, specifier);
      for (const candidate of [target + ".ts", target + ".tsx", path.join(target, "index.ts")]) {
        if (fs.existsSync(candidate)) {
          return nextResolve(pathToFileURL(candidate).href, context);
        }
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === PRISMA_SHIM_URL) {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          export const DEFAULT_BUSINESS_ID = "biz_mkt_test";
          export const prisma = new Proxy({}, {
            get(_target, prop) { return globalThis.__MKT_PRISMA__[prop]; }
          });
          export async function ensureDefaultBusiness(businessId = DEFAULT_BUSINESS_ID) {
            return { id: businessId, currency: "GHS" };
          }
        `,
      };
    }
    if (url === NEXT_CACHE_SHIM_URL) {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          export function revalidatePath(p) {
            globalThis.__MKT_REVALIDATED__.push(p);
          }
        `,
      };
    }
    if (url === NEXT_HEADERS_SHIM_URL) {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          export async function cookies() {
            return { get() { return undefined; } };
          }
        `,
      };
    }
    if (url === NEXT_SERVER_SHIM_URL) {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          export class NextResponse {
            constructor(body, init = {}) {
              this._body = body;
              this.status = init.status || 200;
              this.headers = new Headers(init.headers || {});
              this.cookies = { delete() {} };
            }
            async json() { return JSON.parse(this._body); }
            static json(data, init = {}) {
              return new NextResponse(JSON.stringify(data), init);
            }
          }
          export class NextRequest extends Request {}
        `,
      };
    }
    if (url.endsWith(".ts") || url.endsWith(".tsx")) {
      const filePath = fileURLToPath(url);
      const source = fs.readFileSync(filePath, "utf-8");
      const compiled = ts.transpileModule(source, {
        fileName: filePath,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          esModuleInterop: true,
        },
      });
      return {
        format: "module",
        shortCircuit: true,
        source: compiled.outputText,
      };
    }
    return nextLoad(url, context);
  },
});

const { signSessionToken } = await import("../src/lib/auth/token.ts");
const { deleteCloudinaryMarketingAssetIfUnreferenced } = await import(
  "../src/lib/media/cloudinary.ts"
);
const {
  getPublicMarketingForStorefront,
  recordPublicCampaignClick,
} = await import("../src/lib/marketing/service.ts");
const campaignsRoute = await import("../src/app/api/marketing/campaigns/route.ts");
const campaignByIdRoute = await import("../src/app/api/marketing/campaigns/[id]/route.ts");
const campaignActionsRoute = await import(
  "../src/app/api/marketing/campaigns/[id]/actions/route.ts"
);
const uploadSigRoute = await import(
  "../src/app/api/marketing/image-upload-signature/route.ts"
);
const imageCleanupRoute = await import(
  "../src/app/api/marketing/image-cleanup/route.ts"
);
const publicMarketingRoute = await import("../src/app/api/storefront/marketing/route.ts");
const publicClickRoute = await import("../src/app/api/storefront/marketing/click/route.ts");

function createInMemoryState() {
  let seq = 1;
  const campaigns = [];
  const audits = [];
  const products = [
    {
      id: "prod_oud_01",
      businessId: "biz_mkt_test",
      name: "Royal Oud Extrait",
      category: "Unisex",
      fragranceFamily: "Woody Amber",
      isActive: true,
    },
  ];

  const users = new Map([
    [
      "user_owner",
      {
        id: "user_owner",
        name: "Owner",
        email: "owner@avencia.test",
        role: "OWNER",
        isActive: true,
        businessId: "biz_mkt_test",
      },
    ],
    [
      "user_worker",
      {
        id: "user_worker",
        name: "Worker",
        email: "worker@avencia.test",
        role: "WORKER",
        isActive: true,
        businessId: "biz_mkt_test",
      },
    ],
  ]);

  const sessions = new Map([
    [
      "sess_owner",
      {
        id: "sess_owner",
        userId: "user_owner",
        revokedAt: null,
        expiresAt: new Date(Date.now() + 86_400_000),
        lastActiveAt: new Date(),
        user: users.get("user_owner"),
      },
    ],
    [
      "sess_worker",
      {
        id: "sess_worker",
        userId: "user_worker",
        revokedAt: null,
        expiresAt: new Date(Date.now() + 86_400_000),
        lastActiveAt: new Date(),
        user: users.get("user_worker"),
      },
    ],
  ]);

  let timeTick = 1;
  const nextInstant = (base = Date.now()) => new Date(base + timeTick++);

  const matchesWhere = (row, where = {}) => {
    if (!where) return true;
    if (where.id && row.id !== where.id) return false;
    if (where.businessId && row.businessId !== where.businessId) return false;
    if (where.action && row.action !== where.action) return false;
    if (where.entityId && row.entityId !== where.entityId) return false;
    if (where.createdAt?.gte && new Date(row.createdAt) < where.createdAt.gte) return false;
    if (where.updatedAt !== undefined) {
      const targetMs = new Date(where.updatedAt).getTime();
      if (new Date(row.updatedAt).getTime() !== targetMs) return false;
    }
    if (where.isActive !== undefined && row.isActive !== where.isActive) return false;
    if (where.imageUrl?.contains && !String(row.imageUrl || "").includes(where.imageUrl.contains)) {
      return false;
    }
    if (where.status?.in && !where.status.in.includes(row.status)) return false;
    if (where.AND) {
      for (const clause of where.AND) {
        if (!matchesWhere(row, clause)) return false;
      }
    }
    if (where.OR) {
      const any = where.OR.some((clause) => {
        if (clause.startsAt === null) return row.startsAt === null;
        if (clause.startsAt?.lte) return row.startsAt !== null && new Date(row.startsAt) <= clause.startsAt.lte;
        if (clause.endsAt === null) return row.endsAt === null;
        if (clause.endsAt?.gt) return row.endsAt !== null && new Date(row.endsAt) > clause.endsAt.gt;
        return matchesWhere(row, clause);
      });
      if (!any) return false;
    }
    return true;
  };

  const prismaMock = {
    session: {
      findUnique: async ({ where }) => sessions.get(where.id) || null,
      update: async ({ where, data }) => {
        const s = sessions.get(where.id);
        if (s) Object.assign(s, data);
        return s;
      },
    },
    auditLog: {
      count: async ({ where } = {}) =>
        audits.filter((a) => matchesWhere(a, where)).length,
      create: async ({ data }) => {
        const row = { createdAt: nextInstant(), ...data };
        audits.push(row);
        return row;
      },
    },
    product: {
      findMany: async ({ where }) => products.filter((p) => matchesWhere(p, where)),
      findFirst: async ({ where }) => products.find((p) => matchesWhere(p, where)) || null,
    },
    marketingCampaign: {
      findMany: async ({ where } = {}) =>
        campaigns.filter((c) => matchesWhere(c, where)).map((c) => ({ ...c })),
      findFirst: async ({ where } = {}) => {
        const found = campaigns.find((c) => matchesWhere(c, where));
        return found ? { ...found } : null;
      },
      create: async ({ data }) => {
        const now = nextInstant();
        const row = {
          id: `cmp_${seq++}`,
          ctaClicks: 0,
          lastClickedAt: null,
          publishedAt: null,
          createdAt: now,
          updatedAt: now,
          ...data,
        };
        campaigns.push(row);
        return { ...row };
      },
      update: async ({ where, data }) => {
        const row = campaigns.find((c) => c.id === where.id);
        if (!row) throw new Error("Not found");
        const next = { ...row };
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === "object" && "increment" in v) {
            next[k] = Number(next[k] || 0) + Number(v.increment);
          } else {
            next[k] = v;
          }
        }
        next.updatedAt = nextInstant();
        Object.assign(row, next);
        return { ...row };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const row of campaigns) {
          if (matchesWhere(row, where)) {
            const next = { ...row };
            for (const [k, v] of Object.entries(data)) {
              if (v && typeof v === "object" && "increment" in v) {
                next[k] = Number(next[k] || 0) + Number(v.increment);
              } else {
                next[k] = v;
              }
            }
            next.updatedAt = nextInstant();
            Object.assign(row, next);
            count += 1;
          }
        }
        return { count };
      },
      delete: async ({ where }) => {
        const idx = campaigns.findIndex((c) => c.id === where.id);
        if (idx === -1) throw new Error("Not found");
        const [removed] = campaigns.splice(idx, 1);
        return removed;
      },
      deleteMany: async ({ where }) => {
        let count = 0;
        for (let i = campaigns.length - 1; i >= 0; i--) {
          if (matchesWhere(campaigns[i], where)) {
            campaigns.splice(i, 1);
            count += 1;
          }
        }
        return { count };
      },
    },
    $executeRaw: async (_strings, ...values) => {
      // Used by recordPublicCampaignClick: increments ctaClicks without bumping updatedAt
      const [nowVal, idVal, bizVal] = values;
      const row = campaigns.find((c) => c.id === idVal && c.businessId === bizVal);
      if (!row) return 0;
      row.ctaClicks = Number(row.ctaClicks || 0) + 1;
      row.lastClickedAt = nowVal;
      return 1;
    },
    $transaction: async (fn) => fn(prismaMock),
  };

  return { prismaMock, campaigns, audits };
}

describe("Avencia Marketing Studio — API & Service Integration Tests", () => {
  let state;
  let ownerToken;
  let workerToken;

  beforeEach(async () => {
    state = createInMemoryState();
    globalThis.__MKT_PRISMA__ = state.prismaMock;
    globalThis.__MKT_REVALIDATED__ = [];

    ownerToken = await signSessionToken({
      userId: "user_owner",
      email: "owner@avencia.test",
      role: "OWNER",
      businessId: "biz_mkt_test",
      sessionId: "sess_owner",
    });

    workerToken = await signSessionToken({
      userId: "user_worker",
      email: "worker@avencia.test",
      role: "WORKER",
      businessId: "biz_mkt_test",
      sessionId: "sess_worker",
    });
  });

  it("enforces OWNER-only access on management & upload routes (401 public, 403 worker)", async () => {
    const publicReq = new Request("http://localhost/api/marketing/campaigns", {
      method: "GET",
    });
    const publicRes = await campaignsRoute.GET(publicReq);
    assert.equal(publicRes.status, 401);

    const workerReq = new Request("http://localhost/api/marketing/campaigns", {
      method: "POST",
      headers: {
        Cookie: `avencia_session=${workerToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "Worker Hack" }),
    });
    const workerRes = await campaignsRoute.POST(workerReq);
    assert.equal(workerRes.status, 403);

    const workerUploadRes = await uploadSigRoute.POST(
      new Request("http://localhost/api/marketing/image-upload-signature", {
        method: "POST",
        headers: {
          Cookie: `avencia_session=${workerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ mimeType: "image/webp", fileSize: 1024 }),
      })
    );
    assert.equal(workerUploadRes.status, 403);
  });

  it("creates, publishes, prioritizes, pauses, resumes, duplicates, tracks clicks, and protects shared Cloudinary artwork", async () => {
    const artworkUrl =
      "https://res.cloudinary.com/avencia-test-cloud/image/upload/v1765000000/avencia/marketing/festive-oud-01.webp";

    // 1. Owner creates and publishes high-priority primary campaign
    const createPrimaryRes = await campaignsRoute.POST(
      new Request("http://localhost/api/marketing/campaigns", {
        method: "POST",
        headers: {
          Cookie: `avencia_session=${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "Festive Oud Reserve",
          type: "SEASONAL_PROMOTION",
          headline: "Festive Extrait Reserve",
          message: "Limited bottles available with Accra concierge delivery.",
          announcementText: "Holiday Dispatch: Same-day Accra confirmation.",
          imageUrl: artworkUrl,
          buttonText: "Shop Reserve",
          destinationType: "PRODUCT",
          destinationValue: "prod_oud_01",
          placements: ["HOMEPAGE_BANNER", "ANNOUNCEMENT_BAR"],
          priority: 100,
          status: "ACTIVE",
        }),
      })
    );
    assert.equal(createPrimaryRes.status, 201);
    const primaryBody = await createPrimaryRes.json();
    const primaryId = primaryBody.data.id;
    assert.ok(globalThis.__MKT_REVALIDATED__.includes("/store"));
    assert.equal(state.audits.at(-1).action, "MARKETING_CAMPAIGN_CREATED");

    // 2. Owner creates fallback campaign with lower priority
    const createFallbackRes = await campaignsRoute.POST(
      new Request("http://localhost/api/marketing/campaigns", {
        method: "POST",
        headers: {
          Cookie: `avencia_session=${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "Signature Fallback",
          type: "NEW_ARRIVALS",
          headline: "New Arrivals In Boutique",
          placements: ["HOMEPAGE_BANNER"],
          priority: 40,
          status: "ACTIVE",
          destinationType: "SHOP_ALL",
        }),
      })
    );
    assert.equal(createFallbackRes.status, 201);
    const fallbackId = (await createFallbackRes.json()).data.id;

    // 3. Public storefront returns ONLY the #1 priority winner
    const pub1Res = await publicMarketingRoute.GET(
      new Request("http://localhost/api/storefront/marketing")
    );
    assert.equal(pub1Res.status, 200);
    const pub1 = await pub1Res.json();
    assert.equal(pub1.data.homepageBanner.id, primaryId);
    assert.equal(pub1.data.homepageBanner.ctaHref, "/shop/royal-oud-extrait--prod_oud_01");
    assert.equal(pub1.data.announcement.id, primaryId);
    assert.equal("ctaClicks" in pub1.data.homepageBanner, false);

    // 4. Public click tracking increments ctaClicks WITHOUT mutating updatedAt
    const clickRes = await publicClickRoute.POST(
      new Request("http://localhost/api/storefront/marketing/click", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaignId: primaryId }),
      })
    );
    assert.equal(clickRes.status, 200);
    assert.equal((await clickRes.json()).data.recorded, true);
    const clickedRow = state.campaigns.find((c) => c.id === primaryId);
    assert.equal(clickedRow.ctaClicks, 1);
    assert.equal(
      new Date(clickedRow.updatedAt).toISOString(),
      new Date(primaryBody.data.updatedAt).toISOString()
    );

    // 5. Pause winner using pre-click updatedAt -> succeeds (200) and fallback takes homepage banner
    const pauseRes = await campaignActionsRoute.POST(
      new Request(`http://localhost/api/marketing/campaigns/${primaryId}/actions`, {
        method: "POST",
        headers: {
          Cookie: `avencia_session=${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "pause",
          expectedUpdatedAt: primaryBody.data.updatedAt,
        }),
      }),
      { params: Promise.resolve({ id: primaryId }) }
    );
    assert.equal(pauseRes.status, 200);

    const pubAfterPause = await getPublicMarketingForStorefront(
      "biz_mkt_test",
      new Date(),
      { prismaClient: state.prismaMock }
    );
    assert.equal(pubAfterPause.homepageBanner.id, fallbackId);
    assert.equal(pubAfterPause.announcement, null);

    // 6. Resume winner -> primary takes back #1 spot
    const resumeRes = await campaignActionsRoute.POST(
      new Request(`http://localhost/api/marketing/campaigns/${primaryId}/actions`, {
        method: "POST",
        headers: {
          Cookie: `avencia_session=${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "resume" }),
      }),
      { params: Promise.resolve({ id: primaryId }) }
    );
    assert.equal(resumeRes.status, 200);
    const pubAfterResume = await getPublicMarketingForStorefront(
      "biz_mkt_test",
      new Date(),
      { prismaClient: state.prismaMock }
    );
    assert.equal(pubAfterResume.homepageBanner.id, primaryId);

    // 7. Duplicate primary campaign -> both share artworkUrl
    const dupRes = await campaignActionsRoute.POST(
      new Request(`http://localhost/api/marketing/campaigns/${primaryId}/actions`, {
        method: "POST",
        headers: {
          Cookie: `avencia_session=${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "duplicate" }),
      }),
      { params: Promise.resolve({ id: primaryId }) }
    );
    assert.equal(dupRes.status, 200);
    const dupId = (await dupRes.json()).data.id;
    assert.notEqual(dupId, primaryId);

    // 8. Delete original primary -> artwork MUST NOT be destroyed because duplicate still references it
    let destroyCalled = 0;
    const delPrimaryRes = await campaignByIdRoute.DELETE(
      new Request(`http://localhost/api/marketing/campaigns/${primaryId}`, {
        method: "DELETE",
        headers: { Cookie: `avencia_session=${ownerToken}` },
      }),
      { params: Promise.resolve({ id: primaryId }) }
    );
    assert.equal(delPrimaryRes.status, 200);

    const cleanupStillReferenced = await deleteCloudinaryMarketingAssetIfUnreferenced(
      artworkUrl,
      {
        prismaClient: state.prismaMock,
        destroyFn: async () => {
          destroyCalled += 1;
          return { deleted: true };
        },
      }
    );
    assert.equal(cleanupStillReferenced.deleted, false);
    assert.equal(destroyCalled, 0);

    // 9. Remove duplicate's image reference -> now unreferenced cleanup is allowed
    const dupRow = state.campaigns.find((c) => c.id === dupId);
    dupRow.imageUrl = null;
    const cleanupNowSafe = await deleteCloudinaryMarketingAssetIfUnreferenced(artworkUrl, {
      prismaClient: state.prismaMock,
      destroyFn: async () => {
        destroyCalled += 1;
        return { deleted: true };
      },
    });
    assert.equal(cleanupNowSafe.deleted, true);
    assert.equal(destroyCalled, 1);

    // 10. Public click on inactive/unknown campaign does not record
    const badClick = await recordPublicCampaignClick(
      "nonexistent_id",
      "biz_mkt_test",
      new Date(),
      { prismaClient: state.prismaMock }
    );
    assert.equal(badClick.recorded, false);
  });

  it("rejects invalid dates and untrusted image URLs on API routes", async () => {
    const badDateRes = await campaignsRoute.POST(
      new Request("http://localhost/api/marketing/campaigns", {
        method: "POST",
        headers: {
          Cookie: `avencia_session=${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "Bad Dates",
          type: "SEASONAL_PROMOTION",
          headline: "Test",
          placements: ["HOMEPAGE_BANNER"],
          priority: 50,
          status: "SCHEDULED",
          startsAt: "2026-12-25T12:00",
          endsAt: "2026-12-24T12:00",
          destinationType: "SHOP_ALL",
        }),
      })
    );
    assert.equal(badDateRes.status, 400);

    const badImgRes = await campaignsRoute.POST(
      new Request("http://localhost/api/marketing/campaigns", {
        method: "POST",
        headers: {
          Cookie: `avencia_session=${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "Bad Image Host",
          type: "SEASONAL_PROMOTION",
          headline: "Test",
          imageUrl: "https://evil.example.com/banner.png",
          placements: ["HOMEPAGE_BANNER"],
          priority: 50,
          status: "DRAFT",
          destinationType: "SHOP_ALL",
        }),
      })
    );
    assert.equal(badImgRes.status, 400);
  });

  it("supports GET listing with case-preserved collections, PATCH preserving PAUSED status, and concurrent update 409 Conflict", async () => {
    const img1 =
      "https://res.cloudinary.com/avencia-test-cloud/image/upload/v1765000000/avencia/marketing/img-one.webp";
    const img2 =
      "https://res.cloudinary.com/avencia-test-cloud/image/upload/v1765000000/avencia/marketing/img-two.webp";

    const createRes = await campaignsRoute.POST(
      new Request("http://localhost/api/marketing/campaigns", {
        method: "POST",
        headers: {
          Cookie: `avencia_session=${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "Paused Campaign Edit Test",
          type: "FEATURED_COLLECTION",
          headline: "Woody Amber Showcase",
          imageUrl: img1,
          placements: ["HOMEPAGE_BANNER"],
          priority: 80,
          status: "PAUSED",
          destinationType: "COLLECTION",
          destinationValue: "family:Woody Amber",
        }),
      })
    );
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()).data;

    // GET /api/marketing/campaigns returns ranked campaigns and case-preserved destinationOptions
    const listRes = await campaignsRoute.GET(
      new Request("http://localhost/api/marketing/campaigns", {
        headers: { Cookie: `avencia_session=${ownerToken}` },
      })
    );
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.equal(listJson.data.campaigns.length, 1);
    assert.deepEqual(listJson.data.destinationOptions.families, ["Woody Amber"]);
    assert.deepEqual(listJson.data.destinationOptions.categories, ["Unisex"]);

    // PATCH copy + image while explicitly preserving PAUSED status (MEDIUM-04)
    const patchRes = await campaignByIdRoute.PATCH(
      new Request(`http://localhost/api/marketing/campaigns/${created.id}`, {
        method: "PATCH",
        headers: {
          Cookie: `avencia_session=${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          headline: "Updated Headline · Coupon=AVENCIA10",
          imageUrl: img2,
          status: "PAUSED",
          expectedUpdatedAt: created.updatedAt,
        }),
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    assert.equal(patchRes.status, 200);
    const patched = (await patchRes.json()).data;
    assert.equal(patched.status, "PAUSED");
    assert.equal(patched.headline, "Updated Headline · Coupon=AVENCIA10");

    // Stale expectedUpdatedAt must fail with 409 Conflict and NOT overwrite status (MEDIUM-01)
    const conflictRes = await campaignByIdRoute.PATCH(
      new Request(`http://localhost/api/marketing/campaigns/${created.id}`, {
        method: "PATCH",
        headers: {
          Cookie: `avencia_session=${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          headline: "Stale Tab Overwrite",
          status: "ACTIVE",
          expectedUpdatedAt: created.updatedAt, // stale token!
        }),
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    assert.equal(conflictRes.status, 409);
    assert.equal(
      state.campaigns.find((c) => c.id === created.id).status,
      "PAUSED"
    );
  });

  it("handles Publish Now with future startsAt, past endsAt on SCHEDULED, COLLECTION validation, and NONE click guard", async () => {
    const futureStart = new Date(Date.now() + 3_600_000).toISOString();
    const futureEnd = new Date(Date.now() + 7_200_000).toISOString();
    const pastEnd = new Date(Date.now() - 60_000).toISOString();

    // Reject SCHEDULED with past endsAt
    const pastSchedRes = await campaignsRoute.POST(
      new Request("http://localhost/api/marketing/campaigns", {
        method: "POST",
        headers: {
          Cookie: `avencia_session=${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "Past End Scheduled",
          type: "SEASONAL_PROMOTION",
          headline: "Expired Window",
          placements: ["HOMEPAGE_BANNER"],
          priority: 50,
          status: "SCHEDULED",
          startsAt: new Date(Date.now() - 120_000).toISOString(),
          endsAt: pastEnd,
          destinationType: "SHOP_ALL",
        }),
      })
    );
    assert.equal(pastSchedRes.status, 400);

    // Reject unknown COLLECTION on create
    const badColRes = await campaignsRoute.POST(
      new Request("http://localhost/api/marketing/campaigns", {
        method: "POST",
        headers: {
          Cookie: `avencia_session=${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "Unknown Collection",
          type: "FEATURED_COLLECTION",
          headline: "Missing Family",
          placements: ["HOMEPAGE_BANNER"],
          priority: 50,
          status: "DRAFT",
          destinationType: "COLLECTION",
          destinationValue: "family:NonExistentFamily",
        }),
      })
    );
    assert.equal(badColRes.status, 400);

    // Publish Now via editor payload (publishNow: true) resets future startsAt -> now
    const pubNowRes = await campaignsRoute.POST(
      new Request("http://localhost/api/marketing/campaigns", {
        method: "POST",
        headers: {
          Cookie: `avencia_session=${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "Immediate Launch",
          type: "SPECIAL_OFFER",
          headline: "Live Immediately",
          announcementText: "Live Notice · Location = Accra",
          placements: ["HOMEPAGE_BANNER", "ANNOUNCEMENT_BAR"],
          priority: 95,
          status: "ACTIVE",
          publishNow: true,
          startsAt: futureStart,
          endsAt: futureEnd,
          destinationType: "NONE",
        }),
      })
    );
    assert.equal(pubNowRes.status, 201);
    const pubNow = (await pubNowRes.json()).data;
    assert.ok(new Date(pubNow.startsAt).getTime() <= Date.now());

    // Editing an already-ACTIVE campaign preserves its existing publishedAt
    const editActiveRes = await campaignByIdRoute.PATCH(
      new Request(`http://localhost/api/marketing/campaigns/${pubNow.id}`, {
        method: "PATCH",
        headers: {
          Cookie: `avencia_session=${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          headline: "Live Immediately Updated",
          status: "ACTIVE",
          expectedUpdatedAt: pubNow.updatedAt,
        }),
      }),
      { params: Promise.resolve({ id: pubNow.id }) }
    );
    assert.equal(editActiveRes.status, 200);
    assert.equal((await editActiveRes.json()).data.publishedAt, pubNow.publishedAt);

    // Click tracking ignores campaigns with destinationType === "NONE"
    const clickNoneRes = await publicClickRoute.POST(
      new Request("http://localhost/api/storefront/marketing/click", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaignId: pubNow.id }),
      })
    );
    assert.equal(clickNoneRes.status, 200);
    assert.equal((await clickNoneRes.json()).data.recorded, false);
  });

  it("guards image-cleanup route, fails open on public P2021, returns 503 on owner P2021, and enforces distributed click rate limits", async () => {
    // 1. Image cleanup route authorization
    const unauthCleanup = await imageCleanupRoute.POST(
      new Request("http://localhost/api/marketing/image-cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageUrl: "https://res.cloudinary.com/x/image/upload/v1/avencia/marketing/a.webp" }),
      })
    );
    assert.equal(unauthCleanup.status, 401);

    const workerCleanup = await imageCleanupRoute.POST(
      new Request("http://localhost/api/marketing/image-cleanup", {
        method: "POST",
        headers: {
          Cookie: `avencia_session=${workerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ imageUrl: "https://res.cloudinary.com/x/image/upload/v1/avencia/marketing/a.webp" }),
      })
    );
    assert.equal(workerCleanup.status, 403);

    const ownerCleanup = await imageCleanupRoute.POST(
      new Request("http://localhost/api/marketing/image-cleanup", {
        method: "POST",
        headers: {
          Cookie: `avencia_session=${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ imageUrl: "https://res.cloudinary.com/x/image/upload/v1/avencia/marketing/a.webp" }),
      })
    );
    assert.equal(ownerCleanup.status, 200);

    // 2. Distributed click rate limit (30/min per IP+campaign -> 31st returns 429)
    for (let i = 0; i < 30; i++) {
      const okClick = await publicClickRoute.POST(
        new Request("http://localhost/api/storefront/marketing/click", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-real-ip": "198.51.100.77",
          },
          body: JSON.stringify({ campaignId: "cmp_rate_limit_check" }),
        })
      );
      assert.equal(okClick.status, 200);
    }
    const blockedClick = await publicClickRoute.POST(
      new Request("http://localhost/api/storefront/marketing/click", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-real-ip": "198.51.100.77",
        },
        body: JSON.stringify({ campaignId: "cmp_rate_limit_check" }),
      })
    );
    assert.equal(blockedClick.status, 429);

    // 3. Missing table (P2021): public fails open, owner API returns 503 with zero SQL/DB leakage
    const p2021Error = Object.assign(
      new Error("The table `public.MarketingCampaign` does not exist in postgresql://secret@host/db"),
      { code: "P2021" }
    );
    globalThis.__MKT_PRISMA__ = {
      ...state.prismaMock,
      marketingCampaign: {
        findMany: async () => {
          throw p2021Error;
        },
      },
      $transaction: async () => {
        throw p2021Error;
      },
    };

    const publicFailOpen = await getPublicMarketingForStorefront("biz_mkt_test");
    assert.deepEqual(publicFailOpen, { announcement: null, homepageBanner: null });

    const owner503Res = await campaignsRoute.GET(
      new Request("http://localhost/api/marketing/campaigns", {
        headers: { Cookie: `avencia_session=${ownerToken}` },
      })
    );
    assert.equal(owner503Res.status, 503);
    const owner503Body = await owner503Res.json();
    assert.equal(owner503Body.error.includes("postgresql://"), false);
    assert.match(owner503Body.error, /20261217100000_add_marketing_campaigns/);
  });
});
