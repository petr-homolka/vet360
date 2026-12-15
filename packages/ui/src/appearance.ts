export type UiDensity = 'compact' | 'balanced' | 'airy';
export type UiContrast = 'normal' | 'high';

export interface UiAppearancePreferences {
  accentHex: string;
  fontScalePct: number; // 85..115 step 5
  density: UiDensity;
  contrast: UiContrast;
}

export interface AccentPreset {
  id: string;
  label: string;
  hex: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: 'iris', label: 'Iris fialová', hex: '#6358de' },
  { id: 'emerald', label: 'Smaragdová', hex: '#0b996f' },
  { id: 'sapphire', label: 'Safírová modrá', hex: '#2563eb' },
  { id: 'teal', label: 'Oceánová', hex: '#0d9488' },
  { id: 'plum', label: 'Švestková', hex: '#9d2d82' },
  { id: 'slate', label: 'Grafitová', hex: '#334155' },
];

export const DEFAULT_APPEARANCE: UiAppearancePreferences = {
  accentHex: '#6358de',
  fontScalePct: 95,
  density: 'balanced',
  contrast: 'normal',
};

const STORAGE_KEY = 'vetivo_ui_appearance_v1';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) return [99, 88, 222];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
  );
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  weightB: number
): [number, number, number] {
  const w = Math.max(0, Math.min(1, weightB));
  return [
    a[0] * (1 - w) + b[0] * w,
    a[1] * (1 - w) + b[1] * w,
    a[2] * (1 - w) + b[2] * w,
  ];
}

/** W3C relative luminance for WCAG 2.1/2.2 contrast guardrails */
function relativeLuminance(rgb: [number, number, number]): number {
  const toLin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin(rgb[0]) + 0.7152 * toLin(rgb[1]) + 0.0722 * toLin(rgb[2]);
}

export function computeContrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexToRgb(hexA));
  const l2 = relativeLuminance(hexToRgb(hexB));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export function loadAppearancePreferences(): UiAppearancePreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_APPEARANCE };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const prefersHigh =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-contrast: more)').matches;
      return {
        ...DEFAULT_APPEARANCE,
        contrast: prefersHigh ? 'high' : DEFAULT_APPEARANCE.contrast,
      };
    }
    const parsed = JSON.parse(raw) as Partial<UiAppearancePreferences>;
    const fontScalePct =
      typeof parsed.fontScalePct === 'number' && Number.isFinite(parsed.fontScalePct)
        ? Math.max(85, Math.min(115, Math.round(parsed.fontScalePct / 5) * 5))
        : DEFAULT_APPEARANCE.fontScalePct;
    const density: UiDensity =
      parsed.density === 'compact' || parsed.density === 'balanced' || parsed.density === 'airy'
        ? parsed.density
        : DEFAULT_APPEARANCE.density;
    const contrast: UiContrast =
      parsed.contrast === 'high' || parsed.contrast === 'normal'
        ? parsed.contrast
        : DEFAULT_APPEARANCE.contrast;
    const accentHex =
      typeof parsed.accentHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.accentHex)
        ? parsed.accentHex
        : DEFAULT_APPEARANCE.accentHex;
    return { accentHex, fontScalePct, density, contrast };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

export function saveAppearancePreferences(prefs: UiAppearancePreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
  applyAppearancePreferences(prefs);
}

/**
 * Applies the user's accent color, font scale, density, and contrast tokens
 * directly onto document.documentElement for instant, zero-reload UI updates.
 */
