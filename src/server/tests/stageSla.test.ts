import assert from "node:assert/strict";
import test from "node:test";
import {
  ESTIMATE_SLA_MINUTES,
  ESTIMATE_SLA_WARNING_MINUTES,
  estimateSlaDeadlineFrom,
  getEstimateSlaStatus,
} from "../services/stageSla";

test("server estimate SLA deadline is 15 minutes from creation", () => {
  const start = new Date("2026-11-25T12:00:00.000Z");
  assert.equal(ESTIMATE_SLA_MINUTES, 15);
  assert.equal(estimateSlaDeadlineFrom(start).toISOString(), "2026-11-25T12:15:00.000Z");
});

test("estimate SLA status turns yellow at five minutes remaining and red at deadline", () => {
  const start = new Date("2026-11-25T12:00:00.000Z");
  const deadline = estimateSlaDeadlineFrom(start);
  assert.equal(ESTIMATE_SLA_WARNING_MINUTES, 5);
  assert.equal(getEstimateSlaStatus(deadline, new Date("2026-11-25T12:09:59.999Z")), "GREEN");
  assert.equal(getEstimateSlaStatus(deadline, new Date("2026-11-25T12:10:00.000Z")), "YELLOW");
  assert.equal(getEstimateSlaStatus(deadline, deadline), "RED");
  assert.equal(getEstimateSlaStatus(null, start), "RED");
});
