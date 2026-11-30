import { beforeEach, describe, expect, it, vi } from "vitest";

const cookieGet = vi.fn();

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: cookieGet }),
}));

import { DELETE, PATCH } from "./route";

const context = {
  params: Promise.resolve({
    accountId: "acc_123",
    potId: "pot_456",
    setupId: "setup_1",
  }),
};

function backendResponse(body: unknown, options?: { ok?: boolean; status?: number }) {
  return {
    ok: options?.ok ?? true,
    status: options?.status ?? 200,
    json: async () => body,
  } as Response;
}

describe("cancel scheduled transfer route", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubEnv("BFF_API_KEY", "test-bff-key");
    vi.stubEnv("BASE_URL", "https://backend.example/");
    vi.stubEnv("SESSION_COOKIE_NAME", "session");
    cookieGet.mockReset();
    cookieGet.mockReturnValue({ value: "secret-token" });
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("cancels the transfer using the authenticated backend", async () => {
    const backend = new Response(null, { status: 204 });
    const jsonSpy = vi.spyOn(backend, "json");
    fetchMock.mockResolvedValue(backend);

    const response = await DELETE(new Request("http://localhost", { headers: { Origin: "http://localhost" } }), context);

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(jsonSpy).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith(
      "https://backend.example/schedule-transfer/setup_1",
      expect.objectContaining({
        method: "DELETE",
        headers: new Headers({
          Accept: "application/json",
          Authorization: "Bearer secret-token",
          "X-BFF-API-Key": "test-bff-key",
        }),
        cache: "no-store",
      }),
    );
  });

  it("passes through backend client errors", async () => {
    fetchMock.mockResolvedValue(
      backendResponse({ detail: "Not found" }, { ok: false, status: 404 }),
    );

    const response = await DELETE(new Request("http://localhost", { headers: { Origin: "http://localhost" } }), context);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ source: "backend", error: "cancel_transfer_failed" });
  });

  it("rejects an unexpected backend success status", async () => {
    fetchMock.mockResolvedValue(
      backendResponse({ setup_id: "another_setup", status: "deactivated" }),
    );

    const response = await DELETE(new Request("http://localhost", { headers: { Origin: "http://localhost" } }), context);

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      source: "backend", error: "invalid_cancel_transfer_response",
    });
  });

  it("does not call the backend without a session", async () => {
    cookieGet.mockReturnValue(undefined);

    const response = await DELETE(new Request("http://localhost", { headers: { Origin: "http://localhost" } }), context);

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("edit scheduled transfer route", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubEnv("BFF_API_KEY", "test-bff-key");
    vi.stubEnv("BASE_URL", "https://backend.example/");
    vi.stubEnv("SESSION_COOKIE_NAME", "session");
    cookieGet.mockReset();
    cookieGet.mockReturnValue({ value: "secret-token" });
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  function patch(body: unknown, origin = "http://localhost") {
    return PATCH(new Request("http://localhost", {
      method: "PATCH",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }), context);
  }

  it("forwards only the requested changes to the authenticated endpoint", async () => {
    const update = { amount: 2500, datetime: "2099-07-25T10:30:00+01:00" };
    fetchMock.mockResolvedValue(backendResponse({
      setup_id: "setup_1",
      transfer_id: "transfer_2",
      scheduled_for: update.datetime,
      created_at: "2026-11-30T12:00:00Z",
      executed_at: null,
      status: "pending",
      interval: "monthly",
      type: "deposit",
      amount: update.amount,
    }));

    const response = await patch(update);
    expect(response.status).toBe(204);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://backend.example/schedule-transfer/setup_1",
      expect.objectContaining({
        method: "PATCH",
        headers: new Headers({
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: "Bearer secret-token",
          "X-BFF-API-Key": "test-bff-key",
        }),
        body: JSON.stringify(update),
        cache: "no-store",
      }),
    );
  });

  it("forwards a switch to the same date each month", async () => {
    fetchMock.mockResolvedValue(backendResponse({
      setup_id: "setup_1",
      transfer_id: "transfer_2",
      scheduled_for: "2099-07-25T10:30:00+01:00",
      created_at: "2026-11-30T12:00:00Z",
      executed_at: null,
      status: "pending",
      interval: "monthly",
      month_end_offset: null,
      type: "deposit",
      amount: 2500,
    }));

    expect((await patch({ month_end_offset: null })).status).toBe(204);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://backend.example/schedule-transfer/setup_1",
      expect.objectContaining({ body: '{"month_end_offset":null}' }),
    );
  });

  it.each([{}, { amount: 5, interval: "weekly" }, { amount: "25" }, { datetime: "2099-07-25T10:30:00Z" }, { month_end_offset: 4 }])(
    "rejects an invalid update before forwarding it (%j)",
    async (update) => {
      expect((await patch(update)).status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("rejects cross-origin updates", async () => {
    expect((await patch({ amount: 2500 }, "https://another.example")).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an oversize request before forwarding it", async () => {
    expect((await patch({ amount: "1".repeat(16 * 1024) })).status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an invalid backend success response", async () => {
    fetchMock.mockResolvedValue(backendResponse({ setup_id: "setup_1" }));
    expect((await patch({ amount: 2500 })).status).toBe(502);
  });
});
