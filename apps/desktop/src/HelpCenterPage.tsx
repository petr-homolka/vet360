import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Car,
  CheckCircle2,
  Mail,
  Phone,
  Printer,
  Search,
  Sparkles,
} from 'lucide-react';
import { applyCzechTypography } from '@vet360/shared-domain';
import { Badge, Button, Card, Input, PageHeader, QrCodeSvg, UnderlineTabs } from '@vet360/ui';

type HelpTab = 'quickstart' | 'workflows' | 'faq' | 'crisis' | 'car_card';

interface WorkflowItem {
  id: string;
  title: string;
  badge: string;
  targetTab?: string;
  targetLabel?: string;
  steps: string[];
}

interface FaqItem {
  q: string;
  a: string;
}

interface CrisisItem {
  id: string;
  title: string;
  severity: 'warning' | 'danger' | 'info';
  steps: string[];
}

const WORKFLOWS: WorkflowItem[] = [
  {
    id: 'wf-client',
    title: '1. Nový klient a pacient (při telefonické objednávce nebo v ordinaci)',
    badge: 'Kartotéka',
    targetTab: 'clients',
    targetLabel: 'Otevřít Klienty',
    steps: [
      'V levém menu otevřete Klienti a klikněte na + Nový klient.',
      'U firmy, stáje nebo farmy zadejte IČO a klikněte na Načíst z ARES 2 — název, DIČ i adresa se doplní samy.',
      'Vyplňte telefon a e-mail (e-mail se později předvyplní při posílání faktur) a uložte.',
      'V kartě klienta klikněte na + Přidat pacienta, zvolte kategorii zvířete (Společenská / Koně / Hospodářská / Exotická / Volně žijící), druh, plemeno a čip nebo pas.',
      'Po uložení má pacient automaticky vygenerovanou QR kartu pro tisk na box nebo do očkovacího průkazu.',
    ],
  },
  {
    id: 'wf-field',
    title: '2. Výjezdová návštěva v terénu (koně, skot i malá zvířata doma)',
    badge: 'Terén & Trasa',
    targetTab: 'm02-routes',
    targetLabel: 'Otevřít Plánování cesty',
    steps: [
      'Ráno otevřete Plánování cesty — z kalendáře se načtou dnešní výjezdy. Neplánovanou zastávku přidáte vyhledáním adresy vlevo nebo pravým kliknutím přímo do mapy.',
      'Klikněte na Optimalizovat trasu a poté Otevřít v Google Maps pro přímou navigaci v telefonu.',
      'Na místě v mobilní aplikaci (vetivo.cz/mobile/) otevřete + Nová návštěva a pomocí ikony mikrofonu nadiktujte nález a terapii.',
      'Přidejte podaná léčiva. U potravinových zvířat Vetivo automaticky hlídá ochranné lhůty masa/mléka/vajec (včetně kaskády EU 2019/6).',
      'V Doklady & EET klikněte na Vystavit doklad, převeďte položky z návštěvy a nechte klienta naskenovat SPAYD QR kód nebo doklad rovnou odešlete e-mailem.',
    ],
  },
  {
    id: 'wf-photo-stock',
    title: '3. Rychlý příjem léčiva z fotky faktury / dodacího listu (bez velkého skladu)',
    badge: 'Sklad & AI',
    targetTab: 'm03',
    targetLabel: 'Otevřít Sklad léčiv',
    steps: [
      'Otevřete Sklad léčiv (nebo Ceníky, případně Sklad v mobilu) a klikněte na Vyfotit fakturu / dodací list.',
      'Na mobilu klepněte na Vyfotit (fotoaparát), na počítači přetáhněte fotku nebo PDF dokladu.',
      'Systém přečte položky, šarže, expirace a nákupní ceny a automaticky je spáruje s Ceníkem a registrem ÚSKVBL.',
      'Výchozí volba Chránit marži zajistí, že zlevnění od dodavatele neprodá starší dráž nakoupené kusy se ztrátou (případně lze zvolit Vážený průměr).',
      'Pokud lék rovnou vydáváte majiteli, zaškrtněte dole Rovnou vydat / prodat klientovi a klikněte na Naskladnit a aktualizovat ceny.',
    ],
  },
  {
    id: 'wf-billing',
    title: '4. Klinické vyšetření v ordinaci → faktura e-mailem jedním klikem',
    badge: 'Fakturace',
    targetTab: 'm04',
    targetLabel: 'Otevřít Doklady & EET',
    steps: [
      'V sekci Návštěvy zapište SOAP (můžete použít znak / pro vložení šablony vyšetření) a přidejte výkony či léčiva.',
      'V Doklady & EET klikněte na Vystavit doklad, vyberte typ (Pokladní účtenka / Faktura) a klienta.',
      'V panelu Převzít položky z návštěvy vyberte dnešní návštěvu — položky se natáhnou do dokladu.',
      'Podle potřeby přidejte slevu (% nebo Kč), zkontrolujte DPH a klikněte na Vystavit.',
      'Klikněte na vystavený doklad v seznamu, ověřte e-mail klienta a stiskněte Odeslat e-mailem.',
    ],
  },
  {
    id: 'wf-uskvbl',
    title: '5. Vyhledání léčiva a kontrola příbalového letáku (SPC) v ÚSKVBL',
    badge: 'ÚSKVBL',
    targetTab: 'lists',
    targetLabel: 'Otevřít Seznamy',
    steps: [
      'V levém menu otevřete Seznamy a přepínejte mezi záložkami Léčiva, Látky, Indikace, Kontraindikace a Druhy zvířat.',
      'Kliknutím na lék zobrazíte nahoře přehled, na co se používá (s proklikem na Podobné přípravky), a klikatelné účinné látky.',
      'Níže je přehledný strukturovaný příbalový leták (SPC) s vyhledáváním uvnitř textu.',
      'S aktivním AI asistentem můžete v horním poli položit i přirozený klinický dotaz a získat návrh registrovaných přípravků.',
    ],
  },
  {
    id: 'wf-accounting',
    title: '6. Měsíční předání účetní a záloha celé praxe',
    badge: 'Účetnictví & Záloha',
    targetTab: 'settings',
    targetLabel: 'Otevřít Nastavení',
    steps: [
      'V Doklady & EET stáhněte souhrn v CSV nebo Pohoda XML, případně u jednotlivých faktur elektronický ISDOC 6.0.2.',
      'Jednou měsíčně otevřete Nastavení → Zabezpečení a zálohy a stáhněte si zálohu JSON i offline HTML prohlížeč na bezpečné místo.',
    ],
  },
];

