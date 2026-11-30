import { apiError } from "@/lib/errors/api-error.server";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { fetchAuthenticatedBackend, getBackendBaseUrl } from "@/lib/auth/backend-fetch.server";
import { isSameOriginMutation } from "@/lib/auth/csrf.server";
import { readScheduleRequest } from "@/lib/scheduled-transfers/request.server";
import { getScheduledTransferUpdate, isScheduledTransfer } from "@/lib/scheduled-transfers/validation";

type RouteContext = {
  params: Promise<{
    accountId: string;
    potId: string;
    setupId: string;
  }>;
};

export async function DELETE(request: Request, context: RouteContext) {
  return mutateTransfer(request, context, "DELETE");
}

export async function PATCH(request: Request, context: RouteContext) {
  return mutateTransfer(request, context, "PATCH");
}

async function mutateTransfer(request: Request, context: RouteContext, method: "DELETE" | "PATCH") {
  if (!isSameOriginMutation(request)) {
    return apiError({ error: "cross_origin_request_rejected" }, { status: 403 });
  }

  const { accountId, potId, setupId } = await context.params;

  if (!accountId.trim() || !potId.trim() || !setupId.trim()) {
    return apiError(
      { error: "account_pot_and_setup_ids_required" },
      { status: 400 },
    );
  }

  const cookieStore = await cookies();
  const sessionCookieName = process.env.SESSION_COOKIE_NAME ?? "session";
  const token = cookieStore.get(sessionCookieName)?.value;

  if (!token) {
    return apiError({ error: "not_authenticated" }, { status: 401 });
  }

  const baseUrl = getBackendBaseUrl();

  if (!baseUrl) {
    return apiError(
      { error: "authentication_not_configured" },
      { status: 500 },
    );
  }

  const editing = method === "PATCH";
  const operation = editing ? "edit" : "cancel";
  const headers = new Headers({ Accept: "application/json" });
  let body: string | undefined;
  if (editing) {
    const parsed = await readScheduleRequest(request);
    if ("error" in parsed) return apiError({ error: parsed.error }, { status: parsed.status });
    const update = getScheduledTransferUpdate(parsed.payload);
    if (!update) return apiError({ error: "invalid_transfer_update" }, { status: 400 });
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(update);
  }

  try {
    const backendResponse = await fetchAuthenticatedBackend(
      `${baseUrl}/schedule-transfer/${encodeURIComponent(setupId)}`,
      token,
      {
        method,
        headers,
        ...(body === undefined ? {} : { body }),
        signal: AbortSignal.timeout(15_000),
      },
    );

    if (!backendResponse.ok) {
      const status =
        backendResponse.status >= 400 && backendResponse.status < 500
          ? backendResponse.status
          : 502;

      return apiError({ error: `${operation}_transfer_failed` }, { status });
    }

    const updated = editing && backendResponse.status === 200
      ? await backendResponse.json().catch(() => null)
      : null;
    const validResponse = editing
      ? isScheduledTransfer(updated) && updated.setup_id === setupId && updated.status === "pending"
      : backendResponse.status === 204;
    if (!validResponse) {
      return apiError(
        { error: `invalid_${operation}_transfer_response` },
        { status: 502 },
      );
    }

    const response = new NextResponse(null, { status: 204 });
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch {
    return apiError(
      { error: `${operation}_transfer_unavailable` },
      { status: 502 },
    );
  }
}
