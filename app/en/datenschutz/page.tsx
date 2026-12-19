import type { Metadata } from 'next';
import { localeAlternates } from '../../../lib/seo';
import { Footer } from '../../../components/footer';
import { env } from 'cloudflare:workers';
import { getOperations } from '../../../lib/operations-config.ts';
import { displayPhone } from '../../../lib/guest-info';
import { CookieSettingsLink } from '../../../components/cookie-settings-link';


export const metadata: Metadata = {
  title: 'Privacy Policy',
  alternates: localeAlternates('/datenschutz', '/en/datenschutz', 'en'),
  description: 'Privacy policy of Bailamos Waldcafé',
};

export default async function PrivacyPolicy() {
  const phone = displayPhone((await getOperations(env.DB)).config.restaurant.contact.phone);
  return (
    <>
    <main className="min-h-screen bg-white px-5 py-12 sm:px-10">
      <div className="mx-auto max-w-3xl space-y-8">
        <h1 className="text-3xl font-bold">Privacy Policy</h1>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">1. Responsible Party</h2>
          <p>
            Responsible for data processing:<br />
            <span className="font-semibold">Shief Ullah</span><br />
            Anton-Saefkow-Allee 2A<br />
            14772 Brandenburg an der Havel<br />
            Email: info@bailamos-waldcafe.de<br />
            Phone: {phone}
          </p>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">2. Data Collected</h2>
          <p>We collect the following data:</p>
          <ul className="list-inside list-disc space-y-2">
            <li><strong>Reservations:</strong> Name, phone, email, date, time, number of guests</li>
            <li><strong>Contact inquiries:</strong> Name, email, message</li>
            <li><strong>Website usage (only with consent):</strong> shortened IP address, browser type, visited pages (Google Analytics 4) and the click id of an ad (Google Ads, Meta Pixel), see section 6</li>
            <li><strong>Necessary storage:</strong> your cookie choice in your browser’s local storage</li>
          </ul>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">3. Legal Basis & Purpose</h2>
          <p>We process your data based on:</p>
          <ul className="list-inside list-disc space-y-2">
            <li><strong>GDPR Art. 6 Para 1 b):</strong> Fulfillment of contracts (reservations)</li>
            <li><strong>GDPR Art. 6 Para 1 a):</strong> Your consent (newsletter, feedback email, marketing)</li>
            <li><strong>GDPR Art. 6 Para 1 f):</strong> Legitimate interests (website improvement, security)</li>
          </ul>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">4. Data Sharing</h2>
          <p>Your data will not be shared with third parties, except:</p>
          <ul className="list-inside list-disc space-y-2">
            <li>To Cloudflare for website operation and sending email</li>
            <li>To Telegram, to notify staff of online reservation requests (see section 5)</li>
            <li>To IONOS for our email mailbox (e.g. your replies)</li>
            <li>To Google (Google Tag Manager, Google Analytics, Google Ads) and Meta (Meta Pixel), only with your consent (see section 6)</li>
            <li>If legally required</li>
          </ul>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">5. Online Reservation Requests</h2>
          <p>
            If you request a reservation online, we store your name, phone number, email address, date, time and number of
            guests. Our staff receive a notification in the messenger Telegram with date, time, number of guests and reservation
            number. Name and phone number are not sent to Telegram; staff see them in the admin area. We process the request in our admin area and confirm or decline it. A reservation is
            binding once we have confirmed it. You receive an email; the personal link in it lets you view or cancel your request.
          </p>
          <p>
            <strong>Legal basis:</strong> Art. 6(1)(b) GDPR (steps prior to a contract, or performance of the contract).<br />
            <strong>Recipients:</strong> Telegram for staff notifications; Cloudflare for hosting and sending email.
            Telegram and Cloudflare may process data outside the EU.<br />
            <strong>Storage period:</strong> 3 months after the reservation date
          </p>
          <p>
            <strong>Feedback email after your visit (optional):</strong> If you tick the box when booking, we may send you an email after
            your visit asking for feedback or a Google review. Your reservation does not depend on this. We use your name, your email
            address, the date and status of your reservation and the language of the booking page. We also store when you gave consent,
            and the time and result of sending. The Google link in the email is optional; Google only processes your data once you open it.
          </p>
          <p>
            <strong>Legal basis:</strong> your consent, Art. 6(1)(a) GDPR and § 7(2) no. 2 UWG (German Unfair Competition Act).<br />
            <strong>Withdrawal:</strong> at any time with effect for the future, using the unsubscribe link in the email or by writing to
            info@bailamos-waldcafe.de.<br />
            <strong>Recipient:</strong> Cloudflare (hosting and sending email).<br />
            <strong>Storage period:</strong> name and email address in the reservation: 3 months after the reservation date. So that you are
            not contacted more than once and an unsubscribe stays in effect, we also keep a checksum (hash) of your email address, not the
            address itself, until you ask us to delete it or we stop sending feedback emails.
          </p>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">6. Cookies, Consent, Google Services and Meta Pixel</h2>
          <p>
            On your first visit a banner asks for your consent. Without consent (“Necessary only”) no Google or Meta service is loaded and nothing
            is stored on your device for analytics or advertising. Only your choice itself is stored (in your browser’s local storage,
            12 months) so the banner does not appear on every page. This storage is technically necessary (§ 25(2) no. 2 TDDDG).
          </p>
          <p>
            <strong>Google Tag Manager</strong> (Google Ireland Limited, Gordon House, Barrow Street, Dublin 4, Ireland): a tool that loads the
            Google services below. It is loaded only after you allow “Statistics” or “Marketing”. Your IP address is transmitted to Google.
          </p>
          <p>
            <strong>Google Analytics 4 (statistics):</strong> anonymised analysis of how pages are used, with a shortened IP address.
            Cookies: <code>_ga</code>, <code>_ga_*</code>, up to 2 years. Analytics data is deleted after 14 months.
          </p>
          <p>
            <strong>Google Ads (marketing):</strong> measures whether a reservation was completed after a click on one of our Google ads
            (conversion measurement). Google stores the ad’s click id for this (cookies <code>_gcl_au</code>, <code>_gcl_aw</code>, up to 90 days).
            We only send Google a random reservation number, the number of guests and a fixed value (€1), no name, email address or phone number. Until you consent, the click id is not
            stored; it is only carried in the address of the next page on our website so it can still be matched after a later consent.
          </p>
          <p>
            <strong>Meta Pixel (marketing):</strong> a service of Meta Platforms Ireland Limited, Merrion Road, Dublin 4, D04 X2K5, Ireland.
            It measures whether a reservation was completed after a click on one of our ads on Facebook or Instagram (event “Lead”) and
            lets Meta show our ads to suitable people. Meta stores cookies for this (<code>_fbp</code>, <code>_fbc</code>, up to 90 days) and
            may link the data to your Facebook or Instagram account. We only send the random reservation number, the number of guests and a
            fixed value (€1). We are jointly responsible with Meta for collecting and transmitting the data to Meta (Art. 26 GDPR); Meta alone
            is responsible for any further processing. Like Google’s, the click id of a Facebook ad (<code>fbclid</code>) is only carried in
            the address of the next page before consent. Meta’s privacy policy: https://www.facebook.com/privacy/policy
          </p>
          <p>
            <strong>Origin of the reservation:</strong> with a reservation we store how you found us (e.g. “Google ad”, “Facebook”, “direct”)
            and, if available, the campaign name, to see which advertising leads to reservations. Without consent this is kept only for the
            current visit (in memory or the page address); with marketing consent also for 30 days in your browser’s local storage.
          </p>
          <p>
            <strong>Legal basis:</strong> your consent, Art. 6(1)(a) GDPR and § 25(1) TDDDG. Google and Meta may transfer data to the USA; Google LLC
            and Meta Platforms, Inc. are certified under the EU-US Data Privacy Framework (adequacy decision of the EU Commission, Art. 45 GDPR). Google’s privacy
            policy: https://policies.google.com/privacy
          </p>
          <p>
            <strong>Withdrawal:</strong> you can withdraw or change your consent at any time with effect for the future:{' '}
            <CookieSettingsLink label="Open cookie settings" className="font-semibold underline" /> (also in the footer of every page).
            When you withdraw, we delete the Google and Meta cookies on this website.
          </p>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">7. Storage Duration</h2>
          <p>
            Reservation data: 3 months after the reservation date. After that, name, phone number, email address and notes are deleted; only date, time and number of guests are kept, without any personal reference, for our statistics.<br />
            Feedback email: see section 5<br />
            Contact inquiries: 6 months<br />
            Website analytics (Google Analytics): 14 months; cookies see section 6
          </p>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">8. Your Rights</h2>
          <p>You have the right to:</p>
          <ul className="list-inside list-disc space-y-2">
            <li><strong>Access:</strong> Know what data we store about you</li>
            <li><strong>Correction:</strong> Correct incorrect data</li>
            <li><strong>Deletion:</strong> Delete data (where legally applicable)</li>
            <li><strong>Restriction:</strong> Restrict processing</li>
            <li><strong>Portability:</strong> Receive data in structured format</li>
            <li><strong>Objection:</strong> Object to processing</li>
          </ul>
          <p className="mt-4">
            Contact us at info@bailamos-waldcafe.de to exercise these rights.
          </p>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">9. Complaint</h2>
          <p>
            You have the right to lodge a complaint with the competent data protection authority:
            <br />
            <strong>Brandenburg Commissioner for Data Protection and Access to Information</strong> (Die Landesbeauftragte für den Datenschutz und für das Recht auf Akteneinsicht Brandenburg)
            <br />
            Stahnsdorfer Damm 77<br />
            14532 Kleinmachnow, Germany<br />
            Phone: +49 33203 356-0<br />
            Email: poststelle@lda.brandenburg.de
          </p>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">10. SSL Encryption</h2>
          <p>
            This website uses SSL encryption (https://). Your data is transmitted encrypted.
          </p>
        </section>

        <div className="border-t border-gray-300 pt-6 text-sm text-gray-600">
          <p>Last updated: December 2026</p>
        </div>
      </div>
    </main>
    <Footer lang="en" />
    </>
  );
}
