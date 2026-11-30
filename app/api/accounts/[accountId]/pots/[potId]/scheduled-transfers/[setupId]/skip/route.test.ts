import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const cookieGet = vi.fn();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: cookieGet }),
}));

const context = {
  params: Promise.resolve({ accountId: "acc_123", potId: "pot_456", setupId: "setup_1" }),
};

const successor = {
  setup_id: "setup_1",
  transfer_id: "transfer_2",
  status: "pending",
  scheduled_for: "2026-12-01T09:30:00Z",
  created_at: "2026-11-01T08:15:00Z",
  executed_at: null,
  interval: "monthly",
  type: "deposit",
  amount: 2500,
};

function skipRequest(origin = "http://localhost") {
  return new Request("http://localhost", { method: "POST", headers: { Origin: origin } });
}

describe("skip scheduled transfer route", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubEnv("BASE_URL", "https://backend.example");
    vi.stubEnv("BFF_API_KEY", "test-bff-key");
    vi.stubEnv("SESSION_COOKIE_NAME", "schedzo_session");
    cookieGet.mockReset();
    cookieGet.mockReturnValue({ value: "secret-token" });
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("posts to the authenticated backend and validates the new pending transfer", async () => {
    fetchMock.mockResolvedValue(Response.json(successor));

    const response = await POST(skipRequest(), context);

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(cookieGet).toHaveBeenCalledWith("schedzo_session");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://backend.example/schedule-transfer/setup_1/skip",
      expect.objectContaining({
        method: "POST",
        headers: new Headers({
          Accept: "application/json",
          Authorization: "Bearer secret-token",
          "X-BFF-API-Key": "test-bff-key",
        }),
        cache: "no-store",
      }),
    );
  });

  it("rejects cross-origin requests and requests without a session", async () => {
    expect((await POST(skipRequest("https://other.example"), context)).status).toBe(403);
    cookieGet.mockReturnValue(undefined);
    expect((await POST(skipRequest(), context)).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps conflicts distinguishable from backend failures", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 409 }));
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));

    const conflict = await POST(skipRequest(), context);
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ error: "no_pending_transfer_to_skip" });
    expect((await POST(skipRequest(), context)).status).toBe(502);
  });

  it("rejects a successor for a different schedule", async () => {
    fetchMock.mockResolvedValue(Response.json({ ...successor, setup_id: "other_setup" }));

    const response = await POST(skipRequest(), context);
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: "invalid_skip_transfer_response" });
  });
});
