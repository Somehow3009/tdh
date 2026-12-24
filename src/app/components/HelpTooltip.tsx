"use client";

import { createPortal } from "react-dom";
import { useCallback, useEffect, useId, useRef, useState } from "react";

export default function HelpTooltip({ text, className = "" }: { text: string; className?: string }) {
  const tooltipId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tooltipRef = useRef<HTMLSpanElement>(null);
  const [mounted, setMounted] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number; placement: "top" | "bottom" } | null>(null);
  const open = hovered || focused || pinned;

  const updatePosition = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const tooltipWidth = Math.min(256, Math.max(120, window.innerWidth - 32));
    const center = Math.max(tooltipWidth / 2 + 16,
      Math.min(rect.left + rect.width / 2, window.innerWidth - tooltipWidth / 2 - 16));
    const placement = rect.top >= 136 ? "top" : "bottom";
    setPosition({ left: center, top: placement === "top" ? rect.top - 8 : rect.bottom + 8, placement });
  }, []);

  useEffect(() => { setMounted(true); }, []);
  useEffect(() => {
    if (!open) return;
    updatePosition();
    const reposition = () => updatePosition();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      setPinned(false);
      setHovered(false);
      setFocused(false);
      buttonRef.current?.blur();
    };
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || buttonRef.current?.contains(target) || tooltipRef.current?.contains(target)) return;
      setPinned(false);
    };
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    document.addEventListener("keydown", closeOnEscape, true);
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
      document.removeEventListener("keydown", closeOnEscape, true);
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
    };
  }, [open, updatePosition]);

  return <span className={`inline-flex align-middle ${className}`}>
    <button ref={buttonRef} type="button" aria-label="Xem giải thích" aria-describedby={open ? tooltipId : undefined} title={text}
      onMouseEnter={() => { updatePosition(); setHovered(true); }}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => { updatePosition(); setFocused(true); }}
      onBlur={() => setFocused(false)}
      onClick={() => { updatePosition(); setPinned((value) => !value); }}
      className="grid h-5 w-5 place-items-center rounded-full border border-slate-300 bg-white text-[11px] font-semibold leading-none text-slate-500 hover:border-slate-500 hover:text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-500">
      !
    </button>
    {mounted && open && position && createPortal(
      <span ref={tooltipRef} id={tooltipId} role="tooltip"
        style={{ left: position.left, top: position.top }}
        className={`pointer-events-none fixed z-[10000] w-64 max-w-[calc(100vw-2rem)] rounded-lg bg-slate-900 px-3 py-2 text-left text-xs font-normal leading-5 text-white shadow-lg ${position.placement === "top" ? "-translate-x-1/2 -translate-y-full" : "-translate-x-1/2"}`}>
        {text}
      </span>,
      document.body,
    )}
  </span>;
}
