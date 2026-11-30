"use client";

import { useConsoleClient } from "@/components/providers/console-client-provider";

import { useToast } from "@/components/providers/toast-provider/toast-provider";

import {Section} from "@/components/layout/section/section";
import {InlineMessage} from "@/components/ui/inline-message/inline-message";
import {LoadingIndicator} from "@/components/ui/loading-indicator/loading-indicator";
import {MultiSelect} from "@/components/ui/multi-select/multi-select";
import { AppError } from "@/lib/errors/app-error";
import {
  getScheduledTransfersKey,
  getScheduledTransfersPageKey,
  isScheduledTransfersKey,
} from "@/lib/scheduled-transfers/keys";
import {
  defaultScheduledTransferStatuses,
  type ScheduledTransfer,
  type ScheduledTransferStatus,
  type ScheduledTransferUpdate,
  scheduledTransferStatuses,
} from "@/lib/scheduled-transfers/types";
import {useEffect, useState} from "react";
import useSWR, {useSWRConfig} from "swr";
import {Pagination} from "@/components/scheduled-transfers/pagination/pagination";
import {ScheduledTransferCard} from "@/components/scheduled-transfers/scheduled-transfer-card/scheduled-transfer-card";
import styles from "./scheduled-transfers.module.css";

type TransferAction = "cancel" | "skip" | "edit";

const statusOptions = scheduledTransferStatuses.map((status) => ({
  label: status,
  value: status,
}));

