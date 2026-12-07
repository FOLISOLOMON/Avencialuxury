import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);
const ts = require("D:/Projects/Avencia Project/node_modules/typescript");

const PRISMA_CLIENT_ENTRY = require.resolve("@prisma/client");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@prisma/client") {
      return nextResolve(pathToFileURL(PRISMA_CLIENT_ENTRY).href, context);
    }
    if (specifier.startsWith("@/")) {
      const target = path.join(REPO_ROOT, "src", specifier.slice(2));
      for (const candidate of [target + ".ts", target + ".tsx", path.join(target, "index.ts"), target]) {
        if (fs.existsSync(candidate)) {
          return nextResolve(pathToFileURL(candidate).href, context);
        }
      }
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !path.extname(specifier)) {
      const parentDir = context.parentURL ? path.dirname(fileURLToPath(context.parentURL)) : REPO_ROOT;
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
    if (url.endsWith(".ts") || url.endsWith(".tsx")) {
      const source = fs.readFileSync(fileURLToPath(url), "utf8");
      const transpiled = ts.transpileModule(source, {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
        fileName: fileURLToPath(url),
      });
      return { format: "module", shortCircuit: true, source: transpiled.outputText };
    }
    return nextLoad(url, context);
  },
});

describe("Phase 2B.4 Stage 4D.11 — Formal Cutover Activation Schema & Gate Integrity", async () => {
  const { checkPostingCutoverEligibility } = await import("../src/lib/services/expenses.ts");
  const schema = fs.readFileSync(path.join(REPO_ROOT, "prisma/schema.prisma"), "utf8");
  const migration = fs.readFileSync(
    path.join(
      REPO_ROOT,
      "prisma/migrations/20261130143000_stage_4d_11_formal_cutover_activation_schema/migration.sql"
    ),
    "utf8"
  );
  const expensesSrc = fs.readFileSync(
    path.join(REPO_ROOT, "src/lib/services/expenses.ts"),
    "utf8"
  );

  it("defines nullable Setting.cutoverActivatedAt without default or auto-activation", () => {
    const sqlBody = migration
      .split("\n")
      .filter((line) => !line.trim().startsWith("--"))
      .join("\n")
      .toUpperCase();
    assert.ok(schema.includes("cutoverActivatedAt   DateTime?"));
    assert.ok(migration.includes('ADD COLUMN IF NOT EXISTS "cutoverActivatedAt" TIMESTAMP(3);'));
    assert.ok(!sqlBody.includes("DEFAULT"));
    assert.ok(!sqlBody.includes("UPDATE "));
    assert.ok(!expensesSrc.includes("(setting as any).cutoverActivatedAt"));
  });

  it("fails closed when cutoverActivatedAt is NULL", async () => {
    const client = {
      setting: {
        findFirst: async () => ({ id: "set_1", cutoverActivatedAt: null }),
      },
    };
    const res = await checkPostingCutoverEligibility("biz_1", client);
    assert.equal(res.eligible, false);
    assert.equal(res.cutoverDate, null);
    assert.match(res.reason, /ERR_CUTOVER_NOT_APPROVED/);
  });

  it("fails closed when Setting record is absent", async () => {
    const client = {
      setting: {
        findFirst: async () => null,
      },
    };
    const res = await checkPostingCutoverEligibility("biz_1", client);
    assert.equal(res.eligible, false);
    assert.equal(res.cutoverDate, null);
    assert.match(res.reason, /ERR_CUTOVER_NOT_APPROVED/);
  });

  it("fails closed when cutoverActivatedAt is malformed (Invalid Date or string)", async () => {
    const invalidDateClient = {
      setting: {
        findFirst: async () => ({ id: "set_1", cutoverActivatedAt: new Date("invalid") }),
      },
    };
    const res1 = await checkPostingCutoverEligibility("biz_1", invalidDateClient);
    assert.equal(res1.eligible, false);

    const stringDateClient = {
      setting: {
        findFirst: async () => ({ id: "set_1", cutoverActivatedAt: "2026-11-30T00:00:00Z" }),
      },
    };
    const res2 = await checkPostingCutoverEligibility("biz_1", stringDateClient);
    assert.equal(res2.eligible, false);
  });

  it("fails closed on empty businessId, missing client.setting, or DB query error", async () => {
    const resEmpty = await checkPostingCutoverEligibility("   ", {
      setting: { findFirst: async () => ({ id: "s", cutoverActivatedAt: new Date() }) },
    });
    assert.equal(resEmpty.eligible, false);

    const resBadClient = await checkPostingCutoverEligibility("biz_1", {});
    assert.equal(resBadClient.eligible, false);

    const resThrow = await checkPostingCutoverEligibility("biz_1", {
      setting: {
        findFirst: async () => {
          throw new Error("DB_CONNECTION_LOST");
        },
      },
    });
    assert.equal(resThrow.eligible, false);
    assert.match(resThrow.reason, /ERR_CUTOVER_NOT_APPROVED/);
  });

  it("returns eligible: true with exact Date when cutoverActivatedAt is valid", async () => {
    const activatedAt = new Date("2026-11-30T00:00:00.000Z");
    const client = {
      setting: {
        findFirst: async () => ({ id: "set_1", cutoverActivatedAt: activatedAt }),
      },
    };
    const res = await checkPostingCutoverEligibility("biz_1", client);
    assert.equal(res.eligible, true);
    assert.equal(res.cutoverDate?.getTime(), activatedAt.getTime());
  });
});
