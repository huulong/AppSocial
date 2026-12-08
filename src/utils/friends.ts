import {
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { FriendRequest, PublicProfile } from '../types/social';

export type FriendRelation =
  | 'none'
  | 'outgoing'
  | 'incoming'
  | 'friends';

export function getFriendPairId(uidA: string, uidB: string): string {
  return uidA < uidB ? `${uidA}__${uidB}` : `${uidB}__${uidA}`;
}

export function getFriendRelation(
  currentUid: string,
  targetUid: string,
  friendRequests: FriendRequest[]
): { relation: FriendRelation; record: FriendRequest | null } {
  const pairId = getFriendPairId(currentUid, targetUid);
  const record = friendRequests.find((r) => r.id === pairId) || null;
  if (!record) return { relation: 'none', record: null };
  if (record.status === 'accepted') return { relation: 'friends', record };
  if (record.fromId === currentUid) return { relation: 'outgoing', record };
  return { relation: 'incoming', record };
}

export async function sendFriendRequest(
  currentUser: PublicProfile,
  target: PublicProfile
): Promise<void> {
  const pairId = getFriendPairId(currentUser.uid, target.uid);
  const participants = [currentUser.uid, target.uid].sort();
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'friendRequests', pairId), {
      participants,
      fromId: currentUser.uid,
      fromName: currentUser.displayName.slice(0, 80),
      fromAvatar: currentUser.avatarUrl.slice(0, 500),
      toId: target.uid,
      toName: target.displayName.slice(0, 80),
      toAvatar: target.avatarUrl.slice(0, 500),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const notifId = `n_${Date.now()}_${currentUser.uid.slice(0, 5)}`;
    batch.set(doc(db, 'users', target.uid, 'notifications', notifId), {
      actorId: currentUser.uid,
      actorName: currentUser.displayName.slice(0, 80),
      actorAvatar: currentUser.avatarUrl.slice(0, 500),
      type: 'friend_request',
      postId: '',
      preview: 'đã gửi cho bạn lời mời kết bạn',
      read: false,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `friendRequests/${pairId}`);
  }
}

export async function acceptFriendRequest(
  currentUser: PublicProfile,
  req: FriendRequest
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'friendRequests', req.id), {
      status: 'accepted',
      updatedAt: serverTimestamp(),
    });
    const notifId = `n_${Date.now()}_${currentUser.uid.slice(0, 5)}`;
    batch.set(doc(db, 'users', req.fromId, 'notifications', notifId), {
      actorId: currentUser.uid,
      actorName: currentUser.displayName.slice(0, 80),
      actorAvatar: currentUser.avatarUrl.slice(0, 500),
      type: 'friend_accept',
      postId: '',
      preview: 'đã chấp nhận lời mời kết bạn của bạn',
      read: false,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `friendRequests/${req.id}`
    );
  }
}

export async function cancelOrRemoveFriend(reqId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'friendRequests', reqId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `friendRequests/${reqId}`);
  }
}

export async function acceptFriendRequestByIds(
  currentUser: PublicProfile,
  reqId: string,
  fromId: string
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'friendRequests', reqId), {
      status: 'accepted',
      updatedAt: serverTimestamp(),
    });
    const notifId = `n_${Date.now()}_${currentUser.uid.slice(0, 5)}`;
    batch.set(doc(db, 'users', fromId, 'notifications', notifId), {
      actorId: currentUser.uid,
      actorName: currentUser.displayName.slice(0, 80),
      actorAvatar: currentUser.avatarUrl.slice(0, 500),
      type: 'friend_accept',
      postId: '',
      preview: 'đã chấp nhận lời mời kết bạn của bạn',
      read: false,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    // Fallback single update if notification write fails
    await updateDoc(doc(db, 'friendRequests', reqId), {
      status: 'accepted',
      updatedAt: serverTimestamp(),
    });
  }
}
