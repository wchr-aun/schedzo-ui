import {LoginButton} from "@/components/auth/login-button/login-button";
import {AccountsList} from "@/components/accounts/accounts-list/accounts-list";
import {PaymentTriggersLink} from "@/components/payment-triggers/payment-triggers-link/payment-triggers-link";
import {PageContainer} from "@/components/layout/page-container/page-container";
import {getUserId} from "@/lib/auth/session.server";
import {cookies} from "next/headers";
import styles from "./page.module.css";

export default async function ConsolePage() {
  const cookieStore = await cookies();
  const sessionCookieName = process.env.SESSION_COOKIE_NAME ?? "session";
  const sessionToken = cookieStore.get(sessionCookieName)?.value;
  const isLoggedIn = Boolean(sessionToken);
  const userId = sessionToken ? getUserId(sessionToken) : null;
  const loginUrl = process.env.BASE_URL ? "/api/auth/login" : null;

  return (
    <PageContainer centered width={isLoggedIn ? "wide" : "narrow"}>
      {isLoggedIn ? (
        <div className={styles.loggedInContent}>
          <AccountsList userId={userId} />
          <PaymentTriggersLink />
        </div>
      ) : !loginUrl ? (
        <p className={styles.status}>Login is not configured.</p>
      ) : (
        <LoginButton href={loginUrl} />
      )}
    </PageContainer>
  );
}
