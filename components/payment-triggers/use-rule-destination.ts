"use client";

import useSWR from "swr";
import { useAccounts } from "@/components/accounts/use-accounts";
import { useConsoleClient } from "@/components/providers/console-client-provider";
import { getAccountName } from "@/lib/accounts/name";
import { getPotsKey } from "@/lib/pots/keys";

/** Resolve display names from the shared account and pot caches. */
export function useRuleDestination(accountId: string, potId: string, userId?: string | null) {
  const { fetchPots } = useConsoleClient();
  const { data: accounts } = useAccounts();
  const { data: pots } = useSWR(getPotsKey(accountId), fetchPots);
  const account = accounts?.find((candidate) => candidate.id === accountId);
  const pot = pots?.find((candidate) => candidate.id === potId);

  return {
    accountName: account ? getAccountName(account, userId) : "Account",
    potName: pot ? pot.name || "Unnamed pot" : pots ? "Unknown pot" : "Pot",
    potClosed: pot?.deleted ?? false,
  };
}
