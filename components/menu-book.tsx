"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  CHAPTERS, MENU_BOOK_PAGES, MENU_BOOK_PDF, MENU_BOOK_PDF_SIZE, MENU_BOOK_SPREADS, pageAlt, pageFromHash,
  pageLabel, pageSrc, pageSrcSet, spreadOf, spreadPages, visibleChapters,
} from "../lib/menu-book";
import { withLocale, type Locale } from "../lib/i18n";

// The printed menu as a book: two pages with a page-turn on desktop, swipeable single pages on phones.
const PHONE = "(max-width: 899px)";
function subscribeMedia(onChange: () => void) {
  const mq = window.matchMedia(PHONE);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
const isPhone = () => window.matchMedia(PHONE).matches;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Leaf = { dir: 1 | -1; from: number; to: number; turning: boolean };

function PageImage({ page, locale, eager, sizes, onOpen }: { page: number; locale: Locale; eager?: boolean; sizes: string; onOpen?: (page: number) => void }) {
  // Plain <img>: the pages are pre-sized WebP files (760/1240 px) with their own srcset, and the 3D turn needs a simple element.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={pageSrc(page, "l")} srcSet={pageSrcSet(page)} sizes={sizes} alt={pageAlt(page, locale)} loading={eager ? "eager" : "lazy"} decoding="async"
    width={1240} height={1754} onClick={onOpen ? () => onOpen(page) : undefined} className={onOpen ? "mbook-zoomable" : undefined} />;
}

export function MenuBook({ locale }: { locale: Locale }) {
  const en = locale === "en";
  const phone = useSyncExternalStore(subscribeMedia, isPhone, () => false);
  const [spread, setSpread] = useState(0);
  const [current, setCurrent] = useState(1);
  const [leaf, setLeaf] = useState<Leaf | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const swipeStart = useRef<number | null>(null);

  const [left, right] = spreadPages(spread);
  const first = phone ? current : left, last = phone ? current : (right ?? left);
  const active = visibleChapters(first, last);

  const turn = useCallback((dir: 1 | -1) => {
    if (leaf) return;
    const to = spread + dir;
    if (to < 0 || to >= MENU_BOOK_SPREADS) return;
    if (reducedMotion()) { setSpread(to); return; }
    setLeaf({ dir, from: spread, to, turning: false });
  }, [leaf, spread]);

  // Start the 3D turn one frame after the leaf is drawn, so the transition runs.
  useEffect(() => {
    if (!leaf || leaf.turning) return;
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setLeaf(l => (l ? { ...l, turning: true } : l))));
    return () => cancelAnimationFrame(id);
  }, [leaf]);

  const finishTurn = useCallback((event: React.TransitionEvent) => {
    if (event.propertyName !== "transform" || !leaf) return;
    setSpread(leaf.to);
    setLeaf(null);
  }, [leaf]);

  const goPage = useCallback((page: number) => {
    if (isPhone()) {
      strip.current?.children[page - 1]?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", inline: "center", block: "nearest" });
      return;
    }
    const to = spreadOf(page);
    if (to === spread || leaf) return;
    if (Math.abs(to - spread) === 1) turn(to > spread ? 1 : -1);
    else setSpread(to);
  }, [spread, leaf, turn]);

  // Phone: the page in the middle of the strip is the current one.
  useEffect(() => {
    const root = strip.current;
    if (!root) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        const page = Number((entry.target as HTMLElement).dataset.page);
        setCurrent(page);
        setSpread(spreadOf(page));
      }
    }, { root, threshold: 0.6 });
    for (const figure of Array.from(root.children)) observer.observe(figure);
    return () => observer.disconnect();
  }, []);

  // #seite-7 in the address opens that page (QR codes, shared links).
  useEffect(() => {
    const apply = () => {
      const page = pageFromHash(window.location.hash);
      if (!page) return;
      if (isPhone()) strip.current?.children[page - 1]?.scrollIntoView({ behavior: "auto", inline: "center", block: "nearest" });
      else setSpread(spreadOf(page));
    };
    const id = requestAnimationFrame(apply);
    window.addEventListener("hashchange", apply);
    return () => { cancelAnimationFrame(id); window.removeEventListener("hashchange", apply); };
  }, []);

  // Preload the neighbouring spreads so turning feels instant.
  useEffect(() => {
    if (phone) return;
    for (const page of [left - 2, left - 1, left + 2, left + 3]) if (page >= 1 && page <= MENU_BOOK_PAGES) { const img = new Image(); img.src = pageSrc(page, "l"); }
  }, [left, phone]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (zoom !== null) { if (event.key === "Escape") setZoom(null); return; }
      if (event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
      if (event.key === "ArrowRight") { event.preventDefault(); if (isPhone()) goPage(Math.min(MENU_BOOK_PAGES, current + 1)); else turn(1); }
      if (event.key === "ArrowLeft") { event.preventDefault(); if (isPhone()) goPage(Math.max(1, current - 1)); else turn(-1); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [zoom, current, goPage, turn]);

  useEffect(() => { if (zoom !== null) closeButton.current?.focus(); }, [zoom]);

  // During a turn the pages underneath already show what is revealed.
  let baseLeft: number = left, baseRight: number | null = right, front = 0, back: number | null = null;
  if (leaf) {
    const [fl, fr] = spreadPages(leaf.from), [tl, tr] = spreadPages(leaf.to);
    if (leaf.dir > 0) { baseLeft = fl; baseRight = tr; front = fr ?? fl; back = tl; }
    else { baseLeft = tl; baseRight = fr; front = fl; back = tr; }
  }
  const sizes = "(max-width: 899px) 88vw, 590px";
  const open = (page: number) => { if (!leaf) setZoom(page); };

  return <div className="mbook">
    <div className="mbook-stage">
      <button type="button" className="mbook-nav" onClick={() => turn(-1)} disabled={spread === 0 || !!leaf} aria-label={en ? "Previous pages" : "Vorherige Seiten"}>‹</button>
      <div className="mbook-book" aria-live="polite"
        onPointerDown={e => { swipeStart.current = e.clientX; }}
        onPointerUp={e => { const start = swipeStart.current; swipeStart.current = null; if (start !== null && Math.abs(e.clientX - start) > 50) turn(e.clientX < start ? 1 : -1); }}>
        <div className="mbook-half mbook-left"><PageImage page={baseLeft} locale={locale} eager sizes={sizes} onOpen={open} /></div>
        {baseRight !== null && <div className="mbook-half mbook-right"><PageImage page={baseRight} locale={locale} eager sizes={sizes} onOpen={open} /></div>}
        {leaf && <div className={`mbook-leaf ${leaf.dir > 0 ? "mbook-fwd" : "mbook-back"}${leaf.turning ? " mbook-turn" : ""}`} onTransitionEnd={finishTurn}>
          <div className="mbook-face"><PageImage page={front} locale={locale} eager sizes={sizes} /></div>
          {back !== null && <div className="mbook-face mbook-rear"><PageImage page={back} locale={locale} eager sizes={sizes} /></div>}
        </div>}
      </div>
      <div className="mbook-strip" ref={strip} aria-label={en ? "Menu pages" : "Seiten der Speisekarte"}>
        {Array.from({ length: MENU_BOOK_PAGES }, (_, i) => <figure key={i} data-page={i + 1}><PageImage page={i + 1} locale={locale} eager={i < 2} sizes={sizes} onOpen={open} /></figure>)}
      </div>
      <button type="button" className="mbook-nav" onClick={() => turn(1)} disabled={spread === MENU_BOOK_SPREADS - 1 || !!leaf} aria-label={en ? "Next pages" : "Nächste Seiten"}>›</button>
    </div>

    <div className="mbook-bar">
      <span className="mbook-count" aria-live="polite">{pageLabel(first, last, locale)}</span>
      <a className="mbook-btn" href={MENU_BOOK_PDF} download>{en ? "Download PDF" : "PDF herunterladen"} ({MENU_BOOK_PDF_SIZE})</a>
      <a className="mbook-btn mbook-primary" href={withLocale("/reservieren", locale)}>{en ? "Reserve a table" : "Tisch reservieren"}</a>
    </div>
    <nav className="mbook-chips" aria-label={en ? "Chapters" : "Kapitel"}>
      {CHAPTERS.map((chapter, i) => <button type="button" key={chapter.page} className="mbook-chip" aria-current={active.includes(i) ? "true" : undefined} onClick={() => goPage(chapter.page)}>{chapter.title[locale]}</button>)}
    </nav>

    {zoom !== null && <div className="mbook-zoom" role="dialog" aria-modal="true" aria-label={pageAlt(zoom, locale)} onClick={e => { if (e.target === e.currentTarget) setZoom(null); }}>
      <button type="button" ref={closeButton} className="mbook-btn mbook-close" onClick={() => setZoom(null)}>{en ? "Close" : "Schließen"} ✕</button>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={pageSrc(zoom, "l")} alt={pageAlt(zoom, locale)} onClick={() => setZoom(null)} />
    </div>}
  </div>;
}
