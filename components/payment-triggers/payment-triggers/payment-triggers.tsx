"use client";

import { useState } from "react";
import { PageHeader } from "@/components/layout/page-header/page-header";
import { CreatePaymentTrigger } from "@/components/payment-triggers/create-payment-trigger/create-payment-trigger";
import {
  PaymentTriggerHistory,
  type HistoryRuleFilter,
} from "@/components/payment-triggers/payment-trigger-history/payment-trigger-history";
import { PaymentTriggerRules } from "@/components/payment-triggers/payment-trigger-rules/payment-trigger-rules";
import { useConsoleClient } from "@/components/providers/console-client-provider";
import styles from "./payment-triggers.module.css";

export function PaymentTriggers({ userId }: { userId?: string | null }) {
  const { basePath } = useConsoleClient();
  const [ruleFilter, setRuleFilter] = useState<HistoryRuleFilter | null>(null);

  return (
    <>
      <PageHeader
        backHref={basePath}
        backLabel="Back to accounts"
        eyebrow="Automatic saving"
        title="Payment-triggered deposits"
        subtitle="Move money into a pot whenever a payment arrives in your account."
      />
      <CreatePaymentTrigger userId={userId} />
      <div className={styles.sections}>
        <PaymentTriggerRules
          userId={userId}
          onShowHistory={(rule, label) => {
            setRuleFilter({ ruleId: rule.rule_id, label });
            // Move keyboard focus with the view so Tab continues from the history.
            const heading = document.getElementById("payment-trigger-history-heading");
            heading?.setAttribute("tabindex", "-1");
            heading?.focus();
          }}
        />
        <PaymentTriggerHistory userId={userId} ruleFilter={ruleFilter} onClearRule={() => setRuleFilter(null)} />
      </div>
    </>
  );
}
