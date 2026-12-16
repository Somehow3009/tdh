"use client";

import { useId, useState } from "react";
import { amountInVietnameseWords, formatCompactVnd, formatVnd } from "../lib/moneyFormat";

export default function MoneyDisclosure({ value, className = "" }: { value: number; className?: string }) {
  const [expanded, setExpanded] = useState(false);
  const amountId = `money-amount-${useId()}`;
  const spokenAmount = amountInVietnameseWords(value);
  return <div className={className}>
    <button
      type="button"
      aria-expanded={expanded}
      aria-controls={amountId}
      aria-label={expanded ? `Thu gọn số tiền · Bằng chữ: ${spokenAmount}` : `Hiển thị số tiền chính xác · Bằng chữ: ${spokenAmount}`}
      title={expanded ? `Thu gọn số tiền · Bằng chữ: ${spokenAmount}` : `Bấm để xem số tiền chính xác · Bằng chữ: ${spokenAmount}`}
      onClick={() => setExpanded((current) => !current)}
      className="cursor-pointer rounded text-left tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tdh-600"
    >
      <span id={amountId}>{expanded ? formatVnd(value) : formatCompactVnd(value)}</span>
    </button>
  </div>;
}
