"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { captureAttribution, decorateInternalLink } from "../lib/attribution-store";

// Notes where the visitor came from (ad, search, referral) on every page, so the reservation can carry it.
// Without cookie consent the source is not stored on the device; internal links carry it in the URL instead.
export function AttributionCapture() {
  const pathname = usePathname();
  const search = useSearchParams();
  useEffect(() => { captureAttribution(window); }, [pathname, search]);
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      const decorated = decorateInternalLink(window, link.href);
      if (decorated !== link.href) link.href = decorated;
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