const FAQ_ITEMS: FaqItem[] = [
  {
    q: 'Mohu pracovat z počítače v ordinaci i z mobilu v terénu zároveň?',
    a: 'Ano. Desktop (vetivo.cz), mobil (vetivo.cz/mobile/) i tablet (vetivo.cz/tablet/) sdílejí jednu zabezpečenou databázi a změny se ihned synchronizují.',
  },
  {
    q: 'Jak přidám aplikaci jako ikonu na plochu mobilu?',
    a: 'Otevřete vetivo.cz/mobile/ v prohlížeči. Na iPhonu (Safari) klepněte na Sdílet → Přidat na plochu. Na Androidu (Chrome) klepněte na menu ⋮ → Přidat na plochu / Nainstalovat aplikaci.',
  },
  {
    q: 'Musím platit za AI asistenta?',
    a: 'Ne. Vetivo za AI nic neúčtuje — v Nastavení → AI asistent si vložíte vlastní bezplatný klíč z Google AI Studio (Gemini 2.5 Flash). Bez klíče zůstává AI bezpečně vypnutá a zbytek systému funguje bez omezení.',
  },
  {
    q: 'Co když v číselníku chybí položka (jednotka, typ pracoviště, důvod slevy)?',
    a: 'Číselníky ve Vetivu nejsou konečné. Na konci seznamu vyberte + Přidat a dopište si vlastní hodnotu.',
  },
  {
    q: 'Jak změním sazbu DPH nebo přepnu plátcovství DPH?',
    a: 'V Nastavení → Fakturace, banky a DPH → Sazby DPH. Novou sazbu zadáte s datem „Platnost od“ — od toho dne se automaticky přepne, zatímco starší doklady zůstanou nedotčené.',
  },
  {
    q: 'Co znamená „Ochrana marže“ při naskladnění z fotky faktury?',
    a: 'Když dodavatel lék zlevní, ale na skladě máte ještě starší dráž nakoupené kusy, režim Chránit marži nesníží prodejní cenu pod nákup starší šarže, abyste neprodávali se ztrátou.',
  },
  {
    q: 'Jak upravím texty GDPR souhlasů?',
    a: 'V Nastavení → Kartotéka a ordinace → GDPR souhlasy můžete u každého souhlasu upravit znění, verzi, dobu uchování v letech i povinnost.',
  },
  {
    q: 'Jak si změním barvu, velikost písma nebo kontrast pro práci na slunci?',
    a: 'V Nastavení → Vzhled a předvolby. Změna se projeví okamžitě a platí pro všechny formuláře, tabulky i mobilní/tabletovou verzi na daném zařízení.',
  },
];

