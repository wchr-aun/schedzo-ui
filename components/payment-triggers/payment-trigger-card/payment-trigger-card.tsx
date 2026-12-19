"use client";

import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { PaymentTriggerFields } from "@/components/payment-triggers/payment-trigger-fields/payment-trigger-fields";
import { useRuleDestination } from "@/components/payment-triggers/use-rule-destination";
import { useMoneyVisibility } from "@/components/providers/money-visibility-provider";
import { Button } from "@/components/ui/button/button";
import { InlineMessage } from "@/components/ui/inline-message/inline-message";
import { Money } from "@/components/ui/money/money";
import { StatusBadge } from "@/components/ui/status-badge/status-badge";
import {
  getPaymentTriggerChanges,
  getPaymentTriggerDraft,
  readPaymentTriggerDraft,
  type PaymentTriggerDraft,
} from "@/lib/payment-triggers/form";
import type { PaymentTrigger, PaymentTriggerUpdate } from "@/lib/payment-triggers/types";
import styles from "./payment-trigger-card.module.css";

export type PaymentTriggerAction = "edit" | "delete";

type PaymentTriggerCardProps = {
  onDelete: () => void;
  onEdit: (update: PaymentTriggerUpdate) => Promise<boolean>;
  onShowHistory: (label: string) => void;
  pendingAction?: PaymentTriggerAction;
  rule: PaymentTrigger;
  userId?: string | null;
};

export function PaymentTriggerCard({
  onDelete,
  onEdit,
  onShowHistory,
  pendingAction,
  rule,
  userId,
}: PaymentTriggerCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const restoreEditFocus = useRef(false);
  const { accountName, potName, potClosed } = useRuleDestination(rule.account_id, rule.pot_id, userId);
  const active = rule.status === "active";
  const busy = pendingAction !== undefined;

  useEffect(() => {
    if (!isEditing && !busy && restoreEditFocus.current) {
      restoreEditFocus.current = false;
      editButtonRef.current?.focus({ preventScroll: true });
    }
  }, [busy, isEditing]);

  return (
    <li className={`${styles.card}${active ? "" : ` ${styles.inactive}`}`} data-status={rule.status}>
      <div className={styles.summary}>
        <div className={styles.amountSummary}>
          <p className={styles.amount}>
            {rule.amount_type === "fixed" ? (
              <Money amount={rule.amount} currency="GBP" label={`deposit amount for ${potName} rule`} />
            ) : (
              `${rule.percentage}%`
            )}
          </p>
          <p className={styles.amountType}>
            {rule.amount_type === "fixed" ? "Fixed deposit per payment" : "Of each matching payment"}
          </p>
        </div>
        <StatusBadge tone={active ? "completed" : "neutral"}>{active ? "Active" : "Deleted"}</StatusBadge>
      </div>

      <p className={styles.destination}>
        Into <strong>{potName}</strong>{potClosed ? " (closed)" : ""} when money arrives in {accountName}
      </p>

      <dl className={styles.filters}>
        <div>
          <dt>Match text</dt>
          <dd>{rule.match_text === null ? "Any incoming payment" : `“${rule.match_text}”`}</dd>
        </div>
        <div>
          <dt>Minimum payment</dt>
          <dd>
            {rule.min_payment_amount === null ? "No minimum" : (
              <Money amount={rule.min_payment_amount} currency="GBP" label={`minimum payment for ${potName} rule`} />
            )}
          </dd>
        </div>
      </dl>

      {isEditing && active ? (
        <EditPaymentTriggerForm
          busy={busy}
          onClose={() => {
            restoreEditFocus.current = true;
            setIsEditing(false);
          }}
          onEdit={onEdit}
          rule={rule}
        />
      ) : (
        <div className={styles.actions}>
          <Button
            type="button"
            aria-label={`Show deposit history for ${potName} rule`}
            onClick={() => onShowHistory(`${potName} rule`)}
          >
            History
          </Button>
          {active ? (
            <>
              <Button
                ref={editButtonRef}
                type="button"
                aria-label={`Edit ${potName} rule`}
                disabled={busy}
                onClick={() => setIsEditing(true)}
              >
                Edit
              </Button>
              <Button
                variant="danger"
                type="button"
                aria-label={`Delete ${potName} rule`}
                disabled={busy}
                onClick={onDelete}
              >
                {pendingAction === "delete" ? "Deleting…" : "Delete"}
              </Button>
            </>
          ) : null}
        </div>
      )}
    </li>
  );
}

function EditPaymentTriggerForm({
  busy,
  onClose,
  onEdit,
  rule,
}: {
  busy: boolean;
  onClose: () => void;
  onEdit: PaymentTriggerCardProps["onEdit"];
  rule: PaymentTrigger;
}) {
  const { isMoneyHidden } = useMoneyVisibility();
  // Compare with the rule as it was when editing began, so a refresh from
  // another tab cannot turn an untouched field into an unintended change.
  const [baseRule] = useState(rule);
  const [draft, setDraft] = useState(() => getPaymentTriggerDraft(baseRule, isMoneyHidden));
  const [draftHidesMoney, setDraftHidesMoney] = useState(isMoneyHidden);
  const [error, setError] = useState<string>();
  const formId = useId();

  // Never leave a saved amount in an input after money is hidden.
  if (draftHidesMoney !== isMoneyHidden) {
    setDraftHidesMoney(isMoneyHidden);
    const saved = getPaymentTriggerDraft(baseRule, isMoneyHidden);
    setDraft((current) => ({ ...current, amount: saved.amount, minimum: saved.minimum }));
  }

  // Blank hidden money keeps the saved value, but only for the same kind of field.
  const fallback = isMoneyHidden
    ? { amount: draft.amountType === "fixed" ? baseRule.amount : null, minimum: baseRule.min_payment_amount }
    : {};

  function changeDraft(change: Partial<PaymentTriggerDraft>) {
    setDraft((current) => ({ ...current, ...change }));
    setError(undefined);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const values = readPaymentTriggerDraft(draft, fallback);
    if ("error" in values) {
      setError(values.error);
      return;
    }

    const update = getPaymentTriggerChanges(baseRule, values);
    if (Object.keys(update).length === 0) {
      setError("Change the deposit, match text or minimum before saving.");
      return;
    }

    if (await onEdit(update)) onClose();
  }

  return (
    <form aria-label="Edit deposit rule" className={styles.editForm} onSubmit={submit} noValidate>
      <PaymentTriggerFields
        id={formId}
        draft={draft}
        onChange={changeDraft}
        disabled={busy}
        keepHidden={isMoneyHidden ? { amount: fallback.amount != null, minimum: fallback.minimum != null } : undefined}
      />
      {error ? <InlineMessage className={styles.editError} tone="error">{error}</InlineMessage> : null}
      <div className={styles.actions}>
        <Button type="button" onClick={onClose} disabled={busy}>Discard changes</Button>
        <Button variant="primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Save changes"}</Button>
      </div>
    </form>
  );
}
