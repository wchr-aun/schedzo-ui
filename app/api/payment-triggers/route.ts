import { NextResponse } from "next/server";
import { fetchAuthenticatedBackend } from "@/lib/auth/backend-fetch.server";
import { isSameOriginMutation } from "@/lib/auth/csrf.server";
import { apiError } from "@/lib/errors/api-error.server";
import { readJsonRequest } from "@/lib/http/json-request.server";
import {
  BACKEND_TIMEOUT_MS,
  getBackendError,
  getBackendSession,
  getListQuery,
  noStore,
} from "@/lib/payment-triggers/backend.server";
import { defaultPaymentTriggerStatuses, paymentTriggerStatuses } from "@/lib/payment-triggers/types";
import { getPage, getPaymentTrigger, getPaymentTriggerCreate } from "@/lib/payment-triggers/validation";

export async function GET(request: Request) {
  const query = getListQuery(request, {
    allowedStatuses: paymentTriggerStatuses,
    defaultStatuses: defaultPaymentTriggerStatuses,
    idParams: { account_id: "resource", pot_id: "resource" },
  });
  if ("error" in query) return apiError({ error: query.error }, { status: 400 });

  const session = await getBackendSession();
  if ("response" in session) return session.response;

  try {
    const backendUrl = new URL(`${session.baseUrl}/payment-triggers`);
    backendUrl.searchParams.set("status", query.statuses.join(","));
    backendUrl.searchParams.set("limit", String(query.limit));
    backendUrl.searchParams.set("offset", String(query.offset));
    for (const [param, value] of Object.entries(query.ids)) backendUrl.searchParams.set(param, value);

    const backendResponse = await fetchAuthenticatedBackend(backendUrl, session.token, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
    });

    if (!backendResponse.ok) return await getBackendError(backendResponse, "payment_triggers_failed");

    const page = getPage(await backendResponse.json(), "items", getPaymentTrigger);
    if (
      !page ||
      page.limit !== query.limit ||
      page.offset !== query.offset ||
      page.items.some((rule) =>
        !query.statuses.includes(rule.status) ||
        (query.ids.account_id !== undefined && rule.account_id !== query.ids.account_id) ||
        (query.ids.pot_id !== undefined && rule.pot_id !== query.ids.pot_id))
    ) {
      return apiError({ error: "invalid_payment_triggers_response" }, { status: 502 });
    }

    return noStore(NextResponse.json({
      rules: page.items,
      total: page.total,
      limit: page.limit,
      offset: page.offset,
    }));
  } catch {
    return apiError({ error: "payment_triggers_unavailable" }, { status: 502 });
  }
}

export async function POST(request: Request) {
  if (!isSameOriginMutation(request)) {
    return apiError({ error: "cross_origin_request_rejected" }, { status: 403 });
  }

  const session = await getBackendSession();
  if ("response" in session) return session.response;

  const parsed = await readJsonRequest(request);
  if ("error" in parsed) return apiError({ error: parsed.error }, { status: parsed.status });

  const create = getPaymentTriggerCreate(parsed.payload);
  if (!create) return apiError({ error: "invalid_request" }, { status: 400 });

  try {
    const backendResponse = await fetchAuthenticatedBackend(`${session.baseUrl}/payment-triggers`, session.token, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(create),
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
    });

    if (!backendResponse.ok) return await getBackendError(backendResponse, "create_payment_trigger_failed");

    const rule = getPaymentTrigger(await backendResponse.json());
    if (
      !rule ||
      rule.account_id !== create.account_id ||
      rule.pot_id !== create.pot_id ||
      rule.status !== "active"
    ) {
      return apiError({ error: "invalid_create_payment_trigger_response" }, { status: 502 });
    }

    return noStore(NextResponse.json(rule, { status: 201 }));
  } catch {
    return apiError({ error: "create_payment_trigger_unavailable" }, { status: 502 });
  }
}
