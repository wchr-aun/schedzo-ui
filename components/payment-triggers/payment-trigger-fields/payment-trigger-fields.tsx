"use client";

import { AffixInput } from "@/components/ui/affix-input/affix-input";
import { Select } from "@/components/ui/select/select";
import { Switch } from "@/components/ui/switch/switch";
import type { PaymentTriggerDraft } from "@/lib/payment-triggers/form";
import { MAX_MATCH_TEXT_LENGTH } from "@/lib/payment-triggers/types";
import styles from "./payment-trigger-fields.module.css";

const amountTypeOptions = [
  { label: "Fixed amount (£)", value: "fixed" },
  { label: "Percentage of payment (%)", value: "percentage" },
] as const;

// Shared amount and filter fields for creating and editing a deposit rule.
export function PaymentTriggerFields({
  disabled,
  draft,
  id,
  keepHidden,
  onChange,
}: {
  disabled?: boolean;
  draft: PaymentTriggerDraft;
  id: string;
  // While money is hidden during an edit, a blank money field keeps its saved value.
  keepHidden?: { amount: boolean; minimum: boolean };
  onChange: (change: Partial<PaymentTriggerDraft>) => void;
}) {
  const keepPlaceholder = "Hidden. Leave blank to keep";

  return (
    <div className={styles.fields}>
      <div className={styles.field}>
        <Select
          id={`${id}-amount-type`}
          label="Deposit"
          name="amount_type"
          onChange={(amountType) => onChange({ amountType })}
          options={amountTypeOptions}
          value={draft.amountType}
        />
      </div>

      {draft.amountType === "fixed" ? (
        <div className={styles.field}>
          <label htmlFor={`${id}-amount`}>Fixed amount (£)</label>
          <AffixInput
            id={`${id}-amount`}
            name="amount"
            prefix="£"
            inputMode="decimal"
            value={draft.amount}
            placeholder={keepHidden?.amount ? keepPlaceholder : "5.00"}
            onChange={(amount) => onChange({ amount })}
            disabled={disabled}
          />
        </div>
      ) : (
        <div className={styles.field}>
          <label htmlFor={`${id}-percentage`}>Percentage (1–100%)</label>
          <AffixInput
            id={`${id}-percentage`}
            name="percentage"
            suffix="%"
            inputMode="numeric"
            value={draft.percentage}
            placeholder="10"
            onChange={(percentage) => onChange({ percentage })}
            disabled={disabled}
          />
        </div>
      )}

      <div className={`${styles.field} ${styles.wide}`}>
        <label htmlFor={`${id}-match-text`}>Match text (optional)</label>
        <input
          id={`${id}-match-text`}
          className={styles.textInput}
          name="match_text"
          type="text"
          autoComplete="off"
          maxLength={MAX_MATCH_TEXT_LENGTH}
          value={draft.matchText}
          placeholder="Any incoming payment"
          aria-describedby={`${id}-match-text-hint`}
          onChange={(event) => onChange({ matchText: event.target.value })}
          disabled={disabled}
        />
        <p id={`${id}-match-text-hint`} className={styles.hint}>
          Only payments whose sender or reference contains this text. Leave blank for any payment.
        </p>
      </div>

      <div className={`${styles.field} ${styles.wide}`}>
        <Switch
          checked={draft.hasMinimum}
          onChange={(event) => onChange({ hasMinimum: event.target.checked })}
          disabled={disabled}
        >
          Set a minimum incoming payment
        </Switch>
        {draft.hasMinimum ? (
          <>
            <label htmlFor={`${id}-minimum`}>Minimum incoming payment (£)</label>
            <AffixInput
              id={`${id}-minimum`}
              name="min_payment_amount"
              prefix="£"
              inputMode="decimal"
              value={draft.minimum}
              placeholder={keepHidden?.minimum ? keepPlaceholder : "100.00"}
              onChange={(minimum) => onChange({ minimum })}
              disabled={disabled}
            />
          </>
        ) : null}
      </div>
    </div>
  );
}
