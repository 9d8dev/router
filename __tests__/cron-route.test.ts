import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  clearLeadCount: vi.fn(),
}));

vi.mock("@/lib/data/users", () => ({
  clearLeadCount: mocks.clearLeadCount,
}));

import { GET } from "../app/api/cron/route";

describe("Monthly cron authentication", () => {
  beforeEach(() => {
    delete process.env.CRON_SECRET;
    mocks.clearLeadCount.mockReset();
    mocks.clearLeadCount.mockResolvedValue(undefined);
  });

  afterEach(() => {
    delete process.env.CRON_SECRET;
  });

  it("does no work when CRON_SECRET is missing and the header is Bearer undefined", async () => {
    const response = await GET(
      new Request("https://app.router.so/api/cron", {
        headers: { authorization: "Bearer undefined" },
      })
    );

    expect(response.status).toBe(500);
    expect(mocks.clearLeadCount).not.toHaveBeenCalled();
  });

  it("does no work when CRON_SECRET is whitespace", async () => {
    process.env.CRON_SECRET = "   ";

    const response = await GET(
      new Request("https://app.router.so/api/cron", {
        headers: { authorization: "Bearer" },
      })
    );

    expect(response.status).toBe(500);
    expect(mocks.clearLeadCount).not.toHaveBeenCalled();
  });

  it("does no work when CRON_SECRET is empty", async () => {
    process.env.CRON_SECRET = "";

    const response = await GET(
      new Request("https://app.router.so/api/cron", {
        headers: { authorization: "Bearer " },
      })
    );

    expect(response.status).toBe(500);
    expect(mocks.clearLeadCount).not.toHaveBeenCalled();
  });

  it("rejects a wrong secret of a different length without running the job", async () => {
    process.env.CRON_SECRET = "monthly-secret";

    const response = await GET(
      new Request("https://app.router.so/api/cron", {
        headers: { authorization: "Bearer no" },
      })
    );

    expect(response.status).toBe(401);
    expect(mocks.clearLeadCount).not.toHaveBeenCalled();
  });

  it("runs the job only when the bearer secret matches", async () => {
    process.env.CRON_SECRET = "monthly-secret";

    const response = await GET(
      new Request("https://app.router.so/api/cron", {
        headers: { authorization: "Bearer monthly-secret" },
      })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ success: true });
    expect(mocks.clearLeadCount).toHaveBeenCalledOnce();
  });
});
