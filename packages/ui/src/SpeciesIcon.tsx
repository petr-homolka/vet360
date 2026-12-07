import React from 'react';

export interface SpeciesIconTarget {
  category?: string;
  species?: string;
  breed?: string;
}

export interface SpeciesIconProps {
  patient?: SpeciesIconTarget | null;
  category?: string;
  species?: string;
  size?: number;
  className?: string;
  strokeWidth?: number;
}

type SpeciesGlyph = 'dog' | 'cat' | 'horse' | 'livestock' | 'bird' | 'reptile' | 'rabbit' | 'wildlife' | 'default';

function resolveSpeciesGlyph(target?: SpeciesIconTarget | null, category?: string, species?: string): SpeciesGlyph {
  const sp = (species ?? target?.species ?? '').toLowerCase();
  const cat = (category ?? target?.category ?? '').toUpperCase();

  if (/pes|dog|canis|fen|šten/.test(sp)) return 'dog';
  if (/koč|koc|cat|felis|kocour/.test(sp)) return 'cat';
  if (/kůň|kun|koň|kon|horse|equus|klisn|hřeb|valach|poník|pony|osel/.test(sp) || cat === 'EQUINE') return 'horse';
  if (/kráv|skot|býk|tel|ovc|beran|jehň|koza|kozel|pras|sel|cattle|cow|sheep|goat|pig/.test(sp) || cat === 'LIVESTOCK') {
    return 'livestock';
  }
  if (/pták|ptac|papouš|papous|slep|hus|kachn|kanár|andulk|ara|žako|bird|parrot|chicken/.test(sp)) return 'bird';
  if (/plaz|želv|zelv|had|agamu|agama|gek|chamel|leguán|varan|terar|reptil|turtle|snake|lizard/.test(sp)) {
    return 'reptile';
  }
  if (/král|kral|morč|morc|křeč|krec|fretk|činč|cinc|potkan|myš|mys|hlodav|rabbit|bunny|ferret/.test(sp)) {
    return 'rabbit';
  }
  if (/jež|jez|srn|jel|lišk|lisk|divok|dravec|sova|čáp|cap|vydr|wildlife/.test(sp) || cat === 'WILDLIFE') {
    return 'wildlife';
  }
  if (cat === 'EXOTIC') return 'bird';
  return 'default';
}

/**
 * Jednobarevná (monochromatická) čárová ikona druhu zvířete — používá se výhradně u pacientů.
 */
export const SpeciesIcon: React.FC<SpeciesIconProps> = ({
  patient,
  category,
  species,
  size = 20,
  className,
  strokeWidth = 1.75,
}) => {
  const glyph = resolveSpeciesGlyph(patient, category, species);
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className,
    'aria-hidden': true,
  };

  switch (glyph) {
    case 'dog':
      return (
        <svg {...common}>
          <path d="M5 9 3.5 5.5 7.5 7A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 4.5 1l4-1.5L19 9a6.5 6.5 0 0 1 1 3.5c0 4-3.2 7-8 7s-8-3-8-7c0-1.3.4-2.5 1-3.5Z" />
          <circle cx="9.5" cy="11.5" r=".75" fill="currentColor" stroke="none" />
          <circle cx="14.5" cy="11.5" r=".75" fill="currentColor" stroke="none" />
          <path d="M10.5 15h3l-1.5 1.5Z" />
        </svg>
      );
    case 'cat':
      return (
        <svg {...common}>
          <path d="M5 10V4l4.5 3A6.5 6.5 0 0 1 14.5 7L19 4v6c.7 1 1 2.2 1 3.5 0 3.8-3.4 6.5-8 6.5s-8-2.7-8-6.5c0-1.3.3-2.5 1-3.5Z" />
          <circle cx="9.5" cy="12" r=".75" fill="currentColor" stroke="none" />
          <circle cx="14.5" cy="12" r=".75" fill="currentColor" stroke="none" />
          <path d="M11 15.5h2M3.5 13.5l2.5-.5M20.5 13.5l-2.5-.5M3.5 16l2.5-.5M20.5 16l-2.5-.5" />
        </svg>
      );
    case 'horse':
      return (
        <svg {...common}>
          <path d="M6 20v-4c0-2 .8-3.5 2-4.5L6.5 6 9 4l2 2c2 0 4.5 1 6.5 3.2l2.5 3.3c.7.9.3 2.1-.8 2.4l-3.2.8-2.2-1.7-1.3 1.5V20" />
          <circle cx="14" cy="9.5" r=".75" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'livestock':
      return (
        <svg {...common}>
          <path d="M4.5 7C3 7 2 5.8 2.5 4.2M19.5 7C21 7 22 5.8 21.5 4.2" />
          <path d="M6 8c0-2 2.5-3 6-3s6 1 6 3l1 5.5c0 3.5-2.8 6-7 6s-7-2.5-7-6L6 8Z" />
          <rect x="8.5" y="13.5" width="7" height="4" rx="2" />
          <circle cx="9.2" cy="10" r=".7" fill="currentColor" stroke="none" />
          <circle cx="14.8" cy="10" r=".7" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'bird':
      return (
        <svg {...common}>
          <path d="M16 7h.01" />
          <path d="M3.4 18H12a8 8 0 0 0 8-8V7a4 4 0 0 0-7.28-2.3L2 20" />
          <path d="m20 7 2 .5-2 .5M10 18v3M14 17.75V21" />
        </svg>
      );
    case 'reptile':
      return (
        <svg {...common}>
          <path d="M4 15.5A7.5 7.5 0 0 1 19 15.5Z" />
          <path d="M19 15.5c1.6 0 2.5-.8 2.5-2 0-1-.8-1.8-1.8-1.8-.9 0-1.5.7-1.7 1.8" />
          <path d="M4 15.5H2.5M7 15.5v3M16 15.5v3" />
        </svg>
      );
    case 'rabbit':
      return (
        <svg {...common}>
          <path d="M9 9.5C8 5 9 3 10.5 3S12 5.5 12 9.5" />
          <path d="M15 9.5c1-4.5 0-6.5-1.5-6.5S12 5.5 12 9.5" />
          <ellipse cx="12" cy="14.5" rx="6" ry="5" />
          <circle cx="9.8" cy="13.5" r=".7" fill="currentColor" stroke="none" />
          <circle cx="14.2" cy="13.5" r=".7" fill="currentColor" stroke="none" />
          <path d="M11 16h2" />
        </svg>
      );
    case 'wildlife':
      return (
        <svg {...common}>
          <path d="M12 5c-4.4 0-8 3.2-8 7.5 0 3 1.7 5 4 5.5h8.5c2 0 3.5-1.4 3.5-3.3 0-1.5-1-2.8-2.4-3.3-.6-3.7-2.8-6.4-5.6-6.4Z" />
          <path d="M6.5 9 5 7M10 6.5V4.5M14.5 6.8l1-1.8" />
          <circle cx="16.5" cy="13.2" r=".75" fill="currentColor" stroke="none" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="7" cy="9" r="1.6" />
          <circle cx="12" cy="6.5" r="1.6" />
          <circle cx="17" cy="9" r="1.6" />
          <path d="M12 11.5c-2.6 0-4.8 2.2-4.8 4.4 0 1.4 1.1 2.4 2.5 2.4.8 0 1.5-.3 2.3-.3.8 0 1.5.3 2.3.3 1.4 0 2.5-1 2.5-2.4 0-2.2-2.2-4.4-4.8-4.4Z" />
        </svg>
      );
  }
};
