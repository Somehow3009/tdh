import { Prisma, PrismaClient } from "@prisma/client";
import { logger } from "../utils/logger";
import { SALES_MANAGER_NOTIFICATION_RECIPIENT, sendSalesManagerNotificationEmail } from "./notificationEmail";
import type { NotificationCandidate } from "./notificationPersistence";

type OutboxStatus = "PENDING" | "RETRY" | "SENDING" | "SENT";

export type NotificationEmailOutboxEntry = {
  id: bigint;
  status: OutboxStatus;
  attemptCount: number;
  nextAttemptAt: Date;
  lockedUntil: Date | null;
  recipientEmail: string;
  subject: string | null;
  bodyHtml: string | null;
  notification: NotificationCandidate;
};

export type NotificationEmailOutboxStore = {
  findDue(now: Date, limit: number): Promise<NotificationEmailOutboxEntry[]>;
  claim(entry: NotificationEmailOutboxEntry, now: Date): Promise<boolean>;
  markSent(entry: NotificationEmailOutboxEntry, sentAt: Date): Promise<void>;
  scheduleRetry(entry: NotificationEmailOutboxEntry, nextAttemptAt: Date, errorCode: string): Promise<void>;
};

const prisma = new PrismaClient();
const batchSize = 10;
const workerIntervalMs = 15_000;
const lockDurationMs = 60_000;
const retryBaseMs = 30_000;
const retryMaxMs = 30 * 60_000;

function isOutboxStatus(value: string): value is OutboxStatus {
  return value === "PENDING" || value === "RETRY" || value === "SENDING" || value === "SENT";
}

function toNotificationCandidate(notification: {
  eventKey: string;
  rfqId: bigint | null;
  title: string;
  message: string;
  severity: string;
  createdAt: Date;
  priority: boolean;
  action: string | null;
}): NotificationCandidate {
  if (notification.rfqId === null) throw new Error("Email outbox notification is missing its quotation ID");
  if (notification.severity !== "warning" && notification.severity !== "danger" && notification.severity !== "info") {
    throw new Error("Email outbox notification has an unsupported severity");
  }
  const action = notification.action === "REVISION" || notification.action === "DETAIL" || notification.action === "APPROVAL"
    ? notification.action : undefined;
  return {
    eventKey: notification.eventKey,
    rfqId: notification.rfqId.toString(),
    title: notification.title,
    message: notification.message,
    severity: notification.severity,
    createdAt: notification.createdAt.toISOString(),
    priority: notification.priority,
    ...(action ? { action } : {}),
  };
}

const prismaStore: NotificationEmailOutboxStore = {
  async findDue(now, limit) {
    const rows = await prisma.notificationEmailOutbox.findMany({
      where: { OR: [
        { status: { in: ["PENDING", "RETRY"] }, nextAttemptAt: { lte: now } },
        { status: "SENDING", lockedUntil: { lte: now } },
      ] },
      orderBy: [{ nextAttemptAt: "asc" }, { id: "asc" }],
      take: limit,
      include: { notification: true },
    });
    return rows.map((row) => {
      if (!isOutboxStatus(row.status)) throw new Error("Email outbox row has an unsupported status");
      return {
        id: row.id,
        status: row.status,
        attemptCount: row.attemptCount,
        nextAttemptAt: row.nextAttemptAt,
        lockedUntil: row.lockedUntil,
        recipientEmail: row.recipientEmail,
        subject: row.subject,
        bodyHtml: row.bodyHtml,
        notification: toNotificationCandidate(row.notification),
      };
    });
  },
  async claim(entry, now) {
    const where: Prisma.NotificationEmailOutboxWhereInput = entry.status === "SENDING"
      ? { id: entry.id, status: "SENDING", lockedUntil: { lte: now } }
      : { id: entry.id, status: entry.status, nextAttemptAt: { lte: now } };
    const result = await prisma.notificationEmailOutbox.updateMany({
      where,
      data: { status: "SENDING", attemptCount: { increment: 1 }, lockedUntil: new Date(now.getTime() + lockDurationMs) },
    });
    return result.count === 1;
  },
  async markSent(entry, sentAt) {
    const result = await prisma.notificationEmailOutbox.updateMany({
      where: { id: entry.id, status: "SENDING" },
      data: { status: "SENT", sentAt, lockedUntil: null, lastErrorCode: null },
    });
    if (result.count !== 1) throw new Error("Could not mark email outbox row as sent");
  },
  async scheduleRetry(entry, nextAttemptAt, errorCode) {
    const result = await prisma.notificationEmailOutbox.updateMany({
      where: { id: entry.id, status: "SENDING" },
      data: { status: "RETRY", nextAttemptAt, lockedUntil: null, lastErrorCode: errorCode },
    });
    if (result.count !== 1) throw new Error("Could not schedule email outbox retry");
  },
};

