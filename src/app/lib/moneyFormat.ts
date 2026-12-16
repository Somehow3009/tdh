const exactVndFormatter = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
const compactNumberFormatter = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });

export function formatVnd(value: number): string {
  return `${exactVndFormatter.format(Math.round(value))} ₫`;
}

export function formatCompactVnd(value: number): string {
  const amount = Math.round(value);
  const absoluteAmount = Math.abs(amount);
  if (absoluteAmount >= 1_000_000_000) return `${compactNumberFormatter.format(amount / 1_000_000_000)} tỷ ₫`;
  if (absoluteAmount >= 100_000_000) return `${compactNumberFormatter.format(amount / 1_000_000_000)} tỷ ₫`;
  if (absoluteAmount >= 1_000_000) return `${compactNumberFormatter.format(amount / 1_000_000)} triệu ₫`;
  return formatVnd(amount);
}

const digitWords = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];
const groupWords = ["", "nghìn", "triệu", "tỷ", "nghìn tỷ", "triệu tỷ", "tỷ tỷ"];

function readThreeDigits(value: number, includeHundreds: boolean): string {
  const hundreds = Math.floor(value / 100);
  const tens = Math.floor((value % 100) / 10);
  const units = value % 10;
  const words: string[] = [];

  if (hundreds > 0 || includeHundreds) words.push(`${digitWords[hundreds]} trăm`);
  if (tens > 1) {
    words.push(`${digitWords[tens]} mươi`);
    if (units === 1) words.push("mốt");
    else if (units === 4) words.push("tư");
    else if (units === 5) words.push("lăm");
    else if (units > 0) words.push(digitWords[units]);
  } else if (tens === 1) {
    words.push(units === 0 ? "mười" : `mười ${units === 5 ? "lăm" : digitWords[units]}`);
  } else if (units > 0) {
    if (hundreds > 0 || includeHundreds) words.push("lẻ");
    words.push(digitWords[units]);
  }

  return words.join(" ");
}

export function amountInVietnameseWords(value: number): string {
  if (!Number.isFinite(value)) return "Số tiền không hợp lệ";
  const roundedAmount = Math.round(Math.abs(value));
  if (roundedAmount === 0) return "Không đồng";

  const groups: number[] = [];
  let remainder = roundedAmount;
  while (remainder > 0) {
    groups.push(remainder % 1_000);
    remainder = Math.floor(remainder / 1_000);
  }

  const highestGroup = groups.length - 1;
  const words = groups
    .map((group, index) => group > 0
      ? `${readThreeDigits(group, index < highestGroup)}${groupWords[index] ? ` ${groupWords[index]}` : ""}`
      : "")
    .filter(Boolean)
    .reverse()
    .join(" ");

  return `${value < 0 ? "Âm " : ""}${words} đồng`;
}
