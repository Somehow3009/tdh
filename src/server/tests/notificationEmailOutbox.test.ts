import assert from "node:assert/strict";
import test from "node:test";
import {
  processNotificationEmailOutboxBatch,
  type NotificationEmailOutboxEntry,
  type NotificationEmailOutboxStore,
} from "../services/notificationEmailOutbox";
import type { NotificationCandidate } from "../services/notificationPersistence";

const notification: NotificationCandidate = {
  eventKey: "log:42",
  rfqId: "42",
  title: "Báo giá cần duyệt",
  message: "Vui lòng kiểm tra báo giá.",
  severity: "warning",
  createdAt: "2026-12-22T00:00:00.000Z",
  priority: true,
};

class MemoryOutboxStore implements NotificationEmailOutboxStore {
  entry: NotificationEmailOutboxEntry;

  constructor(now: Date) {
    this.entry = {
      id: 1n,
      status: "PENDING",
      attemptCount: 0,
      nextAttemptAt: now,
      lockedUntil: null,
      recipientEmail: "manager@example.com",
      subject: null,
      bodyHtml: null,
      notification,
    };
  }

  async findDue(now: Date): Promise<NotificationEmailOutboxEntry[]> {
    const due = this.entry.status === "PENDING" || this.entry.status === "RETRY"
      ? this.entry.nextAttemptAt <= now
      : this.entry.status === "SENDING" && this.entry.lockedUntil !== null && this.entry.lockedUntil <= now;
    return due ? [this.entry] : [];
  }

  async claim(entry: NotificationEmailOutboxEntry, now: Date): Promise<boolean> {
    if (entry.id !== this.entry.id || entry.status !== this.entry.status) return false;
    this.entry = {
      ...this.entry,
      status: "SENDING",
      attemptCount: this.entry.attemptCount + 1,
      lockedUntil: new Date(now.getTime() + 60_000),
    };
    return true;
  }

  async markSent(entry: NotificationEmailOutboxEntry): Promise<void> {
    assert.equal(entry.id, this.entry.id);
    this.entry = { ...this.entry, status: "SENT", lockedUntil: null };
  }

  async scheduleRetry(entry: NotificationEmailOutboxEntry, nextAttemptAt: Date): Promise<void> {
    assert.equal(entry.id, this.entry.id);
    this.entry = { ...this.entry, status: "RETRY", lockedUntil: null, nextAttemptAt };
  }
}

test("email outbox retries SMTP failures and marks the notice sent after delivery", async () => {
  const now = new Date("2026-12-22T00:00:00.000Z");
  const store = new MemoryOutboxStore(now);
  const first = await processNotificationEmailOutboxBatch(store, async () => {
    throw Object.assign(new Error("SMTP unavailable"), { code: "ECONNECTION" });
  }, now);

  assert.deepEqual(first, { sent: 0, retried: 1 });
  assert.equal(store.entry.status, "RETRY");
  assert.equal(store.entry.attemptCount, 1);
  assert.equal(store.entry.nextAttemptAt.getTime(), now.getTime() + 30_000);

  let deliveredTo = "";
  const retryTime = store.entry.nextAttemptAt;
  const second = await processNotificationEmailOutboxBatch(store, async (notice, recipient) => {
    assert.equal(notice.eventKey, notification.eventKey);
    deliveredTo = recipient;
  }, retryTime);

  assert.deepEqual(second, { sent: 1, retried: 0 });
  assert.equal(deliveredTo, "manager@example.com");
  assert.equal(store.entry.status, "SENT");
  assert.equal(store.entry.attemptCount, 2);
});