export async function enqueueSalesManagerNotificationEmail(
  transaction: Prisma.TransactionClient,
  notificationId: bigint,
  eventKey: string,
  recipientEmail = SALES_MANAGER_NOTIFICATION_RECIPIENT,
  subject?: string,
  bodyHtml?: string,
): Promise<void> {
  await transaction.notificationEmailOutbox.upsert({
    where: { eventKey },
    create: { notificationId, recipientEmail, eventKey, subject: subject ?? null, bodyHtml: bodyHtml ?? null },
    update: {},
  });
}

function notificationErrorCode(error: unknown): string {
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string") return error.code.slice(0, 100);
  return error instanceof Error ? error.name.slice(0, 100) : "UNKNOWN";
}

export async function processNotificationEmailOutboxBatch(
  store: NotificationEmailOutboxStore = prismaStore,
  deliver: (notification: NotificationCandidate, recipientEmail: string, subject: string | null, bodyHtml: string | null) => Promise<void> = sendSalesManagerNotificationEmail,
  now = new Date(),
): Promise<{ sent: number; retried: number }> {
  const dueEntries = await store.findDue(now, batchSize);
  let sent = 0;
  let retried = 0;
  for (const entry of dueEntries) {
    if (!await store.claim(entry, now)) continue;
    const attemptCount = entry.attemptCount + 1;
    try {
      await deliver(entry.notification, entry.recipientEmail, entry.subject, entry.bodyHtml);
      await store.markSent(entry, new Date());
      sent += 1;
    } catch (error) {
      const errorCode = notificationErrorCode(error);
      const retryDelay = Math.min(retryBaseMs * 2 ** Math.min(attemptCount - 1, 10), retryMaxMs);
      await store.scheduleRetry(entry, new Date(now.getTime() + retryDelay), errorCode);
      logger.error({ event: "SALES_MANAGER_NOTIFICATION_EMAIL_RETRY_SCHEDULED", outboxId: entry.id,
        attemptCount, retryAfterMs: retryDelay, errorCode });
      retried += 1;
    }
  }
  return { sent, retried };
}

let workerStarted = false;

export function startNotificationEmailOutboxWorker(
  materializeNotifications: () => Promise<void>,
): void {
  if (workerStarted) return;
  workerStarted = true;
  let inFlight = false;
  const run = () => {
    if (inFlight) return;
    inFlight = true;
    void (async () => {
      try {
        await materializeNotifications();
      } catch (error) {
        logger.error({ event: "SALES_MANAGER_NOTIFICATION_MATERIALIZATION_FAILED", errorCode: notificationErrorCode(error) });
      }
      try {
        await processNotificationEmailOutboxBatch();
      } catch (error) {
        logger.error({ event: "SALES_MANAGER_NOTIFICATION_EMAIL_OUTBOX_FAILED", errorCode: notificationErrorCode(error) });
      }
    })().finally(() => { inFlight = false; });
  };
  run();
  const timer = setInterval(run, workerIntervalMs);
  timer.unref();
}