const CRISIS_ITEMS: CrisisItem[] = [
  {
    id: 'cr-offline',
    title: 'Jsem ve stáji bez mobilního signálu (Offline)',
    severity: 'warning',
    steps: [
      'Nezavírejte prohlížeč a klidně uložte rozpracovanou návštěvu — nahoře se zobrazí žlutý stav Offline a změny zůstanou v bezpečné místní frontě v telefonu.',
      'Jakmile chytíte signál, fronta se automaticky odešle (nebo klepněte na Synchronizovat) a nahoře se rozsvítí zelené Online · vše synchronizováno.',
    ],
  },
  {
    id: 'cr-password',
    title: 'Zapomenuté heslo nebo nemožnost se přihlásit',
    severity: 'info',
    steps: [
      'Na přihlašovací stránce vetivo.cz klikněte na Zapomněli jste heslo? a zadejte svůj e-mail. Do minuty přijde odkaz platný 30 minut (zkontrolujte případně i složku Spam).',
      'Správce praxe může komukoli nastavit nové heslo ihned v Nastavení → Uživatelé a role → Nastavit heslo.',
    ],
  },
  {
    id: 'cr-smtp',
    title: 'Nechodí e-maily (faktury klientům nebo reset hesla)',
    severity: 'warning',
    steps: [
      'Otevřete Nastavení → E-mail, API a registry → SMTP a e-maily a ověřte zelený štítek SMTP aktivní (smtp.webglobe.cz, port 465 SSL/TLS).',
      'Klikněte na Odeslat testovací e-mail. Pokud se objeví červená chyba, vyfoťte ji a pošlete správci (+420 608 101 002).',
    ],
  },
  {
    id: 'cr-mic',
    title: 'Nefunguje diktování mikrofonem nebo fotoaparát v mobilu',
    severity: 'info',
    steps: [
      'Zkontrolujte, že v adresním řádku je https://vetivo.cz se zámečkem (bez HTTPS prohlížeč kameru a mikrofon blokuje).',
      'Klepněte na ikonu zámečku vedle adresy → Oprávnění webu → Povolte Mikrofon a Fotoaparát, poté obnovte stránku.',
      'Záložní možnost na Windows: zkratka Win + H. Na mobilu: ikona mikrofonu přímo na klávesnici telefonu.',
    ],
  },
  {
    id: 'cr-ai',
    title: 'AI asistent hlásí chybu klíče nebo limitu',
    severity: 'info',
    steps: [
      'V Nastavení → AI asistent klikněte na Otestovat připojení.',
      'Při hlášce o kvótě (429) počkejte 1–2 minuty (bezplatný limit Google AI Studio). Při neplatném klíči vygenerujte nový na aistudio.google.com/apikey.',
      'Vše ostatní (návštěvy, sklad, faktury) funguje bez AI zcela normálně ručně.',
    ],
  },
  {
    id: 'cr-lost-device',
    title: 'Ztráta nebo krádež telefonu či notebooku',
    severity: 'danger',
    steps: [
      'Okamžitě se přihlaste z jiného zařízení na vetivo.cz → Nastavení → Zabezpečení a zálohy.',
      'Klikněte na Odhlásit všechna zařízení — ztracené zařízení se během vteřiny odpojí.',
      'V Nastavení → Můj profil → Změna hesla si nastavte nové heslo.',
    ],
  },
  {
    id: 'cr-cache',
    title: 'Po aktualizaci se zobrazuje stará verze stránky',
    severity: 'info',
    steps: [
      'Na počítači stiskněte Ctrl + F5 (na Macu Cmd + Shift + R) pro vynucené obnovení.',
      'Na mobilu zavřete kartu prohlížeče a znovu otevřete vetivo.cz/mobile/.',
    ],
  },
];

