import { NextResponse } from "next/server";
import { fetchAuthenticatedBackend } from "@/lib/auth/backend-fetch.server";
import { isSameOriginMutation } from "@/lib/auth/csrf.server";
import { apiError } from "@/lib/errors/api-error.server";
import { readJsonRequest } from "@/lib/http/json-request.server";
import { BACKEND_TIMEOUT_MS, getBackendError, getBackendSession, noStore } from "@/lib/payment-triggers/backend.server";
import { getPaymentTrigger, getPaymentTriggerUpdate, isUuid } from "@/lib/payment-triggers/validation";

type RouteContext = {
  params: Promise<{ ruleId: string }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  if (!isSameOriginMutation(request)) {
    return apiError({ error: "cross_origin_request_rejected" }, { status: 403 });
  }

  const { ruleId } = await context.params;
  if (!isUuid(ruleId)) return apiError({ error: "invalid_rule_id" }, { status: 400 });

  const session = await getBackendSession();
  if ("response" in session) return session.response;

  const parsed = await readJsonRequest(request);
  if ("error" in parsed) return apiError({ error: parsed.error }, { status: parsed.status });

  const update = getPaymentTriggerUpdate(parsed.payload);
  if (!update) return apiError({ error: "invalid_request" }, { status: 400 });

  try {
    const backendResponse = await fetchAuthenticatedBackend(
      `${session.baseUrl}/payment-triggers/${encodeURIComponent(ruleId)}`,
      session.token,
      {
        method: "PATCH",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(update),
        signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
      },
    );

    if (!backendResponse.ok) return await getBackendError(backendResponse, "edit_payment_trigger_failed");

    const rule = getPaymentTrigger(await backendResponse.json());
    if (!rule || rule.rule_id.toLowerCase() !== ruleId.toLowerCase() || rule.status !== "active") {
      return apiError({ error: "invalid_edit_payment_trigger_response" }, { status: 502 });
    }

    return noStore(NextResponse.json(rule));
  } catch {
    return apiError({ error: "edit_payment_trigger_unavailable" }, { status: 502 });
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  if (!isSameOriginMutation(request)) {
    return apiError({ error: "cross_origin_request_rejected" }, { status: 403 });
  }

  const { ruleId } = await context.params;
  if (!isUuid(ruleId)) return apiError({ error: "invalid_rule_id" }, { status: 400 });

  const session = await getBackendSession();
  if ("response" in session) return session.response;

  try {
    const backendResponse = await fetchAuthenticatedBackend(
      `${session.baseUrl}/payment-triggers/${encodeURIComponent(ruleId)}`,
      session.token,
      {
        method: "DELETE",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
      },
    );

    if (!backendResponse.ok) return await getBackendError(backendResponse, "delete_payment_trigger_failed");
    if (backendResponse.status !== 204) {
      return apiError({ error: "invalid_delete_payment_trigger_response" }, { status: 502 });
    }

    return noStore(new NextResponse(null, { status: 204 }));
  } catch {
    return apiError({ error: "delete_payment_trigger_unavailable" }, { status: 502 });
  }
}
