import React from 'react';
import {
  Activity,
  BarChart3,
  BedDouble,
  BellRing,
  Building2,
  ExternalLink,
  FlaskConical,
  Globe,
  PackageCheck,
  UsersRound,
} from 'lucide-react';
import type { CatalogItem, Client, ModuleId, Patient } from '@vet360/shared-domain';
import { Badge, Button, Card, DataTable, PageHeader, StatCard } from '@vet360/ui';

type OptionalModuleId = 'M05' | 'M06' | 'M07' | 'M08' | 'M09' | 'M10' | 'M12' | 'M13';

const MODULE_META: Record<
  OptionalModuleId,
  {
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    capabilities: Array<{ title: string; desc: string; status: string }>;
  }
> = {
  M05: {
    title: 'Zásilkový výdej léčiv',
    subtitle: 'Expedice balíků, kontrola výdejních omezení ÚSKVBL a napojení dopravců.',
    icon: <PackageCheck size={18} />,
    capabilities: [
      { title: 'Kontrola výdeje dle ÚSKVBL', desc: 'Automatické odlišení vyhrazených léčiv od léčiv na předpis.', status: 'Aktivní' },
      { title: 'Tisk štítků a sledování zásilek', desc: 'Zásilkovna, PPL a Česká pošta s odesláním sledovacího čísla.', status: 'Připraveno' },
    ],
  },
  M06: {
    title: 'SMS a e-mail připomínky',
    subtitle: 'Automatické upomínky očkování, odčervení, preventivních kontrol a plánovaných výjezdů.',
    icon: <BellRing size={18} />,
    capabilities: [
      { title: 'Připomínky vakcinací (14 a 3 dny předem)', desc: 'Automatické hlídání termínů z očkovacího kalendáře pacienta.', status: 'Aktivní' },
      { title: 'Potvrzení výjezdu SMS / e-mailem', desc: 'Informuje majitele o předpokládaném času příjezdu lékaře.', status: 'Připraveno' },
    ],
  },
  M07: {
    title: 'Klientský portál pro majitele',
    subtitle: 'Samostatná klientská zóna pro zobrazení zdravotních zpráv, očkování, dokladů a žádostí o výjezd.',
    icon: <Globe size={18} />,
    capabilities: [
      { title: 'Přístup majitelů na vetivo.cz/portal/', desc: 'Bezpečné přihlášení s omezením výhradně na vlastní zvířata klienta.', status: 'Aktivní' },
      { title: 'Online žádosti o výjezd do kalendáře', desc: 'Schvalování požadavků majitelů přímo v Kalendáři praxe.', status: 'Aktivní' },
    ],
  },
  M08: {
    title: 'Laboratorní integrace',
    subtitle: 'Elektronické žádanky a import výsledků z veterinárních laboratoří (Laboklin, Idexx, Vetlab).',
    icon: <FlaskConical size={18} />,
    capabilities: [
      { title: 'AI vytěžení PDF/textových zpráv', desc: 'Rozpoznání hematologie a biochemie s označením odchylek od referenčních mezí.', status: 'Aktivní' },
      { title: 'Automatické přiřazení ke kartě pacienta', desc: 'Ukládání laboratorních výsledků do klinické časové osy.', status: 'Připraveno' },
    ],
  },
  M09: {
    title: 'Registry ČR (CEP, ÚEHz, CITES)',
    subtitle: 'Konektory a legislativní exporty pro české státní a veterinární evidence.',
    icon: <Building2 size={18} />,
    capabilities: [
      { title: 'Evidence čipů a pasů (CEP / KVL)', desc: 'Rychlé ověření čísla mikročipu a export evidence očkování proti vzteklině.', status: 'Připraveno' },
      { title: 'Ochranné lhůty potravinových zvířat (EU 2019/6)', desc: 'Automatické hlídání lhůt masa, mléka a vajec z podaných šarží.', status: 'Aktivní' },
    ],
  },
  M10: {
    title: 'Hospitalizace',
    subtitle: 'Evidence hospitalizačních boxů, klecí a hodinového medikačního plánu pacientů.',
    icon: <BedDouble size={18} />,
    capabilities: [
      { title: 'Přehled obsazenosti boxů a klecí', desc: 'Stav pacienta, krmný režim a vitální funkce po hodinách.', status: 'Připraveno' },
      { title: 'Medikační rozpis s propojením na sklad', desc: 'Automatický odpis podaných dávek léčiv a převod do dokladu při propuštění.', status: 'Připraveno' },
    ],
  },
  M12: {
    title: 'Ekonomika a přehledy praxe',
    subtitle: 'Rentabilita výjezdů, struktura klientů, přehled ceníků a marží léčiv.',
    icon: <BarChart3 size={18} />,
    capabilities: [
      { title: 'Průměrná marže a ochrana proti ztrátě', desc: 'Sledování nákupních a prodejních cen šarží v reálném čase.', status: 'Aktivní' },
      { title: 'Exporty pro účetní (Pohoda XML, CSV)', desc: 'Jednotný podklad z modulu Doklady & EET 2.0.', status: 'Aktivní' },
    ],
  },
  M13: {
    title: 'Tým, zaměstnanci a směny',
    subtitle: 'Plánování směn, rozdělení terénních vozů a zastupování mezi veterinárními lékaři.',
    icon: <UsersRound size={18} />,
    capabilities: [
      { title: 'Role a oprávnění týmu', desc: 'Oddělené role Správce systému, Veterinární lékař, Sestra a Účetní.', status: 'Aktivní' },
      { title: 'Rozpis služeb a pohotovostí', desc: 'Přehled dostupnosti lékařů propojený s Kalendářem.', status: 'Připraveno' },
    ],
  },
};

