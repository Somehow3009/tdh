import { readFile } from "node:fs/promises";
import path from "node:path";
import nodemailer, { type Transporter } from "nodemailer";
import type { NotificationCandidate } from "./notificationPersistence";

export const SALES_MANAGER_NOTIFICATION_RECIPIENT = "KhangHH@tranduchomes.com";

const companyLogoCid = "tdh-company-logo";
let smtpClient: { transporter: Transporter; senderEmail: string } | undefined;

function smtpTransport(): { transporter: Transporter; senderEmail: string } {
  if (smtpClient) return smtpClient;
  const user = process.env.SMTP_USER?.trim();
  const password = process.env.SMTP_PASS;
  if (!user || !password) {
    throw Object.assign(new Error("SMTP_USER and SMTP_PASS are required"), { code: "SMTP_CONFIGURATION_MISSING" });
  }

  smtpClient = {
    senderEmail: user,
    transporter: nodemailer.createTransport({
      host: "smtp.office365.com",
      port: 587,
      secure: false,
      requireTLS: true,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
      auth: { user, pass: password },
    }),
  };
  return smtpClient;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character]!);
}

export async function createSalesManagerNotificationEmailOptions(
  notification: NotificationCandidate,
  senderEmail: string,
  recipientEmail = SALES_MANAGER_NOTIFICATION_RECIPIENT,
) {
  const title = notification.title;
  const message = notification.message;
  const companyLogo = await readFile(path.resolve(process.cwd(), "public", "product-images", "company.png"));
  return {
    from: `"TDH Fast Estimation" <${senderEmail}>`,
    to: recipientEmail,
    subject: title.replace(/[\r\n]+/g, " ").slice(0, 180),
    text: `${title}\n\n${message}\n\nVui lòng đăng nhập TDH Fast Estimation để xem chi tiết.`,
    html: `<main><img src="cid:${companyLogoCid}" alt="TranDuc Homes" width="180" style="display:block;max-width:100%;height:auto;margin:0 0 16px"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(message).replace(/\n/g, "<br>")}</p><p>Vui lòng đăng nhập TDH Fast Estimation để xem chi tiết.</p></main>`,
    attachments: [{
      filename: "company.png",
      content: companyLogo.toString("base64"),
      encoding: "base64" as const,
      contentType: "image/png",
      cid: companyLogoCid,
    }],
  };
}

export async function sendSalesManagerNotificationEmail(
  notification: NotificationCandidate,
  recipientEmail = SALES_MANAGER_NOTIFICATION_RECIPIENT,
): Promise<void> {
  const { transporter, senderEmail } = smtpTransport();
  await transporter.sendMail(await createSalesManagerNotificationEmailOptions(notification, senderEmail, recipientEmail));
}
