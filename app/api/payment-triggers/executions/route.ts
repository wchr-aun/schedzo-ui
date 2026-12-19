import { NextResponse } from "next/server";
import { fetchAuthenticatedBackend } from "@/lib/auth/backend-fetch.server";
import { apiError } from "@/lib/errors/api-error.server";
import {
  BACKEND_TIMEOUT_MS,
  getBackendError,
  getBackendSession,
  getListQuery,
  noStore,
} from "@/lib/payment-triggers/backend.server";
import { paymentTriggerExecutionStatuses } from "@/lib/payment-triggers/types";
import { getPage, getPaymentTriggerExecution } from "@/lib/payment-triggers/validation";

export async function GET(request: Request) {
  const query = getListQuery(request, {
    allowedStatuses: paymentTriggerExecutionStatuses,
    defaultStatuses: paymentTriggerExecutionStatuses,
    idParams: { rule_id: "uuid", account_id: "resource", pot_id: "resource" },
  });
  if ("error" in query) return apiError({ error: query.error }, { status: 400 });

  const session = await getBackendSession();
  if ("response" in session) return session.response;

  try {
    const backendUrl = new URL(`${session.baseUrl}/payment-triggers/executions`);
    backendUrl.searchParams.set("status", query.statuses.join(","));
    backendUrl.searchParams.set("limit", String(query.limit));
    backendUrl.searchParams.set("offset", String(query.offset));
    for (const [param, value] of Object.entries(query.ids)) backendUrl.searchParams.set(param, value);

    const backendResponse = await fetchAuthenticatedBackend(backendUrl, session.token, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
    });

    if (!backendResponse.ok) return await getBackendError(backendResponse, "payment_trigger_executions_failed");

    const page = getPage(await backendResponse.json(), "items", getPaymentTriggerExecution);
    if (
      !page ||
      page.limit !== query.limit ||
      page.offset !== query.offset ||
      page.items.some((execution) =>
        !query.statuses.includes(execution.status) ||
        (query.ids.rule_id !== undefined && execution.rule_id.toLowerCase() !== query.ids.rule_id.toLowerCase()) ||
        (query.ids.account_id !== undefined && execution.account_id !== query.ids.account_id) ||
        (query.ids.pot_id !== undefined && execution.pot_id !== query.ids.pot_id))
    ) {
      return apiError({ error: "invalid_payment_trigger_executions_response" }, { status: 502 });
    }

    return noStore(NextResponse.json({
      executions: page.items,
      total: page.total,
      limit: page.limit,
      offset: page.offset,
    }));
  } catch {
    return apiError({ error: "payment_trigger_executions_unavailable" }, { status: 502 });
  }
}
