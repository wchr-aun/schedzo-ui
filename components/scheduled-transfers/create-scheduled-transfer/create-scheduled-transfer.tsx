"use client";

import { useConsoleClient } from "@/components/providers/console-client-provider";

import { useToast } from "@/components/providers/toast-provider/toast-provider";

import {AmountInput} from "@/components/scheduled-transfers/amount-input/amount-input";
import {TransferTimePreview} from "@/components/scheduled-transfers/transfer-time-preview";
import {Button} from "@/components/ui/button/button";
import {InlineMessage} from "@/components/ui/inline-message/inline-message";
import {Select} from "@/components/ui/select/select";
import {getEarliestUkDateTime, getMonthEndOffset, getMonthlyDayForUkDate, getNextMonthlyUkDateTime, getUkDateTime, getUkDateTimeInput} from "@/lib/scheduled-transfers/date-time";
import {getScheduledTransfersKey, isScheduledTransfersKey,} from "@/lib/scheduled-transfers/keys";
import {monthlyDayOptions} from "@/lib/scheduled-transfers/recurrence";
import type {MonthlyDay} from "@/lib/scheduled-transfers/types";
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

type Interval = (typeof intervalOptions)[number]["value"];
type TransferType = (typeof transferTypeOptions)[number]["value"];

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
  const [now, setNow] = useState<Date | null>(null);
  const [interval, setInterval] = useState<Interval>("monthly");
  const [date, setDate] = useState("");
  const [monthlyDay, setMonthlyDay] = useState<MonthlyDay>("day-1");
  const [time, setTime] = useState("");
  const [transferType, setTransferType] = useState<TransferType>(initialTransferType);
  const [amount, setAmount] = useState(initialAmount);
  const [message, setMessage] = useState<
    { kind: "error"; text: string } | undefined
  >();

  useEffect(() => {
    applyDefaultSchedule(new Date());
  }, []);

  const isMonthly = interval === "monthly";
  const monthEndOffset = isMonthly ? getMonthEndOffset(monthlyDay) : null;
  // Include the current instant so the default next-minute time can run today.
  const ukDateTime = isMonthly
    ? now && getNextMonthlyUkDateTime(new Date(now.getTime() - 1), monthlyDay, time)
    : getUkDateTime(`${date}T${time}`);
  const minimumDate = now ? getEarliestUkDateTime(now).slice(0, 10) : "";

  // The schedule defaults to the next minute, so the first transfer can run today.
  function applyDefaultSchedule(now: Date) {
    const earliest = getEarliestUkDateTime(now);
    setNow(now);
    setDate(earliest.slice(0, 10));
    setMonthlyDay(getMonthlyDayForUkDate(earliest));
    setTime(earliest.slice(11));
  }

  function resetFields() {
    setInterval("monthly");
    setTransferType(initialTransferType);
    setAmount(initialAmount);
  }

  function changeSchedule(update: () => void) {
    update();
    setNow(new Date());
    setMessage(undefined);
  }

  // Carry the first transfer date across intervals.
  function changeInterval(value: Interval) {
    changeSchedule(() => {
      if (value === "monthly" && !isMonthly && date) {
        setMonthlyDay(getMonthlyDayForUkDate(date));
      } else if (value !== "monthly" && isMonthly && ukDateTime) {
        setDate(getUkDateTimeInput(ukDateTime).slice(0, 10));
      }
      setInterval(value);
    });
  }

  function toggleForm() {
    if (isExpanded) {
      resetFields();
    } else {
      applyDefaultSchedule(new Date());
    }

    setIsExpanded((expanded) => !expanded);
    setMessage(undefined);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    setMessage(undefined);

    const datetime = ukDateTime;
    const amountInPence = Number(amount);

    if (!datetime) {
      setMessage({
        kind: "error",
        text: isMonthly
          ? "Choose a valid UK time for the first transfer."
          : "Enter a valid UK date and time.",
      });
      return;
    }

    const submittedAt = Date.now();
    if (new Date(datetime).getTime() < submittedAt) {
      if (isMonthly) setNow(new Date(submittedAt));
      setMessage({
        kind: "error",
        text: isMonthly
          ? "The first transfer time has passed. Review the new date and submit again."
          : "Date and time must not be in the past.",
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
          ...(monthEndOffset === null ? {} : { month_end_offset: monthEndOffset }),
          interval,
          type: transferType,
          amount: amountInPence,
          pot_id: potId,
          account_id: accountId,
        }),
      }, "create the scheduled transfer");

      resetFields();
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
          <div className={styles.field}>
            {isMonthly ? (
              <Select
                id="scheduled-transfer-day"
                label="Day of month"
                name="day"
                onChange={(value) => changeSchedule(() => setMonthlyDay(value))}
                options={monthlyDayOptions}
                value={monthlyDay}
              />
            ) : (
              <>
                <label htmlFor="scheduled-transfer-date">UK date</label>
                <input
                  id="scheduled-transfer-date"
                  type="date"
                  min={minimumDate}
                  value={date}
                  aria-describedby="scheduled-transfer-first-run"
                  onChange={(event) => changeSchedule(() => setDate(event.target.value))}
                  required
                />
              </>
            )}
          </div>

          <div className={styles.field}>
            <label htmlFor="scheduled-transfer-time">UK time</label>
            <input
              id="scheduled-transfer-time"
              type="time"
              step="60"
              value={time}
              aria-describedby="scheduled-transfer-first-run"
              onChange={(event) => changeSchedule(() => setTime(event.target.value))}
              required
            />
          </div>

          <TransferTimePreview
            id="scheduled-transfer-first-run"
            className={`${styles.hint} ${styles.fullRow}`}
            datetime={ukDateTime}
            label="First transfer"
          />

          <div className={styles.field}>
            <Select
              id="scheduled-transfer-interval"
              label="Interval"
              name="interval"
              onChange={changeInterval}
              options={intervalOptions}
              value={interval}
            />
          </div>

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

          <div className={`${styles.field} ${styles.fullRow}`}>
            <label htmlFor="scheduled-transfer-amount">Amount (pence)</label>
            <AmountInput
              id="scheduled-transfer-amount"
              currency={currency}
              value={amount}
              onChange={setAmount}
              required
            />
          </div>

          <Button className={styles.fullRow} variant="primary" type="submit" disabled={isSubmitting}>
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
