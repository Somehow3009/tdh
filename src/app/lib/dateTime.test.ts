import assert from "node:assert/strict";
import test from "node:test";
import { defaultIctDateRange } from "./dateTime";

test("uses the current ICT date and the matching date three calendar months earlier", () => {
  assert.deepEqual(defaultIctDateRange(new Date("2026-12-15T10:23:00.000Z")), {
    startDate: "2026-09-15",
    endDate: "2026-12-15",
  });
});

test("clamps the three-month start date to the last day of shorter months", () => {
  assert.deepEqual(defaultIctDateRange(new Date("2026-05-31T10:23:00.000Z")), {
    startDate: "2026-02-28",
    endDate: "2026-05-31",
  });
});
