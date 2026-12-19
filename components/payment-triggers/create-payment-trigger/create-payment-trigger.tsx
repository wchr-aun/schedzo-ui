"use client";

import { type FormEvent, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { useAccounts } from "@/components/accounts/use-accounts";
import { PaymentTriggerFields } from "@/components/payment-triggers/payment-trigger-fields/payment-trigger-fields";
import { useConsoleClient } from "@/components/providers/console-client-provider";
import { useToast } from "@/components/providers/toast-provider/toast-provider";
import { Button } from "@/components/ui/button/button";
import { InlineMessage } from "@/components/ui/inline-message/inline-message";
import { LoadingIndicator } from "@/components/ui/loading-indicator/loading-indicator";
import { Select } from "@/components/ui/select/select";
import { AccessNotApprovedError } from "@/lib/accounts/client";
import { getAccountName } from "@/lib/accounts/name";
import { AppError } from "@/lib/errors/app-error";
import { emptyPaymentTriggerDraft, readPaymentTriggerDraft, type PaymentTriggerDraft } from "@/lib/payment-triggers/form";
import { PAYMENT_TRIGGERS_KEY, UNCONFIRMED_CREATE_KEY, isPaymentTriggersKey } from "@/lib/payment-triggers/keys";
import { getPotsKey } from "@/lib/pots/keys";
import styles from "./create-payment-trigger.module.css";

const UNCERTAIN_CREATE_MESSAGE = "The rule may have been created. Check your deposit rules before trying again.";
const APPROVAL_MESSAGE = "Monzo needs your approval first. Approve access in the Monzo app, then create the rule again.";

export function CreatePaymentTrigger({ userId }: { userId?: string | null }) {
  const { fetchPots, request } = useConsoleClient();
  const { mutate } = useSWRConfig();
  const toast = useToast();
  const { data: accounts, error: accountsError } = useAccounts();
  const [isExpanded, setIsExpanded] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [accountId, setAccountId] = useState<string>();
  const [potId, setPotId] = useState<string>();
  const [draft, setDraft] = useState<PaymentTriggerDraft>(emptyPaymentTriggerDraft);
  const [message, setMessage] = useState<string>();
  // Set from the moment a create is sent until its outcome is known. It lives in the
  // shared SWR cache so it survives leaving the page while a request is unresolved.
  const { data: mayHaveCreated = false } = useSWR<boolean>(UNCONFIRMED_CREATE_KEY, null);
  const setMayHaveCreated = (value: boolean) => mutate(UNCONFIRMED_CREATE_KEY, value, false);

  const selectedAccountId = accounts?.some((account) => account.id === accountId) ? accountId : accounts?.[0]?.id;
  const { data: pots, error: potsError } = useSWR(
    isExpanded && selectedAccountId ? getPotsKey(selectedAccountId) : null,
    fetchPots,
  );
  const openPots = pots?.filter((pot) => !pot.deleted) ?? [];
  // Pin the default pot once shown, so a refresh can never switch the destination silently.
  if (potId === undefined && openPots[0]) setPotId(openPots[0].id);
  const selectedPotId = openPots.some((pot) => pot.id === potId) ? potId : undefined;
  const potClosedSinceChosen = Boolean(pots && potId && !selectedPotId && openPots.length > 0);

  function toggleForm() {
    if (isExpanded) setDraft(emptyPaymentTriggerDraft);
    setIsExpanded((expanded) => !expanded);
    setMessage(undefined);
  }

  function changeDraft(change: Partial<PaymentTriggerDraft>) {
    setDraft((current) => ({ ...current, ...change }));
    setMessage(undefined);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    setMessage(undefined);

    if (!selectedAccountId || !selectedPotId) {
      setMessage("Choose an account and an open pot.");
      return;
    }

    if (mayHaveCreated && !window.confirm("An earlier attempt may already have created a deposit rule. Check your rules first. Create this rule anyway?")) {
      return;
    }

    const values = readPaymentTriggerDraft(draft);
    if ("error" in values) {
      setMessage(values.error);
      return;
    }

    setIsSubmitting(true);
    const hadUnconfirmedCreate = mayHaveCreated;
    await setMayHaveCreated(true);
    const toastId = toast.show({ tone: "progress", message: "Creating deposit rule…" });

    try {
      await request(PAYMENT_TRIGGERS_KEY, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: selectedAccountId,
          pot_id: selectedPotId,
          amount_type: values.amount.amount_type,
          ...(values.amount.amount_type === "fixed"
            ? { amount: values.amount.amount }
            : { percentage: values.amount.percentage }),
          ...(values.matchText === null ? {} : { match_text: values.matchText }),
          ...(values.minimum === null ? {} : { min_payment_amount: values.minimum }),
        }),
      }, "create the deposit rule");

      setDraft(emptyPaymentTriggerDraft);
      setIsExpanded(false);
      await setMayHaveCreated(false);
      toast.update(toastId, { tone: "success", message: "Deposit rule created." });
      await mutate(isPaymentTriggersKey).catch((error) =>
        toast.reportError(error, { operation: "load deposit rules" }),
      );
    } catch (error) {
      if (error instanceof AppError && error.status === 403 && error.code === "monzo_approval_required") {
        // The toast provider hides approval errors, so explain them in the form.
        toast.dismiss(toastId);
        setMessage(APPROVAL_MESSAGE);
        await setMayHaveCreated(hadUnconfirmedCreate);
      } else {
        toast.reportError(error, { operation: "create the deposit rule", toastId });
        // Without a definite rejection the rule may exist, so a blind retry could
        // create a duplicate that deposits twice for the same payment.
        if (!(error instanceof AppError) || error.status === undefined || error.status >= 500) {
          await mutate(isPaymentTriggersKey).catch(() => undefined);
        } else {
          await setMayHaveCreated(hadUnconfirmedCreate);
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className={styles.section} aria-label="Add a deposit rule">
      <Button
        className={styles.toggle}
        variant={isExpanded ? "secondary" : "primary"}
        type="button"
        aria-expanded={isExpanded}
        aria-controls="payment-trigger-form"
        onClick={toggleForm}
      >
        <span>{isExpanded ? "Not now" : "Add a deposit rule"}</span>
        <span className={styles.plus} aria-hidden="true">{isExpanded ? "-" : "+"}</span>
      </Button>

      {isExpanded ? (
        <form className={styles.form} id="payment-trigger-form" onSubmit={handleSubmit} noValidate>
          {accountsError instanceof AccessNotApprovedError ? (
            <InlineMessage className={styles.fullRow} tone="error">{accountsError.message}</InlineMessage>
          ) : accountsError ? (
            <InlineMessage className={styles.fullRow} tone="error">Could not load your accounts.</InlineMessage>
          ) : !accounts ? (
            <div className={styles.fullRow}><LoadingIndicator label="Loading accounts" /></div>
          ) : accounts.length === 0 || !selectedAccountId ? (
            <InlineMessage className={styles.fullRow}>No accounts found.</InlineMessage>
          ) : (
            <>
              <div className={styles.field}>
                <Select
                  id="payment-trigger-account"
                  label="When money arrives in"
                  name="account_id"
                  onChange={(value) => {
                    setAccountId(value);
                    setPotId(undefined);
                    setMessage(undefined);
                  }}
                  options={accounts.map((account) => ({ label: getAccountName(account, userId), value: account.id }))}
                  value={selectedAccountId}
                />
              </div>
              <div className={styles.field}>
                {potsError ? (
                  <InlineMessage tone="error">Could not load pots for this account.</InlineMessage>
                ) : !pots ? (
                  <LoadingIndicator label="Loading pots" />
                ) : openPots.length === 0 ? (
                  <InlineMessage>This account has no open pots.</InlineMessage>
                ) : (
                  <>
                    <Select
                      id="payment-trigger-pot"
                      label="Deposit into pot"
                      name="pot_id"
                      onChange={(value) => {
                        setPotId(value);
                        setMessage(undefined);
                      }}
                      options={openPots.map((pot) => ({ label: pot.name || "Unnamed pot", value: pot.id }))}
                      placeholder="Choose a pot"
                      value={selectedPotId ?? ""}
                    />
                    {potClosedSinceChosen ? (
                      <InlineMessage tone="error">The pot you chose is no longer open. Choose another pot.</InlineMessage>
                    ) : null}
                  </>
                )}
              </div>
            </>
          )}

          <PaymentTriggerFields id="payment-trigger" draft={draft} onChange={changeDraft} disabled={isSubmitting} />

          {message ? <InlineMessage className={styles.fullRow} tone="error">{message}</InlineMessage> : null}

          <Button
            className={styles.fullRow}
            variant="primary"
            type="submit"
            disabled={isSubmitting || !selectedPotId}
          >
            {isSubmitting ? "Creating…" : "Create deposit rule"}
          </Button>
        </form>
      ) : null}

      {mayHaveCreated && !isSubmitting ? (
        <InlineMessage className={styles.warning} tone="error">{UNCERTAIN_CREATE_MESSAGE}</InlineMessage>
      ) : null}
    </section>
  );
}