export function applyAppearancePreferences(prefs: UiAppearancePreferences): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const baseRgb = hexToRgb(prefs.accentHex);
  const white: [number, number, number] = [255, 255, 255];
  const black: [number, number, number] = [12, 12, 24];

  // Fill color for primary buttons & solid surfaces
  const fillHex = rgbToHex(...baseRgb);
  const fillLum = relativeLuminance(baseRgb);
  // Crisp white text on mid/dark fills (Iris, Emerald, Teal, Sapphire, Plum, Slate);
  // Crisp dark text on genuinely light fills (yellow, pastel, cyan, lime)
  const accentText = fillLum > 0.38 ? '#11111a' : '#ffffff';

  // Contrast-safe shade for colored TEXT & icons on white / soft backgrounds (guarantees >= 4.6:1 on white)
  let safeRgb: [number, number, number] = baseRgb;
  let safeHex = fillHex;
  for (let step = 0.08; step <= 0.85 && computeContrastRatio(safeHex, '#ffffff') < 4.6; step += 0.06) {
    safeRgb = mixRgb(baseRgb, black, step);
    safeHex = rgbToHex(...safeRgb);
  }

  const primaryHex = safeHex;
  const hoverHex = rgbToHex(...mixRgb(baseRgb, black, fillLum > 0.38 ? 0.1 : 0.14));
  const activeHex = rgbToHex(...mixRgb(baseRgb, black, fillLum > 0.38 ? 0.18 : 0.24));
  const lightGradHex = rgbToHex(...mixRgb(baseRgb, white, fillLum > 0.38 ? 0.16 : 0.1));
  const softHex = rgbToHex(...mixRgb(baseRgb, white, 0.89));
  const tintHex = rgbToHex(...mixRgb(baseRgb, white, 0.945));
  const borderHex = rgbToHex(...mixRgb(safeRgb, white, 0.68));
  const sidebarBg = rgbToHex(...mixRgb(baseRgb, white, 0.955));
  const sidebarHover = rgbToHex(...mixRgb(baseRgb, white, 0.89));
  const sidebarActive = rgbToHex(...mixRgb(baseRgb, white, 0.82));
  const sidebarBorder = rgbToHex(...mixRgb(safeRgb, white, 0.78));
  const btnHoverBg = rgbToHex(...mixRgb(baseRgb, white, 0.82));
  const btnHoverBorder = rgbToHex(...mixRgb(safeRgb, white, 0.58));

  // Typography scale: 100% = 15.5px base (95% = ~14.7px, 85% = ~13.2px, 115% = ~17.8px)
  const basePx = Number((15.5 * (prefs.fontScalePct / 100)).toFixed(2));
  const smPx = Number(Math.max(11.5, basePx * 0.86).toFixed(2));
  const xsPx = Number(Math.max(10.5, basePx * 0.78).toFixed(2));

  root.style.setProperty('--vet-iris', primaryHex);
  root.style.setProperty('--vet-iris-fill', fillHex);
  root.style.setProperty('--vet-iris-hover', hoverHex);
  root.style.setProperty('--vet-iris-soft', softHex);
  root.style.setProperty('--vet-iris-tint', tintHex);
  root.style.setProperty('--vet-iris-border', borderHex);
  root.style.setProperty('--vet-iris-grad-top', lightGradHex);
  root.style.setProperty('--vet-iris-rgb', `${baseRgb[0]}, ${baseRgb[1]}, ${baseRgb[2]}`);

  root.style.setProperty('--vet-accent', fillHex);
  root.style.setProperty('--vet-accent-hover', hoverHex);
  root.style.setProperty('--vet-accent-active', activeHex);
  root.style.setProperty('--vet-accent-soft', softHex);
  root.style.setProperty('--vet-accent-text', accentText);

  root.style.setProperty('--vet-brand-green', primaryHex);
  root.style.setProperty('--vet-brand-green-dark', primaryHex);
  root.style.setProperty('--vet-info', primaryHex);
  root.style.setProperty('--vet-info-soft', softHex);

  root.style.setProperty('--vet-sidebar-bg', sidebarBg);
  root.style.setProperty('--vet-sidebar-hover', sidebarHover);
  root.style.setProperty('--vet-sidebar-active', sidebarActive);
  root.style.setProperty('--vet-sidebar-border', sidebarBorder);
  root.style.setProperty('--vet-btn-sec-hover-bg', btnHoverBg);
  root.style.setProperty('--vet-btn-sec-hover-border', btnHoverBorder);

  root.style.setProperty('--vet-font-size-base', `${basePx}px`);
  root.style.setProperty('--vet-font-size-sm', `${smPx}px`);
  root.style.setProperty('--vet-font-size-xs', `${xsPx}px`);

  // Density tokens (respecting WCAG 2.2 minimum target size >= 32px)
  if (prefs.density === 'compact') {
    root.style.setProperty('--vet-row-height', '42px');
    root.style.setProperty('--vet-control-height', '36px');
    root.style.setProperty('--vet-space-card', '16px');
  } else if (prefs.density === 'airy') {
    root.style.setProperty('--vet-row-height', '56px');
    root.style.setProperty('--vet-control-height', '42px');
    root.style.setProperty('--vet-space-card', '24px');
  } else {
    root.style.setProperty('--vet-row-height', '48px');
    root.style.setProperty('--vet-control-height', '38px');
    root.style.setProperty('--vet-space-card', '20px');
  }

  root.setAttribute('data-density', prefs.density);
  root.setAttribute('data-contrast', prefs.contrast);
}
