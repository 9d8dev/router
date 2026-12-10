import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getPostingEndpointById: vi.fn(),
  acceptLead: vi.fn(),
}));

vi.mock("@/lib/data/endpoints", () => ({
  getPostingEndpointById: mocks.getPostingEndpointById,
}));

vi.mock("@/lib/forms/lead-acceptance", () => ({
  acceptLead: mocks.acceptLead,
  LeadValidationError: class LeadValidationError extends Error {
    fieldErrors: Record<string, string[]>;
    constructor(fieldErrors: Record<string, string[]>) {
      super("The submitted values are invalid.");
      this.name = "LeadValidationError";
      this.fieldErrors = fieldErrors;
    }
  },
  LeadCapacityError: class LeadCapacityError extends Error {
    constructor() {
      super("Monthly lead capacity has been reached.");
      this.name = "LeadCapacityError";
    }
  },
  LeadEndpointError: class LeadEndpointError extends Error {
    status: 403 | 404;
    constructor(message: string, status: 403 | 404 = 404) {
      super(message);
      this.name = "LeadEndpointError";
      this.status = status;
    }
  },
}));

import { GET, POST } from "../app/api/endpoints/[id]/route";
import { LeadValidationError } from "@/lib/forms/lead-acceptance";

const endpoint = {
  id: "ep_1",
  token: "endpoint-token",
  schema: [{ key: "email", value: "string" }],
  successUrl: null,
  failUrl: null,
  enabled: true,
};

function getRequest(headers?: Record<string, string>) {
  return new Request(
    "https://app.router.so/api/endpoints/ep_1?email=ada@example.com",
    { headers }
  );
}

describe("GET /api/endpoints/[id]", () => {
  beforeEach(() => {
    mocks.getPostingEndpointById.mockReset();
    mocks.acceptLead.mockReset();
    mocks.getPostingEndpointById.mockResolvedValue(endpoint);
    mocks.acceptLead.mockResolvedValue({ leadId: "lead_1" });
  });

  it("rejects a lead when the endpoint token is missing", async () => {
    const response = await GET(getRequest({ referer: "https://evil.example/phish" }), {
      params: Promise.resolve({ id: "ep_1" }),
    });

    expect(response.status).toBe(401);
    expect(response.headers.get("location")).toBeNull();
    expect(mocks.acceptLead).not.toHaveBeenCalled();
  });

  it("rejects a lead when the endpoint token is wrong", async () => {
    const response = await GET(
      getRequest({
        authorization: "Bearer wrong-token",
        referer: "https://evil.example/phish",
      }),
      { params: Promise.resolve({ id: "ep_1" }) }
    );

    expect(response.status).toBe(401);
    expect(mocks.acceptLead).not.toHaveBeenCalled();
  });

  it("redirects a valid submission to the configured success URL", async () => {
    mocks.getPostingEndpointById.mockResolvedValue({
      ...endpoint,
      successUrl: "https://tenant.example/thanks",
    });

    const response = await GET(
      getRequest({
        authorization: "Bearer endpoint-token",
        referer: "https://evil.example/phish",
      }),
      { params: Promise.resolve({ id: "ep_1" }) }
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://tenant.example/thanks");
    expect(mocks.acceptLead).toHaveBeenCalledOnce();
  });

  it("ignores Referer when the endpoint has no success URL", async () => {
    const response = await GET(
      getRequest({
        authorization: "Bearer endpoint-token",
        referer: "https://evil.example/phish",
      }),
      { params: Promise.resolve({ id: "ep_1" }) }
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://app.router.so/success");
  });

  it("uses the configured fail URL when validation fails", async () => {
    mocks.getPostingEndpointById.mockResolvedValue({
      ...endpoint,
      failUrl: "https://tenant.example/nope",
    });
    mocks.acceptLead.mockRejectedValue(new LeadValidationError({ email: ["invalid"] }));

    const response = await GET(
      getRequest({
        authorization: "Bearer endpoint-token",
        referer: "https://evil.example/phish",
      }),
      { params: Promise.resolve({ id: "ep_1" }) }
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://tenant.example/nope");
  });

  it("ignores a protocol-relative success URL", async () => {
    mocks.getPostingEndpointById.mockResolvedValue({
      ...endpoint,
      successUrl: "//evil.example/phish",
    });

    const response = await GET(
      getRequest({ authorization: "Bearer endpoint-token" }),
      { params: Promise.resolve({ id: "ep_1" }) }
    );

    expect(response.headers.get("location")).toBe("https://app.router.so/success");
  });

  it("ignores a non-http success URL", async () => {
    mocks.getPostingEndpointById.mockResolvedValue({
      ...endpoint,
      successUrl: "javascript:alert(1)",
    });

    const response = await GET(
      getRequest({ authorization: "Bearer endpoint-token" }),
      { params: Promise.resolve({ id: "ep_1" }) }
    );

    expect(response.headers.get("location")).toBe("https://app.router.so/success");
  });

  it("ignores Referer when validation fails and no fail URL is set", async () => {
    mocks.acceptLead.mockRejectedValue(new LeadValidationError({ email: ["invalid"] }));

    const response = await GET(
      getRequest({
        authorization: "Bearer endpoint-token",
        referer: "https://evil.example/phish",
      }),
      { params: Promise.resolve({ id: "ep_1" }) }
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://app.router.so/fail");
  });
});

describe("POST /api/endpoints/[id]", () => {
  beforeEach(() => {
    mocks.getPostingEndpointById.mockReset();
    mocks.acceptLead.mockReset();
    mocks.getPostingEndpointById.mockResolvedValue(endpoint);
    mocks.acceptLead.mockResolvedValue({ leadId: "lead_1" });
  });

  it("rejects a post when the endpoint token is missing", async () => {
    const response = await POST(
      new Request("https://app.router.so/api/endpoints/ep_1", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "ada@example.com" }),
      }),
      { params: Promise.resolve({ id: "ep_1" }) }
    );

    expect(response.status).toBe(401);
    expect(mocks.acceptLead).not.toHaveBeenCalled();
  });
});
