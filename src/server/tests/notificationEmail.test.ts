import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  createSalesManagerNotificationEmailOptions,
  SALES_MANAGER_NOTIFICATION_RECIPIENT,
  smtpConfigurationFromEnvironment,
  smtpEnvironmentDiagnostics,
} from "../services/notificationEmail";
import { missingNotificationCandidates, type NotificationCandidate } from "../services/notificationPersistence";

const candidate = (eventKey: string): NotificationCandidate => ({
  eventKey,
  rfqId: "42",
  title: "Báo giá cần duyệt",
  message: "Vui lòng kiểm tra báo giá.",
  severity: "warning",
  createdAt: "2026-12-14T00:00:00.000Z",
  priority: true,
});

test("notification candidates are deduplicated by source event", () => {
  const newlyPersisted = missingNotificationCandidates(
    [candidate("log:1"), candidate("log:2"), candidate("log:2")],
    ["log:1"],
  );
  assert.deepEqual(newlyPersisted.map((notice) => notice.eventKey), ["log:2"]);
});

test("Sales Manager email destination is fixed", () => {
  assert.equal(SALES_MANAGER_NOTIFICATION_RECIPIENT, "khanghh@tranduchomes.com");
});

test("Office 365 SMTP configuration uses STARTTLS on port 587 and the configured sender", () => {
  const { senderEmail, transportOptions } = smtpConfigurationFromEnvironment({
    SMTP_HOST: "smtp.office365.com",
    SMTP_PORT: "587",
    SMTP_USER: "Report@example.com",
    SMTP_PASS: "test-only",
  });
  assert.equal(senderEmail, "Report@example.com");
  assert.equal(transportOptions.host, "smtp.office365.com");
  assert.equal(transportOptions.port, 587);
  assert.equal(transportOptions.secure, false);
  assert.equal(transportOptions.requireTLS, true);
  assert.equal(transportOptions.auth.user, senderEmail);
});

test("SMTP host rejects URL schemes instead of silently using an invalid Office 365 host", () => {
  assert.throws(() => smtpConfigurationFromEnvironment({
    SMTP_HOST: "https://office365.com",
    SMTP_PORT: "587",
    SMTP_USER: "Report@example.com",
    SMTP_PASS: "test-only",
  }), /SMTP_HOST must be a hostname/);
});

test("SMTP startup diagnostics list missing settings without exposing configured values", () => {
  assert.deepEqual(smtpEnvironmentDiagnostics({
    ENABLE_REAL_EMAIL: "true",
    SMTP_USER: "report@example.com",
    SMTP_PASS: "do-not-log-this",
  }), {
    realEmailEnabled: true,
    smtpUserPresent: true,
    smtpPassPresent: true,
    missingSettings: [],
  });
  assert.deepEqual(smtpEnvironmentDiagnostics({
    SMTP_USER: " ",
  }), {
    realEmailEnabled: false,
    smtpUserPresent: false,
    smtpPassPresent: false,
    missingSettings: ["ENABLE_REAL_EMAIL=true", "SMTP_USER", "SMTP_PASS"],
  });
});

test("notification email options use the recipient captured by the outbox", async () => {
  const options = await createSalesManagerNotificationEmailOptions(candidate("mail:recipient"), "Report@example.com", "manager@example.com");
  assert.equal(options.to, "manager@example.com");
});

test("notification email embeds the bundled company logo as base64 with a matching CID", async () => {
  const options = await createSalesManagerNotificationEmailOptions(candidate("mail:logo"), "Report@example.com");
  assert.equal(options.from, "Report@example.com");
  const logo = options.attachments?.[0];
  assert.ok(logo);
  assert.equal(logo.encoding, "base64");
  assert.equal(logo.contentType, "image/png");
  assert.equal(logo.cid, "tdh-company-logo");
  assert.match(options.html ?? "", /src="cid:tdh-company-logo"/);
  assert.deepEqual(Buffer.from(String(logo.content), "base64"),
    await readFile(path.resolve(process.cwd(), "public", "product-images", "company.png")));
});
