/**
 * Zero-runtime-dependency deferred post-commit task runner for SalesService.
 * Runs non-critical notifications / transition alerts concurrently via Promise.allSettled,
 * isolates per-task failures, and emits safe structured logs without PII or secrets.
 */

export type DeferredPostCommitTaskName =
  | "sale_notification"
  | "inventory_transition"
  | "customer_preferences_recompute";

export interface DeferredPostCommitTask {
  taskName: DeferredPostCommitTaskName;
  businessId: string;
  saleId: string;
  productId?: string;
  run: () => Promise<unknown>;
}

export interface DeferredPostCommitFailureLog {
  event: "DEFERRED_POST_COMMIT_TASK_FAILED";
  taskName: DeferredPostCommitTaskName;
  businessId: string;
  saleId: string;
  productId?: string;
  errorName: string;
  errorCode?: string;
  errorMessage: string;
}

export type DeferredPostCommitLogger = (
  message: string,
  payload: DeferredPostCommitFailureLog
) => void;

const defaultDeferredLogger: DeferredPostCommitLogger = (message, payload) => {
  console.error(message, JSON.stringify(payload));
};

function redactSensitiveErrorText(text: string): string {
  return text
    .replace(/\b(?:\+?233|0)\d{9}\b/g, "[REDACTED_PHONE]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .slice(0, 500);
}

function sanitizeErrorDetails(reason: unknown): {
  errorName: string;
  errorCode?: string;
  errorMessage: string;
} {
  if (reason instanceof Error) {
    const rawCode = (reason as Error & { code?: unknown }).code;
    return {
      errorName: reason.name || "Error",
      ...(typeof rawCode === "string" && rawCode.trim()
        ? { errorCode: rawCode.trim().slice(0, 64) }
        : {}),
      errorMessage: redactSensitiveErrorText(reason.message || "Unknown error"),
    };
  }
  const str = typeof reason === "string" ? reason : String(reason ?? "Unknown error");
  return {
    errorName: "NonErrorRejection",
    errorMessage: redactSensitiveErrorText(str),
  };
}

/**
 * Executes deferred post-commit tasks concurrently and logs any rejections safely.
 * One task rejection or a logger error never aborts sibling tasks or throws to callers.
 */
export async function runDeferredPostCommitTasks(
  tasks: DeferredPostCommitTask[],
  logger: DeferredPostCommitLogger = defaultDeferredLogger
): Promise<{ total: number; succeeded: number; failed: number }> {
  if (!tasks || tasks.length === 0) {
    return { total: 0, succeeded: 0, failed: 0 };
  }

  const settled = await Promise.allSettled(
    tasks.map((task) => {
      try {
        return Promise.resolve(task.run());
      } catch (syncErr) {
        return Promise.reject(syncErr);
      }
    })
  );

  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < settled.length; i++) {
    const res = settled[i];
    if (res.status === "fulfilled") {
      succeeded++;
      continue;
    }

    failed++;
    const task = tasks[i];
    const errInfo = sanitizeErrorDetails(res.reason);
    const payload: DeferredPostCommitFailureLog = {
      event: "DEFERRED_POST_COMMIT_TASK_FAILED",
      taskName: task.taskName,
      businessId: task.businessId,
      saleId: task.saleId,
      ...(task.productId ? { productId: task.productId } : {}),
      errorName: errInfo.errorName,
      ...(errInfo.errorCode ? { errorCode: errInfo.errorCode } : {}),
      errorMessage: errInfo.errorMessage,
    };

    try {
      logger("[Sales][DeferredPostCommitError]", payload);
    } catch {
      // Never allow failure in diagnostic logging to propagate or affect callers
    }
  }

  return { total: tasks.length, succeeded, failed };
}
