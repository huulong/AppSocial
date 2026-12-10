import {
  doc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../firebase';
import { PublicProfile, ReactionType } from '../types/social';

export async function toggleFollowTransaction(
  target: PublicProfile,
  currentUser: PublicProfile
): Promise<boolean> {
  if (target.uid === currentUser.uid) return false;

  const followerDocRef = doc(
    db,
    'publicProfiles',
    target.uid,
    'followers',
    currentUser.uid
  );
  const followingDocRef = doc(
    db,
    'users',
    currentUser.uid,
    'following',
    target.uid
  );
  const targetProfileRef = doc(db, 'publicProfiles', target.uid);
  const myProfileRef = doc(db, 'publicProfiles', currentUser.uid);

  return runTransaction(db, async (tx) => {
    const [followerSnap, targetSnap, mySnap] = await Promise.all([
      tx.get(followerDocRef),
      tx.get(targetProfileRef),
      tx.get(myProfileRef),
    ]);

    const currentFollowers = Number(targetSnap.data()?.followersCount ?? 0);
    const currentFollowing = Number(mySnap.data()?.followingCount ?? 0);

    if (followerSnap.exists()) {
      tx.delete(followerDocRef);
      tx.delete(followingDocRef);
      if (currentFollowers > 0) {
        tx.update(targetProfileRef, {
          followersCount: currentFollowers - 1,
          updatedAt: serverTimestamp(),
        });
      }
      if (currentFollowing > 0) {
        tx.update(myProfileRef, {
          followingCount: currentFollowing - 1,
          updatedAt: serverTimestamp(),
        });
      }
      return false;
    }

    tx.set(followerDocRef, {
      followerId: currentUser.uid,
      followerName: currentUser.displayName.slice(0, 80),
      followerAvatar: currentUser.avatarUrl.slice(0, 500),
      createdAt: serverTimestamp(),
    });
    tx.set(followingDocRef, {
      targetId: target.uid,
      targetName: target.displayName.slice(0, 80),
      targetAvatar: target.avatarUrl.slice(0, 500),
      createdAt: serverTimestamp(),
    });
    tx.update(targetProfileRef, {
      followersCount: currentFollowers + 1,
      updatedAt: serverTimestamp(),
    });
    tx.update(myProfileRef, {
      followingCount: currentFollowing + 1,
      updatedAt: serverTimestamp(),
    });

    const notifId = `n_${Date.now()}_${currentUser.uid.slice(0, 5)}`;
    tx.set(doc(db, 'users', target.uid, 'notifications', notifId), {
      actorId: currentUser.uid,
      actorName: currentUser.displayName.slice(0, 80),
      actorAvatar: currentUser.avatarUrl.slice(0, 500),
      type: 'follow',
      postId: '',
      preview: 'đã bắt đầu theo dõi bạn',
      read: false,
      createdAt: serverTimestamp(),
    });

    return true;
  });
}

export async function togglePostReactionTransaction(params: {
  postId: string;
  postAuthorId: string;
  postText: string;
  currentUser: PublicProfile;
  type: ReactionType;
}): Promise<ReactionType | null> {
  const { postId, postAuthorId, postText, currentUser, type } = params;
  const reactionRef = doc(db, 'posts', postId, 'reactions', currentUser.uid);
  const postRef = doc(db, 'posts', postId);

  return runTransaction(db, async (tx) => {
    const [reactionSnap, postSnap] = await Promise.all([
      tx.get(reactionRef),
      tx.get(postRef),
    ]);

    if (!postSnap.exists()) {
      return null;
    }

    const currentLikes = Number(postSnap.data()?.likesCount ?? 0);
    const existingType = reactionSnap.exists()
      ? (reactionSnap.data()?.type as ReactionType | undefined)
      : undefined;

    if (existingType === type) {
      tx.delete(reactionRef);
      if (currentLikes > 0) {
        tx.update(postRef, {
          likesCount: currentLikes - 1,
          updatedAt: serverTimestamp(),
        });
      }
      return null;
    }

    if (existingType) {
      tx.update(reactionRef, { type });
      return type;
    }

    tx.set(reactionRef, {
      userId: currentUser.uid,
      userName: currentUser.displayName.slice(0, 80),
      type,
      createdAt: serverTimestamp(),
    });
    tx.update(postRef, {
      likesCount: currentLikes + 1,
      updatedAt: serverTimestamp(),
    });

    if (postAuthorId !== currentUser.uid) {
      const notifId = `n_${Date.now()}_${currentUser.uid.slice(0, 5)}`;
      tx.set(doc(db, 'users', postAuthorId, 'notifications', notifId), {
        actorId: currentUser.uid,
        actorName: currentUser.displayName.slice(0, 80),
        actorAvatar: currentUser.avatarUrl.slice(0, 500),
        type: 'like',
        postId,
        preview: (postText || 'đã bày tỏ cảm xúc về bài viết của bạn').slice(
          0,
          120
        ),
        read: false,
        createdAt: serverTimestamp(),
      });
    }

    return type;
  });
}

export async function addPostCommentTransaction(params: {
  postId: string;
  postAuthorId: string;
  commentId: string;
  currentUser: PublicProfile;
  text: string;
  parentCommentId: string;
  replyToUserId: string;
  replyToName: string;
  mentions: string[];
}): Promise<void> {
  const {
    postId,
    postAuthorId,
    commentId,
    currentUser,
    text,
    parentCommentId,
    replyToUserId,
    replyToName,
    mentions,
  } = params;
  const postRef = doc(db, 'posts', postId);
  const commentRef = doc(db, 'posts', postId, 'comments', commentId);

  await runTransaction(db, async (tx) => {
    const postSnap = await tx.get(postRef);
    if (!postSnap.exists()) return;

    const currentComments = Number(postSnap.data()?.commentsCount ?? 0);
    tx.set(commentRef, {
      authorId: currentUser.uid,
      authorName: currentUser.displayName.slice(0, 80),
      authorAvatar: currentUser.avatarUrl.slice(0, 500),
      text,
      parentCommentId,
      replyToUserId,
      replyToName,
      mentions,
      createdAt: serverTimestamp(),
    });
    tx.update(postRef, {
      commentsCount: currentComments + 1,
      updatedAt: serverTimestamp(),
    });

    const notifiedUsers = new Set<string>([currentUser.uid]);
    const nowMs = Date.now();

    if (replyToUserId && !notifiedUsers.has(replyToUserId)) {
      notifiedUsers.add(replyToUserId);
      const notifId = `n_${nowMs}_r_${currentUser.uid.slice(0, 4)}`;
      tx.set(doc(db, 'users', replyToUserId, 'notifications', notifId), {
        actorId: currentUser.uid,
        actorName: currentUser.displayName.slice(0, 80),
        actorAvatar: currentUser.avatarUrl.slice(0, 500),
        type: 'reply',
        postId,
        preview: text.slice(0, 120),
        read: false,
        createdAt: serverTimestamp(),
      });
    }

    if (!notifiedUsers.has(postAuthorId)) {
      notifiedUsers.add(postAuthorId);
      const notifId = `n_${nowMs}_c_${currentUser.uid.slice(0, 4)}`;
      tx.set(doc(db, 'users', postAuthorId, 'notifications', notifId), {
        actorId: currentUser.uid,
        actorName: currentUser.displayName.slice(0, 80),
        actorAvatar: currentUser.avatarUrl.slice(0, 500),
        type: 'comment',
        postId,
        preview: text.slice(0, 120),
        read: false,
        createdAt: serverTimestamp(),
      });
    }

    mentions
      .filter((mUid) => !notifiedUsers.has(mUid))
      .slice(0, 5)
      .forEach((mUid, idx) => {
        notifiedUsers.add(mUid);
        const notifId = `n_${nowMs}_m${idx}_${currentUser.uid.slice(0, 4)}`;
        tx.set(doc(db, 'users', mUid, 'notifications', notifId), {
          actorId: currentUser.uid,
          actorName: currentUser.displayName.slice(0, 80),
          actorAvatar: currentUser.avatarUrl.slice(0, 500),
          type: 'mention',
          postId,
          preview: text.slice(0, 120),
          read: false,
          createdAt: serverTimestamp(),
        });
      });
  });
}

export async function deletePostCommentTransaction(
  postId: string,
  commentId: string
): Promise<void> {
  const postRef = doc(db, 'posts', postId);
  const commentRef = doc(db, 'posts', postId, 'comments', commentId);

  await runTransaction(db, async (tx) => {
    const [postSnap, commentSnap] = await Promise.all([
      tx.get(postRef),
      tx.get(commentRef),
    ]);
    if (!commentSnap.exists()) return;
    tx.delete(commentRef);
    if (postSnap.exists()) {
      const currentComments = Number(postSnap.data()?.commentsCount ?? 0);
      if (currentComments > 0) {
        tx.update(postRef, {
          commentsCount: currentComments - 1,
          updatedAt: serverTimestamp(),
        });
      }
    }
  });
}
