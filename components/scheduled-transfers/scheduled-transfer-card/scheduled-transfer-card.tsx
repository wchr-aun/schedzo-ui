"use client";

import {type FormEvent, useEffect, useId, useRef, useState} from "react";
import {useMoneyVisibility} from "@/components/providers/money-visibility-provider";
import {AmountInput} from "@/components/scheduled-transfers/amount-input/amount-input";
import {TransferTimePreview} from "@/components/scheduled-transfers/transfer-time-preview";
import {Button} from "@/components/ui/button/button";
import {InlineMessage} from "@/components/ui/inline-message/inline-message";
import {Money} from "@/components/ui/money/money";
import {Select} from "@/components/ui/select/select";
import {TimeInput} from "@/components/ui/time-input/time-input";
import {StatusBadge} from "@/components/ui/status-badge/status-badge";
import {getMonthEndOffset, getRescheduledUkDateTime, getScheduledDateTimes, getTimeUntil, getTransferSchedule, getUkDateTimeInput} from "@/lib/scheduled-transfers/date-time";
import {getDifferingUuidSections} from "@/lib/scheduled-transfers/id-sections";
import {getMonthlyDayOptions, getTransferRecurrence, weekdayOptions} from "@/lib/scheduled-transfers/recurrence";
import type {ScheduledTransfer, ScheduledTransferUpdate} from "@/lib/scheduled-transfers/types";
import styles from "./scheduled-transfer-card.module.css";

type ScheduledTransferCardProps = {
  pendingAction?: "cancel" | "skip" | "edit";
  onCancel: () => void;
  onEdit?: (update: ScheduledTransferUpdate) => Promise<boolean>;
  onSkip?: () => void;
  transfer: ScheduledTransfer;
};

export function ScheduledTransferCard({
  pendingAction,
  onCancel,
  onEdit,
  onSkip,
  transfer,
}: ScheduledTransferCardProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const restoreEditFocus = useRef(false);
  const detailsId = useId();
  const busy = pendingAction !== undefined;
  const isDeposit = transfer.type === "deposit";
  const recurrence = getTransferRecurrence(
    transfer.scheduled_for,
    transfer.interval,
    transfer.month_end_offset,
  );
  const differingIdSections = getDifferingUuidSections(
    transfer.transfer_id,
    transfer.setup_id,
  );

  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isEditing && !busy && restoreEditFocus.current) {
      restoreEditFocus.current = false;
      editButtonRef.current?.focus({ preventScroll: true });
    }
  }, [busy, isEditing]);

  return (
    <li
      className={`${styles.card}${isExpanded ? ` ${styles.expanded}` : ""}${transfer.status === "cancelled" ? ` ${styles.cancelled}` : ""}`}
      data-status={transfer.status}
    >
      <button
        className={styles.cardToggle}
        type="button"
        aria-controls={detailsId}
        aria-expanded={isExpanded}
        aria-label={`${isExpanded ? "Hide" : "Show"} details for transfer ${transfer.transfer_id}`}
        disabled={isEditing && busy}
        onClick={() => {
          setIsExpanded((expanded) => !expanded);
          setIsEditing(false);
        }}
      />

      <div className={styles.summary}>
        <div className={styles.amountGroup}>
          <div className={styles.amountSummary}>
            <div className={styles.amount}>
              <span>{isDeposit ? "+" : "−"}</span>
              <Money
                amount={Math.abs(transfer.amount)}
                currency="GBP"
                label={`transfer ${transfer.transfer_id} amount`}
              />
            </div>
            <p className={styles.scheduleType}>
              {getDisplayLabel(transfer.interval)} {isDeposit ? "deposit" : "withdrawal"}
            </p>
            <p className={styles.recurrence}>
              {recurrence ? (
                <>
                  {recurrence.frequency} - {recurrence.time}
                </>
              ) : "Schedule unavailable"}
            </p>
          </div>
        </div>

        <div className={styles.schedule}>
          <div className={styles.scheduleHeading}>
            {transfer.status === "pending" ? (
              <p
                className={styles.countdown}
                aria-live="off"
              >
                {now === null
                  ? "Calculating…"
                  : getTimeUntil(transfer.scheduled_for, now, transfer.status)}
              </p>
            ) : null}
            <StatusBadge tone={getStatusTone(transfer.status)}>
              {transfer.status}
            </StatusBadge>
          </div>
        </div>
      </div>

      {isExpanded ? (
        <div className={styles.details} id={detailsId}>
          <div className={styles.detailsRow}>
            <dl>
              <div>
                <dt>Created at</dt>
                <dd>
                  <TransferDateTime value={transfer.created_at} />
                </dd>
              </div>
              {transfer.executed_at !== null ? (
                <div>
                  <dt>Executed at</dt>
                  <dd>
                    <TransferDateTime value={transfer.executed_at} />
                  </dd>
                </div>
              ) : (
                <div>
                  <dt>Scheduled for</dt>
                  <dd>
                    <TransferDateTime value={transfer.scheduled_for} />
                  </dd>
                </div>
              )}
            </dl>
            {transfer.status === "pending" && !isEditing ? (
              <div className={styles.actions}>
                {onSkip ? (
                  <Button
                    type="button"
                    aria-label={`Skip next transfer ${transfer.transfer_id}`}
                    disabled={busy}
                    onClick={onSkip}
                  >
                    {pendingAction === "skip" ? "Skipping…" : "Skip"}
                  </Button>
                ) : null}
                {onEdit ? (
                  <Button
                    ref={editButtonRef}
                    type="button"
                    aria-label={`Edit transfer ${transfer.transfer_id}`}
                    disabled={busy}
                    onClick={() => setIsEditing(true)}
                  >
                    Edit
                  </Button>
                ) : null}
                <Button
                  variant="danger"
                  type="button"
                  aria-label={`Cancel transfer ${transfer.transfer_id}`}
                  disabled={busy}
                  onClick={onCancel}
                >
                  {pendingAction === "cancel" ? "Cancelling…" : "Cancel"}
                </Button>
              </div>
            ) : null}
          </div>
          {transfer.status === "pending" && isEditing && onEdit ? (
            <EditTransferForm
              busy={busy}
              onClose={() => {
                restoreEditFocus.current = true;
                setIsEditing(false);
              }}
              onEdit={onEdit}
              transfer={transfer}
            />
          ) : null}
          <div className={styles.footer}>
            <p>
              Transfer ID:{" "}
              <DifferentiatedId
                differingSections={differingIdSections}
                value={transfer.transfer_id}
              />
            </p>
            <p>
              Setup ID:{" "}
              <DifferentiatedId
                differingSections={differingIdSections}
                value={transfer.setup_id}
              />
            </p>
          </div>
        </div>
      ) : null}

      <span className={styles.chevron} aria-hidden="true" />
    </li>
  );
}

