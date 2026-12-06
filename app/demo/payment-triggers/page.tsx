import { DemoGate } from "@/components/demo/demo-session/demo-session";
import { PageContainer } from "@/components/layout/page-container/page-container";
import { PaymentTriggers } from "@/components/payment-triggers/payment-triggers/payment-triggers";
import { DEMO_USER_ID } from "@/lib/demo/fixtures";

export default function DemoPaymentTriggersPage() {
  return <DemoGate><PageContainer><PaymentTriggers userId={DEMO_USER_ID} /></PageContainer></DemoGate>;
}
