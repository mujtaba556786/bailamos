import type { Metadata } from 'next';
import { localeAlternates } from '../../lib/seo';
import { Footer } from '../../components/footer';
import { env } from 'cloudflare:workers';
import { getOperations } from '../../lib/operations-config.ts';
import { displayPhone } from '../../lib/guest-info';
import { CookieSettingsLink } from '../../components/cookie-settings-link';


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
            <li><strong>Website-Nutzung (nur mit Einwilligung):</strong> gekürzte IP-Adresse, Browser-Typ, besuchte Seiten (Google Analytics 4) sowie die Klick-Kennung einer Anzeige (Google Ads, Meta Pixel), siehe Abschnitt 6</li>
            <li><strong>Notwendige Speicherung:</strong> Ihre Cookie-Auswahl im lokalen Speicher Ihres Browsers</li>
          </ul>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">3. Rechtsgrundlage & Zweck</h2>
          <p>
            Wir verarbeiten Ihre Daten basierend auf:
          </p>
          <ul className="list-inside list-disc space-y-2">
            <li><strong>DSGVO Art. 6 Abs. 1 b):</strong> Erfüllung von Verträgen (Reservierungen)</li>
            <li><strong>DSGVO Art. 6 Abs. 1 a):</strong> Ihre Einwilligung (Newsletter, Feedback-E-Mail, Marketing)</li>
            <li><strong>DSGVO Art. 6 Abs. 1 f):</strong> Berechtigte Interessen (Website-Verbesserung, Sicherheit)</li>
          </ul>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">4. Datenweitergabe</h2>
          <p>
            Ihre Daten werden nicht an Dritte weitergegeben, außer:
          </p>
          <ul className="list-inside list-disc space-y-2">
            <li>An Cloudflare für den Website-Betrieb und den E-Mail-Versand</li>
            <li>An Telegram, für die Benachrichtigung der Mitarbeitenden über Online-Reservierungsanfragen (siehe Abschnitt 5)</li>
            <li>An IONOS für unser E-Mail-Postfach (z. B. Ihre Antworten)</li>
            <li>An Google (Google Tag Manager, Google Analytics, Google Ads) und Meta (Meta Pixel), nur mit Ihrer Einwilligung (siehe Abschnitt 6)</li>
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
            <strong>Empfänger:</strong> Telegram für die Mitarbeiter-Benachrichtigung; Hosting und E-Mail-Versand über Cloudflare.
            Bei Telegram und Cloudflare kann eine Verarbeitung außerhalb der EU stattfinden.<br />
            <strong>Speicherdauer:</strong> 3 Monate nach dem Reservierungsdatum
          </p>
          <p>
            <strong>Feedback-E-Mail nach Ihrem Besuch (freiwillig):</strong> Wenn Sie bei der Reservierung das entsprechende Kästchen
            ankreuzen, dürfen wir Ihnen nach Ihrem Besuch eine E-Mail mit der Bitte um Feedback oder eine Google-Bewertung senden.
            Ihre Reservierung hängt nicht davon ab. Wir verwenden dafür Ihren Namen, Ihre E-Mail-Adresse, das Datum und den Status
            Ihrer Reservierung und die Sprache der Buchungsseite. Außerdem speichern wir, wann Sie eingewilligt haben, sowie Zeitpunkt
            und Ergebnis des Versands. Der Link zu Google in der E-Mail ist freiwillig; erst wenn Sie ihn öffnen, verarbeitet Google
            Ihre Daten.
          </p>
          <p>
            <strong>Rechtsgrundlage:</strong> Ihre Einwilligung, Art. 6 Abs. 1 lit. a DSGVO und § 7 Abs. 2 Nr. 2 UWG.<br />
            <strong>Widerruf:</strong> jederzeit mit Wirkung für die Zukunft, über den Abmelde-Link in der E-Mail oder formlos an
            info@bailamos-waldcafe.de.<br />
            <strong>Empfänger:</strong> Cloudflare (Hosting und E-Mail-Versand).<br />
            <strong>Speicherdauer:</strong> Name und E-Mail-Adresse in der Reservierung: 3 Monate nach dem Reservierungsdatum. Damit Sie
            nicht mehrfach angeschrieben werden und eine Abmeldung wirksam bleibt, speichern wir darüber hinaus eine Prüfsumme (Hash)
            Ihrer E-Mail-Adresse, nicht die Adresse selbst, bis Sie deren Löschung verlangen oder wir keine Feedback-E-Mails mehr versenden.
          </p>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">6. Cookies, Einwilligung, Google-Dienste und Meta Pixel</h2>
          <p>
            Beim ersten Besuch fragen wir in einem Banner nach Ihrer Einwilligung. Ohne Einwilligung („Nur notwendige“) wird kein
            Dienst von Google oder Meta geladen und nichts zu Analyse- oder Werbezwecken auf Ihrem Gerät gespeichert. Gespeichert wird nur Ihre
            Auswahl selbst (im lokalen Speicher Ihres Browsers, 12 Monate), damit das Banner nicht bei jedem Seitenaufruf erscheint.
            Diese Speicherung ist technisch erforderlich (§ 25 Abs. 2 Nr. 2 TDDDG).
          </p>
          <p>
            <strong>Google Tag Manager</strong> (Google Ireland Limited, Gordon House, Barrow Street, Dublin 4, Irland): Werkzeug, das die
            unten genannten Google-Dienste lädt. Es wird erst geladen, wenn Sie „Statistik“ oder „Marketing“ erlauben. Dabei wird Ihre
            IP-Adresse an Google übermittelt.
          </p>
          <p>
            <strong>Google Analytics 4 (Statistik):</strong> anonymisierte Auswertung, welche Seiten wie genutzt werden, mit gekürzter
            IP-Adresse. Cookies: <code>_ga</code>, <code>_ga_*</code>, bis zu 2 Jahre. Die Auswertungsdaten werden nach 14 Monaten gelöscht.
          </p>
          <p>
            <strong>Google Ads (Marketing):</strong> misst, ob nach dem Klick auf eine unserer Google-Anzeigen eine Reservierung
            abgeschlossen wurde (Conversion-Messung). Dazu speichert Google die Klick-Kennung der Anzeige (Cookies <code>_gcl_au</code>,
            <code>_gcl_aw</code>, bis zu 90 Tage). An Google übermitteln wir dabei nur eine zufällige Reservierungsnummer, die Personenzahl und einen festen
            Wert (1 €), keinen Namen, keine E-Mail-Adresse und keine Telefonnummer. Solange Sie nicht eingewilligt haben, wird die Klick-Kennung nicht gespeichert, sondern nur
            in der Adresse der nächsten Seite unserer Website mitgeführt, damit sie nach einer späteren Einwilligung noch zugeordnet werden kann.
          </p>
          <p>
            <strong>Meta Pixel (Marketing):</strong> Dienst der Meta Platforms Ireland Limited, Merrion Road, Dublin 4, D04 X2K5, Irland.
            Er misst, ob nach dem Klick auf eine unserer Anzeigen bei Facebook oder Instagram eine Reservierung abgeschlossen wurde
            (Ereignis „Lead“), und ermöglicht Meta, unsere Anzeigen passenden Personen zu zeigen. Dazu speichert Meta Cookies
            (<code>_fbp</code>, <code>_fbc</code>, bis zu 90 Tage) und kann die Daten mit Ihrem Facebook- oder Instagram-Konto verknüpfen.
            Wir übermitteln nur die zufällige Reservierungsnummer, die Personenzahl und einen festen Wert (1 €). Für die Erhebung und
            Übermittlung der Daten an Meta sind wir mit Meta gemeinsam verantwortlich (Art. 26 DSGVO); für die weitere Verarbeitung
            ist Meta allein verantwortlich. Die Klick-Kennung einer Facebook-Anzeige (<code>fbclid</code>) wird wie bei Google vor einer
            Einwilligung nur in der Adresse der nächsten Seite mitgeführt. Datenschutzhinweise von Meta: https://www.facebook.com/privacy/policy
          </p>
          <p>
            <strong>Herkunft der Reservierung:</strong> Mit einer Reservierung speichern wir, über welchen Weg Sie zu uns gekommen sind
            (z. B. „Google-Anzeige“, „Facebook“, „direkt“) und ggf. den Kampagnennamen, um zu sehen, welche Werbung zu Reservierungen führt.
            Ohne Einwilligung wird diese Angabe nur für den aktuellen Besuch im Arbeitsspeicher bzw. in der Seitenadresse gehalten; mit
            Marketing-Einwilligung zusätzlich 30 Tage im lokalen Speicher Ihres Browsers.
          </p>
          <p>
            <strong>Rechtsgrundlage:</strong> Ihre Einwilligung, Art. 6 Abs. 1 lit. a DSGVO und § 25 Abs. 1 TDDDG. Google und Meta können Daten in
            die USA übermitteln; Google LLC und Meta Platforms, Inc. sind unter dem EU-US Data Privacy Framework zertifiziert (Angemessenheitsbeschluss der
            EU-Kommission, Art. 45 DSGVO). Datenschutzhinweise von Google: https://policies.google.com/privacy
          </p>
          <p>
            <strong>Widerruf:</strong> Sie können Ihre Einwilligung jederzeit mit Wirkung für die Zukunft widerrufen oder ändern:{' '}
            <CookieSettingsLink label="Cookie-Einstellungen öffnen" className="font-semibold underline" /> (auch im Fußbereich jeder Seite).
            Beim Widerruf löschen wir die Google- und Meta-Cookies auf dieser Website.
          </p>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">7. Speicherdauer</h2>
          <p>
            Reservierungsdaten: 3 Monate nach dem Reservierungsdatum. Danach werden Name, Telefonnummer, E-Mail-Adresse und Anmerkungen gelöscht; nur Datum, Uhrzeit und Personenzahl bleiben ohne Personenbezug für unsere Statistik erhalten.<br />
            Feedback-E-Mail: siehe Abschnitt 5<br />
            Kontaktanfragen: 6 Monate<br />
            Website-Analyse (Google Analytics): 14 Monate; Cookies siehe Abschnitt 6
          </p>
        </section>

        <section className="space-y-4 text-gray-700">
          <h2 className="text-xl font-semibold">8. Ihre Rechte</h2>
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
          <h2 className="text-xl font-semibold">9. Beschwerde</h2>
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
          <h2 className="text-xl font-semibold">10. SSL-Verschlüsselung</h2>
          <p>
            Diese Website verwendet SSL-Verschlüsselung (https://). Ihre Daten werden verschlüsselt übertragen.
          </p>
        </section>

        <div className="border-t border-gray-300 pt-6 text-sm text-gray-600">
          <p>Stand: Dezember 2026</p>
        </div>
      </div>
    </main>
    <Footer lang="de" />
    </>
  );
}
