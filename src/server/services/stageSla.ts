export const STAGE_SLA_HOURS = 12;
export const GLOBAL_SLA_HOURS = 48;
export const ESTIMATE_SLA_MINUTES = 15;
export const ESTIMATE_SLA_WARNING_MINUTES = 5;

export type StageSlaStatus = "GREEN" | "YELLOW" | "RED" | "COMPLETE";
export type EstimateSlaStatus = "GREEN" | "YELLOW" | "RED";

export function estimateSlaDeadlineFrom(start: Date, minutes = ESTIMATE_SLA_MINUTES): Date {
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(minutes) || minutes <= 0) throw new RangeError("Estimate SLA inputs must be valid");
  return new Date(start.getTime() + minutes * 60_000);
}

export function getEstimateSlaStatus(deadline: Date | null | undefined, now = new Date()): EstimateSlaStatus {
  if (!deadline || !Number.isFinite(deadline.getTime())) return "RED";
  const remainingMs = deadline.getTime() - now.getTime();
  if (remainingMs <= 0) return "RED";
  return remainingMs <= ESTIMATE_SLA_WARNING_MINUTES * 60_000 ? "YELLOW" : "GREEN";
}

export function stageDeadlineFrom(start: Date, hours = STAGE_SLA_HOURS): Date {
  return new Date(start.getTime() + hours * 60 * 60 * 1000);
}

export function getStageSlaStatus(deadline: Date | null | undefined, now = new Date(), completed = false): StageSlaStatus {
  if (completed || !deadline) return "COMPLETE";
  const remainingMs = deadline.getTime() - now.getTime();
  if (remainingMs <= 0) return "RED";
  if (remainingMs < STAGE_SLA_HOURS * 60 * 60 * 1000) return "YELLOW";
  return "GREEN";
}

export function durationMinutes(from: Date, to: Date): number {
  return Math.max(0, Math.round((to.getTime() - from.getTime()) / 60_000));
}

export function formatElapsedMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  return `${hours}h ${remaining}m`;
}
