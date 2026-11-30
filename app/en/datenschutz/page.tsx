import type { Metadata } from 'next';
import { localeAlternates } from '../../../lib/seo';
import { Footer } from '../../../components/footer';
import { env } from 'cloudflare:workers';
import { getOperations } from '../../../lib/operations-config.ts';
import { displayPhone } from '../../../lib/guest-info';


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
            <li><strong>Website usage:</strong> IP address, browser type, visited pages (via Google Analytics with anonymization)</li>
            <li><strong>Cookies:</strong> Functional cookies for user experience</li>
          </ul>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">3. Legal Basis & Purpose</h2>
          <p>We process your data based on:</p>
          <ul className="list-inside list-disc space-y-2">
            <li><strong>GDPR Art. 6 Para 1 b):</strong> Fulfillment of contracts (reservations)</li>
            <li><strong>GDPR Art. 6 Para 1 a):</strong> Your consent (newsletter, marketing)</li>
            <li><strong>GDPR Art. 6 Para 1 f):</strong> Legitimate interests (website improvement, security)</li>
          </ul>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">4. Data Sharing</h2>
          <p>Your data will not be shared with third parties, except:</p>
          <ul className="list-inside list-disc space-y-2">
            <li>To hosting providers (Cloudflare) for website operation</li>
            <li>To Telegram, to notify staff of online reservation requests (see section 5)</li>
            <li>To IONOS for sending email</li>
            <li>To Google Analytics (with anonymization)</li>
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
            <strong>Recipients:</strong> Telegram for staff notifications; IONOS for sending email; Cloudflare for hosting.
            Telegram may process data outside the EU.<br />
            <strong>Storage period:</strong> 3 months after the reservation date
          </p>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">6. Storage Duration</h2>
          <p>
            Reservation data: 3 months after the reservation date. After that, name, phone number, email address and notes are deleted; only date, time and number of guests are kept, without any personal reference, for our statistics.<br />
            Contact inquiries: 6 months<br />
            Website analytics: 14 months
          </p>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">7. Your Rights</h2>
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
          <h2 className="text-xl font-semibold">8. Complaint</h2>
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
          <h2 className="text-xl font-semibold">9. SSL Encryption</h2>
          <p>
            This website uses SSL encryption (https://). Your data is transmitted encrypted.
          </p>
        </section>

        <div className="border-t border-gray-300 pt-6 text-sm text-gray-600">
          <p>Last updated: October 2026</p>
        </div>
      </div>
    </main>
    <Footer lang="en" />
    </>
  );
}
