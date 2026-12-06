"use client";

import Link from "next/link";
import { useConsoleClient } from "@/components/providers/console-client-provider";
import { ArrowIcon } from "@/components/ui/icons/arrow-icon";
import styles from "./payment-triggers-link.module.css";

// Console entry point for rules that deposit into pots when a payment arrives.
export function PaymentTriggersLink() {
  const { basePath } = useConsoleClient();

  return (
    <Link className={styles.link} href={`${basePath}/payment-triggers`}>
      <span className={styles.text}>
        <strong>Payment-triggered deposits</strong>
        <span>Save into a pot automatically whenever you get paid.</span>
      </span>
      <ArrowIcon direction="right" />
    </Link>
  );
}
