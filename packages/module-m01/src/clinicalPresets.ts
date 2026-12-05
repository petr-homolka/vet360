import type { Patient, PatientCategory } from '@vet360/shared-domain';
import type { AutocompleteOption } from '@vet360/ui';
import type { ClinicalVisit } from './types.js';

function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function addDaysIso(days: number, baseDate: Date = new Date()): string {
  const d = new Date(baseDate.getTime());
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export interface DiagnosisPreset {
  name: string;
  categories: PatientCategory[];
  reviewAfterDays?: number;
  templateKeyword?: string;
  defaultInstructions?: string;
}

export const DIAGNOSIS_PRESETS: DiagnosisPreset[] = [
  {
    name: 'Kolika (spastická / mírná)',
    categories: ['EQUINE'],
    reviewAfterDays: 1,
    templateKeyword: 'kolik',
    defaultInstructions:
      'Sledujte příjem vody, frekvenci kálení a projevy neklidu. Bez jadrného krmiva po dobu 24 hodin, při zhoršení ihned volejte.',
  },
  {
    name: 'Kulhání končetiny (akutní)',
    categories: ['EQUINE', 'COMPANION'],
    reviewAfterDays: 7,
    templateKeyword: 'kulh',
    defaultInstructions:
      'Klidový režim bez zátěže, omezení výběhu / procházky pouze na vodítku do kontroly.',
  },
  {
    name: 'Schvácení kopyt (laminitida)',
    categories: ['EQUINE'],
    reviewAfterDays: 3,
    defaultInstructions:
      'Boxový klid na hluboké měkké podestýlce, vysadit jádro a pastvu, podávat pouze máčené seno.',
  },
  {
    name: 'Rána / tržné poranění – ošetření a sutura',
    categories: ['EQUINE', 'COMPANION', 'LIVESTOCK'],
    reviewAfterDays: 10,
    templateKeyword: 'rán',
    defaultInstructions:
      'Ránu udržujte v čistotě a suchu, zabraňte lízání nebo znečištění. Kontrola / vytažení stehů dle termínu.',
  },
  {
    name: 'Otitis externa (zánět vnějšího zvukovodu)',
    categories: ['COMPANION'],
    reviewAfterDays: 7,
    templateKeyword: 'uší',
    defaultInstructions:
      'Ucho před aplikací kapek jemně očistěte předepsaným roztokem, nekoupat a chránit před průvanem.',
  },
  {
    name: 'Akutní gastroenteritida (průjem / zvracení)',
    categories: ['COMPANION'],
    reviewAfterDays: 3,
    templateKeyword: 'diet',
    defaultInstructions:
      'Nasazení šetřící diety v malých častých dávkách, stálý přístup k čisté vodě. Při apatii či přetrvávajícím zvracení kontrola.',
  },
  {
    name: 'Infekce horních cest dýchacích',
    categories: ['COMPANION', 'EQUINE', 'LIVESTOCK'],
    reviewAfterDays: 5,
    defaultInstructions:
      'Klidový režim v teplém a bezprašném prostředí, kontrola teploty 1× denně.',
  },
  {
    name: 'Preventivní vakcinace (očkování)',
    categories: ['COMPANION', 'EQUINE', 'LIVESTOCK'],
    defaultInstructions:
      'Po očkování 48 hodin klidový režim bez zvýšené fyzické zátěže a koupání.',
  },
  {
    name: 'Dermatitida / alergická reakce kůže',
    categories: ['COMPANION', 'EQUINE'],
    reviewAfterDays: 10,
    defaultInstructions:
      'Sledujte svědivost a rozsah ložisek, neměňte krmivo bez konzultace.',
  },
  {
    name: 'Infekce močových cest (cystitida)',
    categories: ['COMPANION'],
    reviewAfterDays: 7,
    defaultInstructions:
      'Zajistěte zvýšený příjem tekutin a častější venčení. Na kontrolu přineste ranní vzorek moči.',
  },
  {
    name: 'Mastitida (zánět mléčné žlázy)',
    categories: ['LIVESTOCK'],
    reviewAfterDays: 3,
    defaultInstructions:
      'Pravidelné oddojování postižené čtvrti do samostatné nádoby, přísné dodržení ochranné lhůty mléka a masa.',
  },
  {
    name: 'Korekce chrupu / ošetření zubů',
    categories: ['EQUINE', 'COMPANION', 'EXOTIC'],
    defaultInstructions:
      'Po sedaci 2–3 hodiny bez krmení do plného probuzení polykacího reflexu.',
  },
  {
    name: 'Porodní asistence / poporodní kontrola',
    categories: ['LIVESTOCK', 'EQUINE', 'COMPANION'],
    reviewAfterDays: 2,
    defaultInstructions:
      'Sledujte odchod lůžka, tělesnou teplotu matky a příjem mleziva u mláďat.',
  },
  {
    name: 'Parazitóza – odčervení',
    categories: ['COMPANION', 'EQUINE', 'LIVESTOCK', 'EXOTIC', 'WILDLIFE'],
    defaultInstructions:
      'Po podání odčervení zlikvidujte trus z výběhu / kotce během prvních 48 hodin.',
  },
  {
    name: 'Dehydratace / vyčerpání – rehydratace',
    categories: ['WILDLIFE', 'EXOTIC', 'COMPANION'],
    reviewAfterDays: 1,
    defaultInstructions:
      'Udržujte v teple a klidu v temném boxu, postupně nabízejte vlažné tekutiny.',
  },
];

export interface RecommendedMedicationPlan {
  doseQty: string;
  doseUnit: string;
  freq: string;
  durQty: string;
  durUnit: string;
  reviewAfterDays?: number;
  templateKeyword?: string;
  defaultInstructions?: string;
}

interface MedicineRule {
  keywords: string[];
  displayName: string;
  subtitle: string;
  plans: Array<{
    speciesCodes?: string[];
    categories?: PatientCategory[];
    plan: RecommendedMedicationPlan;
  }>;
}

export const MEDICINE_DOSAGE_PRESETS: MedicineRule[] = [
  {
    keywords: ['melox', 'metacam', 'loxicom'],
    displayName: 'Meloxidyl / Meloxikam',
    subtitle: 'Meloxicamum (NSAID analgetikum / antiflogistikum)',
    plans: [
      {
        speciesCodes: ['KOC'],
        plan: {
          doseQty: '0.5',
          doseUnit: 'ml',
          freq: '1× denně',
          durQty: '5',
          durUnit: 'dní',
          reviewAfterDays: 5,
          defaultInstructions: 'Podávat vždy s krmivem. Při nechutenství nebo zvracení lék ihned vysaďte a volejte.',
        },
      },
      {
        categories: ['COMPANION'],
        plan: {
          doseQty: '1.5',
          doseUnit: 'ml',
          freq: '1× denně',
          durQty: '5',
          durUnit: 'dní',
          reviewAfterDays: 7,
          defaultInstructions: 'Podávat 1× denně spolu s krmivem. Vždy ponechte volný přístup k vodě.',
        },
      },
      {
        categories: ['EQUINE'],
        plan: {
          doseQty: '15',
          doseUnit: 'ml',
          freq: '1× denně',
          durQty: '5',
          durUnit: 'dní',
          reviewAfterDays: 5,
          defaultInstructions: 'Podávat perorálně s krmivem 1× denně. Sledovat chuť k žrádlu a trus.',
        },
      },
      {
        categories: ['LIVESTOCK'],
        plan: {
          doseQty: '20',
          doseUnit: 'ml',
          freq: 'jednorázově',
          durQty: '1',
          durUnit: 'dní',
          reviewAfterDays: 3,
          defaultInstructions: 'Dodržte ochrannou lhůtu pro maso a mléko dle záznamu.',
        },
      },
    ],
  },
  {
    keywords: ['buscopan', 'butylskopolamin', 'metamizol'],
    displayName: 'Buscopan compositum inj.',
    subtitle: 'Butylscopolamini bromidum + Metamizolum (spasmolytikum)',
    plans: [
      {
        categories: ['EQUINE'],
        plan: {
          doseQty: '20',
          doseUnit: 'ml',
          freq: 'jednorázově',
          durQty: '1',
          durUnit: 'dní',
          reviewAfterDays: 1,
          templateKeyword: 'kolik',
          defaultInstructions:
            'Bez jadrného krmiva 24 hodin, sledovat příjem vody a stolici. Při návratu bolestivosti okamžitě volejte.',
        },
      },
      {
        categories: ['LIVESTOCK'],
        plan: {
          doseQty: '25',
          doseUnit: 'ml',
          freq: 'jednorázově',
          durQty: '1',
          durUnit: 'dní',
          reviewAfterDays: 1,
        },
      },
      {
        categories: ['COMPANION'],
        plan: {
          doseQty: '1',
          doseUnit: 'ml',
          freq: '2× denně',
          durQty: '3',
          durUnit: 'dní',
          reviewAfterDays: 3,
        },
      },
    ],
  },
  {
    keywords: ['amox', 'synulox', 'clavubactin', 'kesium', 'noroclav'],
    displayName: 'Synulox / Amoxicilin + klavulanát',
    subtitle: 'Amoxicillinum + Acidum clavulanicum (širokospektré ATB)',
    plans: [
      {
        speciesCodes: ['KOC'],
        plan: {
          doseQty: '1',
          doseUnit: 'tbl',
          freq: '2× denně',
          durQty: '7',
          durUnit: 'dní',
          reviewAfterDays: 7,
          defaultInstructions: 'Podávat přesně po 12 hodinách a dobrat celé balení i po zlepšení stavu.',
        },
      },
      {
        categories: ['COMPANION'],
        plan: {
          doseQty: '1',
          doseUnit: 'tbl',
          freq: '2× denně',
          durQty: '7',
          durUnit: 'dní',
          reviewAfterDays: 7,
          defaultInstructions: 'Podávat po 12 hodinách s malým množstvím krmiva, dobrat celé předepsané období.',
        },
      },
      {
        categories: ['LIVESTOCK'],
        plan: {
          doseQty: '15',
          doseUnit: 'ml',
          freq: '1× denně',
          durQty: '5',
          durUnit: 'dní',
          reviewAfterDays: 5,
        },
      },
    ],
  },
  {
    keywords: ['enroflox', 'baytril', 'enroxil'],
    displayName: 'Baytril / Enrofloxacin',
    subtitle: 'Enrofloxacinum (fluorochinolonové ATB)',
    plans: [
      {
        categories: ['COMPANION'],
        plan: {
          doseQty: '1',
          doseUnit: 'tbl',
          freq: '1× denně',
          durQty: '7',
          durUnit: 'dní',
          reviewAfterDays: 7,
          defaultInstructions: 'Podávat 1× denně ve stejnou dobu, zajistit dostatek vody.',
        },
      },
      {
        categories: ['EXOTIC', 'WILDLIFE'],
        plan: {
          doseQty: '0.2',
          doseUnit: 'ml',
          freq: '1× denně',
          durQty: '7',
          durUnit: 'dní',
          reviewAfterDays: 7,
        },
      },
      {
        categories: ['LIVESTOCK'],
        plan: {
          doseQty: '10',
          doseUnit: 'ml',
          freq: '1× denně',
          durQty: '5',
          durUnit: 'dní',
          reviewAfterDays: 5,
        },
      },
    ],
  },
  {
    keywords: ['flunixin', 'finadyne', 'flunix'],
    displayName: 'Flunixin inj.',
    subtitle: 'Flunixinum (NSAID pro koně a skot)',
    plans: [
      {
        categories: ['EQUINE'],
        plan: {
          doseQty: '10',
          doseUnit: 'ml',
          freq: '1× denně',
          durQty: '3',
          durUnit: 'dní',
          reviewAfterDays: 2,
          defaultInstructions: 'Sledovat projev bolesti a příjem krmiva. Nepřekračovat doporučenou dávku.',
        },
      },
      {
        categories: ['LIVESTOCK'],
        plan: {
          doseQty: '15',
          doseUnit: 'ml',
          freq: '1× denně',
          durQty: '3',
          durUnit: 'dní',
          reviewAfterDays: 3,
        },
      },
    ],
  },
  {
    keywords: ['surolan', 'easotic', 'otibiovin', 'aurizon'],
    displayName: 'Ušní kapky (Surolan / Easotic)',
    subtitle: 'Lokální antimykotikum, antibiotikum a kortikoid do ucha',
    plans: [
      {
        categories: ['COMPANION'],
        plan: {
          doseQty: '5',
          doseUnit: 'kapky',
          freq: '2× denně',
          durQty: '7',
          durUnit: 'dní',
          reviewAfterDays: 7,
          templateKeyword: 'uší',
          defaultInstructions:
            'Kapat do čistého zvukovodu 2× denně a jemně promnout bázi ucha.',
        },
      },
    ],
  },
  {
    keywords: ['panacur', 'fenbendazol', 'eqvalan', 'ivermektin', 'drontal', 'milbemax'],
    displayName: 'Antiparazitikum (odčervení)',
    subtitle: 'Odčervovací přípravek',
    plans: [
      {
        categories: ['COMPANION'],
        plan: {
          doseQty: '1',
          doseUnit: 'tbl',
          freq: 'jednorázově',
          durQty: '1',
          durUnit: 'dní',
          defaultInstructions: 'Podat jednorázově dle hmotnosti zvířete, opakování za 3 měsíce.',
        },
      },
      {
        categories: ['EQUINE'],
        plan: {
          doseQty: '1',
          doseUnit: 'ks',
          freq: 'jednorázově',
          durQty: '1',
          durUnit: 'dní',
          defaultInstructions: 'Aplikovat celou dávku pasty na kořen jazyka dle hmotnosti koně.',
        },
      },
    ],
  },
  {
    keywords: ['nobivac', 'biocan', 'proteqflu', 'versican', 'purevax'],
    displayName: 'Vakcína',
    subtitle: 'Preventivní imunizace',
    plans: [
      {
        categories: ['COMPANION', 'EQUINE', 'LIVESTOCK'],
        plan: {
          doseQty: '1',
          doseUnit: 'ml',
          freq: 'jednorázově',
          durQty: '1',
          durUnit: 'dní',
          defaultInstructions:
            'Po očkování dodržet 48 hodin klidového režimu bez zátěže.',
        },
      },
    ],
  },
];

export function getDiagnosisSuggestions(
  patient?: Patient,
  pastVisits: ClinicalVisit[] = []
): AutocompleteOption[] {
  const category = patient?.category;
  const matching: DiagnosisPreset[] = [];
  const others: DiagnosisPreset[] = [];

  for (const preset of DIAGNOSIS_PRESETS) {
    if (!category || preset.categories.includes(category)) {
      matching.push(preset);
    } else {
      others.push(preset);
    }
  }

  const presetOptions: AutocompleteOption[] = [...matching, ...others].map((p) => ({
    value: p.name,
    label: p.name,
    badge: category && p.categories.includes(category) ? 'Doporučeno' : undefined,
    meta: p,
  }));

  const seen = new Set(presetOptions.map((o) => norm(o.value)));
  for (const v of pastVisits) {
    const diag = v.diagnosisText.trim();
    if (!diag || seen.has(norm(diag))) continue;
    seen.add(norm(diag));
    presetOptions.push({
      value: diag,
      label: diag,
      badge: 'Z historie',
    });
  }

  return presetOptions;
}

export function getQuickMedicinePresets(patient?: Patient): AutocompleteOption[] {
  const cat = patient?.category;
  const code = patient?.speciesCode;

  return MEDICINE_DOSAGE_PRESETS.filter((rule) =>
    rule.plans.some(
      (p) =>
        (!p.speciesCodes || (code && p.speciesCodes.includes(code))) &&
        (!p.categories || !cat || p.categories.includes(cat))
    )
  ).map((rule) => ({
    value: rule.displayName,
    label: rule.displayName,
    subtitle: rule.subtitle,
    badge: 'Časté',
  }));
}

export function getRecommendedMedicationPlan(
  medicineName: string,
  substances: string[] = [],
  patient?: Patient
): RecommendedMedicationPlan | null {
  const haystack = norm(`${medicineName} ${substances.join(' ')}`);
  if (!haystack.trim()) return null;

  const matchedRule = MEDICINE_DOSAGE_PRESETS.find((rule) =>
    rule.keywords.some((kw) => haystack.includes(norm(kw)))
  );
  if (!matchedRule) return null;

  const code = patient?.speciesCode;
  const cat = patient?.category;

  if (code) {
    const bySpecies = matchedRule.plans.find(
      (p) => p.speciesCodes && p.speciesCodes.includes(code)
    );
    if (bySpecies) return bySpecies.plan;
  }

  if (cat) {
    const byCat = matchedRule.plans.find(
      (p) => !p.speciesCodes && p.categories && p.categories.includes(cat)
    );
    if (byCat) return byCat.plan;
  }

  // Fallback only if the medicine has a single species-agnostic rule without category filter mismatch
  if (!cat && matchedRule.plans.length > 0) {
    return matchedRule.plans[0].plan;
  }

  return null;
}
