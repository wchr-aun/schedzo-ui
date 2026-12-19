import type { Metadata } from "next";
import { PageContainer } from "@/components/layout/page-container/page-container";
import { PaymentTriggers } from "@/components/payment-triggers/payment-triggers/payment-triggers";
import { getUserId } from "@/lib/auth/session.server";
import { requireConsoleSession } from "@/lib/console/metadata.server";

export const metadata: Metadata = {
  title: "Payment-triggered deposits",
  description:
    "Create rules in Schedzo that deposit a fixed amount or a percentage into a Monzo pot whenever a matching payment arrives, and review their deposit history.",
};

export default async function PaymentTriggersPage() {
  const sessionToken = await requireConsoleSession();

  return (
    <PageContainer>
      <PaymentTriggers userId={getUserId(sessionToken)} />
    </PageContainer>
  );
}
