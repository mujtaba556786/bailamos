"use client";
// Google reviews carousel for the homepage intro. One review per slide, auto-advance, pause on hover/focus,
// swipe on touch, arrow keys, no autoplay for reduced motion. Review text is rendered as plain text.
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play, Star } from "lucide-react";
import type { GoogleReviewSummary } from "../lib/google-reviews";

const INTERVAL_MS = 6000;
const LONG_TEXT = 150; // longer reviews (more than about 3 lines) get a "Weiterlesen" link to Google
const GOLD = "#c68a3b"; // darker than the eyebrow gold so it stays visible on cream

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" width="28" height="28" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

function Stars({ value, size = 15 }: { value: number; size?: number }) {
  const filled = Math.round(value);
  return (
    <span className="inline-flex gap-0.5" aria-hidden="true">
      {Array.from({ length: 5 }, (_, i) => (
        <Star key={i} size={size} className={i < filled ? "fill-current" : "opacity-25"} style={{ color: GOLD }} />
      ))}
    </span>
  );
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c68a3b] focus-visible:ring-offset-2 focus-visible:ring-offset-[#fbf6ec]";
const CONTROL = `grid h-10 w-10 place-items-center rounded-full border border-[#10261e]/20 text-[#10261e] transition hover:bg-[#10261e] hover:text-[#fbf6ec] disabled:opacity-40 ${FOCUS}`;

export function GoogleReviewsCard({ summary, fallbackUrl, locale }: { summary: GoogleReviewSummary | null; fallbackUrl: string; locale: "de" | "en" }) {
  const L = (de: string, en: string) => (locale === "en" ? en : de);
  const reviews = summary?.reviews ?? [];
  const count = reviews.length;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const touchStart = useRef<number | null>(null);

  const go = useCallback((next: number) => {
    if (!count) return;
    setIndex(((next % count) + count) % count);
  }, [count]);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  // A hidden tab pauses the rotation, so nobody comes back to a review they never saw.
  useEffect(() => {
    const update = () => setHidden(document.visibilityState === "hidden");
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  const autoplay = count > 1 && !paused && !hovering && !hidden && !reducedMotion;
  useEffect(() => {
    if (!autoplay) return;
    const timer = window.setTimeout(() => go(index + 1), INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [autoplay, index, go]);

  // Fallback: no API data, or no reviews. One slim line, never an empty card.
  if (!count) {
    return (
      <a href={summary?.mapsUrl || fallbackUrl} target="_blank" rel="noopener noreferrer" className={`flex items-center justify-between gap-4 rounded-full bg-[#fbf6ec] px-6 py-4 font-semibold text-[#10261e] shadow-sm ring-1 ring-[#10261e]/10 ${FOCUS}`}>
        <span className="flex items-center gap-3">
          <GoogleMark />
          {summary && <span className="tabular-nums">{summary.rating.toLocaleString(locale === "en" ? "en-US" : "de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</span>}
          <span>{L("Auf Google ansehen", "View on Google")}</span>
        </span>
        <ArrowRight size={17} aria-hidden="true" />
      </a>
    );
  }

  const ratingText = summary!.rating.toLocaleString(locale === "en" ? "en-US" : "de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  return (
    <section
      role="region"
      aria-roledescription="carousel"
      aria-label={L("Google-Bewertungen", "Google reviews")}
      className="rounded-[2rem] bg-[#fbf6ec] p-6 text-[#10261e] shadow-[0_18px_44px_-24px_rgba(16,38,30,.35)] ring-1 ring-[#10261e]/10 sm:p-8"
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      onFocusCapture={() => setHovering(true)}
      onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setHovering(false); }}
      onKeyDown={(event) => { if (event.key === "ArrowLeft") go(index - 1); if (event.key === "ArrowRight") go(index + 1); }}
      onTouchStart={(event) => { touchStart.current = event.touches[0].clientX; }}
      onTouchEnd={(event) => {
        if (touchStart.current === null) return;
        const delta = event.changedTouches[0].clientX - touchStart.current;
        touchStart.current = null;
        if (Math.abs(delta) > 45) go(index + (delta < 0 ? 1 : -1));
      }}
    >
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <GoogleMark />
          <div>
            <p className="font-display text-4xl leading-none tabular-nums">{ratingText}</p>
            <div className="mt-1.5 flex items-center gap-2"><Stars value={summary!.rating} /></div>
          </div>
        </div>
        <p className="text-sm text-[#10261e]/70">{summary!.count} {L("Google-Bewertungen", "Google reviews")}</p>
      </header>

      {/* Slides share one grid cell, so the card keeps the height of its tallest review and nothing jumps.
          Text is capped at 3 lines and shorter reviews sit centred, so there is no large gap under them. */}
      <div aria-live={autoplay ? "off" : "polite"} className="mt-5 grid">
        {reviews.map((review, position) => {
          const active = position === index;
          const long = review.text.length > LONG_TEXT;
          return (
            <div
              key={`${position}-${review.author}`}
              role="group"
              aria-roledescription="slide"
              aria-label={`${L("Bewertung", "Review")} ${position + 1} ${L("von", "of")} ${count}`}
              aria-hidden={!active}
              className={`col-start-1 row-start-1 flex flex-col justify-center transition-opacity duration-300 ease-out motion-reduce:transition-none ${active ? "opacity-100" : "pointer-events-none invisible opacity-0"}`}
            >
              <span aria-hidden="true" className="font-display block h-7 text-5xl leading-none" style={{ color: GOLD }}>“</span>
              {review.text && (
                <p className="font-display line-clamp-3 text-[1.05rem] leading-relaxed sm:text-lg">{review.text}</p>
              )}
              {review.text && long && (
                <a href={summary!.mapsUrl} target="_blank" rel="noopener noreferrer" tabIndex={active ? 0 : -1} className={`mt-2 inline-block rounded-sm text-sm font-semibold underline underline-offset-4 ${FOCUS}`}>
                  {L("Weiterlesen", "Read more")}
                </a>
              )}
              <div className="mt-4 flex items-center gap-3">
                {review.photoUrl ? (
                  <img src={review.photoUrl} alt="" referrerPolicy="no-referrer" loading="lazy" className="h-10 w-10 rounded-full object-cover" />
                ) : (
                  <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-full bg-[#10261e] text-sm font-semibold text-[#fbf6ec]">{review.author.slice(0, 1)}</span>
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">
                    {review.authorUrl ? <a href={review.authorUrl} target="_blank" rel="noopener noreferrer" tabIndex={active ? 0 : -1} className={`rounded-sm hover:underline ${FOCUS}`}>{review.author}</a> : review.author}
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[#10261e]/65">
                    <Stars value={review.rating} size={12} />
                    <span>{review.relativeTime}</span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-6 flex items-center justify-between gap-4 border-t border-[#10261e]/10 pt-4">
        <div className="flex items-center gap-2" role="group" aria-label={L("Bewertungen auswählen", "Choose review")}>
          {reviews.map((_, position) => (
            <button
              key={position}
              type="button"
              onClick={() => go(position)}
              aria-label={`${L("Bewertung", "Review")} ${position + 1} ${L("von", "of")} ${count}`}
              aria-current={position === index}
              className={`h-2 rounded-full transition-all ${FOCUS} ${position === index ? "w-7 bg-[#10261e]" : "w-2 bg-[#10261e]/25 hover:bg-[#10261e]/50"}`}
            />
          ))}
        </div>
        {count > 1 && (
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setPaused((value) => !value)} aria-label={paused ? L("Automatisch weiter", "Resume automatic rotation") : L("Automatisch pausieren", "Pause automatic rotation")} className={CONTROL}>
              {paused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
            </button>
            <button type="button" onClick={() => go(index - 1)} aria-label={L("Vorherige Bewertung", "Previous review")} className={CONTROL}><ChevronLeft size={18} aria-hidden="true" /></button>
            <button type="button" onClick={() => go(index + 1)} aria-label={L("Nächste Bewertung", "Next review")} className={CONTROL}><ChevronRight size={18} aria-hidden="true" /></button>
          </div>
        )}
      </div>

      <footer className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <a href={summary!.mapsUrl} target="_blank" rel="noopener noreferrer" className={`rounded-sm font-semibold underline underline-offset-4 ${FOCUS}`}>{L("Alle Bewertungen auf Google", "All reviews on Google")} →</a>
        <a href={summary!.writeUrl} target="_blank" rel="noopener noreferrer" className={`inline-flex min-h-9 items-center rounded-full border border-[#10261e]/30 px-4 font-semibold transition hover:bg-[#10261e] hover:text-[#fbf6ec] ${FOCUS}`}>{L("Bewertung schreiben", "Write a review")}</a>
      </footer>
    </section>
  );
}
