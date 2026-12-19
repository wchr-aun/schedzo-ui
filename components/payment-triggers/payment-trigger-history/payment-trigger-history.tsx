"use client";

import { useRef, useState } from "react";
import useSWR from "swr";
import { Section } from "@/components/layout/section/section";
import { usePageSize } from "@/components/payment-triggers/use-page-size";
import { useRuleDestination } from "@/components/payment-triggers/use-rule-destination";
import { useConsoleClient } from "@/components/providers/console-client-provider";
import { Pagination } from "@/components/scheduled-transfers/pagination/pagination";
import { Button } from "@/components/ui/button/button";
import { InlineMessage } from "@/components/ui/inline-message/inline-message";
import { LoadingIndicator } from "@/components/ui/loading-indicator/loading-indicator";
import { Money } from "@/components/ui/money/money";
import { MultiSelect } from "@/components/ui/multi-select/multi-select";
import { StatusBadge } from "@/components/ui/status-badge/status-badge";
import { AppError } from "@/lib/errors/app-error";
import { getPaymentTriggerExecutionsPageKey } from "@/lib/payment-triggers/keys";
import {
  paymentTriggerExecutionStatuses,
  type PaymentTriggerExecution,
  type PaymentTriggerExecutionsPage,
  type PaymentTriggerExecutionStatus,
} from "@/lib/payment-triggers/types";
import { getScheduledDateTimes } from "@/lib/scheduled-transfers/date-time";
import styles from "./payment-trigger-history.module.css";

const statusDetails: Record<PaymentTriggerExecutionStatus, {
  label: string;
  tone: "completed" | "pending" | "failed" | "cancelled";
  description?: string;
}> = {
  completed: { label: "Completed", tone: "completed" },
  running: { label: "In progress", tone: "pending", description: "The deposit is being made." },
  failed: { label: "Failed", tone: "failed", description: "The deposit did not go through." },
  unknown: {
    label: "Unknown",
    tone: "cancelled",
    description: "The outcome could not be confirmed. Check the pot balance in Monzo.",
  },
};

const statusOptions = paymentTriggerExecutionStatuses.map((status) => ({
  label: statusDetails[status].label,
  value: status,
}));

const RUNNING_REFRESH_MS = 15_000;
const MAX_RUNNING_RETRIES = 4;

function hasRunning(page?: PaymentTriggerExecutionsPage) {
  return page?.executions.some((execution) => execution.status === "running") ?? false;
}

export type HistoryRuleFilter = { ruleId: string; label: string };

export function PaymentTriggerHistory({
  onClearRule,
  ruleFilter,
  userId,
}: {
  onClearRule: () => void;
  ruleFilter: HistoryRuleFilter | null;
  userId?: string | null;
}) {
  const { fetchPaymentTriggerExecutions } = useConsoleClient();
  const [statuses, setStatuses] = useState<PaymentTriggerExecutionStatus[]>(() => [...paymentTriggerExecutionStatuses]);
  const filterKey = `${statuses.join(",")}|${ruleFilter?.ruleId ?? ""}`;
  const [page, setPage] = useState({ offset: 0, filterKey });
  const wasRunning = useRef(false);
  // A filter change starts from the first page, including when it is later undone.
  if (page.filterKey !== filterKey) setPage({ offset: 0, filterKey });
  const offset = page.filterKey === filterKey ? page.offset : 0;
  const { data, error, mutate } = useSWR(
    getPaymentTriggerExecutionsPageKey(statuses, ruleFilter?.ruleId ?? null, offset),
    fetchPaymentTriggerExecutions,
    {
      // Keep checking while a deposit is still in progress.
      dedupingInterval: RUNNING_REFRESH_MS / 2,
      refreshInterval: (latest) => hasRunning(latest) ? RUNNING_REFRESH_MS : 0,
      // A cached error pauses polling, so retry transient failures a few times.
      shouldRetryOnError: true,
      onErrorRetry: (retryError, _key, _config, revalidate, { retryCount }) => {
        const transient = !(retryError instanceof AppError) || retryError.status === undefined || retryError.status >= 500;
        if (!transient || !wasRunning.current || retryCount > MAX_RUNNING_RETRIES) return;
        window.setTimeout(() => void revalidate({ retryCount }), RUNNING_REFRESH_MS);
      },
    },
  );
  if (data) wasRunning.current = hasRunning(data);

  // Polling can shrink the total so this page is empty; return to the first page.
  if (data && data.executions.length === 0 && offset > 0) setPage({ offset: 0, filterKey });
  // Keep page controls while another page loads or fails, so the user can go back.
  const pageSize = usePageSize(data);

  return (
    <Section
      heading="Deposit history"
      headingId="payment-trigger-history-heading"
      action={
        <MultiSelect
          label="Status"
          minimumSelections={1}
          onChange={setStatuses}
          options={statusOptions}
          values={statuses}
        />
      }
    >
      {ruleFilter ? (
        <div className={styles.ruleFilter} role="status">
          <span>Showing deposits for the {ruleFilter.label}.</span>
          <Button type="button" onClick={onClearRule}>Show all rules</Button>
        </div>
      ) : null}
      {error ? (
        <div className={styles.loadError}>
          <InlineMessage tone="error">Could not load deposit history.</InlineMessage>
          <Button type="button" onClick={() => void mutate()}>Retry</Button>
        </div>
      ) : null}
      {!data && !error ? (
        <LoadingIndicator label="Loading deposit history" />
      ) : !data ? null : data.executions.length === 0 ? (
        <InlineMessage>No deposits match these filters yet.</InlineMessage>
      ) : (
        <ul className={styles.list}>
          {data.executions.map((execution) => (
            <ExecutionItem key={execution.execution_id} execution={execution} userId={userId} />
          ))}
        </ul>
      )}
      {pageSize && pageSize.total > pageSize.limit ? (
        <Pagination
          label="Deposit history pages"
          limit={pageSize.limit}
          offset={offset}
          onChange={(nextOffset) => setPage({ offset: nextOffset, filterKey })}
          total={pageSize.total}
        />
      ) : null}
    </Section>
  );
}

function ExecutionItem({ execution, userId }: { execution: PaymentTriggerExecution; userId?: string | null }) {
  const { potName } = useRuleDestination(execution.account_id, execution.pot_id, userId);
  const details = statusDetails[execution.status];
  const timestamp = execution.executed_at ?? execution.created_at;
  const dates = getScheduledDateTimes(timestamp);

  return (
    <li className={styles.item} data-status={execution.status}>
      <div className={styles.amounts}>
        <p className={styles.deposit}>
          <span aria-hidden="true">+</span>
          <Money amount={execution.deposit_amount} currency="GBP" label={`deposit ${execution.execution_id} amount`} />
          <span className={styles.pot}> to {potName}</span>
        </p>
        <p className={styles.incoming}>
          From an incoming payment of{" "}
          <Money amount={execution.incoming_amount} currency="GBP" label={`incoming payment ${execution.execution_id} amount`} />
        </p>
        {details.description ? <p className={styles.description}>{details.description}</p> : null}
      </div>
      <div className={styles.meta}>
        <StatusBadge tone={details.tone}>{details.label}</StatusBadge>
        <time className={styles.time} dateTime={timestamp}>
          {dates ? dates.uk : timestamp}
        </time>
      </div>
    </li>
  );
}
