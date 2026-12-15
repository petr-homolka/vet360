import type { UskvblSpcSection } from '@vet360/shared-domain';

export type SemanticSpcCategory =
  | 'indications'
  | 'contraindications'
  | 'dosing'
  | 'withdrawal'
  | 'adverse'
  | 'interactions'
  | 'composition'
  | 'storage'
  | 'other';

export interface SemanticSpcCategoryMeta {
  id: SemanticSpcCategory;
  label: string;
  tone: 'success' | 'danger' | 'info' | 'warning' | 'neutral';
  borderColor: string;
  bgColor: string;
}

export const SEMANTIC_SPC_CATEGORIES: Record<SemanticSpcCategory, SemanticSpcCategoryMeta> = {
  indications: {
    id: 'indications',
    label: 'Indikace',
    tone: 'success',
    borderColor: '#b9ebd6',
    bgColor: '#f3fbf7',
  },
  dosing: {
    id: 'dosing',
    label: 'Dávkování a podání',
    tone: 'info',
    borderColor: '#d8d4fb',
    bgColor: '#f7f6fe',
  },
  contraindications: {
    id: 'contraindications',
    label: 'Kontraindikace',
    tone: 'danger',
    borderColor: '#f5c2cb',
    bgColor: '#fdf2f4',
  },
  withdrawal: {
    id: 'withdrawal',
    label: 'Ochranné lhůty',
    tone: 'warning',
    borderColor: '#f5d9a6',
    bgColor: '#fffaf0',
  },
  adverse: {
    id: 'adverse',
    label: 'Nežádoucí účinky',
    tone: 'warning',
    borderColor: '#f5d9a6',
    bgColor: '#fffaf0',
  },
  interactions: {
    id: 'interactions',
    label: 'Březost a interakce',
    tone: 'info',
    borderColor: '#d8d4fb',
    bgColor: '#f7f6fe',
  },
  composition: {
    id: 'composition',
    label: 'Složení',
    tone: 'neutral',
    borderColor: '#e3e3e3',
    bgColor: '#ffffff',
  },
  storage: {
    id: 'storage',
    label: 'Uchovávání a použitelnost',
    tone: 'neutral',
    borderColor: '#e3e3e3',
    bgColor: '#ffffff',
  },
  other: {
    id: 'other',
    label: 'Ostatní údaje',
    tone: 'neutral',
    borderColor: '#e3e3e3',
    bgColor: '#ffffff',
  },
};

export function classifySpcSection(sec: UskvblSpcSection): SemanticSpcCategory {
  const t = `${sec.key ?? ''} ${sec.title ?? ''}`.toLowerCase();
  if (t.includes('3.3') || t.includes('4.3') || t.includes('kontraindik')) return 'contraindications';
  if (t.includes('3.12') || t.includes('4.11') || t.includes('ochranné lhůt') || t.includes('ochranná lhůt')) return 'withdrawal';
  if (t.includes('3.9') || t.includes('4.9') || t.includes('dávkov') || t.includes('cesta podání') || t.includes('způsob pod')) return 'dosing';
  if (t.includes('3.2') || t.includes('4.2') || t.includes('indikac')) return 'indications';
  if (t.includes('3.6') || t.includes('4.6') || t.includes('nežádouc')) return 'adverse';
  if (
    t.includes('3.4') ||
    t.includes('3.5') ||
    t.includes('3.7') ||
    t.includes('3.8') ||
    t.includes('4.7') ||
    t.includes('4.8') ||
    t.includes('březost') ||
    t.includes('laktac') ||
    t.includes('interakc') ||
    t.includes('zvláštní opatření') ||
    t.includes('zvláštní upozornění')
  ) {
    return 'interactions';
  }
  if (t.includes('2.') || t.includes('složen') || t.includes('léčivá látk')) return 'composition';
  if (t.includes('5.') || t.includes('6.') || t.includes('uchováv') || t.includes('doba použitelnost') || t.includes('exspirac')) {
    return 'storage';
  }
  return 'other';
}

export interface FormattedSpcParagraph {
  kind: 'subheading' | 'bullet' | 'paragraph';
  text: string;
}

export interface ParsedSpcBlock {
  id: string;
  level: 1 | 2; // 1 = hlavní kapitola (1., 2., 3.), 2 = podkapitola (3.1, 3.2, 4.2...)
  number?: string;
  title: string;
  category: SemanticSpcCategory;
  paragraphs: FormattedSpcParagraph[];
}

