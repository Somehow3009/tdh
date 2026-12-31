import type { Prisma } from "@prisma/client";
import { SALES_MANAGER_NOTIFICATION_RECIPIENT } from "./notificationEmail";

export type OutboxRecipientEvent = {
  rfqId: bigint;
  rfqCode: string;
  eventKey: string;
  title: string;
  message: string;
  createdByUserId: bigint | null;
};

function isEmail(value: string | null | undefined): value is string {
  return typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function recipientEmail(user: { recipientEmail: string | null; username: string }): string {
  if (isEmail(user.recipientEmail)) return user.recipientEmail;
  if (isEmail(user.username)) return user.username;
  return SALES_MANAGER_NOTIFICATION_RECIPIENT;
}

export async function fanOutRfqNotification(
  tx: Prisma.TransactionClient,
  recipients: Array<{ id: bigint; recipientEmail: string | null; username: string }>,
  event: OutboxRecipientEvent,
): Promise<number> {
  let created = 0;
  for (const user of recipients) {
    const existing = await tx.rfqNotification.findUnique({
      where: { recipientUserId_eventKey: { recipientUserId: user.id, eventKey: `${event.eventKey}:${event.rfqId}` } },
      select: { id: true },
    });
    if (existing) continue;
    const notification = await tx.rfqNotification.create({
      data: {
        recipientUserId: user.id,
        createdByUserId: event.createdByUserId,
        rfqId: event.rfqId,
        eventKey: `${event.eventKey}:${event.rfqId}`,
        title: event.title,
        message: event.message,
        severity: "info",
        action: "APPROVAL",
      },
    });
    await tx.notificationEmailOutbox.create({
      data: {
        notificationId: notification.id,
        eventKey: `${event.eventKey}:${event.rfqId}:${user.id}`,
        recipientEmail: recipientEmail(user),
        subject: `${event.title} - ${event.rfqCode}`,
        bodyHtml: `<p>${event.message}</p><p><a href="${process.env.APP_PUBLIC_URL ?? "http://localhost:3000"}/sales?rfq=${event.rfqId}">Mở báo giá ${event.rfqCode}</a></p>`,
      },
    });
    created += 1;
  }
  return created;
}
