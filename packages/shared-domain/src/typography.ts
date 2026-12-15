const NBSP = '\u00A0';

/**
 * Inserts non-breaking spaces after Czech single-letter prepositions and conjunctions
 * (k, s, v, z, o, u, a, i) so they never remain orphaned at line endings.
 */
export function applyCzechTypography(text: string): string {
  if (!text) return text;
  return text.replace(/(^|[\s(])([ksvzouaiKSVZOUAI])\s+/g, `$1$2${NBSP}`);
}

export function formatCzk(amount: number): string {
  return `${amount.toLocaleString('cs-CZ', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}${NBSP}Kč`;
}

const CZECH_VOCATIVE_OVERRIDES: Record<string, string> = {
  petr: 'Petře',
  pavel: 'Pavle',
  karel: 'Karle',
  marek: 'Marku',
  radek: 'Radku',
  zdeněk: 'Zdeňku',
  zbyněk: 'Zbyňku',
  hynek: 'Hynku',
  vítek: 'Vítku',
  luděk: 'Luďku',
  bořek: 'Bořku',
  františek: 'Františku',
  alexandr: 'Alexandře',
  daniel: 'Danieli',
  samuel: 'Samueli',
  michael: 'Michaeli',
  gabriel: 'Gabrieli',
  rafael: 'Rafaeli',
  marcel: 'Marcele',
  kamil: 'Kamile',
  emil: 'Emile',
  michal: 'Michale',
  jiří: 'Jiří',
  rené: 'René',
  dagmar: 'Dagmar',
  ester: 'Ester',
  miriam: 'Miriam',
  karin: 'Karin',
  nikol: 'Nikol',
  nicole: 'Nicole',
  nelly: 'Nelly',
  ingrid: 'Ingrid',
  astrid: 'Astrid',
  rút: 'Rút',
  edit: 'Edit',
  judit: 'Judit',
  honza: 'Honzo',
  jirka: 'Jirko',
  kuba: 'Kubo',
  péťa: 'Péťo',
  míša: 'Míšo',
  saša: 'Sašo',
  tomáš: 'Tomáši',
  lukáš: 'Lukáši',
  ondřej: 'Ondřeji',
  matěj: 'Matěji',
  aleš: 'Aleši',
  luboš: 'Luboši',
  leoš: 'Leoši',
  miloš: 'Miloši',
  mikuláš: 'Mikuláši',
  tobiáš: 'Tobiáši',
  jonáš: 'Jonáši',
  matyáš: 'Matyáši',
  tadeáš: 'Tadeáši',
};

const ACADEMIC_TITLE_RE =
  /^(mvdr|mudr|mddr|phdr|rndr|judr|paeddr|pharmdr|ing|mgr|bc|bca|mga|dr|prof|doc|di\.s|dis)\.?$/i;

/**
 * Converts a Czech first name (or extracts the first name from a full name
 * such as "MVDr. Lada Englerová" or "Petr Homolka / Admin") into the Czech
 * vocative case (5. pád) for warm, grammatically correct greetings.
 */
export function toCzechVocative(nameInput: string): string {
  const cleaned = nameInput.split(/[\/,|]/)[0]?.trim() ?? '';
  if (!cleaned) return '';

  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const firstWord = tokens.find((t) => !ACADEMIC_TITLE_RE.test(t)) ?? tokens[0] ?? '';
  if (!firstWord) return '';

  const lower = firstWord.toLocaleLowerCase('cs-CZ');
  const override = CZECH_VOCATIVE_OVERRIDES[lower];
  if (override) return override;

  // Names ending in vowels other than -a generally stay unchanged in Czech vocative
  if (/[eěiíyýoóuúů]$/.test(lower)) {
    return firstWord;
  }

  // Feminine & masculine -a names (Lada -> Lado, Jana -> Jano, Eva -> Evo)
  if (lower.endsWith('a')) {
    return `${firstWord.slice(0, -1)}o`;
  }

  // Diminutives / -ek -> -ku (if not in overrides)
  if (lower.length > 3 && lower.endsWith('ek')) {
    return `${firstWord.slice(0, -2)}ku`;
  }

  // Velar consonants -k, -g, -h, -ch -> +u
  if (lower.endsWith('ch') || /[kgh]$/.test(lower)) {
    return `${firstWord}u`;
  }

  // Soft consonants -> +i
  if (/[čšžřcjďťň]$/.test(lower)) {
    return `${firstWord}i`;
  }

  // -r after consonant -> -ře (e.g., Petr -> Petře)
  if (lower.length > 2 && lower.endsWith('r') && !/[aeiouyáéěíóúůý]$/.test(lower.slice(-2, -1))) {
    return `${firstWord.slice(0, -1)}ře`;
  }

  // Default masculine hard consonant -> +e (Martin -> Martine, Jakub -> Jakube, Jan -> Jane)
  return `${firstWord}e`;
}
