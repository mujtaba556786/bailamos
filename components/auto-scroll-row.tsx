"use client";
// Horizontal row that moves one card on every few seconds and starts over after the last one.
// Stops while hovered, touched or focused, never moves with "reduce motion", and has a small pause button
// (moving content needs a way to stop it). Swiping and normal scrolling keep working.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pause, Play } from "lucide-react";

const INTERVAL_MS = 5000;

export function AutoScrollRow({ children, pauseLabel, playLabel }: { children: ReactNode; pauseLabel: string; playLabel: string }) {
  const row = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (paused || holding || reduced) return;
    const timer = window.setInterval(() => {
      const element = row.current;
      if (!element || document.hidden) return;
      const card = element.firstElementChild as HTMLElement | null;
      const step = card ? card.offsetWidth + parseFloat(getComputedStyle(element).columnGap || "16") : element.clientWidth;
      const atEnd = element.scrollLeft + element.clientWidth >= element.scrollWidth - 4;
      element.scrollTo({ left: atEnd ? 0 : element.scrollLeft + step, behavior: "smooth" });
    }, INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [paused, holding, reduced]);

  return (
    <div className="relative">
      <div
        ref={row}
        onMouseEnter={() => setHolding(true)}
        onMouseLeave={() => setHolding(false)}
        onTouchStart={() => setHolding(true)}
        onTouchEnd={() => window.setTimeout(() => setHolding(false), 4000)}
        onFocusCapture={() => setHolding(true)}
        onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setHolding(false); }}
        className="story-rail -mx-5 flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-px-5 px-5 pb-2 sm:mx-0 sm:scroll-px-0 sm:px-0"
      >
        {children}
      </div>
      {!reduced && (
        <button type="button" onClick={() => setPaused((value) => !value)} aria-label={paused ? playLabel : pauseLabel} className="absolute -top-11 right-0 grid h-8 w-8 place-items-center rounded-full border border-[#10261e]/20 text-[#10261e]/70 transition hover:bg-[#10261e] hover:text-[#fbf6ec] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c68a3b]">
          {paused ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
        </button>
      )}
    </div>
  );
}
