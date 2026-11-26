const ictDateTime = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  dateStyle: "short",
  timeStyle: "short",
});

const ictDate = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  dateStyle: "short",
});

export function formatIctDateTime(value: string | Date): string {
  return ictDateTime.format(value instanceof Date ? value : new Date(value));
}

export function formatIctDate(value: string | Date): string {
  return ictDate.format(value instanceof Date ? value : new Date(value));
}
