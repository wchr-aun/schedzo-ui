"use client";

import { useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { Section } from "@/components/layout/section/section";
import {
  PaymentTriggerCard,
  type PaymentTriggerAction,
} from "@/components/payment-triggers/payment-trigger-card/payment-trigger-card";
import { usePageSize } from "@/components/payment-triggers/use-page-size";
import { useConsoleClient } from "@/components/providers/console-client-provider";
import { useToast } from "@/components/providers/toast-provider/toast-provider";
import { Pagination } from "@/components/scheduled-transfers/pagination/pagination";
import { Button } from "@/components/ui/button/button";
import { InlineMessage } from "@/components/ui/inline-message/inline-message";
import { LoadingIndicator } from "@/components/ui/loading-indicator/loading-indicator";
import { Switch } from "@/components/ui/switch/switch";
import { AppError } from "@/lib/errors/app-error";
import { getPaymentTriggerKey, getPaymentTriggersPageKey, isPaymentTriggersKey } from "@/lib/payment-triggers/keys";
import {
  defaultPaymentTriggerStatuses,
  paymentTriggerStatuses,
  type PaymentTrigger,
  type PaymentTriggerUpdate,
} from "@/lib/payment-triggers/types";
import styles from "./payment-trigger-rules.module.css";

export function PaymentTriggerRules({
  onShowHistory,
  userId,
}: {
  onShowHistory: (rule: PaymentTrigger, label: string) => void;
  userId?: string | null;
}) {
  const { fetchPaymentTriggers, request } = useConsoleClient();
  const { mutate } = useSWRConfig();
  const toast = useToast();
  const [showDeleted, setShowDeleted] = useState(false);
  const [offset, setOffset] = useState(0);
  const [pendingActions, setPendingActions] = useState<Map<string, PaymentTriggerAction>>(() => new Map());
  const { data, error, mutate: retry } = useSWR(
    getPaymentTriggersPageKey(showDeleted ? paymentTriggerStatuses : defaultPaymentTriggerStatuses, offset),
    fetchPaymentTriggers,
  );

  // Deleting the last rule on a later page leaves it empty, so return to the first page.
  if (data && data.rules.length === 0 && offset > 0) setOffset(0);
  // Keep page controls while another page loads or fails, so the user can go back.
  const pageSize = usePageSize(data);

  async function changeRule(rule: PaymentTrigger, update?: PaymentTriggerUpdate) {
    if (rule.status !== "active" || pendingActions.has(rule.rule_id)) return false;
    if (!update && !window.confirm("Delete this deposit rule? Future payments will no longer move money into the pot. Past deposits stay in the history.")) {
      return false;
    }

    const operation = update ? "edit the deposit rule" : "delete the deposit rule";
    const toastId = toast.show({ tone: "progress", message: update ? "Saving deposit rule…" : "Deleting deposit rule…" });
    setPendingActions((current) => new Map(current).set(rule.rule_id, update ? "edit" : "delete"));

    try {
      await request(getPaymentTriggerKey(rule.rule_id), update ? {
        method: "PATCH",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(update),
      } : {
        method: "DELETE",
        headers: { Accept: "application/json" },
      }, operation);

      toast.update(toastId, {
        tone: "success",
        colour: update ? undefined : "info",
        message: update ? "Deposit rule updated." : "Deposit rule deleted.",
      });
      await mutate(isPaymentTriggersKey).catch((loadError) =>
        toast.reportError(loadError, { operation: "load deposit rules" }),
      );
      return true;
    } catch (changeError) {
      toast.reportError(changeError, { operation, toastId });
      // A deleted or missing rule makes this card stale, so show the current list.
      if (changeError instanceof AppError && (changeError.status === 404 || changeError.status === 409)) {
        await mutate(isPaymentTriggersKey).catch(() => undefined);
      }
      return false;
    } finally {
      setPendingActions((current) => {
        const next = new Map(current);
        next.delete(rule.rule_id);
        return next;
      });
    }
  }

  return (
    <Section
      heading="Deposit rules"
      headingId="payment-trigger-rules-heading"
      action={
        <div className={styles.action}>
          <Switch
            checked={showDeleted}
            onChange={(event) => {
              setShowDeleted(event.target.checked);
              setOffset(0);
            }}
          >
            Show deleted rules
          </Switch>
        </div>
      }
    >
      {error ? (
        <div className={styles.loadError}>
          <InlineMessage tone="error">Could not load deposit rules.</InlineMessage>
          <Button type="button" onClick={() => void retry()}>Retry</Button>
        </div>
      ) : null}
      {!data && !error ? (
        <LoadingIndicator label="Loading deposit rules" />
      ) : !data ? null : data.rules.length === 0 ? (
        <InlineMessage>
          {showDeleted ? "No deposit rules yet." : "No active deposit rules. Add one to save automatically when you get paid."}
        </InlineMessage>
      ) : (
        <ul className={styles.list}>
          {data.rules.map((rule) => (
            <PaymentTriggerCard
              key={rule.rule_id}
              rule={rule}
              userId={userId}
              pendingAction={pendingActions.get(rule.rule_id)}
              onDelete={() => void changeRule(rule)}
              onEdit={(update) => changeRule(rule, update)}
              onShowHistory={(label) => onShowHistory(rule, label)}
            />
          ))}
        </ul>
      )}
      {pageSize && pageSize.total > pageSize.limit ? (
        <Pagination
          label="Deposit rule pages"
          limit={pageSize.limit}
          offset={offset}
          onChange={setOffset}
          total={pageSize.total}
        />
      ) : null}
    </Section>
  );
}
