import assert from "node:assert/strict";
import test from "node:test";
import { missingNotificationCandidates, type NotificationCandidate } from "../services/notificationPersistence";

const candidate = (eventKey: string): NotificationCandidate => ({
  eventKey,
  rfqId: "42",
  title: "RFQ cần xử lý",
  message: "Vui lòng kiểm tra hồ sơ.",
  severity: "warning",
  createdAt: "2026-12-14T00:00:00.000Z",
  priority: true,
});

test("notification persistence excludes events already stored for the recipient", () => {
  assert.deepEqual(
    missingNotificationCandidates([candidate("log:1"), candidate("log:2")], ["log:1"]),
    [candidate("log:2")],
  );
});

test("notification persistence deduplicates repeated event keys in one refresh", () => {
  assert.deepEqual(
    missingNotificationCandidates([candidate("log:1"), candidate("log:1")], []),
    [candidate("log:1")],
  );
});
