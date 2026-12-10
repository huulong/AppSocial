import { describe, expect, it } from 'vitest';
import { getFriendPairId, getFriendRelation } from './friends';
import type { FriendRequest } from '../types/social';

describe('friends utilities', () => {
  it('produces order-independent deterministic friend pair IDs', () => {
    expect(getFriendPairId('uidA', 'uidB')).toBe('uidA__uidB');
    expect(getFriendPairId('uidB', 'uidA')).toBe('uidA__uidB');
  });

  it('resolves none, outgoing, incoming, and accepted friend relations', () => {
    const requests: FriendRequest[] = [
      {
        id: 'u1__u2',
        participants: ['u1', 'u2'],
        fromId: 'u1',
        fromName: 'A',
        fromAvatar: '',
        toId: 'u2',
        toName: 'B',
        toAvatar: '',
        status: 'pending',
      },
      {
        id: 'u1__u3',
        participants: ['u1', 'u3'],
        fromId: 'u3',
        fromName: 'C',
        fromAvatar: '',
        toId: 'u1',
        toName: 'A',
        toAvatar: '',
        status: 'accepted',
      },
    ];

    expect(getFriendRelation('u1', 'u2', requests).relation).toBe('outgoing');
    expect(getFriendRelation('u2', 'u1', requests).relation).toBe('incoming');
    expect(getFriendRelation('u1', 'u3', requests).relation).toBe('friends');
    expect(getFriendRelation('u1', 'u4', requests).relation).toBe('none');
  });
});