export const OptionalModuleWorkspace: React.FC<{
  moduleId: OptionalModuleId;
  clients: Client[];
  patients: Patient[];
  catalog: CatalogItem[];
  onNavigate: (tabId: string) => void;
}> = ({ moduleId, clients, patients, catalog, onNavigate }) => {
  const meta = MODULE_META[moduleId];
  const portalUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/portal/` : 'https://vetivo.cz/portal/';

  const medItems = catalog.filter((c) => c.itemType === 'MEDICATION');
  const procItems = catalog.filter((c) => c.itemType === 'PROCEDURE');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <PageHeader
        title={meta.title}
        subtitle={meta.subtitle}
        actions={
          moduleId === 'M07' ? (
            <a
              href={portalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="vet-btn vet-btn-primary"
              style={{ textDecoration: 'none' }}
            >
              Otevřít klientský portál <ExternalLink size={15} />
            </a>
          ) : moduleId === 'M12' ? (
            <Button variant="secondary" onClick={() => onNavigate('m04')}>
              Přejít do Dokladů & EET
            </Button>
          ) : moduleId === 'M13' ? (
            <Button variant="secondary" onClick={() => onNavigate('settings')}>
              Spravovat uživatele v Nastavení
            </Button>
          ) : undefined
        }
      />

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 16,
        }}
      >
        <StatCard
          label="Klienti v kartotéce"
          value={clients.length}
          hint="Aktivní majitelé a stáje"
          icon={meta.icon}
          onClick={() => onNavigate('clients')}
        />
        <StatCard
          label="Pacienti v evidenci"
          value={patients.length}
          hint="Všech 5 kategorií zvířat"
          icon={<Activity size={18} />}
          onClick={() => onNavigate('patients')}
        />
        <StatCard
          label="Položky v ceníku"
          value={catalog.length}
          hint={`${procItems.length} výkonů · ${medItems.length} léčiv`}
          icon={<BarChart3 size={18} />}
          onClick={() => onNavigate('catalog')}
        />
      </div>

      <Card
        title="Funkce modulu"
        subtitle="Tento modul je aktivní v nastavení praxe a připraven pro každodenní provoz."
      >
        <DataTable
          rows={meta.capabilities}
          rowKey={(r) => r.title}
          columns={[
            {
              key: 'title',
              header: 'Funkce',
              render: (r) => <strong>{r.title}</strong>,
            },
            {
              key: 'desc',
              header: 'Popis',
              render: (r) => <span style={{ color: 'var(--vet-text-muted)' }}>{r.desc}</span>,
            },
            {
              key: 'status',
              header: 'Stav',
              render: (r) => (
                <Badge tone={r.status === 'Aktivní' ? 'success' : 'info'}>{r.status}</Badge>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
};

export function isOptionalModuleId(id: string): id is OptionalModuleId {
  return ['M05', 'M06', 'M07', 'M08', 'M09', 'M10', 'M12', 'M13'].includes(id);
}
