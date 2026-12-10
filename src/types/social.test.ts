import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import {
  getInitials,
  getPostImages,
  isPresenceOnline,
  makeSafeHandle,
} from './social';

describe('social helpers', () => {
  it('normalizes Vietnamese display names into safe handles', () => {
    const handle = makeSafeHandle('Phùng Hữu Long', 'GgjXcRLu22ONjQGsUUBo1KtYyWf1');
    expect(handle).toBe('phunghuulong_ggjxc');
    expect(handle).toMatch(/^[a-z0-9_.-]+$/);
  });

  it('extracts initials from single and multi-word names', () => {
    expect(getInitials('Long')).toBe('L');
    expect(getInitials('Phùng Hữu Long')).toBe('PL');
    expect(getInitials('   ')).toBe('?');
  });

  it('resolves multi-image and legacy single-image posts', () => {
    expect(
      getPostImages({ imageUrl: 'https://a.jpg', imageUrls: ['https://b.jpg', 'https://c.jpg'] })
    ).toEqual(['https://b.jpg', 'https://c.jpg']);
    expect(getPostImages({ imageUrl: 'https://a.jpg', imageUrls: [] })).toEqual(['https://a.jpg']);
    expect(getPostImages({})).toEqual([]);
  });

  it('evaluates presence freshness within 95s window', () => {
    const now = Date.now();
    expect(
      isPresenceOnline({
        uid: 'u1',
        isOnline: true,
        typingInConvId: '',
        lastActiveAt: Timestamp.fromMillis(now - 30_000),
      })
    ).toBe(true);
    expect(
      isPresenceOnline({
        uid: 'u1',
        isOnline: true,
        typingInConvId: '',
        lastActiveAt: Timestamp.fromMillis(now - 120_000),
      })
    ).toBe(false);
    expect(isPresenceOnline(null)).toBe(false);
  });
});
