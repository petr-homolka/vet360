import { describe, expect, it } from 'vitest';
import { cleanDictatedCzechText } from './dictation.js';

describe('cleanDictatedCzechText (local non-AI dictation cleanup)', () => {
  it('converts spoken Czech punctuation commands, filler words, temperature, and line breaks', () => {
    const raw = 'pes od včera zvrací čárka teplota 38,5 tečka nový řádek ehm nechce žrát';
    const out = cleanDictatedCzechText(raw);
    expect(out).toBe('Pes od včera zvrací, teplota 38,5 °C.\nNechce žrát.');
  });

  it('normalizes decimal dots in temperature and capitalizes sentences', () => {
    const out = cleanDictatedCzechText('klisna má teplota 38.2 čárka klidný postoj');
    expect(out).toBe('Klisna má teplota 38,2 °C, klidný postoj.');
  });
});
