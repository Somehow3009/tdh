const ictDateTime = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  dateStyle: "short",
  timeStyle: "short",
});

const ictDate = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  dateStyle: "short",
});

export function defaultIctDateRange(now: Date = new Date()): { startDate: string; endDate: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const year = Number(values.year);
  const month = Number(values.month);
  const day = Number(values.day);
  const startMonth = new Date(Date.UTC(year, month - 1 - 3, 1));
  const lastDayOfStartMonth = new Date(Date.UTC(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + 1, 0)).getUTCDate();
  const startDate = new Date(Date.UTC(startMonth.getUTCFullYear(), startMonth.getUTCMonth(), Math.min(day, lastDayOfStartMonth)));
  const endDate = new Date(Date.UTC(year, month - 1, day));
  return { startDate: startDate.toISOString().slice(0, 10), endDate: endDate.toISOString().slice(0, 10) };
}

export function formatIctDateTime(value: string | Date): string {
  return ictDateTime.format(value instanceof Date ? value : new Date(value));
}

export function formatIctDate(value: string | Date): string {
  return ictDate.format(value instanceof Date ? value : new Date(value));
}
