import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  createSalesManagerNotificationEmailOptions,
  SALES_MANAGER_NOTIFICATION_RECIPIENT,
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
  assert.equal(SALES_MANAGER_NOTIFICATION_RECIPIENT, "KhangHH@tranduchomes.com");
});

test("notification email options use the recipient captured by the outbox", async () => {
  const options = await createSalesManagerNotificationEmailOptions(candidate("mail:recipient"), "Report@example.com", "manager@example.com");
  assert.equal(options.to, "manager@example.com");
});

test("notification email embeds the bundled company logo as base64 with a matching CID", async () => {
  const options = await createSalesManagerNotificationEmailOptions(candidate("mail:logo"), "Report@example.com");
  assert.equal(options.from, '"TDH Fast Estimation" <Report@example.com>');
  const logo = options.attachments?.[0];
  assert.ok(logo);
  assert.equal(logo.encoding, "base64");
  assert.equal(logo.contentType, "image/png");
  assert.equal(logo.cid, "tdh-company-logo");
  assert.match(options.html ?? "", /src="cid:tdh-company-logo"/);
  assert.deepEqual(Buffer.from(String(logo.content), "base64"),
    await readFile(path.resolve(process.cwd(), "public", "product-images", "company.png")));
});
