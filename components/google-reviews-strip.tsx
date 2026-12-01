// Compact Google reviews for the homepage: one summary line and up to three small review cards.
// Side by side on wide screens, swipeable on phones. No autoplay and no controls: calm social proof.
// Reviews are shown as Google returns them (order and text unchanged, plain text only).
import { Star } from "lucide-react";
import type { GoogleReview, GoogleReviewSummary } from "../lib/google-reviews";

const MAX_CARDS = 3;
const LONG_TEXT = 170; // roughly four lines on a card; longer ones get a "Weiterlesen" link to Google
const GOLD = "#c68a3b";
const FOCUS = "rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c68a3b] focus-visible:ring-offset-2 focus-visible:ring-offset-[#f4ead8]";

function Stars({ value, size }: { value: number; size: number }) {
  const filled = Math.round(value);
  return (
    <span className="inline-flex gap-0.5" aria-hidden="true">
      {Array.from({ length: 5 }, (_, i) => <Star key={i} size={size} className={i < filled ? "fill-current" : "opacity-25"} style={{ color: GOLD }} />)}
    </span>
  );
}

function ReviewCard({ review, mapsUrl, locale }: { review: GoogleReview; mapsUrl: string; locale: "de" | "en" }) {
  const L = (de: string, en: string) => (locale === "en" ? en : de);
  return (
    <figure className="m-0 flex w-[82%] max-w-sm shrink-0 snap-start flex-col rounded-2xl border border-[#10261e]/10 bg-[#fbf6ec] p-5 sm:w-auto sm:max-w-none">
      <div className="flex items-center gap-2"><Stars value={review.rating} size={14} /><span className="sr-only">{review.rating} {L("von 5 Sternen", "out of 5 stars")}</span></div>
      <blockquote className="m-0 mt-3 flex-1">
        <p className="line-clamp-4 text-[15px] leading-6 text-[#10261e]/85">{review.text}</p>
        {review.text.length > LONG_TEXT && <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className={`mt-1 inline-block text-sm font-semibold text-[#10261e] underline underline-offset-4 ${FOCUS}`}>{L("Weiterlesen", "Read more")}</a>}
      </blockquote>
      <figcaption className="mt-4 flex items-center gap-2.5 text-sm">
        {review.photoUrl
          // eslint-disable-next-line @next/next/no-img-element -- tiny Google profile photo, external host
          ? <img src={review.photoUrl} alt="" referrerPolicy="no-referrer" loading="lazy" width={28} height={28} className="h-7 w-7 rounded-full object-cover" />
          : <span aria-hidden="true" className="grid h-7 w-7 place-items-center rounded-full bg-[#10261e] text-xs font-semibold text-[#fbf6ec]">{review.author.slice(0, 1)}</span>}
        <span className="min-w-0"><span className="block truncate font-semibold">{review.author}</span><span className="block text-xs text-[#10261e]/60">{review.relativeTime}</span></span>
      </figcaption>
    </figure>
  );
}

export function GoogleReviewsStrip({ summary, locale }: { summary: GoogleReviewSummary; locale: "de" | "en" }) {
  const L = (de: string, en: string) => (locale === "en" ? en : de);
  const reviews = summary.reviews.filter((review) => review.text).slice(0, MAX_CARDS);
  const rating = summary.rating.toLocaleString(locale === "en" ? "en-US" : "de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="inline-flex items-center gap-2"><Stars value={summary.rating} size={16} /><span className="text-base font-semibold">{rating}</span></span>
        <span className="text-[#10261e]/65">{summary.count} {L("Google-Bewertungen", "Google reviews")}</span>
        <a href={summary.mapsUrl} target="_blank" rel="noopener noreferrer" className={`font-semibold underline underline-offset-4 ${FOCUS}`}>{L("Alle ansehen", "See all")} →</a>
        <a href={summary.writeUrl} target="_blank" rel="noopener noreferrer" className={`text-[#10261e]/65 underline underline-offset-4 hover:text-[#10261e] ${FOCUS}`}>{L("Bewertung schreiben", "Write a review")}</a>
      </div>
      <div className="story-rail -mx-5 mt-5 flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 sm:pb-0">
        {reviews.map((review, index) => <ReviewCard key={`${index}-${review.author}`} review={review} mapsUrl={summary.mapsUrl} locale={locale} />)}
      </div>
    </div>
  );
}
