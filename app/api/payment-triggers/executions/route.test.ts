import { beforeEach, describe, expect, it, vi } from "vitest";

const cookieGet = vi.fn();

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: cookieGet }),
}));

import { GET } from "./route";

const RULE_ID = "1f0d2c4e-1234-6000-8000-000000000001";

const execution = {
  execution_id: "1f0d2c4e-1234-6000-8000-000000000050",
  rule_id: RULE_ID,
  account_id: "acc_123",
  pot_id: "pot_456",
  monzo_transaction_id: "tx_1",
  incoming_amount: 10000,
  deposit_amount: 1000,
  status: "running",
  created_at: "2026-12-01T09:00:00+00:00",
  executed_at: null,
};

const fetchMock = vi.fn<typeof fetch>();

function backendJson(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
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

describe("payment trigger executions route", () => {
  it("lists executions for every status by default", async () => {
    fetchMock.mockResolvedValue(backendJson({ items: [execution], total: 1, limit: 50, offset: 0 }));

    const response = await GET(new Request("http://localhost/api/payment-triggers/executions"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ executions: [execution], total: 1, limit: 50, offset: 0 });
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://backend.example/payment-triggers/executions?status=completed%2Crunning%2Cfailed%2Cunknown&limit=50&offset=0",
    );
  });

  it("forwards rule and status filters", async () => {
    fetchMock.mockResolvedValue(backendJson({ items: [], total: 0, limit: 50, offset: 50 }));

    const response = await GET(new Request(`http://localhost/api/payment-triggers/executions?status=unknown&rule_id=${RULE_ID}&offset=50`));

    expect(response.status).toBe(200);
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.searchParams.get("rule_id")).toBe(RULE_ID);
    expect(url.searchParams.get("status")).toBe("unknown");
    expect(url.searchParams.get("offset")).toBe("50");
  });

  it("rejects malformed rule IDs and statuses without calling the backend", async () => {
    expect((await GET(new Request("http://localhost/api/payment-triggers/executions?rule_id=abc"))).status).toBe(400);
    expect((await GET(new Request("http://localhost/api/payment-triggers/executions?status=pending"))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects executions for another rule", async () => {
    fetchMock.mockResolvedValue(backendJson({
      items: [{ ...execution, rule_id: "1f0d2c4e-1234-6000-8000-000000000009" }],
      total: 1,
      limit: 50,
      offset: 0,
    }));

    const response = await GET(new Request(`http://localhost/api/payment-triggers/executions?rule_id=${RULE_ID}`));

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ source: "backend", error: "invalid_payment_trigger_executions_response" });
  });

  it("maps upstream failures to a bad gateway", async () => {
    fetchMock.mockResolvedValue(backendJson({ detail: "boom" }, 500));

    const response = await GET(new Request("http://localhost/api/payment-triggers/executions"));

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ source: "backend", error: "payment_trigger_executions_failed" });
  });
});
