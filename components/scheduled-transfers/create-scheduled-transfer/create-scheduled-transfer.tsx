"use client";

import { useConsoleClient } from "@/components/providers/console-client-provider";

import { useToast } from "@/components/providers/toast-provider/toast-provider";

import {Button} from "@/components/ui/button/button";
import {InlineMessage} from "@/components/ui/inline-message/inline-message";
import {Select} from "@/components/ui/select/select";
import {formatMoney} from "@/lib/formatting/money";
import {formatLocalDateTime, getEarliestUkDateTime, getNextMonthEndUkDateTime, getScheduledDateTimes, getUkDateTime} from "@/lib/scheduled-transfers/date-time";
import {getScheduledTransfersKey, isScheduledTransfersKey,} from "@/lib/scheduled-transfers/keys";
import {fixedMonthlyRepeatLabel, monthEndLabels} from "@/lib/scheduled-transfers/recurrence";
import {type FormEvent, useEffect, useState} from "react";
import {useSWRConfig} from "swr";
import styles from "./create-scheduled-transfer.module.css";

const intervalOptions = [
  {label: "Daily", value: "daily"},
  {label: "Weekly", value: "weekly"},
  {label: "Monthly", value: "monthly"},
] as const;

const transferTypeOptions = [
  {label: "Deposit into pot", value: "deposit"},
  {label: "Withdraw from pot", value: "withdraw"},
] as const;

const monthlyRepeatOptions = [
  {label: fixedMonthlyRepeatLabel, value: "fixed"},
  {label: monthEndLabels[0], value: "0", offset: 0},
  {label: monthEndLabels[1], value: "1", offset: 1},
  {label: monthEndLabels[2], value: "2", offset: 2},
  {label: monthEndLabels[3], value: "3", offset: 3},
] as const;

type Interval = (typeof intervalOptions)[number]["value"];
type TransferType = (typeof transferTypeOptions)[number]["value"];
type MonthlyRepeat = (typeof monthlyRepeatOptions)[number]["value"];

