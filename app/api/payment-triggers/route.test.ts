import { beforeEach, describe, expect, it, vi } from "vitest";

const cookieGet = vi.fn();

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: cookieGet }),
}));

import { GET, POST } from "./route";

const RULE_ID = "1f0d2c4e-1234-6000-8000-000000000001";

const rule = {
  rule_id: RULE_ID,
  account_id: "acc_123",
  pot_id: "pot_456",
  amount_type: "fixed",
  amount: 500,
  percentage: null,
  match_text: "Acme",
  min_payment_amount: null,
  status: "active",
  created_at: "2026-12-01T09:00:00+00:00",
  updated_at: "2026-12-01T09:00:00+00:00",
};

const fetchMock = vi.fn<typeof fetch>();

function backendJson(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return POST(new Request("http://localhost/api/payment-triggers", {
    method: "POST",
    headers: { Origin: "http://localhost", "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  }));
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

describe("list payment triggers route", () => {
  it("forwards validated filters with service and session credentials", async () => {
    fetchMock.mockResolvedValue(backendJson({ items: [{ ...rule, extra: true }], total: 1, limit: 50, offset: 0 }));

    const response = await GET(new Request("http://localhost/api/payment-triggers?status=active,deactivated&account_id=acc_123"));

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ rules: [rule], total: 1, limit: 50, offset: 0 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://backend.example/payment-triggers?status=active%2Cdeactivated&limit=50&offset=0&account_id=acc_123");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer secret-token");
    expect(new Headers(init?.headers).get("X-BFF-API-Key")).toBe("test-bff-key");
  });

  it("defaults to active rules and returns an empty list", async () => {
    fetchMock.mockResolvedValue(backendJson({ items: [], total: 0, limit: 50, offset: 0 }));

    const response = await GET(new Request("http://localhost/api/payment-triggers"));

    expect(await response.json()).toEqual({ rules: [], total: 0, limit: 50, offset: 0 });
    expect(String(fetchMock.mock.calls[0][0])).toContain("status=active&");
  });

  it.each([
    "?status=paused",
    "?status=active,active",
    "?limit=101",
    "?offset=-1",
    "?account_id=acc%2F..%2Fx",
    "?unknown=1",
    "?limit=5&limit=6",
  ])("rejects invalid query %s without calling the backend", async (query) => {
    const response = await GET(new Request(`http://localhost/api/payment-triggers${query}`));

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects backend rules outside the requested filters", async () => {
    fetchMock.mockResolvedValue(backendJson({ items: [{ ...rule, status: "deactivated" }], total: 1, limit: 50, offset: 0 }));

    const response = await GET(new Request("http://localhost/api/payment-triggers"));

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ source: "backend", error: "invalid_payment_triggers_response" });
  });

  it("requires a session", async () => {
    cookieGet.mockReturnValue(undefined);

    const response = await GET(new Request("http://localhost/api/payment-triggers"));

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("create payment trigger route", () => {
  const create = { account_id: "acc_123", pot_id: "pot_456", amount_type: "fixed", amount: 500, match_text: " Acme " };

  it("creates a rule with the normalized body", async () => {
    fetchMock.mockResolvedValue(backendJson(rule, 201));

    const response = await post(create);

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual(rule);
    expect(fetchMock).toHaveBeenCalledWith("https://backend.example/payment-triggers", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ account_id: "acc_123", pot_id: "pot_456", amount_type: "fixed", amount: 500, match_text: "Acme" }),
    }));
  });

  it("rejects cross-origin and invalid bodies without calling the backend", async () => {
    expect((await post(create, { Origin: "https://attacker.example" })).status).toBe(403);
    expect((await post({ ...create, percentage: 10 })).status).toBe(400);
    expect((await post({ ...create, status: "active" })).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards Monzo approval as a stable error code", async () => {
    fetchMock.mockResolvedValue(backendJson({ detail: { code: "monzo_approval_required", message: "Approve in app" } }, 403));

    const response = await post(create);

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ source: "backend", code: "monzo_approval_required" });
  });

  it.each([
    [429, { detail: "Payment trigger quota reached" }, 429, "payment_trigger_quota_reached"],
    [422, { detail: "Pot is closed" }, 422, "invalid_payment_trigger"],
    [503, { detail: "Monzo unavailable" }, 502, "monzo_unavailable"],
    [500, null, 502, "create_payment_trigger_failed"],
  ])("maps backend %s to %s", async (backendStatus, body, status, error) => {
    fetchMock.mockResolvedValue(backendJson(body, backendStatus));

    const response = await post(create);

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ source: "backend", error });
  });

  it("rejects a created rule for a different pot", async () => {
    fetchMock.mockResolvedValue(backendJson({ ...rule, pot_id: "pot_other" }, 201));

    const response = await post(create);

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ source: "backend", error: "invalid_create_payment_trigger_response" });
  });

  it("reports an unreachable backend", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));

    const response = await post(create);

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ source: "backend", error: "create_payment_trigger_unavailable" });
  });
});
