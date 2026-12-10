import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  pruneFormRateBuckets: vi.fn(),
  retryPendingUsageNotifications: vi.fn(),
  retryPendingPublishedFormInvalidations: vi.fn(),
}));

vi.mock("@/lib/forms/rate-limit", () => ({
  pruneFormRateBuckets: mocks.pruneFormRateBuckets,
}));

vi.mock("@/lib/forms/usage-notifications", () => ({
  retryPendingUsageNotifications: mocks.retryPendingUsageNotifications,
}));

vi.mock("@/lib/forms/cache", () => ({
  retryPendingPublishedFormInvalidations:
    mocks.retryPendingPublishedFormInvalidations,
}));

import { GET } from "../app/api/cron/forms-maintenance/route";

describe("Forms maintenance route authentication", () => {
  beforeEach(() => {
    delete process.env.CRON_SECRET;
    mocks.pruneFormRateBuckets.mockReset();
    mocks.retryPendingUsageNotifications.mockReset();
    mocks.retryPendingPublishedFormInvalidations.mockReset();
  });

  afterEach(() => {
    delete process.env.CRON_SECRET;
  });

  it("fails closed when CRON_SECRET is empty", async () => {
    process.env.CRON_SECRET = "   ";

    const response = await GET(
      new Request("https://app.router.so/api/cron/forms-maintenance", {
        headers: { authorization: "Bearer" },
      })
    );

    expect(response.status).toBe(503);
    expect(mocks.pruneFormRateBuckets).not.toHaveBeenCalled();
  });

  it("fails closed when CRON_SECRET is not configured", async () => {
    const response = await GET(
      new Request("https://app.router.so/api/cron/forms-maintenance", {
        headers: { authorization: "Bearer undefined" },
      })
    );

    expect(response.status).toBe(503);
    expect(mocks.pruneFormRateBuckets).not.toHaveBeenCalled();
    expect(mocks.retryPendingUsageNotifications).not.toHaveBeenCalled();
    expect(mocks.retryPendingPublishedFormInvalidations).not.toHaveBeenCalled();
  });

  it("rejects a wrong secret without running maintenance", async () => {
    process.env.CRON_SECRET = "maintenance-secret";

    const response = await GET(
      new Request("https://app.router.so/api/cron/forms-maintenance", {
        headers: { authorization: "Bearer other-secret" },
      })
    );

    expect(response.status).toBe(401);
    expect(mocks.pruneFormRateBuckets).not.toHaveBeenCalled();
    expect(mocks.retryPendingUsageNotifications).not.toHaveBeenCalled();
    expect(mocks.retryPendingPublishedFormInvalidations).not.toHaveBeenCalled();
  });

  it("runs maintenance only with the configured bearer secret", async () => {
    process.env.CRON_SECRET = "maintenance-secret";
    mocks.pruneFormRateBuckets.mockResolvedValue(4);
    mocks.retryPendingUsageNotifications.mockResolvedValue({
      attempted: 2,
      delivered: 1,
    });
    mocks.retryPendingPublishedFormInvalidations.mockResolvedValue({
      attempted: 3,
      invalidated: 3,
    });

    const response = await GET(
      new Request("https://app.router.so/api/cron/forms-maintenance", {
        headers: { authorization: "Bearer maintenance-secret" },
      })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      success: true,
      prunedRateBuckets: 4,
      usageNotifications: { attempted: 2, delivered: 1 },
      cacheInvalidations: { attempted: 3, invalidated: 3 },
    });
  });
});