export function CreateScheduledTransfer({
  accountId,
  potId,
  currency,
  initiallyExpanded = false,
  initialTransferType = "deposit",
  initialAmount = "",
}: {
  accountId: string;
  potId: string;
  currency: string;
  initiallyExpanded?: boolean;
  initialTransferType?: TransferType;
  initialAmount?: string;
}) {
  const { request } = useConsoleClient();
  const { mutate } = useSWRConfig();
  const toast = useToast();
  const [isExpanded, setIsExpanded] = useState(initiallyExpanded);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedDateTime, setSelectedDateTime] = useState("");
  const [now, setNow] = useState<Date | null>(null);
  const [interval, setInterval] = useState<Interval>("monthly");
  const [monthlyRepeat, setMonthlyRepeat] = useState<MonthlyRepeat>("fixed");
  const [monthEndTime, setMonthEndTime] = useState("");
  const [transferType, setTransferType] = useState<TransferType>(initialTransferType);
  const [amount, setAmount] = useState(initialAmount);
  const [message, setMessage] = useState<
    { kind: "error"; text: string } | undefined
  >();

  useEffect(() => {
    const now = new Date();
    setNow(now);
    setSelectedDateTime(getEarliestUkDateTime(now));
  }, []);

  const minimumDateTime = now ? getEarliestUkDateTime(now) : "";
  const monthlyOption = monthlyRepeatOptions.find((option) => option.value === monthlyRepeat);
  const monthEndOffset = interval === "monthly" && monthlyOption && "offset" in monthlyOption
    ? monthlyOption.offset
    : undefined;
  const ukDateTime = monthEndOffset !== undefined && now
    ? getNextMonthEndUkDateTime(now, monthEndTime, monthEndOffset)
    : getUkDateTime(selectedDateTime);

  function toggleForm() {
    if (isExpanded) {
      setSelectedDateTime("");
      setInterval("monthly");
      setMonthlyRepeat("fixed");
      setMonthEndTime("");
      setTransferType(initialTransferType);
      setAmount(initialAmount);
    } else {
      const now = new Date();
      const earliestDateTime = getEarliestUkDateTime(now);
      const selectedInstant = getUkDateTime(selectedDateTime);

      setNow(now);
      if (!selectedInstant || new Date(selectedInstant).getTime() < now.getTime()) {
        setSelectedDateTime(earliestDateTime);
      }
    }

    setIsExpanded((expanded) => !expanded);
    setMessage(undefined);
  }

  function changeMonthlyRepeat(value: MonthlyRepeat) {
    const now = new Date();
    if (monthlyRepeat === "fixed") {
      setMonthEndTime((selectedDateTime || getEarliestUkDateTime(now)).slice(11));
    }
    setMonthlyRepeat(value);
    setNow(now);
    setMessage(undefined);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    setMessage(undefined);

    const form = event.currentTarget;
    const formData = new FormData(form);
    const datetime = ukDateTime;
    const amountInPence = Number(formData.get("amount"));

    if (!datetime) {
      setMessage({
        kind: "error",
        text: monthEndOffset === undefined
          ? "Enter a valid UK date and time."
          : "Choose a valid UK time for the first transfer.",
      });
      return;
    }

    const submittedAt = Date.now();
    if (new Date(datetime).getTime() < submittedAt) {
      if (monthEndOffset !== undefined) setNow(new Date(submittedAt));
      setMessage({
        kind: "error",
        text: monthEndOffset === undefined
          ? "Date and time must not be in the past."
          : "The first transfer time has passed. Review the new date and submit again.",
      });
      return;
    }

    if (!Number.isSafeInteger(amountInPence) || amountInPence <= 0) {
      setMessage({
        kind: "error",
        text: "Amount must be a positive whole number of pence.",
      });
      return;
    }

    setIsSubmitting(true);
    const toastId = toast.show({ tone: "progress", message: "Creating scheduled transfer…" });

    try {
      await request(getScheduledTransfersKey(accountId, potId), {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          datetime,
          ...(monthEndOffset === undefined ? {} : { month_end_offset: monthEndOffset }),
          interval: formData.get("interval"),
          type: formData.get("type"),
          amount: amountInPence,
          pot_id: potId,
          account_id: accountId,
        }),
      }, "create the scheduled transfer");

      form.reset();
      setSelectedDateTime("");
      setInterval("monthly");
      setMonthlyRepeat("fixed");
      setMonthEndTime("");
      setTransferType(initialTransferType);
      setAmount(initialAmount);
      setIsExpanded(false);
      toast.update(toastId, { tone: "success", message: "Scheduled transfer created." });
      await mutate((key) =>
        isScheduledTransfersKey(key, accountId, potId),
      ).catch((error) => toast.reportError(error, { operation: "load scheduled transfers" }));
    } catch (error) {
      toast.reportError(error, { operation: "create the scheduled transfer", toastId });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className={styles.section} aria-label="Schedule a transfer">
      <Button
        className={styles.toggle}
        variant={isExpanded ? "secondary" : "primary"}
        type="button"
        aria-expanded={isExpanded}
        aria-controls="scheduled-transfer-form"
        onClick={toggleForm}
      >
        <span>{isExpanded ? "Do it later" : "Schedule a transfer"}</span>
        <span className={styles.plus} aria-hidden="true">{isExpanded ? "-" : "+"}</span>
      </Button>
      {isExpanded ? (
        <form
          className={styles.form}
          id="scheduled-transfer-form"
          onSubmit={handleSubmit}
        >
          {monthEndOffset === undefined ? (
            <div className={`${styles.field} ${styles.dateField}`}>
              <label htmlFor="scheduled-transfer-datetime">UK date and time</label>
              <input
                id="scheduled-transfer-datetime"
                name="datetime"
                type="datetime-local"
                step="60"
                min={minimumDateTime}
                value={selectedDateTime}
                onChange={(event) => setSelectedDateTime(event.target.value)}
                required
              />
              {ukDateTime ? (
                <output className={styles.hint} aria-live="polite">
                  Local date and time:{" "}
                  <time dateTime={ukDateTime}>{formatLocalDateTime(ukDateTime)}</time>
                </output>
              ) : null}
            </div>
          ) : (
            <div className={`${styles.field} ${styles.dateField}`}>
              <label htmlFor="scheduled-transfer-time">UK time</label>
              <input
                id="scheduled-transfer-time"
                type="time"
                step="60"
                value={monthEndTime}
                aria-describedby="scheduled-transfer-first-run"
                onChange={(event) => {
                  setMonthEndTime(event.target.value);
                  setNow(new Date());
                  setMessage(undefined);
                }}
                required
              />
              <output id="scheduled-transfer-first-run" className={styles.hint} aria-live="polite">
                {ukDateTime ? (
                  <>First transfer: <time dateTime={ukDateTime}>{getScheduledDateTimes(ukDateTime)?.uk}</time></>
                ) : null}
              </output>
            </div>
          )}

          <div className={styles.field}>
            <Select
              id="scheduled-transfer-interval"
              label="Interval"
              name="interval"
              onChange={(value) => {
                setInterval(value);
                setNow(new Date());
                setMessage(undefined);
              }}
              options={intervalOptions}
              value={interval}
            />
          </div>

          {interval === "monthly" ? (
            <div className={styles.field}>
              <Select
                id="scheduled-transfer-monthly-repeat"
                label="Monthly repeat"
                name="monthlyRepeat"
                onChange={changeMonthlyRepeat}
                options={monthlyRepeatOptions}
                value={monthlyRepeat}
              />
            </div>
          ) : null}

          <div className={styles.field}>
            <Select
              id="scheduled-transfer-type"
              label="Transfer type"
              name="type"
              onChange={setTransferType}
              options={transferTypeOptions}
              value={transferType}
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="scheduled-transfer-amount">Amount (pence)</label>
            <div className={styles.amountControl}>
              <input
                id="scheduled-transfer-amount"
                name="amount"
                type="text"
                autoComplete="off"
                inputMode="numeric"
                pattern="[0-9]*"
                value={amount}
                onChange={(event) => {
                  if (/^\d*$/.test(event.target.value)) {
                    setAmount(event.target.value);
                  }
                }}
                required
              />
              <output
                className={styles.amountValue}
                htmlFor="scheduled-transfer-amount"
                aria-label="Value in pounds"
                aria-live="polite"
              >
                {formatMoney(Number(amount || 0), currency)}
              </output>
            </div>
          </div>

          <Button variant="primary" type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Creating…" : "Create scheduled transfer"}
          </Button>
        </form>
      ) : null}

      {message ? (
        <InlineMessage tone={message.kind}>{message.text}</InlineMessage>
      ) : null}
    </section>
  );
}