function cleanGluedUnits(line: string): string {
  // Fix glued table cells like "Calcii gluconas monohydricus240 mg" -> "Calcii gluconas monohydricus — 240 mg"
  return line
    .replace(/([a-záčďéěíňóřšťúůýž])(\d+(?:[.,]\d+)?\s*(?:mg|g|ml|mcg|µg|IU|MJ|mmol|%))/gi, '$1 — $2')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function parseLinesIntoParagraphs(lines: string[]): FormattedSpcParagraph[] {
  const out: FormattedSpcParagraph[] = [];
  for (const raw of lines) {
    const line = cleanGluedUnits(raw);
    if (!line || line === 'PŘÍLOHA I' || line === 'SOUHRN ÚDAJŮ O PŘÍPRAVKU') continue;
    if (/^[-•–*]\s+/.test(line)) {
      out.push({ kind: 'bullet', text: line.replace(/^[-•–*]\s+/, '').trim() });
    } else if (
      (line.endsWith(':') && line.length <= 90) ||
      /^(Léčivé látky|Pomocné látky|Každý ml obsahuje|Každá tableta obsahuje|Zvláštní opatření)/i.test(line)
    ) {
      out.push({ kind: 'subheading', text: line });
    } else {
      out.push({ kind: 'paragraph', text: line });
    }
  }
  return out;
}

/**
 * Parses raw SPC fullText (or sections) into clean hierarchical chapters (H2),
 * subchapters (H3), subheadings (H4), bullets and paragraphs, supporting both
 * EU QRD v9 (3.1–3.12) and v8 (4.1–4.11) even when DOCX headings have no space after the number.
 */
export function parseSemanticSpcBlocks(
  sections: UskvblSpcSection[],
  fullText?: string
): { blocks: ParsedSpcBlock[]; indicationsSummary?: string } {
  const sourceText =
    fullText && fullText.trim().length > 0
      ? fullText
      : sections.map((s) => `${s.title}\n${s.content}`).join('\n');

  const lines = sourceText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const blocks: ParsedSpcBlock[] = [];
  let current: { level: 1 | 2; number?: string; title: string; rawLines: string[] } | null = null;

  const headingRegex = /^([1-9](?:\.[0-9]{1,2})?)\.?[ \t]*([A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ].{2,120})$/;

  for (const line of lines) {
    const m = line.match(headingRegex);
    if (m) {
      if (current) {
        const paragraphs = parseLinesIntoParagraphs(current.rawLines);
        if (paragraphs.length > 0 || current.level === 1) {
          blocks.push({
            id: `spc_b_${blocks.length}`,
            level: current.level,
            number: current.number,
            title: current.title,
            category: classifySpcSection({
              key: current.number ?? '',
              title: `${current.number ?? ''} ${current.title}`,
              content: '',
            }),
            paragraphs,
          });
        }
      }
      const num = m[1];
      const titleText = m[2].trim();
      const isSub = num.includes('.');
      current = {
        level: isSub ? 2 : 1,
        number: isSub ? num : `${num}.`,
        title: titleText,
        rawLines: [],
      };
    } else if (current) {
      current.rawLines.push(line);
    }
  }

  if (current) {
    const paragraphs = parseLinesIntoParagraphs(current.rawLines);
    if (paragraphs.length > 0 || current.level === 1) {
      blocks.push({
        id: `spc_b_${blocks.length}`,
        level: current.level,
        number: current.number,
        title: current.title,
        category: classifySpcSection({
          key: current.number ?? '',
          title: `${current.number ?? ''} ${current.title}`,
          content: '',
        }),
        paragraphs,
      });
    }
  }

  // Fallback if no numbered headings were detected at all
  if (blocks.length === 0 && sections.length > 0) {
    sections.forEach((sec, idx) => {
      blocks.push({
        id: `spc_fb_${idx}`,
        level: 2,
        title: sec.title,
        category: classifySpcSection(sec),
        paragraphs: parseLinesIntoParagraphs(sec.content.split(/\r?\n/)),
      });
    });
  }

  const indBlock = blocks.find((b) => b.category === 'indications' && b.paragraphs.length > 0);
  const indicationsSummary = indBlock
    ? indBlock.paragraphs
        .map((p) => p.text)
        .join(' ')
        .slice(0, 420)
    : undefined;

  return { blocks, indicationsSummary };
}

export interface TextToken {
  text: string;
  substanceLink?: string;
}

/**
 * Splits a text string into plain segments and clickable inline links for any
 * active substance mentioned in the text (e.g. "Calcii gluconas monohydricus").
 */
export function tokenizeTextWithSubstances(text: string, substances: string[]): TextToken[] {
  const validSubs = substances
    .map((s) => s.trim())
    .filter((s) => s.length >= 4)
    .sort((a, b) => b.length - a.length);
  if (validSubs.length === 0) return [{ text }];

  // Match full substance names AND their primary Latin/Czech stem (first word >= 5 chars)
  const candidates: Array<{ pattern: string; target: string }> = [];
  const seen = new Set<string>();
  for (const sub of validSubs) {
    const lower = sub.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      candidates.push({ pattern: sub, target: sub });
    }
    const firstWord = sub.split(/\s+/)[0];
    if (firstWord && firstWord.length >= 6 && !seen.has(firstWord.toLowerCase())) {
      seen.add(firstWord.toLowerCase());
      candidates.push({ pattern: firstWord, target: sub });
    }
  }
  candidates.sort((a, b) => b.pattern.length - a.pattern.length);

  const escaped = candidates.map((c) => c.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(re);
  const tokens: TextToken[] = [];
  for (const part of parts) {
    if (!part) continue;
    const match = candidates.find((c) => c.pattern.toLowerCase() === part.toLowerCase());
    if (match) {
      tokens.push({ text: part, substanceLink: match.target });
    } else {
      tokens.push({ text: part });
    }
  }
  return tokens;
}

const ATCVET_PREFIXES: Array<[string, string]> = [
  ['QM01A', 'Nesteroidní protizánětlivá a protirevmatická léčiva (NSAID)'],
  ['QM01', 'Protizánětlivá a protirevmatická léčiva'],
  ['QJ01C', 'Beta-laktamová antibiotika, peniciliny'],
  ['QJ01D', 'Cefalosporiny a ostatní beta-laktamy'],
  ['QJ01M', 'Chinolonová a fluorochinolonová antibiotika'],
  ['QJ01A', 'Tetracyklinová antibiotika'],
  ['QJ01F', 'Makrolidy, linkosamidy a streptograminy'],
  ['QJ01G', 'Aminoglykosidová antibiotika'],
  ['QJ01E', 'Sulfonamidy a trimethoprim'],
  ['QJ01', 'Antibakteriální léčiva pro systémovou aplikaci'],
  ['QJ51', 'Antibakteriální léčiva k intramamárnímu podání'],
  ['QP52', 'Anthelmintika (odčervení)'],
  ['QP53', 'Ektoparazitika, insekticidy a repelenty'],
  ['QP54', 'Endektocidy (makrocyklické laktony)'],
  ['QP51', 'Antiprotozoika (antikokcidika aj.)'],
  ['QI07', 'Imunologické přípravky pro psy (vakcíny)'],
  ['QI06', 'Imunologické přípravky pro kočky (vakcíny)'],
  ['QI05', 'Imunologické přípravky pro koňovité (vakcíny)'],
  ['QI02', 'Imunologické přípravky pro skot (vakcíny)'],
  ['QI09', 'Imunologické přípravky pro prasata (vakcíny)'],
  ['QI01', 'Imunologické přípravky pro drůbež (vakcíny)'],
  ['QI', 'Imunologické veterinární přípravky (vakcíny a séra)'],
  ['QN01', 'Anestetika (celková a lokální)'],
  ['QN02', 'Analgetika'],
  ['QN05', 'Psycholeptika a sedativa'],
  ['QH02', 'Kortikosteroidy pro systémovou aplikaci'],
  ['QD01', 'Antimykotika pro dermatologické použití'],
  ['QD02', 'Emoliencia a protektiva (kožní péče)'],
  ['QD03', 'Přípravky k léčbě ran a vředů'],
  ['QD06', 'Antibiotika a chemoterapeutika pro dermatologické použití'],
  ['QD07', 'Dermatologické kortikosteroidy'],
  ['QD08', 'Antiseptika a dezinficiencia (kožní / šampony)'],
  ['QD11', 'Ostatní dermatologika (antipruritika aj.)'],
  ['QD', 'Dermatologické přípravky'],
  ['QA01', 'Stomatologické přípravky'],
  ['QA02', 'Léčiva k terapii poruch acidity (antacida, antiulceróza)'],
  ['QA03', 'Spasmolytika a léčiva funkčních poruch GIT'],
  ['QA04', 'Antiemetika'],
  ['QA07', 'Antidiaroika a střevní antiinfektiva'],
  ['QA11', 'Vitaminy'],
  ['QA12', 'Minerální doplňky'],
  ['QA', 'Léčiva pro trávicí trakt a metabolismus'],
  ['QB05', 'Náhrady plazmy a infuzní roztoky'],
  ['QB', 'Krev a krvetvorné orgány'],
  ['QC09', 'Léčiva ovlivňující renin-angiotenzinový systém (kardiologie)'],
  ['QC01', 'Kardiaka'],
  ['QC03', 'Diuretika'],
  ['QC', 'Kardiovaskulární systém'],
  ['QG01', 'Gynekologická antiinfektiva a antiseptika'],
  ['QG02', 'Ostatní gynekologika (uterotonika aj.)'],
  ['QG03', 'Pohlavní hormony a modulátory genitálního systému'],
  ['QG', 'Urogenitální systém a pohlavní hormony'],
  ['QL', 'Cytostatika a imunomodulační léčiva'],
  ['QR03', 'Léčiva k terapii onemocnění dýchacích cest'],
  ['QR', 'Respirační systém'],
  ['QS01', 'Oftalmologika (oční přípravky)'],
  ['QS02', 'Otologika (ušní přípravky)'],
  ['QS', 'Smyslové orgány (oko, ucho)'],
  ['QV', 'Ostatní veterinární přípravky'],
];

export function describeAtcVetCode(code: string): string {
  const norm = code.trim().toUpperCase();
  for (const [prefix, desc] of ATCVET_PREFIXES) {
    if (norm.startsWith(prefix)) return desc;
  }
  return 'Veterinární léčivý přípravek (ATCvet)';
}

export interface SubstanceClinicalMonograph {
  group: string;
  mechanism: string;
  indications: string;
  caution: string;
  withdrawalNote?: string;
}

const CLINICAL_MONOGRAPHS: Array<[string, SubstanceClinicalMonograph]> = [
  [
    'meloxicam',
    {
      group: 'NSAID (oxikamy, preferenční inhibitor COX-2)',
      mechanism: 'Inhibuje syntézu prostaglandinů převážně přes COX-2; působí protizánětlivě, analgeticky a antipyreticky.',
      indications: 'Akutní i chronické bolesti pohybového aparátu, pooperační analgezie, mastitidy a respirační záněty u skotu a prasat.',
      caution: 'Nepodávat dehydratovaným, hypovolemickým nebo hypotenzním pacientům, při GIT vředech či renální insuficienci. Nekombinovat s jinými NSAID ani kortikosteroidy.',
      withdrawalNote: 'U potravinových zvířat (skot, prasata, koně) vždy ověřit přesnou ochrannou lhůtu masa a mléka v SPC konkrétního přípravku.',
    },
  ],
  [
    'amoxicillin',
    {
      group: 'Širokospektré beta-laktamové antibiotikum (aminopenicilin)',
      mechanism: 'Baktericidně inhibuje syntézu buněčné stěny grampozitivních i části gramnegativních bakterií.',
      indications: 'Infekce dýchacích cest, močového traktu, kůže, měkkých tkání a GIT u psů, koček i hospodářských zvířat.',
      caution: 'Nepodávat při přecitlivělosti na peniciliny/cefalosporiny. Vysoce rizikové u drobných býložravců (králíci, morčata, křečci) — riziko fatální dysbiózy.',
      withdrawalNote: 'Při aplikaci potravinovým zvířatům hlídat ochranné lhůty pro maso a mléko dle koncentrace a lékové formy (LA vs. standard).',
    },
  ],
  [
    'clavulan',
    {
      group: 'Inhibitor beta-laktamáz (kombinace s amoxicilinem)',
      mechanism: 'Ireverzibilně inaktivuje beta-laktamázy produkované rezistentními kmeny bakterií a chrání tak amoxicilin.',
      indications: 'Vždy v fixní kombinaci s amoxicilinem u infekcí kůže, dutiny ústní, močových a dýchacích cest.',
      caution: 'Stejná omezení jako u penicilinů; nepodávat drobným hlodavcům a králíkům.',
    },
  ],
  [
    'enrofloxacin',
    {
      group: 'Fluorochinolonové antibiotikum (kriticky významné ATB)',
      mechanism: 'Baktericidně inhibuje bakteriální DNA-gyrázu a topoizomerázu IV.',
      indications: 'Cílená léčba komplikovaných bakteriálních infekcí na základě antibiogramu (kategorie B dle EMA/ÚSKVBL).',
      caution: 'Vyhnout se u rostoucích štěňat (poškození kloubních chrupavek). U koček přísně dodržovat max. dávku (riziko retinotoxicity a slepoty).',
      withdrawalNote: 'Podléhá pravidlům uvážlivého používání ATB; u potravinových zvířat dodržet přesné ochranné lhůty.',
    },
  ],
  [
    'marbofloxacin',
    {
      group: 'Fluorochinolonové antibiotikum 3. generace',
      mechanism: 'Baktericidní inhibice DNA-gyrázy se širokým spektrem zejména proti G− bakteriím a mykoplazmatům.',
      indications: 'Pyodermie, otitidy, infekce močových a dýchacích cest, akutní mastitidy (cíleně dle citlivosti).',
      caution: 'Nepoužívat u mladých rostoucích psů velkých plemen. Rezervní antibiotikum — předepisovat dle citlivosti.',
    },
  ],
  [
    'praziquantel',
    {
      group: 'Anthelmintikum (izochinolin-pyrazinový derivát)',
      mechanism: 'Zvyšuje permeabilitu buněčné membrány tasemnic pro vápník → spastická paralýza a odloučení parazita.',
      indications: 'Léčba a prevence infekcí tasemnicemi (Dipylidium, Taenia, Echinococcus) u psů a koček; často v kombinaci s pyrantel/febantel.',
      caution: 'Obecně velmi dobře snášen; u velmi mladých štěňat a koťat dodržet minimální věk/hmotnost dle SPC.',
    },
  ],
  [
    'fenbendazol',
    {
      group: 'Širokospektré benzimidazolové anthelmintikum',
      mechanism: 'Váže se na tubulin parazita, blokuje tvorbu mikrotubulů a vyčerpává energetické zásoby helmintů a Giardia spp.',
      indications: 'Škrkavky, měchovci, tenkohlavci, vybrané tasemnice a giardióza u psů, koček, koní i přežvýkavců.',
      caution: 'Vysoká bezpečnostní rezerva; v prvním trimestru březosti používat dle pokynů konkrétního SPC.',
    },
  ],
  [
    'ivermectin',
    {
      group: 'Endektocid (makrocyklický lakton – avermektin)',
      mechanism: 'Aktivuje glutamátem řízené chloridové kanály bezobratlých → paralýza endo- i ektoparazitů.',
      indications: 'Hlístice, zákožky, vši a střečci u skotu, prasat, ovcí a koní.',
      caution: 'POZOR u psů s mutací genu MDR1 (kolie, šeltie, australský ovčák aj.) — riziko těžké neurotoxicity! Nepoužívat mimo registrované druhy bez odborného posouzení.',
      withdrawalNote: 'Významné ochranné lhůty pro maso; u dojnic produkujících mléko pro lidskou spotřebu bývá kontraindikován.',
    },
  ],
  [
    'carprofen',
    {
      group: 'NSAID (derivát kyseliny propionové)',
      mechanism: 'Protizánětlivý a analgetický účinek inhibicí cyklooxygenázy (převážně COX-2).',
      indications: 'Osteoartritida, záněty pohybového aparátu a pooperační tlumení bolesti u psů.',
      caution: 'U koček dlouhý poločas eliminace — jen v indikovaných jednorázových dávkách dle SPC. Hlídat játra, ledviny a GIT.',
    },
  ],
  [
    'fipronil',
    {
      group: 'Ektoparazitikum (fenylpyrazol)',
      mechanism: 'Blokuje GABA-dependentní chloridové kanály členovců → hyperexcitace a úhyn blech, klíšťat a všenek.',
      indications: 'Léčba a prevence napadení blechami a klíšťaty u psů a koček (spot-on, sprej).',
      caution: 'STRIKTNĚ KONTRAINDIKOVÁNO U KRÁLÍKŮ (riziko fatální toxicity)!',
    },
  ],
  [
    'fluralaner',
    {
      group: 'Systémové ektoparazitikum (izoxazolin)',
      mechanism: 'Selektivní inhibitor GABA a glutamátových chloridových kanálů členovců s dlouhodobým účinkem.',
      indications: 'Dlouhodobá ochrana proti klíšťatům, blechám, demodikóze a svrabu u psů a koček.',
      caution: 'Opatrnost u pacientů s anamnézou epilepsie či neurologických záchvatů.',
    },
  ],
  [
    'dexamethason',
    {
      group: 'Systémový glukokortikoid s dlouhým účinkem',
      mechanism: 'Silný protizánětlivý, imunosupresivní a antialergický účinek bez výrazného mineralokortikoidního efektu.',
      indications: 'Alergické a zánětlivé stavy, šokové stavy, ketóza skotu, indukce porodu dle indikace.',
      caution: 'Nekombinovat s NSAID (riziko perforace GIT). Může vyvolat potrat v pozdní březosti a laminitidu u koní.',
    },
  ],
  [
    'ketamin',
    {
      group: 'Disociační celkové anestetikum',
      mechanism: 'Ne-kompetitivní antagonista NMDA receptorů; zajišťuje somatickou analgezii a kataleptickou anestezii.',
      indications: 'Krátkodobá anestezie a indukce v kombinaci se sedativy (alfa-2 agonisty, benzodiazepiny).',
      caution: 'Nepodávat samotný bez svalového relaxancia/sedativa. Opatrnost u HCM, hypertenze a zvýšeného nitroočního/nitrolebního tlaku.',
    },
  ],
  [
    'xylazin',
    {
      group: 'Alfa-2 adrenergní agonista (sedativum, analgetikum, myorelaxans)',
      mechanism: 'Aktivací centrálních presynaptických alfa-2 receptorů tlumí uvolňování noradrenalinu.',
      indications: 'Sedace, premedikace před anestezií a manipulace u koní, skotu, psů a koček.',
      caution: 'Skot je až 10× citlivější než koně! Způsobuje bradykardii, pokles GIT motility a zvracení u psů/koček.',
    },
  ],
  [
    'butylscopolamin',
    {
      group: 'Parasympatolytikum / spasmolytikum',
      mechanism: 'Blokuje muskarinové receptory hladké svaloviny trávicího a močového traktu → uvolňuje křeče.',
      indications: 'Kolikové bolesti u koní, spasmy GIT a urogenitálního traktu (často v kombinaci s metamizolem).',
      caution: 'Může přechodně zvýšit srdeční frekvenci; nepodávat u paralytického ileu a glaukomu.',
    },
  ],
  [
    'flunixin',
    {
      group: 'NSAID (derivát kyseliny nikotinové)',
      mechanism: 'Silný neselektivní inhibitor COX s výrazným viscerálním analgetickým a antiendotoxickým účinkem.',
      indications: 'Koliky a pohybové záněty u koní, akutní záněty dýchacích cest a mastitidy u skotu a prasat.',
      caution: 'U koní nepodávat intraarteriálně a vyhýbat se IM aplikaci (riziko klostridiové myozitidy). Hlídat GIT a ledviny.',
    },
  ],
  [
    'ceftiofur',
    {
      group: 'Cefalosporin 3. generace (kriticky významné ATB)',
      mechanism: 'Baktericidní inhibice syntézy buněčné stěny; odolný vůči řadě beta-laktamáz.',
      indications: 'Akutní respirační onemocnění, panaricium a metritidy u skotu a prasat (kategorie B — cíleně dle citlivosti).',
      caution: 'Rezervní antibiotikum — nepoužívat preventivně ani jako první volbu bez indikace.',
      withdrawalNote: 'Výhodou u skotu bývá nulová ochranná lhůta na mléko (vždy ověřit v aktuálním SPC přípravku).',
    },
  ],
  [
    'doxycyclin',
    {
      group: 'Tetracyklinové antibiotikum (lipofilní)',
      mechanism: 'Bakteriostatická inhibice proteosyntézy na 30S podjednotce ribozomu.',
      indications: 'Respirační infekce, vektorové nemoci (borelióza, anaplazmóza, ehrlichióza), mykoplazmata a chlamydie.',
      caution: 'U koček vždy zapít vodou nebo podat s krmivem (riziko ezofagitidy a striktury jícnu!). Nepodávat mláďatům ve vývoji zubů.',
    },
  ],
  [
    'chlorhexidin',
    {
      group: 'Lokální antiseptikum a dezinficiens (biguanid)',
      mechanism: 'Narušuje cytoplazmatickou membránu G+ i G− bakterií a kvasinek (Malassezia); působí baktericidně a reziduálně na kůži.',
      indications: 'Léčba a kontrola seboroické dermatitidy, povrchových pyodermií a kvasinkových kožních infekcí u psů a koček (často v kombinaci s mikonazolem).',
      caution: 'Zabránit vniknutí do očí a zvukovodu (riziko ototoxicity při perforovaném bubínku). Zvíře nesmí pěnu olizovat během mytí.',
    },
  ],
  [
    'miconazol',
    {
      group: 'Lokální azolové antimykotikum (imidazol)',
      mechanism: 'Inhibuje syntézu ergosterolu v buněčné membráně hub a kvasinek (Malassezia pachydermatis, dermatofyty).',
      indications: 'Kvasinkové a plísňové infekce kůže a zevního zvukovodu (otitis externa, seboroická dermatitida) u psů a koček.',
      caution: 'Pouze k zevnímu použití; vyhnout se kontaktu s očima a sliznicemi.',
    },
  ],
];

export function getSubstanceMonograph(substanceName: string): SubstanceClinicalMonograph | null {
  const norm = substanceName.trim().toLowerCase();
  for (const [needle, info] of CLINICAL_MONOGRAPHS) {
    if (norm.includes(needle)) return info;
  }
  return null;
}

export interface ClinicalContraindicationItem {
  id: string;
  title: string;
  severity: 'critical' | 'warning';
  species: string[];
  substances: string[];
  description: string;
  alternativeHint: string;
}

export const CLINICAL_CONTRAINDICATIONS: ClinicalContraindicationItem[] = [
  {
    id: 'ci_rabbit_fipronil',
    title: 'Fipronil u králíků (fatální neurotoxicita)',
    severity: 'critical',
    species: ['králíci'],
    substances: ['Fipronilum'],
    description: 'Fipronil je u králíků absolutně kontraindikován — i nízká kožní dávka může vyvolat těžkou anorexii, křeče a úhyn.',
    alternativeHint: 'Zvážit selamektin nebo jiný přípravek výslovně registrovaný pro králíky.',
  },
  {
    id: 'ci_rabbit_penicillins',
    title: 'Perorální peniciliny a amoxicilin u králíků a hlodavců',
    severity: 'critical',
    species: ['králíci'],
    substances: ['Amoxicillinum', 'Acidum clavulanicum'],
    description: 'Ničí fyziologickou grampozitivní střevní mikroflóru drobných býložravců a vyvolávají fatální klostridiovou enterotoxémii.',
    alternativeHint: 'Volit bezpečná ATB dle citlivosti (např. trimethoprim-sulfonamid, enrofloxacin dle indikace).',
  },
  {
    id: 'ci_cat_permethrin',
    title: 'Permethrin u koček (akutní intoxikace)',
    severity: 'critical',
    species: ['kočky'],
    substances: ['Permethrinum'],
    description: 'Kočky postrádají glukuronyltransferázu pro odbourávání pyretroidů; psí spot-on s permethrinem způsobuje u koček třes, křeče a smrt.',
    alternativeHint: 'Používat výhradně antiparazitika registrovaná pro kočky.',
  },
  {
    id: 'ci_cat_enrofloxacin',
    title: 'Předávkování enrofloxacinu u koček (retinotoxicita)',
    severity: 'critical',
    species: ['kočky'],
    substances: ['Enrofloxacinum'],
    description: 'Překročení dávky 5 mg/kg/den může u koček způsobit akutní degeneraci sítnice a trvalou slepotu.',
    alternativeHint: 'Přísně dodržovat dávku ≤ 5 mg/kg/den nebo zvážit jiný fluorochinolon (marbofloxacin) dle antibiogramu.',
  },
  {
    id: 'ci_nsaid_combo',
    title: 'Souběžné podání dvou NSAID nebo NSAID + kortikosteroidů',
    severity: 'critical',
    species: ['psi', 'kočky', 'koně', 'skot', 'prasata'],
    substances: ['Meloxicamum', 'Flunixinum', 'Carprofenum', 'Dexamethasonum'],
    description: 'Kombinace dvou NSAID nebo NSAID s glukokortikoidy dramaticky zvyšuje riziko perforace žaludku/střev a akutního selhání ledvin.',
    alternativeHint: 'Vždy volit jedno NSAID a při přechodu dodržet vymývací periodu (washout).',
  },
  {
    id: 'ci_dog_mdr1_ivermectin',
    title: 'Ivermektin u psů s mutací genu MDR1',
    severity: 'critical',
    species: ['psi'],
    substances: ['Ivermectinum'],
    description: 'U kolií, šeltií, australských ovčáků a příbuzných plemen prochází ivermektin hematoencefalickou bariérou a vyvolává těžkou neurotoxicitu.',
    alternativeHint: 'Ověřit MDR1 status nebo použít bezpečné registrované antiparazitikum.',
  },
  {
    id: 'ci_horse_im_flunixin',
    title: 'Intramuskulární aplikace flunixinu / fenylbutazonu u koní',
    severity: 'warning',
    species: ['koně'],
    substances: ['Flunixinum'],
    description: 'IM podání flunixinu u koní je spojeno s rizikem těžké klostridiové myozitidy; intraarteriální podání může vyvolat šok a křeče.',
    alternativeHint: 'Podávat pomalu intravenózně nebo perorálně dle SPC.',
  },
  {
    id: 'ci_cattle_xylazine',
    title: 'Vysoká citlivost skotu na xylazin',
    severity: 'warning',
    species: ['skot'],
    substances: ['Xylazinum'],
    description: 'Skot je přibližně 10× citlivější na xylazin než koně — koňská dávka je pro skot život ohrožující. Riziko tympanie a aspirace v leže.',
    alternativeHint: 'Používat přesné dávkování pro skot dle SPC a zajistit sternální polohu.',
  },
  {
    id: 'ci_cat_doxycycline_esophagus',
    title: 'Podání tablet doxycyklinu kočkám nasucho',
    severity: 'warning',
    species: ['kočky'],
    substances: ['Doxycyclinum'],
    description: 'Tablety doxycyklinu mohou u koček uvíznout v jícnu a způsobit poleptání sliznice a strikturu jícnu.',
    alternativeHint: 'Vždy podat s krmivem nebo ihned zapít 5 ml vody.',
  },
  {
    id: 'ci_puppy_fluoroquinolones',
    title: 'Fluorochinolony u rostoucích štěňat velkých plemen',
    severity: 'warning',
    species: ['psi'],
    substances: ['Enrofloxacinum', 'Marbofloxacinum'],
    description: 'Mohou poškodit vyvíjející se kloubní chrupavku u rychle rostoucích mladých psů (do 12–18 měsíců u obřích plemen).',
    alternativeHint: 'Zvolit bezpečnou alternativu dle citlivosti (např. beta-laktamy).',
  },
  {
    id: 'ci_nsaid_renal_dehydration',
    title: 'NSAID při dehydrataci, hypotenzi nebo renální insuficienci',
    severity: 'warning',
    species: ['psi', 'kočky', 'koně', 'skot'],
    substances: ['Meloxicamum', 'Carprofenum', 'Flunixinum'],
    description: 'Blokáda renálních prostaglandinů při hypovolémii může vést k akutnímu poškození ledvin.',
    alternativeHint: 'Nejprve pacienta rehydratovat a zkontrolovat renální parametry.',
  },
  {
    id: 'ci_food_animals_withdrawal',
    title: 'Ochranné lhůty u potravinových zvířat a koní',
    severity: 'warning',
    species: ['skot', 'prasata', 'ovce', 'kozy', 'kur domácí', 'koně'],
    substances: ['Meloxicamum', 'Amoxicillinum', 'Ivermectinum', 'Ceftiofurum'],
    description: 'U zvířat určených k produkci potravin musí být vždy dodrženy a zapsány ochranné lhůty pro maso, mléko a vejce dle aktuálního SPC.',
    alternativeHint: 'Ověřit sekci 3.12 / 4.11 SPC konkrétního přípravku a zapsat do lékové knihy.',
  },
];
