import { useEffect, useState } from 'react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  APP_OPERATOR,
  DEFAULT_COVER_IMAGE,
  makeSafeHandle,
} from '../types/social';

export function useAuthBootstrap() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [hasAdminDoc, setHasAdminDoc] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setHasAdminDoc(false);
        setAuthReady(true);
        return;
      }

      try {
        const isPrimaryOp =
          user.email === APP_OPERATOR.email && user.emailVerified;
        const privRef = doc(db, 'users', user.uid);
        const pubRef = doc(db, 'publicProfiles', user.uid);
        const adminRef = doc(db, 'admins', user.uid);
        const [privSnap, pubSnap, adminSnap] = await Promise.all([
          getDoc(privRef),
          getDoc(pubRef),
          getDoc(adminRef),
        ]);

        setHasAdminDoc(adminSnap.exists());

        if (
          !privSnap.exists() ||
          !pubSnap.exists() ||
          (isPrimaryOp && !adminSnap.exists())
        ) {
          const displayName = (
            isPrimaryOp
              ? APP_OPERATOR.name
              : user.displayName || user.email?.split('@')[0] || 'Thành viên mới'
          ).slice(0, 80);
          const batch = writeBatch(db);

          if (!privSnap.exists()) {
            batch.set(privRef, {
              uid: user.uid,
              email: (user.email || 'user@socialapp.vn').slice(0, 254),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          if (!pubSnap.exists()) {
            batch.set(pubRef, {
              uid: user.uid,
              displayName,
              handle: makeSafeHandle(displayName, user.uid),
              bio: isPrimaryOp
                ? `${APP_OPERATOR.role} tại SocialApp.`
                : 'Chào mọi người! Mình vừa tham gia SocialApp.',
              location: 'Việt Nam',
              work: isPrimaryOp ? APP_OPERATOR.role : '',
              avatarUrl: (user.photoURL || '').slice(0, 500),
              coverUrl: DEFAULT_COVER_IMAGE,
              followersCount: 0,
              followingCount: 0,
              postsCount: 0,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          if (isPrimaryOp && !adminSnap.exists()) {
            batch.set(adminRef, {
              uid: user.uid,
              displayName: APP_OPERATOR.name,
              role: 'operator',
              assignedBy: user.uid,
              createdAt: serverTimestamp(),
            });
          }

          await batch.commit();
          if (isPrimaryOp) setHasAdminDoc(true);
        }
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.WRITE,
          `publicProfiles/${user.uid}`
        );
      } finally {
        setAuthReady(true);
      }
    });

    return unsubscribe;
  }, []);

  const isBootstrappedOperator = Boolean(
    firebaseUser?.email === APP_OPERATOR.email && firebaseUser?.emailVerified
  );
  const isOperator = isBootstrappedOperator || hasAdminDoc;

  return {
    authReady,
    firebaseUser,
    hasAdminDoc,
    isOperator,
  };
}
