import { beforeEach, describe, expect, it, vi } from "vitest";

const cookieGet = vi.fn();

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: cookieGet }),
}));

import { DELETE, PATCH } from "./route";

const RULE_ID = "1f0d2c4e-1234-6000-8000-000000000001";

const rule = {
  rule_id: RULE_ID,
  account_id: "acc_123",
  pot_id: "pot_456",
  amount_type: "percentage",
  amount: null,
  percentage: 15,
  match_text: null,
  min_payment_amount: null,
  status: "active",
  created_at: "2026-12-01T09:00:00+00:00",
  updated_at: "2026-12-02T09:00:00+00:00",
};

const fetchMock = vi.fn<typeof fetch>();

function context(ruleId = RULE_ID) {
  return { params: Promise.resolve({ ruleId }) };
}

function backendJson(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function patch(body: unknown, ruleId = RULE_ID) {
  return PATCH(new Request(`http://localhost/api/payment-triggers/${ruleId}`, {
    method: "PATCH",
    headers: { Origin: "http://localhost", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }), context(ruleId));
}

function remove(ruleId = RULE_ID, origin = "http://localhost") {
  return DELETE(new Request(`http://localhost/api/payment-triggers/${ruleId}`, {
    method: "DELETE",
    headers: { Origin: origin },
  }), context(ruleId));
}

beforeEach(() => {
  vi.stubEnv("BFF_API_KEY", "test-bff-key");
  vi.stubEnv("BASE_URL", "https://backend.example/");
  vi.stubEnv("SESSION_COOKIE_NAME", "session");
  cookieGet.mockReset();
  cookieGet.mockReturnValue({ value: "secret-token" });
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

describe("edit payment trigger route", () => {
  it("forwards a type switch and cleared filters", async () => {
    fetchMock.mockResolvedValue(backendJson(rule));
    const update = { amount_type: "percentage", percentage: 15, match_text: null, min_payment_amount: null };

    const response = await patch(update);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(rule);
    expect(fetchMock).toHaveBeenCalledWith(`https://backend.example/payment-triggers/${RULE_ID}`, expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify(update),
    }));
  });

  it.each([
    [{ amount_type: null }],
    [{ amount: null }],
    [{ amount_type: "fixed", amount: 500, percentage: null }],
    [{}],
    [{ status: "active" }],
  ])("rejects %j without calling the backend", async (body) => {
    const response = await patch(body);

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects rule IDs that are not UUIDs", async () => {
    const response = await patch({ amount: 500 }, "..%2Fexecutions");

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [404, "payment_trigger_not_found"],
    [409, "payment_trigger_deactivated"],
    [422, "invalid_payment_trigger"],
  ])("maps backend %s", async (status, error) => {
    fetchMock.mockResolvedValue(backendJson({ detail: "failed" }, status));

    const response = await patch({ amount: 500 });

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ source: "backend", error });
  });

  it("rejects an edited rule with another ID", async () => {
    fetchMock.mockResolvedValue(backendJson({ ...rule, rule_id: "1f0d2c4e-1234-6000-8000-000000000002" }));

    const response = await patch({ percentage: 15 });

    expect(response.status).toBe(502);
  });
});

describe("delete payment trigger route", () => {
  it("deactivates the rule and returns no content", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    const response = await remove();

    expect(response.status).toBe(204);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(fetchMock).toHaveBeenCalledWith(`https://backend.example/payment-triggers/${RULE_ID}`, expect.objectContaining({
      method: "DELETE",
    }));
  });

  it("passes through an unknown rule", async () => {
    fetchMock.mockResolvedValue(backendJson({ detail: "Not found" }, 404));

    const response = await remove();

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ source: "backend", error: "payment_trigger_not_found" });
  });

  it("rejects cross-origin requests and sessions without a token", async () => {
    expect((await remove(RULE_ID, "https://attacker.example")).status).toBe(403);
    cookieGet.mockReturnValue(undefined);
    expect((await remove()).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
