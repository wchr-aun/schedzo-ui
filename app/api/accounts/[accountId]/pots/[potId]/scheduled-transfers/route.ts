import { apiError } from "@/lib/errors/api-error.server";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  defaultScheduledTransferStatuses,
  scheduledTransferStatuses,
  type MonthEndOffset,
  type ScheduledTransfer,
  type ScheduledTransferStatus,
} from "@/lib/scheduled-transfers/types";
import { isMonthEndSchedule, isScheduledTransfer } from "@/lib/scheduled-transfers/validation";
import { fetchAuthenticatedBackend, getBackendBaseUrl } from "@/lib/auth/backend-fetch.server";
import { isSameOriginMutation } from "@/lib/auth/csrf.server";

type ScheduledTransfersResponse = {
  items: ScheduledTransfer[];
  total: number;
  limit: number;
  offset: number;
};

type RouteContext = {
  params: Promise<{ accountId: string; potId: string }>;
};

type ScheduleTransferRequest = {
  datetime: string;
  interval: (typeof transferIntervals)[number];
  month_end_offset?: MonthEndOffset;
  type: (typeof transferTypes)[number];
  amount: number;
  pot_id: string;
  account_id: string;
};

const transferIntervals = ["daily", "weekly", "monthly"] as const;
const transferTypes = ["deposit", "withdraw"] as const;
const MAX_SCHEDULE_REQUEST_BYTES = 16 * 1024;

const scheduleTransferKeys = [
  "datetime",
  "interval",
  "type",
  "amount",
  "pot_id",
  "account_id",
  "month_end_offset",
] as const;

function isScheduledTransfersResponse(
  value: unknown,
): value is ScheduledTransfersResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "items" in value &&
    Array.isArray(value.items) &&
    value.items.every(isScheduledTransfer) &&
    "total" in value &&
    typeof value.total === "number" &&
    Number.isSafeInteger(value.total) &&
    value.total >= 0 &&
    "limit" in value &&
    typeof value.limit === "number" &&
    Number.isSafeInteger(value.limit) &&
    value.limit > 0 &&
    "offset" in value &&
    typeof value.offset === "number" &&
    Number.isSafeInteger(value.offset) &&
    value.offset >= 0 &&
    value.items.length <= value.limit &&
    value.items.length <= value.total
  );
}

function getPagination(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const limitValue = searchParams.get("limit") ?? "50";
  const offsetValue = searchParams.get("offset") ?? "0";

  if (!/^\d+$/.test(limitValue) || !/^\d+$/.test(offsetValue)) {
    return null;
  }

  const limit = Number(limitValue);
  const offset = Number(offsetValue);

  if (
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  ) {
    return null;
  }

  return { limit, offset };
}

function getStatuses(request: Request): ScheduledTransferStatus[] | null {
  const statusValue =
    new URL(request.url).searchParams.get("status") ??
    defaultScheduledTransferStatuses.join(",");
  const statuses = statusValue.split(",");

  if (
    statuses.length === 0 ||
    statuses.some(
      (status, index) =>
        !scheduledTransferStatuses.includes(status as ScheduledTransferStatus) ||
        statuses.indexOf(status) !== index,
    )
  ) {
    return null;
  }

  return statuses as ScheduledTransferStatus[];
}

function isUkDateTime(value: string) {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):00([+-])(\d{2}):(\d{2})$/.exec(
      value,
    );

  if (!match) {
    return false;
  }

  const instant = new Date(value);

  if (Number.isNaN(instant.getTime())) {
    return false;
  }

  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(
    formatter
      .formatToParts(instant)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );

  return (
    `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}` ===
    value.slice(0, 16)
  );
}

function isScheduleTransferRequest(
  value: unknown,
): value is ScheduleTransferRequest {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const keys = Object.keys(value);

  return (
    keys.every((key) =>
      scheduleTransferKeys.includes(
        key as (typeof scheduleTransferKeys)[number],
      ),
    ) &&
    "datetime" in value &&
    typeof value.datetime === "string" &&
    isUkDateTime(value.datetime) &&
    new Date(value.datetime).getTime() > Date.now() &&
    "interval" in value &&
    typeof value.interval === "string" &&
    transferIntervals.includes(
      value.interval as (typeof transferIntervals)[number],
    ) &&
    (!("month_end_offset" in value) ||
      isMonthEndSchedule(value.month_end_offset, value.interval, value.datetime)) &&
    "type" in value &&
    typeof value.type === "string" &&
    transferTypes.includes(value.type as (typeof transferTypes)[number]) &&
    "amount" in value &&
    typeof value.amount === "number" &&
    Number.isSafeInteger(value.amount) &&
    value.amount > 0 &&
    "pot_id" in value &&
    typeof value.pot_id === "string" &&
    Boolean(value.pot_id.trim()) &&
    "account_id" in value &&
    typeof value.account_id === "string" &&
    Boolean(value.account_id.trim())
  );
}