function EditTransferForm({
  busy,
  onClose,
  onEdit,
  transfer,
}: {
  busy: boolean;
  onClose: () => void;
  onEdit: NonNullable<ScheduledTransferCardProps["onEdit"]>;
  transfer: ScheduledTransfer;
}) {
  const { isMoneyHidden } = useMoneyVisibility();
  const [initial] = useState(() => ({
    amount: Math.abs(transfer.amount),
    schedule: getTransferSchedule(transfer),
    time: getUkDateTimeInput(transfer.scheduled_for).slice(11),
  }));
  const [amount, setAmount] = useState(isMoneyHidden ? "" : String(initial.amount));
  const [amountWasHidden, setAmountWasHidden] = useState(isMoneyHidden);
  const [schedule, setSchedule] = useState(initial.schedule);
  const [time, setTime] = useState(initial.time);
  const [now, setNow] = useState(() => new Date());
  const [error, setError] = useState<string>();
  const formId = useId();
  const hintId = `${formId}-hint`;

  // Never leave the saved amount in the input after money is hidden.
  if (amountWasHidden !== isMoneyHidden) {
    setAmountWasHidden(isMoneyHidden);
    setAmount(isMoneyHidden ? "" : String(initial.amount));
  }

  const scheduleChanged = schedule !== null &&
    (time !== initial.time || JSON.stringify(schedule) !== JSON.stringify(initial.schedule));
  const nextDateTime = schedule && scheduleChanged
    ? getRescheduledUkDateTime(transfer.scheduled_for, schedule, time, now)
    : transfer.scheduled_for;

  function changeSchedule(update: () => void) {
    update();
    setNow(new Date());
    setError(undefined);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(undefined);

    const update: ScheduledTransferUpdate = {};
    if (isMoneyHidden ? amount !== "" : amount !== String(initial.amount)) {
      const amountInPence = Number(amount);
      if (amount === "" || !Number.isSafeInteger(amountInPence) || amountInPence <= 0) {
        setError("Enter a positive whole number of pence.");
        return;
      }
      update.amount = amountInPence;
    }
    if (schedule && scheduleChanged) {
      const datetime = getRescheduledUkDateTime(transfer.scheduled_for, schedule, time, new Date());
      if (!datetime) {
        setError("Enter a valid UK time.");
        return;
      }
      update.datetime = datetime;
    }
    if (schedule?.interval === "monthly") {
      const monthEndOffset = getMonthEndOffset(schedule.day);
      if (monthEndOffset !== (transfer.month_end_offset ?? null)) update.month_end_offset = monthEndOffset;
    }
    if (Object.keys(update).length === 0) {
      setError(!schedule
        ? "Change the amount before saving."
        : `Change the amount, ${schedule.interval === "daily" ? "" : "day, "}or time before saving.`);
      return;
    }

    if (await onEdit(update)) onClose();
  }

  return (
    <form aria-label="Edit scheduled transfer" aria-describedby={hintId} className={styles.editForm} onSubmit={submit} noValidate>
      <p id={hintId} className={styles.editHint}>
        Changes apply to this transfer and future repeats.
      </p>
      {schedule?.interval === "monthly" ? (
        <div className={styles.editField}>
          <Select
            id={`${formId}-day`}
            label="Day of month"
            name="day"
            onChange={(day) => changeSchedule(() => setSchedule({ interval: "monthly", day }))}
            options={getMonthlyDayOptions(initial.schedule?.interval === "monthly" ? initial.schedule.day : schedule.day)}
            value={schedule.day}
          />
        </div>
      ) : schedule?.interval === "weekly" ? (
        <div className={styles.editField}>
          <Select
            id={`${formId}-weekday`}
            label="Day of week"
            name="weekday"
            onChange={(weekday) => changeSchedule(() => setSchedule({ interval: "weekly", weekday }))}
            options={weekdayOptions}
            value={schedule.weekday}
          />
        </div>
      ) : null}
      {schedule ? (
        <div className={`${styles.editField}${schedule.interval === "daily" ? ` ${styles.editWide}` : ""}`}>
          <label htmlFor={`${formId}-time`}>UK time</label>
          <TimeInput
            id={`${formId}-time`}
            step="60"
            value={time}
            aria-describedby={`${formId}-next`}
            onChange={(event) => changeSchedule(() => setTime(event.target.value))}
            disabled={busy}
          />
        </div>
      ) : null}
      <TransferTimePreview
        id={`${formId}-next`}
        className={styles.editPreview}
        datetime={nextDateTime}
        label="Next transfer"
      />
      <div className={`${styles.editField} ${styles.editWide}`}>
        <label htmlFor={`${formId}-amount`}>Amount (pence)</label>
        <AmountInput
          id={`${formId}-amount`}
          currency="GBP"
          value={amount}
          onChange={(value) => {
            setAmount(value);
            setError(undefined);
          }}
          placeholder={isMoneyHidden ? "Leave blank to keep amount" : undefined}
          disabled={busy}
          autoFocus
        />
      </div>
      {error ? <InlineMessage className={styles.editError} tone="error">{error}</InlineMessage> : null}
      <div className={styles.editActions}>
        <Button type="button" onClick={onClose} disabled={busy}>Discard changes</Button>
        <Button variant="primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Save changes"}</Button>
      </div>
    </form>
  );
}

function DifferentiatedId({
  differingSections,
  value,
}: {
  differingSections: boolean[] | null;
  value: string;
}) {
  if (!differingSections) {
    return value;
  }

  return value.split("-").map((section, index) => (
    <span key={`${index}-${section}`}>
      {index > 0 ? "-" : null}
      {differingSections[index] ? (
        <em className={styles.differingIdSection}>{section}</em>
      ) : (
        section
      )}
    </span>
  ));
}

function TransferDateTime({ value }: { value: string }) {
  const dates = getScheduledDateTimes(value);

  if (!dates) {
    return value;
  }

  if (dates.localMatchesUk) {
    return <time dateTime={value}>{dates.uk}</time>;
  }

  return (
    <span className={styles.times}>
      <time dateTime={value}>{dates.local}</time>
      <time dateTime={value}>{dates.uk}</time>
    </span>
  );
}

function getDisplayLabel(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function getStatusTone(status: string) {
  switch (status) {
    case "completed":
    case "pending":
    case "cancelled":
    case "failed":
      return status;
    default:
      return "neutral";
  }
}
