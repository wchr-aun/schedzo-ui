import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getBackendBaseUrl } from "@/lib/auth/backend-fetch.server";
import { apiError } from "@/lib/errors/api-error.server";
import { isResourceId, isUuid } from "./validation";

export const BACKEND_TIMEOUT_MS = 15_000;

/** Read the session token and backend origin, or return the error response to send. */
export async function getBackendSession(): Promise<{ token: string; baseUrl: string } | { response: NextResponse }> {
  const cookieStore = await cookies();
  const token = cookieStore.get(process.env.SESSION_COOKIE_NAME ?? "session")?.value;
  if (!token) return { response: apiError({ error: "not_authenticated" }, { status: 401 }) };

  const baseUrl = getBackendBaseUrl();
  if (!baseUrl) return { response: apiError({ error: "authentication_not_configured" }, { status: 500 }) };

  return { token, baseUrl };
}

export function noStore(response: NextResponse) {
  response.headers.set("Cache-Control", "no-store");
  return response;
}

type ListQuery = {
  limit: number;
  offset: number;
  statuses: string[];
  ids: Record<string, string>;
};

/**
 * Parse list filters strictly. Unknown parameters, duplicate values and
 * malformed IDs are rejected rather than forwarded to the backend.
 */
export function getListQuery(
  request: Request,
  {
    allowedStatuses,
    defaultStatuses,
    idParams,
  }: {
    allowedStatuses: readonly string[];
    defaultStatuses: readonly string[];
    idParams: Record<string, "resource" | "uuid">;
  },
): ListQuery | { error: string } {
  const searchParams = new URL(request.url).searchParams;
  const allowedParams = new Set(["status", "limit", "offset", ...Object.keys(idParams)]);

  for (const key of new Set(searchParams.keys())) {
    if (!allowedParams.has(key) || searchParams.getAll(key).length > 1) return { error: "invalid_query" };
  }

  const limitValue = searchParams.get("limit") ?? "50";
  const offsetValue = searchParams.get("offset") ?? "0";
  if (!/^\d{1,3}$/.test(limitValue) || !/^\d{1,9}$/.test(offsetValue)) return { error: "invalid_pagination" };
  const limit = Number(limitValue);
  const offset = Number(offsetValue);
  if (limit < 1 || limit > 100) return { error: "invalid_pagination" };

  const statuses = (searchParams.get("status") ?? defaultStatuses.join(",")).split(",");
  if (statuses.some((status, index) => !allowedStatuses.includes(status) || statuses.indexOf(status) !== index)) {
    return { error: "invalid_status" };
  }

  const ids: Record<string, string> = {};
  for (const [param, kind] of Object.entries(idParams)) {
    const value = searchParams.get(param);
    if (value === null) continue;
    if (!(kind === "uuid" ? isUuid(value) : isResourceId(value))) return { error: `invalid_${param}` };
    ids[param] = value;
  }

  return { limit, offset, statuses, ids };
}

/**
 * Map a failed backend response to a stable error code. Client errors keep
 * their status so the browser can refresh sessions and explain the failure.
 */
export async function getBackendError(backendResponse: Response, fallbackCode: string) {
  const status = backendResponse.status >= 400 && backendResponse.status < 500 ? backendResponse.status : 502;
  const payload: unknown = await backendResponse.json().catch(() => null);

  if (
    typeof payload === "object" && payload !== null &&
    "detail" in payload && typeof payload.detail === "object" && payload.detail !== null &&
    "code" in payload.detail && typeof payload.detail.code === "string" &&
    /^[a-z0-9_]{1,64}$/.test(payload.detail.code)
  ) {
    return apiError({ code: payload.detail.code }, { status });
  }

  const error =
    backendResponse.status === 404 ? "payment_trigger_not_found"
      : backendResponse.status === 409 ? "payment_trigger_deactivated"
        : backendResponse.status === 422 ? "invalid_payment_trigger"
          : backendResponse.status === 429 ? "payment_trigger_quota_reached"
            : backendResponse.status === 502 || backendResponse.status === 503 ? "monzo_unavailable"
              : fallbackCode;

  return apiError({ error }, { status });
}