export function ScheduledTransfers({
  accountId,
  potId,
  hideFiltersWhenEmpty = false,
  emptyMessage = "No scheduled transfers found.",
}: {
  accountId: string;
  potId: string;
  hideFiltersWhenEmpty?: boolean;
  emptyMessage?: string;
}) {
  const { fetchScheduledTransfers, request } = useConsoleClient();
  const scheduledTransfersKey = getScheduledTransfersKey(accountId, potId);
  const [offset, setOffset] = useState(0);
  const [selectedStatuses, setSelectedStatuses] = useState<
    ScheduledTransferStatus[]
  >(() => [...defaultScheduledTransferStatuses]);
  const [debouncedStatuses, setDebouncedStatuses] = useState<
    ScheduledTransferStatus[]
  >(() => [...defaultScheduledTransferStatuses]);
  const pageKey = getScheduledTransfersPageKey(
    accountId,
    potId,
    debouncedStatuses,
    offset,
  );
  const { data, error } = useSWR(
    pageKey,
    fetchScheduledTransfers,
  );
  const { mutate } = useSWRConfig();
  const toast = useToast();
  const [pendingActions, setPendingActions] = useState<Map<string, TransferAction>>(
    () => new Map(),
  );
  const hasCustomStatusFilter = selectedStatuses.join(",") !== defaultScheduledTransferStatuses.join(",");
  const showStatusFilter = !hideFiltersWhenEmpty || Boolean(data?.total) || hasCustomStatusFilter;

  useEffect(() => {
    if (selectedStatuses.join(",") === debouncedStatuses.join(",")) {
      return;
    }

    const timer = window.setTimeout(() => {
      setDebouncedStatuses(selectedStatuses);
      setOffset(0);
    }, 1_000);

    return () => window.clearTimeout(timer);
  }, [debouncedStatuses, selectedStatuses]);

  async function changeTransfer(transfer: ScheduledTransfer, action: "cancel" | "skip" | ScheduledTransferUpdate) {
    if (transfer.status !== "pending" || pendingActions.has(transfer.setup_id)) return false;

    const skipping = action === "skip";
    const confirmation = skipping
      ? "Skip the next transfer? Future transfers will stay scheduled."
      : action === "cancel" ? "Cancel this schedule? This transfer and all future repeats will stop." : undefined;
    if (confirmation && !window.confirm(confirmation)) return false;
    const update = typeof action === "object" ? action : undefined;
    // Date and repeat edits target the setup, so a stale card could replace a newer occurrence.
    const replacesOccurrence = skipping || Boolean(update && (update.datetime || update.month_end_offset !== undefined));

    const operation = update ? "edit the scheduled transfer"
      : skipping ? "skip the next scheduled transfer" : "cancel the scheduled transfer";
    const toastId = toast.show({
      tone: "progress",
      message: update ? "Saving scheduled transfer…"
        : skipping ? "Skipping scheduled transfer…" : "Cancelling scheduled transfer…",
    });
    setPendingActions((current) => new Map(current).set(transfer.setup_id, typeof action === "string" ? action : "edit"));
    const matchesPot = (key: unknown) => isScheduledTransfersKey(key, accountId, potId);

    async function verifyPendingOccurrence() {
      const currentPage = await fetchScheduledTransfers(pageKey);
      const stillPending = currentPage.scheduledTransfers.some((current) =>
        current.transfer_id === transfer.transfer_id &&
        current.setup_id === transfer.setup_id &&
        current.status === "pending",
      );
      if (!stillPending) {
        throw new AppError("frontend", operation, "pending_transfer_changed");
      }
    }

    try {
      try {
        if (replacesOccurrence) await verifyPendingOccurrence();
        await request(
          `${scheduledTransfersKey}/${encodeURIComponent(transfer.setup_id)}${skipping ? "/skip" : ""}`,
          update ? {
            method: "PATCH",
            headers: { Accept: "application/json", "Content-Type": "application/json" },
            beforeRetry: replacesOccurrence ? verifyPendingOccurrence : undefined,
            body: JSON.stringify(update),
          } : {
            method: skipping ? "POST" : "DELETE",
            beforeRetry: skipping ? verifyPendingOccurrence : undefined,
            headers: { Accept: "application/json" },
          },
          operation,
        );
      } finally {
        // A skip can commit even if its response is lost. Invalidate cached pages
        // so an old pending card cannot be used to skip the successor by mistake.
        if (skipping) await mutate(matchesPot, undefined, { revalidate: true });
      }

      // Date and repeat changes replace the pending transfer, which the backend lists first.
      if (update && replacesOccurrence) {
        setOffset(0);
        await mutate(matchesPot, undefined, { revalidate: true });
      } else if (!skipping) {
        await mutate(matchesPot).catch((error) =>
          toast.reportError(error, { operation: "load scheduled transfers" }),
        );
      }
      toast.update(toastId, {
        tone: "success",
        colour: update ? undefined : "info",
        message: update ? "Scheduled transfer updated." : skipping
          ? "Transfer skipped. The next occurrence is scheduled."
          : "Scheduled transfer cancelled.",
      });
      return true;
    } catch (error) {
      toast.reportError(error, { operation, toastId });
      if (update && error instanceof AppError && (error.status === 409 || error.code === "pending_transfer_changed")) {
        setOffset(0);
        await mutate(matchesPot, undefined, { revalidate: true });
      }
      return false;
    } finally {
      setPendingActions((current) => {
        const next = new Map(current);
        next.delete(transfer.setup_id);
        return next;
      });
    }
  }

  return (
    <Section
      action={
        showStatusFilter ? <MultiSelect
          label="Status"
          minimumSelections={1}
          onChange={setSelectedStatuses}
          options={statusOptions}
          values={selectedStatuses}
        /> : undefined
      }
      heading="Scheduled transfers"
      headingId="transfers-heading"
    >
      {error ? (
        <InlineMessage tone="error">Could not load scheduled transfers.</InlineMessage>
      ) : null}
      {!data && !error ? (
        <LoadingIndicator label="Loading scheduled transfers" />
      ) : !data ? null : data.scheduledTransfers.length === 0 ? (
        <InlineMessage>{emptyMessage}</InlineMessage>
      ) : (
        <ul className={styles.list}>
          {data.scheduledTransfers.map((transfer) => (
            <ScheduledTransferCard
              key={transfer.transfer_id}
              pendingAction={pendingActions.get(transfer.setup_id)}
              onCancel={() => void changeTransfer(transfer, "cancel")}
              onEdit={(update) => changeTransfer(transfer, update)}
              onSkip={() => void changeTransfer(transfer, "skip")}
              transfer={transfer}
            />
          ))}
        </ul>
      )}
      {data && data.total > data.limit ? (
        <Pagination
          limit={data.limit}
          offset={data.offset}
          onChange={setOffset}
          total={data.total}
        />
      ) : null}
    </Section>
  );
}
