import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { fetchAuthenticatedBackend, getBackendBaseUrl } from "@/lib/auth/backend-fetch.server";
import { isSameOriginMutation } from "@/lib/auth/csrf.server";
import { apiError } from "@/lib/errors/api-error.server";
import { isScheduledTransfer } from "@/lib/scheduled-transfers/validation";

type RouteContext = {
  params: Promise<{ accountId: string; potId: string; setupId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  if (!isSameOriginMutation(request)) {
    return apiError({ error: "cross_origin_request_rejected" }, { status: 403 });
  }

  const { accountId, potId, setupId } = await context.params;

  if (!accountId.trim() || !potId.trim() || !setupId.trim()) {
    return apiError({ error: "account_pot_and_setup_ids_required" }, { status: 400 });
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(process.env.SESSION_COOKIE_NAME ?? "session")?.value;

  if (!token) {
    return apiError({ error: "not_authenticated" }, { status: 401 });
  }

  const baseUrl = getBackendBaseUrl();

  if (!baseUrl) {
    return apiError({ error: "authentication_not_configured" }, { status: 500 });
  }

  try {
    const backendResponse = await fetchAuthenticatedBackend(
      `${baseUrl}/schedule-transfer/${encodeURIComponent(setupId)}/skip`,
      token,
      {
        method: "POST",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
      },
    );

    if (!backendResponse.ok) {
      const status = backendResponse.status >= 400 && backendResponse.status < 500
        ? backendResponse.status
        : 502;
      const error = status === 409 ? "no_pending_transfer_to_skip" : "skip_transfer_failed";
      return apiError({ error }, { status });
    }

    const next: unknown = await backendResponse.json();

    if (!isScheduledTransfer(next) || next.setup_id !== setupId || next.status !== "pending") {
      return apiError({ error: "invalid_skip_transfer_response" }, { status: 502 });
    }

    return new NextResponse(null, {
      status: 204,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return apiError({ error: "skip_transfer_unavailable" }, { status: 502 });
  }
}
