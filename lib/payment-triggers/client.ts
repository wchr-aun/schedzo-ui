import { request, readJson } from "@/lib/errors/request";
import { AppError } from "@/lib/errors/app-error";
import type { PaymentTriggerExecutionsPage, PaymentTriggersPage } from "./types";
import { getPage, getPaymentTrigger, getPaymentTriggerExecution } from "./validation";

export async function fetchPaymentTriggers(url: string): Promise<PaymentTriggersPage> {
  const response = await request(url, { cache: "no-store" }, "load deposit rules");
  const page = getPage(await readJson(response, "load deposit rules"), "rules", getPaymentTrigger);

  if (!page) {
    throw new AppError("backend", "load deposit rules", "invalid_payment_triggers_response");
  }

  return { rules: page.items, total: page.total, limit: page.limit, offset: page.offset };
}

export async function fetchPaymentTriggerExecutions(url: string): Promise<PaymentTriggerExecutionsPage> {
  const response = await request(url, { cache: "no-store" }, "load deposit history");
  const page = getPage(await readJson(response, "load deposit history"), "executions", getPaymentTriggerExecution);

  if (!page) {
    throw new AppError("backend", "load deposit history", "invalid_payment_trigger_executions_response");
  }

  return { executions: page.items, total: page.total, limit: page.limit, offset: page.offset };
}
