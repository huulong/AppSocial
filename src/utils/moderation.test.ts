import { describe, expect, it } from 'vitest';
import {
  containsBlockedKeywords,
  extractHashtags,
  formatExportFilename,
} from './moderation';

describe('moderation utilities', () => {
  it('flags blocked spam/scam phrases case-insensitively', () => {
    expect(containsBlockedKeywords('Cảnh báo Lừa Đảo qua mạng')).toBe(true);
    expect(containsBlockedKeywords('Quang cao ca do bong da')).toBe(true);
    expect(containsBlockedKeywords('Chúc mọi người buổi sáng vui vẻ')).toBe(false);
  });

  it('extracts unique lowercased Vietnamese hashtags up to 10 tags', () => {
    const tags = extractHashtags(
      'Cà phê sáng #Saigon #saigon #ẨmThực #laptrinh_web #x'
    );
    expect(tags).toEqual(['#saigon', '#ẩmthực', '#laptrinh_web']);
  });

  it('formats deterministic JSON export filenames', () => {
    const file = formatExportFilename('GgjXcRLu22ONjQGsUUBo1KtYyWf1');
    expect(file).toMatch(/^socialapp-data-GgjXcRLu-\d{4}-\d{2}-\d{2}\.json$/);
  });
});