async function readScheduleRequest(request: Request): Promise<{ payload?: unknown; error?: string; status?: number }> {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") return { error: "json_content_type_required", status: 415 };

  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) return { error: "invalid_request", status: 400 };
    if (Number(contentLength) > MAX_SCHEDULE_REQUEST_BYTES) {
      return { error: "request_too_large", status: 413 };
    }
  }

  if (!request.body) return { error: "invalid_request", status: 400 };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_SCHEDULE_REQUEST_BYTES) {
        await reader.cancel();
        return { error: "request_too_large", status: 413 };
      }
      chunks.push(value);
    }
    const body = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { payload: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)) as unknown };
  } catch {
    return { error: "invalid_request", status: 400 };
  }
}

function toScheduledTransfer(value: ScheduledTransfer): ScheduledTransfer {
  return {
    setup_id: value.setup_id,
    transfer_id: value.transfer_id,
    status: value.status,
    created_at: value.created_at,
    executed_at: value.executed_at,
    scheduled_for: value.scheduled_for,
    interval: value.interval,
    month_end_offset: value.month_end_offset,
    type: value.type,
    amount: value.amount,
  };
}

async function getBackendDetails() {
  const cookieStore = await cookies();
  const sessionCookieName = process.env.SESSION_COOKIE_NAME ?? "session";
  const token = cookieStore.get(sessionCookieName)?.value;
  const baseUrl = getBackendBaseUrl();

  return { token, baseUrl };
}

export async function GET(request: Request, context: RouteContext) {
  const { accountId, potId } = await context.params;

  if (!accountId.trim() || !potId.trim()) {
    return apiError(
      { error: "account_and_pot_ids_required" },
      { status: 400 },
    );
  }

  const pagination = getPagination(request);
  const statuses = getStatuses(request);

  if (!pagination || !statuses) {
    return apiError(
      { error: !pagination ? "invalid_pagination" : "invalid_status" },
      { status: 400 },
    );
  }

  const { token, baseUrl } = await getBackendDetails();

  if (!token) {
    return apiError({ error: "not_authenticated" }, { status: 401 });
  }

  if (!baseUrl) {
    return apiError(
      { error: "authentication_not_configured" },
      { status: 500 },
    );
  }

  try {
    const backendUrl = new URL(`${baseUrl}/scheduled-transfers`);
    backendUrl.searchParams.set("account_id", accountId);
    backendUrl.searchParams.set("pot_id", potId);
    backendUrl.searchParams.set("limit", String(pagination.limit));
    backendUrl.searchParams.set("offset", String(pagination.offset));
    backendUrl.searchParams.set("status", statuses.join(","));

    const backendResponse = await fetchAuthenticatedBackend(backendUrl, token, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });

    if (!backendResponse.ok) {
      const status =
        backendResponse.status >= 400 && backendResponse.status < 500
          ? backendResponse.status
          : 502;
      return apiError({ error: "scheduled_transfers_failed" }, { status });
    }

    const payload: unknown = await backendResponse.json();

    if (
      !isScheduledTransfersResponse(payload) ||
      payload.limit !== pagination.limit ||
      payload.offset !== pagination.offset
    ) {
      return apiError(
        { error: "invalid_scheduled_transfers_response" },
        { status: 502 },
      );
    }

    const scheduledTransfers = payload.items.map(toScheduledTransfer);
    const response = NextResponse.json({
      scheduledTransfers,
      total: payload.total,
      limit: payload.limit,
      offset: payload.offset,
    });
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch {
    return apiError(
      { error: "scheduled_transfers_unavailable" },
      { status: 502 },
    );
  }
}

export async function POST(request: Request, context: RouteContext) {
  if (!isSameOriginMutation(request)) {
    return apiError({ error: "cross_origin_request_rejected" }, { status: 403 });
  }

  const { accountId, potId } = await context.params;

  if (!accountId.trim() || !potId.trim()) {
    return apiError(
      { error: "account_and_pot_ids_required" },
      { status: 400 },
    );
  }

  const { token, baseUrl } = await getBackendDetails();

  if (!token) {
    return apiError({ error: "not_authenticated" }, { status: 401 });
  }

  if (!baseUrl) {
    return apiError(
      { error: "authentication_not_configured" },
      { status: 500 },
    );
  }

  const parsed = await readScheduleRequest(request);
  if (parsed.error) return apiError({ error: parsed.error }, { status: parsed.status! });
  const payload = parsed.payload;

  if (
    !isScheduleTransferRequest(payload) ||
    payload.account_id !== accountId ||
    payload.pot_id !== potId
  ) {
    return apiError({ error: "invalid_request" }, { status: 400 });
  }

  try {
    const backendResponse = await fetchAuthenticatedBackend(
      `${baseUrl}/schedule-transfer`,
      token,
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      },
    );

    if (!backendResponse.ok) {
      const status =
        backendResponse.status >= 400 && backendResponse.status < 500
          ? backendResponse.status
          : 502;

      return apiError({ error: "schedule_transfer_failed" }, { status });
    }

    const backendPayload: unknown = await backendResponse.json();

    if (!isScheduledTransfer(backendPayload)) {
      return apiError(
        { error: "invalid_schedule_transfer_response" },
        { status: 502 },
      );
    }

    const response = NextResponse.json(toScheduledTransfer(backendPayload), {
      status: 201,
    });
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch {
    return apiError(
      { error: "schedule_transfer_unavailable" },
      { status: 502 },
    );
  }
}
