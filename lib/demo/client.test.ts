import { describe, expect, it } from "vitest";
import { getBalanceKey } from "@/lib/accounts/keys";
import { getPotsKey } from "@/lib/pots/keys";
import { getScheduledTransfersKey, getScheduledTransfersPageKey } from "@/lib/scheduled-transfers/keys";
import { createDemoClient } from "./client";
import { DEMO_ACCOUNT_ID, DEMO_JOINT_ACCOUNT_ID, demoAccounts, demoJointPots } from "./fixtures";

describe("demo account data", () => {
  it("returns each account's balance and pots and rejects another account's pot", async () => {
    const client = createDemoClient();
    for (const account of demoAccounts) {
      const pots = await client.fetchPots(getPotsKey(account.id));
      const balance = await client.fetchBalance(getBalanceKey(account.id));
      expect(balance).toEqual(account.balance_details);
      expect(balance.total_balance).toBe(balance.balance + pots.reduce((total, pot) => total + pot.balance, 0));
    }
    const jointPot = demoJointPots[0];
    const wrongAccountKey = getScheduledTransfersKey(DEMO_ACCOUNT_ID, jointPot.id);
    await expect(client.fetchScheduledTransfers(wrongAccountKey)).rejects.toThrow("Demo pot not found.");
    await expect(client.request(wrongAccountKey, { method: "POST" }, "create the scheduled transfer")).rejects.toThrow("Demo pot not found.");
    await expect(client.fetchBalance(getBalanceKey("acc_missing"))).rejects.toThrow("Demo account not found.");
  });

  it("cancels joint schedules without changing the main account or another demo session", async () => {
    const client = createDemoClient();
    const otherSession = createDemoClient();
    const jointPot = demoJointPots[0];
    const key = getScheduledTransfersPageKey(DEMO_JOINT_ACCOUNT_ID, jointPot.id, ["pending"], 0);
    const pending = await client.fetchScheduledTransfers(key);
    const transfer = pending.scheduledTransfers[0];
    const mainKey = getScheduledTransfersPageKey(DEMO_ACCOUNT_ID, "pot_demo_savings", ["pending"], 0);
    const mainBefore = await client.fetchScheduledTransfers(mainKey);
    await client.request(`${getScheduledTransfersKey(DEMO_JOINT_ACCOUNT_ID, jointPot.id)}/${transfer.setup_id}`, { method: "DELETE" }, "cancel the scheduled transfer");
    expect((await client.fetchScheduledTransfers(key)).total).toBe(pending.total - 1);
    expect(await client.fetchScheduledTransfers(mainKey)).toEqual(mainBefore);
    expect((await otherSession.fetchScheduledTransfers(key)).total).toBe(pending.total);
  });

  it("validates the month-end rule against the UK calendar date", async () => {
    const client = createDemoClient(new Date(), { emptyHistory: true });
    const potId = "pot_demo_savings";
    const key = getScheduledTransfersKey(DEMO_ACCOUNT_ID, potId);
    const create = (datetime: string) => client.request(key, {
      method: "POST",
      body: JSON.stringify({
        datetime,
        interval: "monthly",
        month_end_offset: 0,
        type: "deposit",
        amount: 100,
        account_id: DEMO_ACCOUNT_ID,
        pot_id: potId,
      }),
    }, "create the scheduled transfer");

    await expect(create("2099-06-30T23:30:00Z")).rejects.toMatchObject({ status: 400 });
    await create("2099-06-30T23:30:00+01:00");
    expect((await client.fetchScheduledTransfers(key)).scheduledTransfers).toMatchObject([
      { month_end_offset: 0, scheduled_for: "2099-06-30T23:30:00+01:00" },
    ]);
  });

  it("keeps the month-end rule when skipping the first occurrence", async () => {
    const client = createDemoClient(new Date(), { emptyHistory: true });
    const potId = "pot_demo_savings";
    const key = getScheduledTransfersKey(DEMO_ACCOUNT_ID, potId);
    await client.request(key, {
      method: "POST",
      body: JSON.stringify({
        datetime: "2099-01-30T09:30:00Z",
        interval: "monthly",
        month_end_offset: 1,
        type: "deposit",
        amount: 100,
        account_id: DEMO_ACCOUNT_ID,
        pot_id: potId,
      }),
    }, "create the scheduled transfer");
    const [first] = (await client.fetchScheduledTransfers(key)).scheduledTransfers;

    await client.request(`${key}/${first.setup_id}/skip`, { method: "POST" }, "skip the next scheduled transfer");

    const [next] = (await client.fetchScheduledTransfers(key)).scheduledTransfers;
    expect(next).toMatchObject({ month_end_offset: 1, status: "pending", setup_id: first.setup_id });
    expect(new Date(next.scheduled_for).toISOString()).toBe("2099-02-27T09:30:00.000Z");
  });

  it("switches the monthly repeat only onto a matching date", async () => {
    const client = createDemoClient(new Date(), { emptyHistory: true });
    const potId = "pot_demo_savings";
    const key = getScheduledTransfersKey(DEMO_ACCOUNT_ID, potId);
    await client.request(key, {
      method: "POST",
      body: JSON.stringify({
        datetime: "2099-01-31T09:30:00Z",
        interval: "monthly",
        month_end_offset: 0,
        type: "deposit",
        amount: 100,
        account_id: DEMO_ACCOUNT_ID,
        pot_id: potId,
      }),
    }, "create the scheduled transfer");
    const [first] = (await client.fetchScheduledTransfers(key)).scheduledTransfers;
    const edit = (update: unknown) => client.request(`${key}/${first.setup_id}`, { method: "PATCH", body: JSON.stringify(update) }, "edit the scheduled transfer");

    await expect(edit({ month_end_offset: 1 })).rejects.toMatchObject({ status: 400 });
    await edit({ datetime: "2099-01-30T09:30:00Z", month_end_offset: 1 });

    const [next] = (await client.fetchScheduledTransfers(key)).scheduledTransfers;
    expect(next).toMatchObject({ month_end_offset: 1, status: "pending", scheduled_for: "2099-01-30T09:30:00Z" });
    expect(next.transfer_id).not.toBe(first.transfer_id);
  });
});
