import React, { createContext, useContext } from 'react';
import { applyCzechTypography } from '@vet360/shared-domain';

export interface DictationContextValue {
  aiEnabled: boolean;
  onAiPolish?: (
    text: string,
    fieldHint?: string
  ) => Promise<{ text: string; source?: string }>;
}

const DictationContext = createContext<DictationContextValue>({
  aiEnabled: false,
});

export const DictationProvider: React.FC<{
  aiEnabled: boolean;
  onAiPolish?: DictationContextValue['onAiPolish'];
  children: React.ReactNode;
}> = ({ aiEnabled, onAiPolish, children }) => (
  <DictationContext.Provider value={{ aiEnabled, onAiPolish }}>
    {children}
  </DictationContext.Provider>
);

export function useDictationConfig(): DictationContextValue {
  return useContext(DictationContext);
}

/**
 * Pure local (zero-AI) formatter for dictated or hastily typed Czech clinical notes.
 * Handles spoken Czech punctuation commands, filler words, temperature units, and capitalization.
 */
export function cleanDictatedCzechText(raw: string): string {
  if (!raw || !raw.trim()) return raw;

  let text = raw.replace(/\r\n/g, '\n');

  // Remove spoken filler words
  text = text.replace(/(^|\s)(?:ehm+|hmm+|éé+|aaa+)(?=\s|[.,?!:]|$)/gi, '$1');

  // Spoken line breaks first
  text = text.replace(/(^|\s)(?:nový\s+odstavec|novy\s+odstavec)(?=\s|[.,?!:]|$)/gi, '\n\n');
  text = text.replace(/(^|\s)(?:nový\s+řádek|novy\s+radek)(?=\s|[.,?!:]|$)/gi, '\n');

  // Spoken punctuation (use whitespace boundaries so UTF-8 diacritics work accurately)
  text = text.replace(/(^|\s)(?:tečka|tecka)(?=\s|[.,?!:]|$)/gi, '.');
  text = text.replace(/(^|\s)(?:čárka|carka)(?=\s|[.,?!:]|$)/gi, ',');
  text = text.replace(/(^|\s)(?:otazník|otaznik)(?=\s|[.,?!:]|$)/gi, '?');
  text = text.replace(/(^|\s)(?:vykřičník|vykricnik)(?=\s|[.,?!:]|$)/gi, '!');
  text = text.replace(/(^|\s)(?:dvojtečka|dvojtecka)(?=\s|[.,?!:]|$)/gi, ':');

  // Normalize temperature like "teplota 38.5" or "teplota 38,5" -> "teplota 38,5 °C" (if not already marked)
  text = text.replace(
    /\bteplota\s+(\d{2})[.,](\d)\b(?!\s*°?\s*[Cc])/gi,
    (_m, whole, dec) => `teplota ${whole},${dec} °C`
  );

  // Clean spacing line by line while preserving newlines
  const lines = text.split('\n').map((line) => {
    let cleaned = line
      .replace(/[ \t]+/g, ' ')
      .replace(/\s+([.,?!:])/g, '$1')
      .replace(/([?!:])(?=[A-Za-zÀ-ž0-9])/g, '$1 ')
      .replace(/([.,])(?=[A-Za-zÀ-ž])/g, '$1 ')
      .replace(/(?<!\d)([.,])(?=\d)/g, '$1 ')
      .trim();

    if (!cleaned) return '';

    // Capitalize first letter of line & after sentence end (. ! ?)
    cleaned = cleaned.replace(/^([a-záčďéěíňóřšťúůýž])/, (c) => c.toUpperCase());
    cleaned = cleaned.replace(
      /([.!?]\s+)([a-záčďéěíňóřšťúůýž])/g,
      (_m, sep, ch) => `${sep}${ch.toUpperCase()}`
    );

    // Ensure multi-word lines end with sentence punctuation
    if (cleaned.includes(' ') && !/[.!?]$/.test(cleaned)) {
      cleaned = `${cleaned}.`;
    }

    return applyCzechTypography(cleaned);
  });

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
