import type { Metadata } from 'next';
import { localeAlternates } from '../../lib/seo';
import { Footer } from '../../components/footer';
import { env } from 'cloudflare:workers';
import { getOperations } from '../../lib/operations-config.ts';
import { displayPhone } from '../../lib/guest-info';


export const metadata: Metadata = {
  title: 'Datenschutz',
  alternates: localeAlternates('/datenschutz', '/en/datenschutz', 'de'),
  description: 'Datenschutzerklärung von Bailamos Waldcafé',
};

export default async function Datenschutz() {
  const phone = displayPhone((await getOperations(env.DB)).config.restaurant.contact.phone);
  return (
    <>
    <main className="min-h-screen bg-white px-5 py-12 sm:px-10">
      <div className="mx-auto max-w-3xl space-y-8">
        <h1 className="text-3xl font-bold">Datenschutzerklärung</h1>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">1. Verantwortlicher</h2>
          <p>
            Verantwortlich für die Datenverarbeitung:<br />
            <span className="font-semibold">Shief Ullah</span><br />
            Anton-Saefkow-Allee 2A<br />
            14772 Brandenburg an der Havel<br />
            E-Mail: info@bailamos-waldcafe.de<br />
            Telefon: {phone}
          </p>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">2. Erhobene Daten</h2>
          <p>Wir erheben folgende Daten:</p>
          <ul className="list-inside list-disc space-y-2">
            <li><strong>Reservierungen:</strong> Name, Telefon, E-Mail, Datum, Uhrzeit, Personenanzahl</li>
            <li><strong>Kontaktanfragen:</strong> Name, E-Mail, Nachrichtentext</li>
            <li><strong>Website-Nutzung:</strong> IP-Adresse, Browser-Typ, Seiten die besucht wurden (via Google Analytics mit Anonymisierung)</li>
            <li><strong>Cookies:</strong> Funktionale Cookies für Nutzungserlebnis</li>
          </ul>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">3. Rechtsgrundlage & Zweck</h2>
          <p>
            Wir verarbeiten Ihre Daten basierend auf:
          </p>
          <ul className="list-inside list-disc space-y-2">
            <li><strong>DSGVO Art. 6 Abs. 1 b):</strong> Erfüllung von Verträgen (Reservierungen)</li>
            <li><strong>DSGVO Art. 6 Abs. 1 a):</strong> Ihre Einwilligung (Newsletter, Marketing)</li>
            <li><strong>DSGVO Art. 6 Abs. 1 f):</strong> Berechtigte Interessen (Website-Verbesserung, Sicherheit)</li>
          </ul>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">4. Datenweitergabe</h2>
          <p>
            Ihre Daten werden nicht an Dritte weitergegeben, außer:
          </p>
          <ul className="list-inside list-disc space-y-2">
            <li>An Hosting-Provider (Cloudflare) für Website-Betrieb</li>
            <li>An Telegram, für die Benachrichtigung der Mitarbeitenden über Online-Reservierungsanfragen (siehe Abschnitt 5)</li>
            <li>An IONOS für den E-Mail-Versand</li>
            <li>An Google Analytics (mit Anonymisierung)</li>
            <li>Wenn gesetzlich verpflichtet</li>
          </ul>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">5. Online-Reservierungsanfragen</h2>
          <p>
            Wenn Sie online eine Reservierung anfragen, speichern wir Ihren Namen, Ihre Telefonnummer, Ihre E-Mail-Adresse,
            Datum, Uhrzeit und Personenzahl. Unsere Mitarbeitenden erhalten eine Benachrichtigung im Messenger Telegram mit
            Datum, Uhrzeit, Personenzahl und Reservierungsnummer. Name und Telefonnummer werden nicht an Telegram übermittelt;
            die Mitarbeitenden sehen sie im Verwaltungsbereich. Wir bearbeiten die Anfrage in unserem
            Verwaltungsbereich und bestätigen oder lehnen sie ab. Eine Reservierung ist verbindlich, sobald wir sie bestätigt
            haben. Sie erhalten dazu eine E-Mail; über den darin enthaltenen persönlichen Link können Sie Ihre Anfrage einsehen
            oder stornieren.
          </p>
          <p>
            <strong>Rechtsgrundlage:</strong> Art. 6 Abs. 1 lit. b DSGVO (Durchführung vorvertraglicher Maßnahmen bzw. des Vertrags).<br />
            <strong>Empfänger:</strong> Telegram für die Mitarbeiter-Benachrichtigung; E-Mail-Versand über IONOS; Hosting über Cloudflare.
            Bei Telegram kann eine Verarbeitung außerhalb der EU stattfinden.<br />
            <strong>Speicherdauer:</strong> 3 Monate nach dem Reservierungsdatum
          </p>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">6. Speicherdauer</h2>
          <p>
            Reservierungsdaten: 3 Monate nach dem Reservierungsdatum. Danach werden Name, Telefonnummer, E-Mail-Adresse und Anmerkungen gelöscht; nur Datum, Uhrzeit und Personenzahl bleiben ohne Personenbezug für unsere Statistik erhalten.<br />
            Kontaktanfragen: 6 Monate<br />
            Website-Analyse: 14 Monate
          </p>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">7. Ihre Rechte</h2>
          <p>Sie haben das Recht auf:</p>
          <ul className="list-inside list-disc space-y-2">
            <li><strong>Auskunft:</strong> Welche Daten wir über Sie gespeichert haben</li>
            <li><strong>Berichtigung:</strong> Falsche Daten korrigieren</li>
            <li><strong>Löschung:</strong> Daten löschen (sofern gesetzlich möglich)</li>
            <li><strong>Einschränkung:</strong> Verarbeitung einschränken</li>
            <li><strong>Portabilität:</strong> Daten in strukturiertem Format erhalten</li>
            <li><strong>Widerspruch:</strong> Verarbeitung widersprechen</li>
          </ul>
          <p className="mt-4">
            Kontaktieren Sie uns unter info@bailamos-waldcafe.de, um diese Rechte auszuüben.
          </p>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">8. Beschwerde</h2>
          <p>
            Sie haben das Recht, sich bei der zuständigen Datenschutzbehörde zu beschweren:
            <br />
            <strong>Die Landesbeauftragte für den Datenschutz und für das Recht auf Akteneinsicht Brandenburg</strong>
            <br />
            Stahnsdorfer Damm 77<br />
            14532 Kleinmachnow<br />
            Tel.: 033203 356-0<br />
            E-Mail: poststelle@lda.brandenburg.de
          </p>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">9. SSL-Verschlüsselung</h2>
          <p>
            Diese Website verwendet SSL-Verschlüsselung (https://). Ihre Daten werden verschlüsselt übertragen.
          </p>
        </section>

        <div className="border-t border-gray-300 pt-6 text-sm text-gray-600">
          <p>Stand: Oktober 2026</p>
        </div>
      </div>
    </main>
    <Footer lang="de" />
    </>
  );
}
