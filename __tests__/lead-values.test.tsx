import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const dataMocks = vi.hoisted(() => ({
  getLeadsByEndpoint: vi.fn(),
  getLeadData: vi.fn(),
}));

vi.mock("@/lib/data/leads", () => dataMocks);
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/public/icon.svg", () => ({ default: "icon.svg" }));
vi.mock("@/components/parts/export-csv", () => ({ default: () => null }));

import EndpointLeadsPage from "../app/endpoints/[id]/leads/page";
import LeadPage from "../app/leads/[id]/page";

const values = {
  name: "Ada",
  age: 0,
  consent: true,
  newsletter: false,
  topics: ["sales", "support"],
};

const params = Promise.resolve({ id: "abc" });

function bodyCells() {
  const [, body] = screen.getAllByRole("rowgroup");
  return within(body).getAllByRole("cell").map((cell) => cell.textContent);
}

describe("Lead value cells", () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it("shows booleans and lists on the endpoint leads page", async () => {
    dataMocks.getLeadsByEndpoint.mockResolvedValue({
      data: {
        leadData: [{ data: values }],
        schema: [
          { key: "name", value: "string" },
          { key: "age", value: "number" },
          { key: "consent", value: "boolean" },
          { key: "newsletter", value: "boolean" },
          { key: "topics", value: "string_array" },
          { key: "phone", value: "phone", required: false },
        ],
      },
    });

    render(await EndpointLeadsPage({ params }));

    expect(bodyCells()).toEqual(["Ada", "0", "true", "false", "sales, support", ""]);
  });

  it("shows booleans and lists on the lead detail page", async () => {
    dataMocks.getLeadData.mockResolvedValue({
      data: { data: { ...values, phone: undefined } },
    });

    render(await LeadPage({ params }));

    expect(bodyCells()).toEqual([
      "name", "Ada",
      "age", "0",
      "consent", "true",
      "newsletter", "false",
      "topics", "sales, support",
      "phone", "",
    ]);
  });
});