export const HelpCenterPage: React.FC<{
  onNavigate?: (tabId: string) => void;
}> = ({ onNavigate }) => {
  const [activeTab, setActiveTab] = useState<HelpTab>('quickstart');
  const [query, setQuery] = useState('');

  const qNorm = query.trim().toLowerCase();

  const filteredWorkflows = useMemo(() => {
    if (!qNorm) return WORKFLOWS;
    return WORKFLOWS.filter(
      (w) =>
        w.title.toLowerCase().includes(qNorm) ||
        w.badge.toLowerCase().includes(qNorm) ||
        w.steps.some((s) => s.toLowerCase().includes(qNorm))
    );
  }, [qNorm]);

  const filteredFaq = useMemo(() => {
    if (!qNorm) return FAQ_ITEMS;
    return FAQ_ITEMS.filter(
      (f) => f.q.toLowerCase().includes(qNorm) || f.a.toLowerCase().includes(qNorm)
    );
  }, [qNorm]);

  const filteredCrisis = useMemo(() => {
    if (!qNorm) return CRISIS_ITEMS;
    return CRISIS_ITEMS.filter(
      (c) =>
        c.title.toLowerCase().includes(qNorm) ||
        c.steps.some((s) => s.toLowerCase().includes(qNorm))
    );
  }, [qNorm]);

  const handlePrintCarCard = () => {
    setActiveTab('car_card');
    setTimeout(() => {
      window.print();
    }, 120);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <div className="no-print">
        <PageHeader
          title="Nápověda a uživatelský manuál"
          subtitle="Praktická příručka pro každodenní práci ve Vetivu, typizované postupy, časté dotazy a krizová řešení."
          actions={
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <Button variant="secondary" onClick={handlePrintCarCard}>
                <Car size={16} /> Tahák karta do auta (A4)
              </Button>
              <Button variant="tertiary" onClick={() => window.print()}>
                <Printer size={16} /> Vytisknout / PDF
              </Button>
            </div>
          }
        />

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            flexWrap: 'wrap',
            marginBottom: 16,
          }}
        >
          <UnderlineTabs
            activeId={activeTab}
            onChange={(id) => setActiveTab(id as HelpTab)}
            tabs={[
              { id: 'quickstart', label: 'Rychlý start' },
              { id: 'workflows', label: 'Typizovaná workflow', count: WORKFLOWS.length },
              { id: 'faq', label: 'FAQ', count: FAQ_ITEMS.length },
              { id: 'crisis', label: 'Krizové situace', count: CRISIS_ITEMS.length },
              { id: 'car_card', label: 'Tahák do auta (A4)' },
            ]}
          />
          {activeTab !== 'quickstart' && activeTab !== 'car_card' && (
            <div style={{ position: 'relative', minWidth: 260, flex: '0 1 320px' }}>
              <Search
                size={15}
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--vet-text-muted)',
                  pointerEvents: 'none',
                }}
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Hledat v nápovědě…"
                style={{ paddingLeft: 36 }}
              />
            </div>
          )}
        </div>
      </div>

      {activeTab === 'quickstart' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <Card
            title="Kde Vetivo otevřete"
            subtitle="Všechna zařízení používají jeden společný účet a okamžitě se synchronizují."
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 12,
              }}
            >
              {[
                { name: 'Počítač / kancelář', url: 'https://vetivo.cz/', desc: 'Kompletní praxe, kartotéka, trasy, ÚSKVBL, fakturace' },
                { name: 'Mobil v terénu', url: 'https://vetivo.cz/mobile/', desc: 'Rychlé výjezdy, diktování, focení faktur, sklad v autě' },
                { name: 'Tablet v ordinaci', url: 'https://vetivo.cz/tablet/', desc: 'Dotyková ordinace, karta pacienta, fotodokumentace' },
                { name: 'Portál pro majitele', url: 'https://vetivo.cz/portal/', desc: 'Bezpečný přístup pro majitele ke zprávám a dokladům' },
              ].map((item) => (
                <div
                  key={item.url}
                  style={{
                    padding: 14,
                    borderRadius: 12,
                    border: '1px solid var(--vet-border)',
                    background: 'var(--vet-surface)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div style={{ fontWeight: 600 }}>{item.name}</div>
                  <div style={{ fontSize: 13.5, color: 'var(--vet-iris)', fontWeight: 600 }}>
                    {item.url.replace('https://', '')}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>
                    {applyCzechTypography(item.desc)}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card
            title="První 4 kroky po přihlášení"
            subtitle="Zabere 5 minut a systém bude připraven na ostrý provoz."
          >
            <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <li>
                <strong>Můj profil:</strong> Zkontrolujte své jméno, e-mail a údaje praxe (IČO, DIČ, adresa).
              </li>
              <li>
                <strong>Provozovny a pracoviště:</strong> Zkontrolujte své ordinace a výjezdové auto.
              </li>
              <li>
                <strong>Fakturace, banky a DPH:</strong> Vyplňte <strong>IBAN</strong> (pro automatické QR platby SPAYD) a plátcovství DPH.
              </li>
              <li>
                <strong>Vzhled a předvolby:</strong> Upravte si velikost písma, hlavní barvu nebo vysoký kontrast pro práci venku.
              </li>
            </ol>
            {onNavigate && (
              <div style={{ marginTop: 14 }}>
                <Button variant="secondary" onClick={() => onNavigate('settings')}>
                  Otevřít Nastavení
                </Button>
              </div>
            )}
          </Card>

          <Card
            title="Volitelné zapnutí AI asistenta (vlastní bezplatný Google Gemini klíč)"
            subtitle="Čtení vyfocených faktur a dodacích listů, strukturování nadiktovaných SOAP zpráv a ÚSKVBL poradce."
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <li>
                  Otevřete{' '}
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: 'var(--vet-iris)', fontWeight: 600 }}
                  >
                    Google AI Studio (aistudio.google.com/apikey)
                  </a>{' '}
                  a vytvořte si bezplatný API klíč (<em>Create API key</em>).
                </li>
                <li>
                  Ve Vetivu přejděte do <strong>Nastavení → AI asistent</strong>, vložte klíč a klikněte na <strong>Uložit klíč</strong> → <strong>Otestovat připojení</strong>.
                </li>
                <li>
                  Nahoře zapněte přepínač <strong>Zapnout AI asistenta</strong>. Bez klíče zůstává AI vypnutá a neúčtují se žádné poplatky.
                </li>
              </ol>
            </div>
          </Card>
        </div>
      )}

      {activeTab === 'workflows' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {filteredWorkflows.length === 0 ? (
            <Card>
              <div style={{ color: 'var(--vet-text-muted)' }}>Pro zadaný dotaz nebylo nalezeno žádné workflow.</div>
            </Card>
          ) : (
            filteredWorkflows.map((wf) => (
              <Card
                key={wf.id}
                title={wf.title}
                action={
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Badge tone="info">{wf.badge}</Badge>
                    {onNavigate && wf.targetTab && (
                      <Button size="sm" variant="tertiary" onClick={() => onNavigate(wf.targetTab!)}>
                        {wf.targetLabel ?? 'Otevřít'}
                      </Button>
                    )}
                  </div>
                }
              >
                <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {wf.steps.map((step, i) => (
                    <li key={i} style={{ lineHeight: 1.55 }}>
                      {applyCzechTypography(step)}
                    </li>
                  ))}
                </ol>
              </Card>
            ))
          )}
        </div>
      )}

      {activeTab === 'faq' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {filteredFaq.length === 0 ? (
            <Card>
              <div style={{ color: 'var(--vet-text-muted)' }}>Pro zadaný dotaz nebyla nalezena žádná odpověď.</div>
            </Card>
          ) : (
            filteredFaq.map((item, idx) => (
              <Card key={idx}>
                <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  <BookOpen size={18} style={{ color: 'var(--vet-iris)', marginTop: 3, flexShrink: 0 }} />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontWeight: 600 }}>{applyCzechTypography(item.q)}</div>
                    <div style={{ color: 'var(--vet-text-muted)', lineHeight: 1.55 }}>
                      {applyCzechTypography(item.a)}
                    </div>
                  </div>
                </div>
              </Card>
            ))
          )}
        </div>
      )}

      {activeTab === 'crisis' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {filteredCrisis.length === 0 ? (
            <Card>
              <div style={{ color: 'var(--vet-text-muted)' }}>Pro zadaný dotaz nebyl nalezen žádný krizový postup.</div>
            </Card>
          ) : (
            filteredCrisis.map((cr) => (
              <Card
                key={cr.id}
                title={cr.title}
                action={
                  <Badge tone={cr.severity}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <AlertTriangle size={13} />
                      {cr.severity === 'danger' ? 'Urgentní' : cr.severity === 'warning' ? 'Pozor' : 'Postup'}
                    </span>
                  </Badge>
                }
              >
                <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {cr.steps.map((s, i) => (
                    <li key={i} style={{ lineHeight: 1.55 }}>
                      {applyCzechTypography(s)}
                    </li>
                  ))}
                </ol>
              </Card>
            ))
          )}
        </div>
      )}

      {activeTab === 'car_card' && (
        <div
          className="vet-car-cheat-sheet"
          style={{
            background: '#ffffff',
            border: '1px solid var(--vet-border)',
            borderRadius: 16,
            padding: 28,
            maxWidth: 820,
            margin: '0 auto',
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 16,
              borderBottom: '2px solid var(--vet-iris)',
              paddingBottom: 14,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  color: 'var(--vet-iris)',
                }}
              >
                Vetivo · Výjezdová praxe
              </div>
              <h2 style={{ margin: '4px 0 4px', fontSize: 24, fontWeight: 700 }}>
                Tahák karta do auta (A4)
              </h2>
              <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                Rychlá nápověda do terénu — vytiskněte a založte do desek v autě.
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <QrCodeSvg value="https://vetivo.cz/mobile/" size={92} />
              <div style={{ fontSize: 12.5, lineHeight: 1.4 }}>
                <div style={{ fontWeight: 700 }}>Mobilní aplikace</div>
                <div style={{ color: 'var(--vet-iris)', fontWeight: 600 }}>vetivo.cz/mobile/</div>
                <div style={{ color: 'var(--vet-text-muted)' }}>Naskenuj fotoaparátem</div>
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
              gap: 14,
            }}
          >
            <div style={{ padding: 14, borderRadius: 12, border: '1px solid var(--vet-border)' }}>
              <div style={{ fontWeight: 700, marginBottom: 6, color: 'var(--vet-iris)' }}>
                1. Ranní trasa & navigace
              </div>
              <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.5 }}>
                <li>Otevřete <strong>Plánování cesty</strong> — dnešní výjezdy jsou připravené.</li>
                <li>Novou zastávku přidáte adresou vlevo nebo pravým klikem do mapy.</li>
                <li>Klikněte <strong>Optimalizovat trasu</strong> → <strong>Otevřít v Google Maps</strong>.</li>
              </ol>
            </div>

            <div style={{ padding: 14, borderRadius: 12, border: '1px solid var(--vet-border)' }}>
              <div style={{ fontWeight: 700, marginBottom: 6, color: 'var(--vet-iris)' }}>
                2. Zápis návštěvy & diktování
              </div>
              <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.5 }}>
                <li>Otevřete <strong>+ Nová návštěva</strong> a vyberte pacienta.</li>
                <li>Klepněte na ikonu <strong>mikrofonu</strong> a nadiktujte nález česky.</li>
                <li>Zadejte léčiva — u potravinových zvířat systém hlídá ochranné lhůty.</li>
              </ol>
            </div>

            <div style={{ padding: 14, borderRadius: 12, border: '1px solid var(--vet-border)' }}>
              <div style={{ fontWeight: 700, marginBottom: 6, color: 'var(--vet-iris)' }}>
                3. Focení faktury / dodacího listu
              </div>
              <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.5 }}>
                <li>Otevřete <strong>Sklad → Vyfotit fakturu / dodací list</strong>.</li>
                <li>Vyfoťte doklad — systém spáruje léky s Ceníkem a ÚSKVBL.</li>
                <li>Nechte zapnuté <strong>Chránit marži</strong> a případně zaškrtněte okamžitý výdej klientovi.</li>
              </ol>
            </div>

            <div style={{ padding: 14, borderRadius: 12, border: '1px solid var(--vet-border)' }}>
              <div style={{ fontWeight: 700, marginBottom: 6, color: 'var(--vet-iris)' }}>
                4. Vyúčtování na místě
              </div>
              <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.5 }}>
                <li><strong>Doklady & EET → Vystavit doklad</strong> → převezměte položky z návštěvy.</li>
                <li>Ukažte klientovi <strong>SPAYD QR kód</strong> k platbě mobilem.</li>
                <li>Klikněte na doklad → <strong>Odeslat e-mailem</strong>.</li>
              </ol>
            </div>
          </div>

          <div
            style={{
              padding: 14,
              borderRadius: 12,
              background: 'var(--vet-iris-soft)',
              border: '1px solid var(--vet-iris-border)',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: 12,
              fontSize: 13.5,
            }}
          >
            <div>
              <strong>Když vypadne signál ve stáji:</strong> Klidně uložte — data se uloží do místní fronty (žlutý štítek <em>Offline</em>) a po návratu signálu se sama odešlou.
            </div>
            <div>
              <strong>Zapomenuté heslo / ztráta mobilu:</strong> Reset hesla jedním klikem na <em>vetivo.cz</em>. Při ztrátě mobilu: <em>Nastavení → Zabezpečení → Odhlásit všechna zařízení</em>.
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              paddingTop: 12,
              borderTop: '1px solid var(--vet-border)',
              flexWrap: 'wrap',
              fontSize: 14,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <CheckCircle2 size={17} style={{ color: 'var(--vet-brand-green)' }} />
              <strong>Technická podpora Vetivo:</strong> Petr Homolka
            </div>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontWeight: 600 }}>
              <span>Tel.: +420 608 101 002</span>
              <span>E-mail: petr.homolka@gmail.com</span>
            </div>
          </div>
        </div>
      )}

      <Card tone="mint" className="no-print">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 16,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <Sparkles size={20} style={{ color: 'var(--vet-brand-green)' }} />
            <div>
              <div style={{ fontWeight: 700 }}>Technická podpora a správce systému</div>
              <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                Petr Homolka — pomoc s nastavením, přístupy, zálohami i nápady na vylepšení Vetiva.
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <a
              href="tel:+420608101002"
              className="vet-btn vet-btn-secondary vet-btn-sm"
              style={{ textDecoration: 'none' }}
            >
              <Phone size={15} /> +420 608 101 002
            </a>
            <a
              href="mailto:petr.homolka@gmail.com"
              className="vet-btn vet-btn-primary vet-btn-sm"
              style={{ textDecoration: 'none' }}
            >
              <Mail size={15} /> petr.homolka@gmail.com
            </a>
          </div>
        </div>
      </Card>
    </div>
  );
};
