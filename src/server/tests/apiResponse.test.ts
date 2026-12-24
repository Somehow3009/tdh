import assert from "node:assert/strict";
import test from "node:test";
import { readApiJson } from "../../app/lib/apiResponse";

test("reads JSON responses and reports empty or malformed bodies with HTTP status", async () => {
  const payload = await readApiJson<{ value: number }>(new Response('{"value":7}', {
    status: 200, headers: { "content-type": "application/json" },
  }));
  assert.deepEqual(payload, { value: 7 });

  await assert.rejects(
    readApiJson(new Response("", { status: 502, headers: { "content-type": "application/json" } })),
    /nội dung rỗng \(HTTP 502\)/,
  );
  await assert.rejects(
    readApiJson(new Response("{", { status: 500, headers: { "content-type": "application/json" } })),
    /JSON không hợp lệ \(HTTP 500\)/,
  );
  await assert.rejects(
    readApiJson(new Response("<html/>", { status: 503, headers: { "content-type": "text/html" } })),
    /không phải JSON \(HTTP 503\)/,
  );
});
