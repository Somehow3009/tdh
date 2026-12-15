"use client";

import { useEffect, useRef } from "react";

let nextDialogId = 0;
const dialogStack: number[] = [];

export function useEscapeKey(onClose: () => void, enabled = true): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!enabled) return;
    const dialogId = ++nextDialogId;
    dialogStack.push(dialogId);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || dialogStack[dialogStack.length - 1] !== dialogId) return;
      event.preventDefault();
      onCloseRef.current();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      const index = dialogStack.lastIndexOf(dialogId);
      if (index >= 0) dialogStack.splice(index, 1);
    };
  }, [enabled]);
}
