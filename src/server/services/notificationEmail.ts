import { readFile } from "node:fs/promises";
import path from "node:path";
import nodemailer, { type SendMailOptions, type Transporter } from "nodemailer";
import type { NotificationCandidate } from "./notificationPersistence";

export const SALES_MANAGER_NOTIFICATION_RECIPIENT = "khanghh@tranduchomes.com";

const companyLogoCid = "tdh-company-logo";
let smtpClient: { transporter: Transporter; senderEmail: string } | undefined;

type SmtpTransportOptions = {
  host: string;
  port: number;
  secure: false;
  requireTLS: true;
  connectionTimeout: number;
  greetingTimeout: number;
  socketTimeout: number;
  auth: { user: string; pass: string };
};

export function smtpConfigurationFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env,
): { senderEmail: string; transportOptions: SmtpTransportOptions } {
  const host = environment.SMTP_HOST?.trim() || "smtp.office365.com";
  if (/^https?:\/\//i.test(host) || /\s/.test(host)) {
    throw Object.assign(new Error("SMTP_HOST must be a hostname, not a URL"), { code: "SMTP_CONFIGURATION_INVALID" });
  }
  const port = Number(environment.SMTP_PORT?.trim() || "587");
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw Object.assign(new Error("SMTP_PORT must be an integer from 1 to 65535"), { code: "SMTP_CONFIGURATION_INVALID" });
  }
  const user = environment.SMTP_USER?.trim();
  const password = environment.SMTP_PASS;
  if (!user || !password) {
    throw Object.assign(new Error("SMTP_USER and SMTP_PASS are required"), { code: "SMTP_CONFIGURATION_MISSING" });
  }

  return {
    senderEmail: user,
    transportOptions: {
      host,
      port,
      secure: false,
      requireTLS: true,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
      auth: { user, pass: password },
    },
  };
}

export function isSmtpConfigured(environment: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(environment.SMTP_USER?.trim() && environment.SMTP_PASS);
}

export function isRealEmailEnabled(environment: NodeJS.ProcessEnv = process.env): boolean {
  return environment.ENABLE_REAL_EMAIL?.trim().toLowerCase() === "true";
}

export function smtpEnvironmentDiagnostics(environment: NodeJS.ProcessEnv = process.env) {
  const realEmailEnabled = isRealEmailEnabled(environment);
  const smtpUserPresent = Boolean(environment.SMTP_USER?.trim());
  const smtpPassPresent = Boolean(environment.SMTP_PASS);
  return {
    realEmailEnabled,
    smtpUserPresent,
    smtpPassPresent,
    missingSettings: [
      ...(!realEmailEnabled ? ["ENABLE_REAL_EMAIL=true"] : []),
      ...(!smtpUserPresent ? ["SMTP_USER"] : []),
      ...(!smtpPassPresent ? ["SMTP_PASS"] : []),
    ],
  };
}

function smtpTransport(): { transporter: Transporter; senderEmail: string } {
  if (smtpClient) return smtpClient;
  const { senderEmail, transportOptions } = smtpConfigurationFromEnvironment();
  smtpClient = {
    senderEmail,
    transporter: nodemailer.createTransport(transportOptions),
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
    from: senderEmail,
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

export async function sendEventNotification(
  subject: string,
  htmlContent: string,
  toEmail = SALES_MANAGER_NOTIFICATION_RECIPIENT,
  attachments?: SendMailOptions["attachments"],
  textContent?: string,
): Promise<void> {
  const { transporter, senderEmail } = smtpTransport();
  await transporter.sendMail({
    from: senderEmail,
    to: toEmail,
    subject: subject.replace(/[\r\n]+/g, " ").slice(0, 180),
    html: htmlContent,
    ...(textContent === undefined ? {} : { text: textContent }),
    ...(attachments === undefined ? {} : { attachments }),
  });
}

export async function verifySmtpConnection(): Promise<void> {
  const { transporter } = smtpTransport();
  await transporter.verify();
}

export async function sendSalesManagerNotificationEmail(
  notification: NotificationCandidate,
  recipientEmail = SALES_MANAGER_NOTIFICATION_RECIPIENT,
  subjectOverride?: string | null,
  bodyHtmlOverride?: string | null,
): Promise<void> {
  const options = await createSalesManagerNotificationEmailOptions(notification, smtpTransport().senderEmail, recipientEmail);
  await sendEventNotification(
    subjectOverride ?? options.subject,
    bodyHtmlOverride ?? options.html,
    recipientEmail,
    options.attachments,
    options.text,
  );
}
