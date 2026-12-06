import { AppError, type ErrorOperation } from "@/lib/errors/app-error";
import {
  paymentTriggerExecutionStatuses,
  type PaymentTrigger,
  type PaymentTriggerExecution,
  type PaymentTriggerExecutionsPage,
  type PaymentTriggersPage,
} from "@/lib/payment-triggers/types";
import { getPaymentTriggerCreate, getPaymentTriggerUpdate } from "@/lib/payment-triggers/validation";
import { DEMO_ACCOUNT_ID, DEMO_JOINT_ACCOUNT_ID, demoPotsByAccount } from "./fixtures";

const DEMO_PAGE_SIZE = 50;
const DEMO_ACTIVE_RULE_LIMIT = 50;
const routePattern = /^\/api\/payment-triggers(?:\/([^/]+))?$/;

function demoUuid(index: number) {
  return `1f0d2c4e-0000-6000-8000-${String(index).padStart(12, "0")}`;
}

export function isDemoPaymentTriggerUrl(url: string) {
  return routePattern.test(new URL(url, "https://demo.invalid").pathname);
}

/** An in-memory store of sample deposit rules. No rule ever moves money. */
export function createDemoPaymentTriggers(now: Date) {
  let nextId = 100;
  const at = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86_400_000).toISOString();
  const rules: PaymentTrigger[] = [
    {
      rule_id: demoUuid(1), account_id: DEMO_ACCOUNT_ID, pot_id: "pot_demo_savings",
      amount_type: "percentage", amount: null, percentage: 10,
      match_text: "Acme Payroll", min_payment_amount: 100000,
      status: "active", created_at: at(40), updated_at: at(40),
    },
    {
      rule_id: demoUuid(2), account_id: DEMO_ACCOUNT_ID, pot_id: "pot_demo_shopping",
      amount_type: "fixed", amount: 500, percentage: null,
      match_text: null, min_payment_amount: null,
      status: "active", created_at: at(20), updated_at: at(12),
    },
    {
      rule_id: demoUuid(3), account_id: DEMO_JOINT_ACCOUNT_ID, pot_id: "pot_demo_joint_bills",
      amount_type: "fixed", amount: 2500, percentage: null,
      match_text: "Rent share", min_payment_amount: null,
      status: "deactivated", created_at: at(60), updated_at: at(30),
    },
  ];
  const statuses = ["completed", "completed", "running", "failed", "unknown", "completed"] as const;
  const executions: PaymentTriggerExecution[] = statuses.map((status, index) => {
    const rule = rules[index % 2 === 0 ? 0 : 1];
    const incoming = [250000, 4200, 180000, 1500, 9900, 230000][index];
    const createdAt = at(index * 3 + 1);
    return {
      execution_id: demoUuid(50 + index),
      rule_id: rule.rule_id,
      account_id: rule.account_id,
      pot_id: rule.pot_id,
      monzo_transaction_id: `tx_demo_${index + 1}`,
      incoming_amount: incoming,
      deposit_amount: rule.amount_type === "fixed" ? rule.amount : Math.floor((incoming * rule.percentage) / 100),
      status,
      created_at: createdAt,
      executed_at: status === "completed" || status === "failed" ? createdAt : null,
    };
  });

  function paginate<Item extends { account_id: string; pot_id: string }>(items: Item[], searchParams: URLSearchParams) {
    const accountId = searchParams.get("account_id");
    const potId = searchParams.get("pot_id");
    const matching = items.filter((item) => (!accountId || item.account_id === accountId) && (!potId || item.pot_id === potId));
    const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit")) || DEMO_PAGE_SIZE));
    const offset = Math.max(0, Number(searchParams.get("offset")) || 0);
    return { items: structuredClone(matching.slice(offset, offset + limit)), total: matching.length, limit, offset };
  }

  function fail(operation: ErrorOperation, code: string, status: number): never {
    throw new AppError("backend", operation, code, status);
  }

  function isOpenPot(accountId: string, potId: string) {
    return demoPotsByAccount[accountId]?.some((pot) => pot.id === potId && !pot.deleted) ?? false;
  }

  return {
    async fetchRules(url: string): Promise<PaymentTriggersPage> {
      const { searchParams } = new URL(url, "https://demo.invalid");
      const requested = (searchParams.get("status") ?? "active").split(",");
      const { items, ...page } = paginate(rules.filter((rule) => requested.includes(rule.status)), searchParams);
      return { rules: items, ...page };
    },

    async fetchExecutions(url: string): Promise<PaymentTriggerExecutionsPage> {
      const { searchParams } = new URL(url, "https://demo.invalid");
      const requested = searchParams.get("status")?.split(",") ?? [...paymentTriggerExecutionStatuses];
      const ruleId = searchParams.get("rule_id");
      const { items, ...page } = paginate(
        executions.filter((execution) => requested.includes(execution.status) && (!ruleId || execution.rule_id === ruleId)),
        searchParams,
      );
      return { executions: items, ...page };
    },

    async request(url: string, init: RequestInit, operation: ErrorOperation): Promise<Response> {
      const match = routePattern.exec(new URL(url, "https://demo.invalid").pathname);
      const ruleId = match?.[1] ? decodeURIComponent(match[1]) : undefined;
      const body: unknown = typeof init.body === "string" ? JSON.parse(init.body) : undefined;

      if (init.method === "POST" && !ruleId) {
        const create = getPaymentTriggerCreate(body);
        if (!create || !isOpenPot(create.account_id, create.pot_id)) fail(operation, "invalid_payment_trigger", 422);
        if (rules.filter((rule) => rule.status === "active").length >= DEMO_ACTIVE_RULE_LIMIT) {
          fail(operation, "payment_trigger_quota_reached", 429);
        }
        const timestamp = new Date().toISOString();
        const rule: PaymentTrigger = {
          rule_id: demoUuid(++nextId),
          account_id: create.account_id,
          pot_id: create.pot_id,
          ...(create.amount_type === "fixed"
            ? { amount_type: "fixed", amount: create.amount!, percentage: null }
            : { amount_type: "percentage", amount: null, percentage: create.percentage! }),
          match_text: create.match_text ?? null,
          min_payment_amount: create.min_payment_amount ?? null,
          status: "active",
          created_at: timestamp,
          updated_at: timestamp,
        };
        rules.unshift(rule);
        return Response.json(structuredClone(rule), { status: 201 });
      }

      const rule = ruleId ? rules.find((candidate) => candidate.rule_id === ruleId) : undefined;
      if (!ruleId || (init.method !== "PATCH" && init.method !== "DELETE")) {
        fail(operation, "unsupported_demo_request", 400);
      }
      if (!rule) fail(operation, "payment_trigger_not_found", 404);

      if (init.method === "DELETE") {
        if (rule.status === "active") {
          rule.status = "deactivated";
          rule.updated_at = new Date().toISOString();
        }
        return new Response(null, { status: 204 });
      }

      if (rule.status !== "active") fail(operation, "payment_trigger_deactivated", 409);
      const update = getPaymentTriggerUpdate(body);
      const amountType = update?.amount_type ?? rule.amount_type;
      if (
        !update ||
        (amountType === "fixed" && update.percentage !== undefined) ||
        (amountType === "percentage" && update.amount !== undefined)
      ) {
        fail(operation, "invalid_payment_trigger", 422);
      }
      Object.assign(rule, amountType === "fixed"
        ? { amount_type: "fixed", amount: update.amount ?? rule.amount, percentage: null }
        : { amount_type: "percentage", amount: null, percentage: update.percentage ?? rule.percentage });
      if (update.match_text !== undefined) rule.match_text = update.match_text;
      if (update.min_payment_amount !== undefined) rule.min_payment_amount = update.min_payment_amount;
      rule.updated_at = new Date().toISOString();
      return Response.json(structuredClone(rule));
    },
  };
}
