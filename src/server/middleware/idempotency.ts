import { createHash } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type { AuthenticatedRequest } from "./auth";

export type IdempotentResponse = { statusCode: number; body: unknown };
type PendingEntry = {
  fingerprint: string;
  expiresAt: number;
  response?: IdempotentResponse;
  promise: Promise<IdempotentResponse>;
  resolve: (result: IdempotentResponse) => void;
};

export type IdempotencyClaim =
  | { kind: "NEW"; complete: (response: IdempotentResponse, cache?: boolean) => void; abandon: () => void }
  | { kind: "REPLAY"; response: IdempotentResponse }
  | { kind: "IN_FLIGHT"; response: Promise<IdempotentResponse> }
  | { kind: "CONFLICT" };

export class IdempotencyRegistry {
  private readonly entries = new Map<string, PendingEntry>();
  constructor(private readonly ttlMs = 60_000, private readonly now: () => number = Date.now) {}

  claim(scope: string, key: string, fingerprint: string): IdempotencyClaim {
    this.prune();
    const mapKey = `${scope}:${key}`;
    const previous = this.entries.get(mapKey);
    if (previous) {
      if (previous.fingerprint !== fingerprint) return { kind: "CONFLICT" };
      return previous.response ? { kind: "REPLAY", response: previous.response } : { kind: "IN_FLIGHT", response: previous.promise };
    }
    let resolve!: (result: IdempotentResponse) => void;
    const promise = new Promise<IdempotentResponse>((done) => { resolve = done; });
    const entry: PendingEntry = { fingerprint, expiresAt: Number.POSITIVE_INFINITY, promise, resolve };
    this.entries.set(mapKey, entry);
    return {
      kind: "NEW",
      complete: (result, cache = true) => {
        if (cache) {
          entry.response = result;
          entry.expiresAt = this.now() + this.ttlMs;
        } else if (this.entries.get(mapKey) === entry) this.entries.delete(mapKey);
        entry.resolve(result);
      },
      abandon: () => {
        if (this.entries.get(mapKey) === entry) this.entries.delete(mapKey);
        entry.resolve({ statusCode: 503, body: { error: "Original request did not complete" } });
      },
    };
  }

  private prune(): void {
    const now = this.now();
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) {
        this.entries.delete(key);
        if (!entry.response) entry.resolve({ statusCode: 503, body: { error: "Original request expired" } });
      }
    }
  }
}

const registry = new IdempotencyRegistry();

function stableSerialize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, child]) => `${JSON.stringify(key)}:${stableSerialize(child)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function replay(response: Response, result: IdempotentResponse): void {
  response.setHeader("Idempotency-Replayed", "true");
  response.status(result.statusCode).json(result.body);
}

/** Optional during rollout for backwards-compatible clients; identical keyed requests are coalesced for 60 seconds. */
export function idempotencyKey(registryOverride = registry) {
  return async (request: Request, response: Response, next: NextFunction): Promise<void> => {
    const authenticated = request as AuthenticatedRequest;
    const bodyKey = request.body && typeof request.body.clientRequestId === "string" ? request.body.clientRequestId : "";
    const key = request.header("x-idempotency-key")?.trim() || bodyKey.trim();
    if (!key) { next(); return; }
    if (key.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(key)) {
      response.status(400).json({ error: "Invalid idempotency key" }); return;
    }
    const bodyFingerprint = createHash("sha256").update(stableSerialize(request.body)).digest("hex");
    const scope = `${authenticated.auth?.userId ?? "anonymous"}:${request.method}:${request.baseUrl}${request.path}`;
    const claim = registryOverride.claim(scope, key, bodyFingerprint);
    if (claim.kind === "CONFLICT") { response.status(409).json({ error: "Idempotency key was already used with a different request" }); return; }
    if (claim.kind === "REPLAY") { replay(response, claim.response); return; }
    if (claim.kind === "IN_FLIGHT") { replay(response, await claim.response); return; }

    let captured: unknown;
    let capturedJson = false;
    const originalJson = response.json.bind(response);
    response.json = ((body: unknown) => {
      captured = body;
      capturedJson = true;
      claim.complete({ statusCode: response.statusCode, body }, response.statusCode >= 200 && response.statusCode < 300);
      return originalJson(body);
    }) as Response["json"];
    response.once("finish", () => {
      if (response.statusCode >= 200 && response.statusCode < 300 && capturedJson) return;
      claim.abandon();
    });
    response.once("close", () => { if (!response.writableFinished) claim.abandon(); });
    next();
  };
}
