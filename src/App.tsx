/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { signOut } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Bell,
  ChevronDown,
  Compass,
  Globe,
  Home,
  LogOut,
  MessageSquare,
  Moon,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  User as UserIcon,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { useAuthBootstrap } from './hooks/useAuthBootstrap';
import { useTheme } from './hooks/useTheme';
import { AuthGate } from './components/AuthGate';
import { Avatar } from './components/Avatar';
import { CallOverlay } from './components/CallOverlay';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExplorePeopleView } from './components/ExplorePeopleView';
import { FeedSkeleton } from './components/FeedSkeleton';
import { LegalModal, LegalTab } from './components/LegalModal';
import { MessagesView } from './components/MessagesView';
import { NotificationsView } from './components/NotificationsView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OperatorPanelView } from './components/OperatorPanelView';
import { PostCard } from './components/PostCard';
import { PostComposer } from './components/PostComposer';
import { ProfileView } from './components/ProfileView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { StoriesStrip } from './components/StoriesStrip';
import {
  APP_OPERATOR,
  AdminRecord,
  AuditLogEntry,
  BlockedUser,
  CallMode,
  CallSession,
  ContentReport,
  Conversation,
  CURATED_GALLERY,
  FriendRequest,
  GroupChat,
  isPresenceOnline,
  NavTab,
  NotificationItem,
  POST_TOPICS,
  Post,
  PostTopic,
  PresenceRecord,
  PublicProfile,
  Story,
} from './types/social';
import {
  playMessageSound,
  playNotificationSound,
  unlockAudio,
} from './utils/soundEffects';

const VALID_NAV_TABS: NavTab[] = [
  'feed',
  'explore',
  'messages',
  'notifications',
  'profile',
  'operator',
];

function parseInitialRoute(): {
  tab: NavTab;
  profileUid: string | null;
  postId: string | null;
} {
  if (typeof window === 'undefined') {
    return { tab: 'feed', profileUid: null, postId: null };
  }
  const params = new URLSearchParams(window.location.search);
  const postParam = params.get('post')?.trim() || null;
  const profileParam = params.get('profile')?.trim() || null;
  const tabParam = params.get('tab')?.trim() as NavTab | undefined;

  if (postParam) {
    return { tab: 'feed', profileUid: null, postId: postParam };
  }
  if (profileParam) {
    return { tab: 'profile', profileUid: profileParam, postId: null };
  }
  if (tabParam && VALID_NAV_TABS.includes(tabParam)) {
    return { tab: tabParam, profileUid: null, postId: null };
  }
  return { tab: 'feed', profileUid: null, postId: null };
}

function SocialAppContent() {
  const { isDark, toggleTheme } = useTheme();
  const initialRoute = useMemo(() => parseInitialRoute(), []);
  const { authReady, firebaseUser, isOperator } = useAuthBootstrap();
  const [currentUserProfile, setCurrentUserProfile] =
    useState<PublicProfile | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>(initialRoute.tab);
  const [selectedProfileUid, setSelectedProfileUid] = useState<string | null>(
    initialRoute.profileUid
  );
  const [focusedPostId, setFocusedPostId] = useState<string | null>(
    initialRoute.postId
  );
  const [focusedPostExtra, setFocusedPostExtra] = useState<Post | null>(null);
  const [focusedPostMissing, setFocusedPostMissing] = useState(false);
  const [extraViewedProfile, setExtraViewedProfile] =
    useState<PublicProfile | null>(null);
  const [profileMissing, setProfileMissing] = useState(false);

  const [chatTarget, setChatTarget] = useState<PublicProfile | null>(null);
  const [chatGroupId, setChatGroupId] = useState<string | null>(null);

  const [posts, setPosts] = useState<Post[]>([]);
  const [feedLimit, setFeedLimit] = useState(50);
  const [publicPostsRawCount, setPublicPostsRawCount] = useState(0);
  const [stories, setStories] = useState<Story[]>([]);
  const [profiles, setProfiles] = useState<PublicProfile[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [blockedUsers, setBlockedUsers] = useState<BlockedUser[]>([]);
  const [friendRequests, setFriendRequests] = useState<FriendRequest[]>([]);
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());
  const [reports, setReports] = useState<ContentReport[]>([]);
  const [admins, setAdmins] = useState<AdminRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [legalTab, setLegalTab] = useState<LegalTab | null>(null);
  const [outgoingCall, setOutgoingCall] = useState<{
    target: PublicProfile;
    mode: CallMode;
  } | null>(null);
  const [incomingCall, setIncomingCall] = useState<CallSession | null>(null);

  const [feedMode, setFeedMode] = useState<'all' | 'following' | 'saved'>('all');
  const [topicFilter, setTopicFilter] = useState<PostTopic | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [seedingSample, setSeedingSample] = useState(false);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [groupChats, setGroupChats] = useState<GroupChat[]>([]);
  const [presenceMap, setPresenceMap] = useState<Map<string, PresenceRecord>>(
    new Map()
  );
  const [activeChatConvId, setActiveChatConvId] = useState<string | null>(null);
  const [liveToast, setLiveToast] = useState<{
    id: string;
    kind: 'message' | 'notif';
    title: string;
    body: string;
    avatar: string;
    targetProfile?: PublicProfile;
    targetGroupId?: string;
    navTab: NavTab;
  } | null>(null);

  const deliveredAckRef = useRef<Set<string>>(new Set());
  const prevConvUpdatedRef = useRef<Map<string, number>>(new Map());
  const convInitializedRef = useRef(false);
  const prevGroupUpdatedRef = useRef<Map<string, number>>(new Map());
  const groupInitializedRef = useRef(false);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifInitializedRef = useRef(false);
  const currentTypingTargetRef = useRef<string>('');
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const activeChatConvIdRef = useRef(activeChatConvId);
  activeChatConvIdRef.current = activeChatConvId;
  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;

  const blockedIds = useMemo(
    () => new Set(blockedUsers.map((b) => b.targetId)),
    [blockedUsers]
  );
  const blockedIdsRef = useRef(blockedIds);
  blockedIdsRef.current = blockedIds;

  useEffect(() => {
    if (!firebaseUser) {
      setCurrentUserProfile(null);
      setBlockedUsers([]);
    }
  }, [firebaseUser]);

  const uid = firebaseUser?.uid || null;

  // Unlock Web Audio on first user interaction
  useEffect(() => {
    const handleUnlock = () => unlockAudio();
    window.addEventListener('pointerdown', handleUnlock, {
      once: true,
      passive: true,
    });
    window.addEventListener('keydown', handleUnlock, {
      once: true,
      passive: true,
    });
    return () => {
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
    };
  }, []);

  // Auto-dismiss live incoming message / notification toast
  useEffect(() => {
    if (!liveToast) return;
    const timer = window.setTimeout(() => setLiveToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [liveToast?.id]);

  // Write presence record safely
  const writeOwnPresence = useCallback(
    (targetUid: string, isOnline: boolean, typingInConvId: string) => {
      void setDoc(
        doc(db, 'presence', targetUid),
        {
          uid: targetUid,
          isOnline,
          typingInConvId: typingInConvId.slice(0, 140),
          lastActiveAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {
        // Ignore transient offline/signout presence write failure
      });
    },
    []
  );

  // Presence heartbeat & page lifecycle
  useEffect(() => {
    if (!authReady || !uid) return;

    writeOwnPresence(uid, true, currentTypingTargetRef.current);

    const heartbeat = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        writeOwnPresence(uid, true, currentTypingTargetRef.current);
      }
    }, 45_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        currentTypingTargetRef.current = '';
        writeOwnPresence(uid, false, '');
      } else {
        writeOwnPresence(uid, true, currentTypingTargetRef.current);
      }
    };

    const handlePageHide = () => {
      currentTypingTargetRef.current = '';
      writeOwnPresence(uid, false, '');
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      currentTypingTargetRef.current = '';
      writeOwnPresence(uid, false, '');
    };
  }, [authReady, uid, writeOwnPresence]);

  // Debounced/deduped typing target change handler
  const handleTypingTargetChange = useCallback(
    (convId: string) => {
      if (!uid) return;
      const clean = convId.slice(0, 140);
      if (currentTypingTargetRef.current === clean) return;
      currentTypingTargetRef.current = clean;
      writeOwnPresence(uid, true, clean);
    },
    [uid, writeOwnPresence]
  );

  // 2A. Subscribe to feed posts separately so pagination (feedLimit) never resets chat/notif listeners
  useEffect(() => {
    if (!authReady || !uid) return;

    let publicPostsCache: Post[] = [];
    let myPostsCache: Post[] = [];
    const mergeAndSetPosts = () => {
      const map = new Map<string, Post>();
      [...publicPostsCache, ...myPostsCache].forEach((p) => map.set(p.id, p));
      const merged = Array.from(map.values());
      merged.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? 0;
        const tb = b.createdAt?.toMillis?.() ?? 0;
        return tb - ta;
      });
      setPosts(merged);
    };

    const unsubPublicPosts = onSnapshot(
      query(
        collection(db, 'posts'),
        where('visibility', '==', 'public'),
        limit(feedLimit)
      ),
      (snap) => {
        setPublicPostsRawCount(snap.docs.length);
        publicPostsCache = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Post, 'id'>),
        }));
        mergeAndSetPosts();
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'posts');
      }
    );

    const unsubMyPosts = onSnapshot(
      query(collection(db, 'posts'), where('authorId', '==', uid), limit(30)),
      (snap) => {
        myPostsCache = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Post, 'id'>),
        }));
        mergeAndSetPosts();
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'posts');
      }
    );

    return () => {
      unsubPublicPosts();
      unsubMyPosts();
    };
  }, [authReady, uid, feedLimit]);

  // 2B. Subscribe to own public profile + stories + profiles + notifications + chats + presence
  useEffect(() => {
    if (!authReady || !uid) return;

    const unsubMyProfile = onSnapshot(
      doc(db, 'publicProfiles', uid),
      (snap) => {
        if (snap.exists()) {
          setCurrentUserProfile(snap.data() as PublicProfile);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `publicProfiles/${uid}`);
      }
    );

    const unsubPresence = onSnapshot(
      query(collection(db, 'presence'), limit(60)),
      (snap) => {
        const nextMap = new Map<string, PresenceRecord>();
        snap.docs.forEach((d) => {
          const data = d.data() as PresenceRecord;
          if (data?.uid) {
            nextMap.set(data.uid, data);
          }
        });
        setPresenceMap(nextMap);
      },
      () => {
        // Ignore transient presence subscription failures
      }
    );

    const unsubStories = onSnapshot(
      query(collection(db, 'stories'), where('visibility', '==', 'public'), limit(25)),
      (snap) => {
        const list: Story[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Story, 'id'>),
        }));
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setStories(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'stories');
      }
    );

    const unsubProfiles = onSnapshot(
      query(collection(db, 'publicProfiles'), limit(100)),
      (snap) => {
        const list: PublicProfile[] = snap.docs.map(
          (d) => d.data() as PublicProfile
        );
        setProfiles(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'publicProfiles');
      }
    );

    const unsubNotifs = onSnapshot(
      query(collection(db, 'users', uid, 'notifications'), limit(30)),
      (snap) => {
        const list: NotificationItem[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<NotificationItem, 'id'>),
        }));
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
          return tb - ta;
        });

        if (!notifInitializedRef.current) {
          list.forEach((n) => seenNotifIdsRef.current.add(n.id));
          notifInitializedRef.current = true;
        } else {
          const newest = list.find(
            (n) =>
              !n.read &&
              !seenNotifIdsRef.current.has(n.id) &&
              !blockedIdsRef.current.has(n.actorId)
          );
          list.forEach((n) => seenNotifIdsRef.current.add(n.id));
          if (newest) {
            playNotificationSound();
            if (activeTabRef.current !== 'notifications') {
              setLiveToast({
                id: `n_${newest.id}`,
                kind: 'notif',
                title:
                  newest.type === 'missed_call'
                    ? `Cuộc gọi nhỡ từ ${newest.actorName}`
                    : `${newest.actorName} đã tương tác với bạn`,
                body: newest.preview || 'Bạn có thông báo mới',
                avatar: newest.actorAvatar,
                navTab: 'notifications',
              });
            }
          }
        }

        setNotifications(list);
      },
      (error) => {
        handleFirestoreError(
          error,
          OperationType.LIST,
          `users/${uid}/notifications`
        );
      }
    );

    const unsubConversations = onSnapshot(
      query(
        collection(db, 'conversations'),
        where('participants', 'array-contains', uid),
        limit(30)
      ),
      (snap) => {
        const list: Conversation[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Conversation, 'id'>),
        }));
        list.sort((a, b) => {
          const ta = a.updatedAt?.toMillis?.() ?? 0;
          const tb = b.updatedAt?.toMillis?.() ?? 0;
          return tb - ta;
        });

        list.forEach((conv) => {
          const updatedMs = conv.updatedAt?.toMillis?.() ?? 0;
          const prevMs = prevConvUpdatedRef.current.get(conv.id) ?? 0;
          const isIncoming = conv.lastSenderId !== uid && updatedMs > 0;

          if (isIncoming) {
            const isA = conv.participantAId === uid;
            const myDeliveredMs =
              (isA
                ? conv.participantADeliveredAt
                : conv.participantBDeliveredAt
              )?.toMillis?.() ?? 0;

            if (updatedMs > myDeliveredMs) {
              const ackKey = `${conv.id}:${updatedMs}`;
              if (!deliveredAckRef.current.has(ackKey)) {
                deliveredAckRef.current.add(ackKey);
                void updateDoc(
                  doc(db, 'conversations', conv.id),
                  isA
                    ? { participantADeliveredAt: serverTimestamp() }
                    : { participantBDeliveredAt: serverTimestamp() }
                ).catch(() => {
                  deliveredAckRef.current.delete(ackKey);
                });
              }
            }

            if (convInitializedRef.current && updatedMs > prevMs) {
              const otherId = isA ? conv.participantBId : conv.participantAId;
              const isViewingThisChat =
                activeTabRef.current === 'messages' &&
                activeChatConvIdRef.current === conv.id;
              if (!isViewingThisChat && !blockedIdsRef.current.has(otherId)) {
                playMessageSound();
                const otherName = isA
                  ? conv.participantBName
                  : conv.participantAName;
                const otherAvatar = isA
                  ? conv.participantBAvatar
                  : conv.participantAAvatar;
                const foundProfile =
                  profilesRef.current.find((p) => p.uid === otherId) || {
                    uid: otherId,
                    displayName: otherName,
                    handle: 'user',
                    bio: '',
                    location: '',
                    work: '',
                    avatarUrl: otherAvatar,
                    coverUrl: '',
                    followersCount: 0,
                    followingCount: 0,
                    postsCount: 0,
                  };
                setLiveToast({
                  id: `msg_${conv.id}_${updatedMs}`,
                  kind: 'message',
                  title: `Tin nhắn mới từ ${otherName}`,
                  body: conv.lastMessage,
                  avatar: otherAvatar,
                  targetProfile: foundProfile,
                  navTab: 'messages',
                });
              }
            }
          }

          if (updatedMs > 0) {
            prevConvUpdatedRef.current.set(conv.id, updatedMs);
          }
        });

        convInitializedRef.current = true;
        setConversations(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'conversations');
      }
    );

    const unsubGroupChats = onSnapshot(
      query(
        collection(db, 'groupChats'),
        where('memberIds', 'array-contains', uid),
        limit(30)
      ),
      (snap) => {
        const list: GroupChat[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<GroupChat, 'id'>),
        }));
        list.sort((a, b) => {
          const ta = a.updatedAt?.toMillis?.() ?? 0;
          const tb = b.updatedAt?.toMillis?.() ?? 0;
          return tb - ta;
        });

        list.forEach((group) => {
          const updatedMs = group.updatedAt?.toMillis?.() ?? 0;
          const prevMs = prevGroupUpdatedRef.current.get(group.id) ?? 0;
          const isIncoming = group.lastSenderId !== uid && updatedMs > 0;

          if (isIncoming && groupInitializedRef.current && updatedMs > prevMs) {
            playMessageSound();
            const isViewingThisGroup =
              activeTabRef.current === 'messages' &&
              activeChatConvIdRef.current === `group_${group.id}`;
            if (!isViewingThisGroup) {
              setLiveToast({
                id: `grp_${group.id}_${updatedMs}`,
                kind: 'message',
                title: `Nhóm ${group.name}`,
                body: `${group.lastSenderName}: ${group.lastMessage}`,
                avatar: group.memberAvatars?.[group.lastSenderId] || '',
                targetGroupId: group.id,
                navTab: 'messages',
              });
            }
          }

          if (updatedMs > 0) {
            prevGroupUpdatedRef.current.set(group.id, updatedMs);
          }
        });

        groupInitializedRef.current = true;
        setGroupChats(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'groupChats');
      }
    );

    // One-time load for following & bookmarks + live updates
    const unsubFollowing = onSnapshot(
      query(collection(db, 'users', uid, 'following'), limit(100)),
      (snap) => {
        setFollowingIds(new Set(snap.docs.map((d) => d.id)));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/following`);
      }
    );

    const unsubFriendReqs = onSnapshot(
      query(
        collection(db, 'friendRequests'),
        where('participants', 'array-contains', uid),
        limit(100)
      ),
      (snap) => {
        setFriendRequests(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<FriendRequest, 'id'>),
          }))
        );
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'friendRequests');
      }
    );

    const unsubBookmarks = onSnapshot(
      query(collection(db, 'users', uid, 'bookmarks'), limit(100)),
      (snap) => {
        setBookmarkedIds(new Set(snap.docs.map((d) => d.id)));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/bookmarks`);
      }
    );

    const unsubBlocked = onSnapshot(
      query(collection(db, 'users', uid, 'blocked'), limit(100)),
      (snap) => {
        setBlockedUsers(
          snap.docs.map((d) => ({
            ...(d.data() as BlockedUser),
            targetId: d.id,
          }))
        );
      },
      () => {
        // Ignore transient blocked list failure
      }
    );

    return () => {
      unsubMyProfile();
      unsubPresence();
      unsubStories();
      unsubProfiles();
      unsubNotifs();
      unsubConversations();
      unsubGroupChats();
      unsubFollowing();
      unsubFriendReqs();
      unsubBookmarks();
      unsubBlocked();
      convInitializedRef.current = false;
      groupInitializedRef.current = false;
      notifInitializedRef.current = false;
      prevConvUpdatedRef.current.clear();
      prevGroupUpdatedRef.current.clear();
      seenNotifIdsRef.current.clear();
      deliveredAckRef.current.clear();
    };
  }, [authReady, uid]);

  // 2C. Deep Link URL synchronization & browser back/forward support
  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseInitialRoute();
      setActiveTab(parsed.tab);
      setSelectedProfileUid(parsed.profileUid);
      setFocusedPostId(parsed.postId);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (!authReady || !currentUserProfile) return;
    let nextSearch = '';
    if (activeTab === 'feed' && focusedPostId) {
      nextSearch = `?post=${encodeURIComponent(focusedPostId)}`;
    } else if (activeTab === 'profile' && selectedProfileUid) {
      nextSearch = `?profile=${encodeURIComponent(selectedProfileUid)}`;
    } else if (activeTab !== 'feed') {
      nextSearch = `?tab=${encodeURIComponent(activeTab)}`;
    }
    const nextUrl = `${window.location.pathname}${nextSearch}`;
    if (window.location.pathname + window.location.search !== nextUrl) {
      window.history.replaceState(null, '', nextUrl);
    }
  }, [authReady, currentUserProfile, activeTab, selectedProfileUid, focusedPostId]);

  // 2D. Fallback single-post lookup if ?post=<id> isn't in initial feed batch
  useEffect(() => {
    if (!authReady || !uid || !focusedPostId) {
      setFocusedPostExtra(null);
      setFocusedPostMissing(false);
      return;
    }
    const alreadyLoaded = posts.some((p) => p.id === focusedPostId);
    if (alreadyLoaded) {
      setFocusedPostExtra(null);
      setFocusedPostMissing(false);
      return;
    }

    let active = true;
    getDoc(doc(db, 'posts', focusedPostId))
      .then((snap) => {
        if (!active) return;
        if (snap.exists()) {
          setFocusedPostExtra({
            id: snap.id,
            ...(snap.data() as Omit<Post, 'id'>),
          });
          setFocusedPostMissing(false);
        } else {
          setFocusedPostExtra(null);
          setFocusedPostMissing(true);
        }
      })
      .catch(() => {
        if (!active) return;
        setFocusedPostExtra(null);
        setFocusedPostMissing(true);
      });

    return () => {
      active = false;
    };
  }, [authReady, uid, focusedPostId, posts]);

  // 2E. Fallback profile lookup if ?profile=<uid> isn't in top 100 profiles
  useEffect(() => {
    if (!authReady || !uid || !selectedProfileUid) {
      setExtraViewedProfile(null);
      setProfileMissing(false);
      return;
    }
    if (
      selectedProfileUid === currentUserProfile?.uid ||
      profiles.some((p) => p.uid === selectedProfileUid)
    ) {
      setExtraViewedProfile(null);
      setProfileMissing(false);
      return;
    }

    let active = true;
    setProfileMissing(false);
    getDoc(doc(db, 'publicProfiles', selectedProfileUid))
      .then((snap) => {
        if (!active) return;
        if (snap.exists()) {
          setExtraViewedProfile(snap.data() as PublicProfile);
          setProfileMissing(false);
        } else {
          setExtraViewedProfile(null);
          setProfileMissing(true);
        }
      })
      .catch(() => {
        if (!active) return;
        setExtraViewedProfile(null);
        setProfileMissing(true);
      });
    return () => {
      active = false;
    };
  }, [authReady, uid, selectedProfileUid, currentUserProfile?.uid, profiles]);

  // 3. Operator listeners (only active when user is Phung Huu Long or appointed moderator)
  useEffect(() => {
    if (!authReady || !uid || !isOperator) {
      setReports([]);
      setAdmins([]);
      setAuditLogs([]);
      return;
    }

    const unsubReports = onSnapshot(
      query(collection(db, 'reports'), limit(50)),
      (snap) => {
        const list: ContentReport[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ContentReport, 'id'>),
        }));
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setReports(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'reports');
      }
    );

    const unsubAdmins = onSnapshot(
      query(collection(db, 'admins'), limit(30)),
      (snap) => {
        setAdmins(snap.docs.map((d) => d.data() as AdminRecord));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'admins');
      }
    );

    const unsubAuditLogs = onSnapshot(
      query(collection(db, 'auditLogs'), limit(60)),
      (snap) => {
        const list: AuditLogEntry[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AuditLogEntry, 'id'>),
        }));
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setAuditLogs(list);
      },
      () => {
        // Ignore transient audit log read errors
      }
    );

    return () => {
      unsubReports();
      unsubAdmins();
      unsubAuditLogs();
    };
  }, [authReady, uid, isOperator]);

  // 4. Listen for incoming audio/video calls addressed to current user
  useEffect(() => {
    if (!authReady || !uid) {
      setIncomingCall(null);
      return;
    }

    const q = query(
      collection(db, 'calls'),
      where('participants', 'array-contains', uid),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const docs = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<CallSession, 'id'>) }))
          .sort((a, b) => {
            const ta = a.createdAt?.toMillis?.() ?? Date.now();
            const tb = b.createdAt?.toMillis?.() ?? Date.now();
            return tb - ta;
          });

        setIncomingCall((prev) => {
          if (outgoingCall) return null;
          if (prev) {
            const updatedPrev = docs.find((c) => c.id === prev.id);
            if (
              !updatedPrev ||
              updatedPrev.status === 'ended' ||
              updatedPrev.status === 'declined'
            ) {
              return null;
            }
            return updatedPrev;
          }
          const now = Date.now();
          const ringing = docs.find(
            (c) =>
              c.calleeId === uid &&
              c.status === 'ringing' &&
              (!c.createdAt || now - c.createdAt.toMillis() < 120_000)
          );
          return ringing || null;
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'calls');
      }
    );

    return unsub;
  }, [authReady, uid, outgoingCall]);

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const unreadMessagesCount = useMemo(() => {
    if (!uid) return 0;
    const directUnread = conversations.filter((conv) => {
      if (conv.lastSenderId === uid) return false;
      const isA = conv.participantAId === uid;
      const mySeenMs =
        (isA ? conv.participantASeenAt : conv.participantBSeenAt)?.toMillis?.() ??
        0;
      const updatedMs = conv.updatedAt?.toMillis?.() ?? 0;
      return updatedMs > mySeenMs;
    }).length;

    const groupUnread = groupChats.filter((g) => {
      if (g.lastSenderId === uid) return false;
      const mySeenMs = g.seenBy?.[uid]?.toMillis?.() ?? 0;
      const updatedMs = g.updatedAt?.toMillis?.() ?? 0;
      return updatedMs > mySeenMs;
    }).length;

    return directUnread + groupUnread;
  }, [conversations, groupChats, uid]);

  const pendingFriendReqCount = useMemo(
    () =>
      friendRequests.filter((r) => r.toId === uid && r.status === 'pending')
        .length,
    [friendRequests, uid]
  );

  useEffect(() => {
    const total = unreadMessagesCount + unreadNotifCount + pendingFriendReqCount;
    document.title =
      total > 0
        ? `(${total}) SocialApp`
        : 'SocialApp - Kết nối bạn bè & chia sẻ khoảnh khắc';
  }, [unreadMessagesCount, unreadNotifCount, pendingFriendReqCount]);

  const friendIds = useMemo(() => {
    const ids = new Set<string>();
    if (!uid) return ids;
    friendRequests.forEach((r) => {
      if (r.status === 'accepted') {
        ids.add(r.fromId === uid ? r.toId : r.fromId);
      }
    });
    return ids;
  }, [friendRequests, uid]);

  const visibleStories = useMemo(
    () => stories.filter((s) => !blockedIds.has(s.authorId)),
    [stories, blockedIds]
  );

  const filteredFeedPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return posts.filter((post) => {
      if (blockedIds.has(post.authorId)) return false;
      if (feedMode === 'following') {
        const isSelfOrConnected =
          post.authorId === uid ||
          followingIds.has(post.authorId) ||
          friendIds.has(post.authorId);
        if (!isSelfOrConnected) return false;
      }
      if (feedMode === 'saved' && !bookmarkedIds.has(post.id)) {
        return false;
      }
      if (topicFilter !== 'all' && post.topic !== topicFilter) {
        return false;
      }
      if (q) {
        const matchText = post.text.toLowerCase().includes(q);
        const matchAuthor = post.authorName.toLowerCase().includes(q);
        const matchTopic = post.topic.toLowerCase().includes(q);
        const matchShared =
          post.sharedPost?.text.toLowerCase().includes(q) || false;
        if (!matchText && !matchAuthor && !matchTopic && !matchShared) {
          return false;
        }
      }
      return true;
    });
  }, [
    posts,
    blockedIds,
    feedMode,
    topicFilter,
    searchQuery,
    uid,
    followingIds,
    friendIds,
    bookmarkedIds,
  ]);

  const handleBookmarkChanged = (postId: string, saved: boolean) => {
    setBookmarkedIds((prev) => {
      const next = new Set(prev);
      if (saved) next.add(postId);
      else next.delete(postId);
      return next;
    });
  };

  const handleSeedSampleContent = async () => {
    if (!currentUserProfile || seedingSample) return;
    setSeedingSample(true);
    const now = Date.now();
    try {
      const batch = writeBatch(db);
      const samplePosts: {
        id: string;
        text: string;
        topic: PostTopic;
        mood: string;
        imageUrl: string;
      }[] = [
        {
          id: `sample_${now}_1`,
          text: 'Sáng cuối tuần làm ly cà phê sữa đá và đọc vài trang sách, thấy cuộc sống chậm lại thật dễ chịu.',
          topic: 'Ẩm thực',
          mood: 'Thư giãn',
          imageUrl: CURATED_GALLERY[0].url,
        },
        {
          id: `sample_${now}_2`,
          text: 'Vừa hoàn thiện giao diện mới cho dự án web cá nhân. Cảm giác code chạy mượt từ đầu đến cuối đúng là rất đã!',
          topic: 'Công nghệ',
          mood: 'Hào hứng',
          imageUrl: CURATED_GALLERY[1].url,
        },
        {
          id: `sample_${now}_3`,
          text: 'Hoàng hôn bên sông Sài Gòn hôm nay đẹp rực rỡ. Cuối tuần mọi người có kế hoạch đi đâu chưa?',
          topic: 'Du lịch',
          mood: 'Vui vẻ',
          imageUrl: CURATED_GALLERY[2].url,
        },
      ];

      samplePosts.forEach((sp) => {
        batch.set(doc(db, 'posts', sp.id), {
          authorId: currentUserProfile.uid,
          authorName: currentUserProfile.displayName.slice(0, 80),
          authorHandle: currentUserProfile.handle.slice(0, 40),
          authorAvatar: currentUserProfile.avatarUrl.slice(0, 500),
          text: sp.text,
          topic: sp.topic,
          mood: sp.mood,
          imageUrl: sp.imageUrl,
          imageUrls: [sp.imageUrl],
          visibility: 'public',
          likesCount: 0,
          commentsCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });

      batch.set(doc(db, 'stories', `st_${now}_sample`), {
        authorId: currentUserProfile.uid,
        authorName: currentUserProfile.displayName.slice(0, 80),
        authorAvatar: currentUserProfile.avatarUrl.slice(0, 500),
        text: 'Chúc mọi người một ngày thật nhiều năng lượng tích cực!',
        imageUrl: '',
        theme: 'sunset',
        visibility: 'public',
        createdAt: serverTimestamp(),
      });

      batch.update(doc(db, 'publicProfiles', currentUserProfile.uid), {
        postsCount: increment(samplePosts.length),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'posts');
    } finally {
      setSeedingSample(false);
    }
  };

  const switchTab = (tab: NavTab) => {
    setFocusedPostId(null);
    setActiveTab(tab);
  };

  const openProfile = (targetUid: string) => {
    setFocusedPostId(null);
    setSelectedProfileUid(targetUid);
    setActiveTab('profile');
  };

  const openChatWith = (target: PublicProfile) => {
    setFocusedPostId(null);
    setChatGroupId(null);
    setChatTarget(target);
    setActiveTab('messages');
  };

  const openGroupChat = (groupId: string) => {
    setFocusedPostId(null);
    setChatTarget(null);
    setChatGroupId(groupId);
    setActiveTab('messages');
  };

  const handleSignOut = () => {
    if (uid) {
      currentTypingTargetRef.current = '';
      writeOwnPresence(uid, false, '');
    }
    void signOut(auth);
  };

  if (!authReady) {
    return <FeedSkeleton label="Đang tải SocialApp..." />;
  }

  if (!firebaseUser) {
    return <AuthGate />;
  }

  if (!currentUserProfile) {
    return <FeedSkeleton label="Đang khởi tạo hồ sơ của bạn..." />;
  }

  const viewedProfile =
    profiles.find((p) => p.uid === selectedProfileUid) ||
    extraViewedProfile ||
    currentUserProfile;

  const focusedPost = focusedPostId
    ? posts.find((p) => p.id === focusedPostId) || focusedPostExtra
    : null;

  return (
    <div className="min-h-screen bg-[#f0f2f5] dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-20 md:pb-10 transition-colors">
      {/* Desktop & Mobile Top Navigation (3-zone contract) */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Brand wordmark */}
          <button
            type="button"
            onClick={() => switchTab('feed')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="w-8 h-8 rounded-lg bg-[#0066D6] text-white flex items-center justify-center">
              <Globe className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              SocialApp
            </span>
          </button>

          {/* Zone 2: Single-line navigation links */}
          <nav
            aria-label="Điều hướng chính"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => switchTab('feed')}
              className={`py-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeTab === 'feed'
                  ? 'text-[#0066D6] dark:text-sky-400 font-semibold'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Bảng tin
            </button>
            <button
              type="button"
              onClick={() => switchTab('explore')}
              className={`py-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                activeTab === 'explore'
                  ? 'text-[#0066D6] dark:text-sky-400 font-semibold'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>Bạn bè</span>
              {pendingFriendReqCount > 0 && (
                <span className="text-xs font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                  ({pendingFriendReqCount})
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => switchTab('messages')}
              className={`py-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                activeTab === 'messages'
                  ? 'text-[#0066D6] dark:text-sky-400 font-semibold'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>Tin nhắn</span>
              {unreadMessagesCount > 0 && (
                <span className="text-xs font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                  ({unreadMessagesCount})
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => switchTab('notifications')}
              className={`py-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                activeTab === 'notifications'
                  ? 'text-[#0066D6] dark:text-sky-400 font-semibold'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>Thông báo</span>
              {unreadNotifCount > 0 && (
                <span className="text-xs font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                  ({unreadNotifCount})
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => openProfile(currentUserProfile.uid)}
              className={`py-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeTab === 'profile' &&
                selectedProfileUid === currentUserProfile.uid
                  ? 'text-[#0066D6] dark:text-sky-400 font-semibold'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Trang cá nhân
            </button>
            {isOperator && (
              <button
                type="button"
                onClick={() => switchTab('operator')}
                className={`py-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                  activeTab === 'operator'
                    ? 'text-[#0066D6] dark:text-sky-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                <span>Điều hành</span>
              </button>
            )}
          </nav>

          {/* Zone 3: Theme Toggle & Sign Out */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              title={isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              className="min-h-[40px] min-w-[40px] rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer transition-colors"
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="min-h-[40px] px-3 sm:px-3.5 py-1.5 rounded-lg text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-7">
        {activeTab === 'feed' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Desktop Left Sidebar */}
            <aside className="hidden lg:block lg:col-span-4 space-y-4 sticky top-20">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
                <button
                  type="button"
                  onClick={() => openProfile(currentUserProfile.uid)}
                  className="flex items-center gap-3.5 w-full text-left group cursor-pointer"
                >
                  <Avatar
                    src={currentUserProfile.avatarUrl}
                    name={currentUserProfile.displayName}
                    size="lg"
                  />
                  <div className="min-w-0">
                    <div className="font-display font-bold text-base text-slate-900 dark:text-slate-100 group-hover:text-[#0066D6] dark:group-hover:text-sky-400 transition-colors truncate">
                      {currentUserProfile.displayName}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      @{currentUserProfile.handle}
                    </div>
                  </div>
                </button>

                {currentUserProfile.bio && (
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {currentUserProfile.bio}
                  </p>
                )}

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-2 text-center">
                  <div>
                    <div className="font-bold text-base text-slate-900 dark:text-slate-100 tabular-nums">
                      {currentUserProfile.postsCount}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Bài viết
                    </div>
                  </div>
                  <div>
                    <div className="font-bold text-base text-slate-900 dark:text-slate-100 tabular-nums">
                      {currentUserProfile.followersCount}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Theo dõi
                    </div>
                  </div>
                  <div>
                    <div className="font-bold text-base text-slate-900 dark:text-slate-100 tabular-nums">
                      {currentUserProfile.followingCount}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Đang theo
                    </div>
                  </div>
                </div>
              </div>

              {/* Quick Community List */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                    Thành viên nổi bật
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('explore')}
                    className="text-xs font-semibold text-[#0066D6] dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    Xem tất cả
                  </button>
                </div>

                {profiles.filter(
                  (p) =>
                    p.uid !== currentUserProfile.uid && !blockedIds.has(p.uid)
                ).length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Mời bạn bè đăng nhập bằng Google để kết nối và trò chuyện cùng nhau.
                  </p>
                ) : (
                  <ul className="space-y-2.5">
                    {profiles
                      .filter(
                        (p) =>
                          p.uid !== currentUserProfile.uid &&
                          !blockedIds.has(p.uid)
                      )
                      .slice(0, 4)
                      .map((person) => {
                        const online = isPresenceOnline(
                          presenceMap.get(person.uid)
                        );
                        return (
                          <li key={person.uid}>
                            <button
                              type="button"
                              onClick={() => openProfile(person.uid)}
                              className="w-full flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 p-1.5 -mx-1.5 rounded-xl transition-colors cursor-pointer"
                            >
                              <div className="relative shrink-0">
                                <Avatar
                                  src={person.avatarUrl}
                                  name={person.displayName}
                                  size="sm"
                                />
                                {online && (
                                  <span
                                    title="Đang hoạt động"
                                    className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
                                  />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {person.displayName}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                  @{person.handle}
                                </div>
                              </div>
                            </button>
                          </li>
                        );
                      })}
                  </ul>
                )}
              </div>

              {posts.length === 0 && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-3">
                  <div className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                    Khởi đầu nhanh
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Tạo nhanh 3 bài viết mẫu kèm hình ảnh và 1 khoảnh khắc để trải nghiệm đầy đủ bảng tin.
                  </p>
                  <button
                    type="button"
                    onClick={handleSeedSampleContent}
                    disabled={seedingSample}
                    className="w-full min-h-[42px] rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {seedingSample ? 'Đang tạo...' : 'Tạo bài viết mẫu'}
                    </span>
                  </button>
                </div>
              )}

              {/* App Install & Operator Attribution */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-3">
                <PWAInstallButton />
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <ShieldCheck className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                  <span>{APP_OPERATOR.role}</span>
                </div>
                <div className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                  {APP_OPERATOR.name}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Phụ trách quản trị, kiểm duyệt nội dung và vận hành cộng đồng SocialApp.
                </p>
                {isOperator && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('operator')}
                    className="w-full min-h-[40px] rounded-xl bg-[#0066D6]/10 dark:bg-sky-500/15 hover:bg-[#0066D6]/15 dark:hover:bg-sky-500/25 text-[#0066D6] dark:text-sky-400 text-xs font-semibold cursor-pointer"
                  >
                    Mở trung tâm điều hành
                  </button>
                )}
              </div>
            </aside>

            {/* Feed Stream */}
            <section
              aria-label="Bảng tin"
              className="lg:col-span-8 space-y-4 min-w-0"
            >
              <StoriesStrip
                stories={visibleStories}
                currentUser={currentUserProfile}
                isOperator={isOperator}
              />

              <PostComposer
                currentUser={currentUserProfile}
                profiles={profiles}
              />

              {/* Search & Feed Filter Controls */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => setFeedMode('all')}
                      className={`flex-1 sm:flex-initial min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                        feedMode === 'all'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Tất cả
                    </button>
                    <button
                      type="button"
                      onClick={() => setFeedMode('following')}
                      className={`flex-1 sm:flex-initial min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                        feedMode === 'following'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Đang theo dõi
                    </button>
                    <button
                      type="button"
                      onClick={() => setFeedMode('saved')}
                      className={`flex-1 sm:flex-initial min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                        feedMode === 'saved'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Đã lưu
                    </button>
                  </div>

                  <div className="flex items-center gap-2 flex-1 sm:max-w-xs">
                    <div className="relative flex-1">
                      <Search
                        className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Tìm bài viết..."
                        className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-9 pr-3 py-1.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:border-[#0066D6] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Topic Filter Bar */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => setTopicFilter('all')}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      topicFilter === 'all'
                        ? 'bg-[#0066D6] text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Mọi chủ đề
                  </button>
                  {POST_TOPICS.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTopicFilter(t)}
                      className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                        topicFilter === t
                          ? 'bg-[#0066D6] text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              {/* Focused Shared / Deep-Linked Post */}
              {focusedPostId && (
                <div className="space-y-3">
                  <div className="bg-sky-50 dark:bg-sky-950/40 border border-[#0066D6]/25 dark:border-sky-500/30 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
                    <span className="text-xs sm:text-sm font-semibold text-[#0066D6] dark:text-sky-300">
                      Đang xem bài viết được chia sẻ trực tiếp
                    </span>
                    <button
                      type="button"
                      onClick={() => setFocusedPostId(null)}
                      className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Quay lại bảng tin</span>
                    </button>
                  </div>

                  {focusedPost ? (
                    <PostCard
                      post={focusedPost}
                      currentUser={currentUserProfile}
                      profiles={profiles}
                      blockedIds={blockedIds}
                      isBookmarked={bookmarkedIds.has(focusedPost.id)}
                      isOperator={isOperator}
                      highlighted
                      onSelectAuthor={openProfile}
                      onSelectHashtag={(tag) => {
                        setFocusedPostId(null);
                        setSearchQuery(tag);
                      }}
                      onBookmarkChanged={handleBookmarkChanged}
                    />
                  ) : focusedPostMissing ? (
                    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
                      <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                        Bài viết này không tồn tại, đã bị xóa hoặc ở chế độ riêng tư.
                      </p>
                    </div>
                  ) : (
                    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                      Đang tải bài viết...
                    </div>
                  )}
                </div>
              )}

              {/* Posts Feed */}
              {!focusedPostId && (
                <>
                  {filteredFeedPosts.length === 0 ? (
                    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-10 text-center space-y-3">
                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        {posts.length === 0
                          ? 'Bảng tin chưa có bài viết nào. Hãy đăng bài đầu tiên hoặc tạo bộ bài viết mẫu!'
                          : 'Không có bài viết nào phù hợp với bộ lọc hiện tại.'}
                      </p>
                      {posts.length === 0 && (
                        <button
                          type="button"
                          onClick={handleSeedSampleContent}
                          disabled={seedingSample}
                          className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0066D6] text-white text-sm font-semibold hover:bg-[#0055B8] inline-flex items-center gap-2 cursor-pointer"
                        >
                          <Sparkles className="w-4 h-4" aria-hidden="true" />
                          <span>
                            {seedingSample ? 'Đang tạo...' : 'Tạo bài viết mẫu'}
                          </span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {filteredFeedPosts.map((post) => (
                        <PostCard
                          key={post.id}
                          post={post}
                          currentUser={currentUserProfile}
                          profiles={profiles}
                          blockedIds={blockedIds}
                          isBookmarked={bookmarkedIds.has(post.id)}
                          isOperator={isOperator}
                          onSelectAuthor={openProfile}
                          onSelectHashtag={(tag) => setSearchQuery(tag)}
                          onBookmarkChanged={handleBookmarkChanged}
                        />
                      ))}

                      {feedMode === 'all' && publicPostsRawCount >= feedLimit && (
                        <div className="flex justify-center pt-2">
                          <button
                            type="button"
                            onClick={() => setFeedLimit((prev) => prev + 30)}
                            className="min-h-[44px] px-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 cursor-pointer"
                          >
                            <ChevronDown className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                            <span>Xem thêm bài viết cũ</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </section>
          </div>
        )}

        {activeTab === 'explore' && (
          <ExplorePeopleView
            currentUser={currentUserProfile}
            profiles={profiles}
            followingIds={followingIds}
            blockedIds={blockedIds}
            friendRequests={friendRequests}
            onSelectProfile={openProfile}
            onStartChat={openChatWith}
          />
        )}

        {activeTab === 'messages' && (
          <MessagesView
            currentUser={currentUserProfile}
            profiles={profiles}
            conversations={conversations}
            groupChats={groupChats}
            presenceMap={presenceMap}
            blockedIds={blockedIds}
            initialTargetUser={chatTarget}
            initialGroupId={chatGroupId}
            onActiveConvChange={setActiveChatConvId}
            onTypingTargetChange={handleTypingTargetChange}
            onStartCall={(target, mode) => setOutgoingCall({ target, mode })}
          />
        )}

        {activeTab === 'notifications' && (
          <NotificationsView
            uid={currentUserProfile.uid}
            notifications={notifications}
            onNavigateProfile={openProfile}
            onNavigateExplore={() => switchTab('explore')}
            onNavigateFeed={(postId) => {
              setFocusedPostId(postId || null);
              setActiveTab('feed');
            }}
            onNavigateChat={(actorId, actorName, actorAvatar) => {
              const target =
                profiles.find((p) => p.uid === actorId) || {
                  uid: actorId,
                  displayName: actorName,
                  handle: 'user',
                  bio: '',
                  location: '',
                  work: '',
                  avatarUrl: actorAvatar,
                  coverUrl: '',
                  followersCount: 0,
                  followingCount: 0,
                  postsCount: 0,
                };
              openChatWith(target);
            }}
          />
        )}

        {activeTab === 'profile' && (
          profileMissing ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-10 text-center space-y-3">
              <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Không tìm thấy hồ sơ thành viên
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Liên kết hồ sơ không hợp lệ hoặc tài khoản này hiện không còn tồn tại.
              </p>
              <button
                type="button"
                onClick={() => switchTab('feed')}
                className="min-h-[42px] px-5 rounded-xl bg-[#0066D6] hover:bg-[#0055B8] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>Quay lại bảng tin</span>
              </button>
            </div>
          ) : (
            <ProfileView
              profile={viewedProfile}
              currentUser={currentUserProfile}
              profiles={profiles}
              posts={posts}
              bookmarkedIds={bookmarkedIds}
              followingIds={followingIds}
              blockedIds={blockedIds}
              blockedUsers={blockedUsers}
              friendRequests={friendRequests}
              isOperator={isOperator}
              onSelectAuthor={openProfile}
              onSelectHashtag={(tag) => {
                setSearchQuery(tag);
                switchTab('feed');
              }}
              onBookmarkChanged={handleBookmarkChanged}
              onStartChat={openChatWith}
              onStartCall={(target, mode) => setOutgoingCall({ target, mode })}
            />
          )
        )}

        {activeTab === 'operator' && isOperator && (
          <OperatorPanelView
            currentUser={currentUserProfile}
            profiles={profiles}
            posts={posts}
            stories={stories}
            reports={reports}
            admins={admins}
            auditLogs={auditLogs}
            onSelectProfile={openProfile}
          />
        )}

        <footer className="mt-8 pt-4 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium text-slate-600 dark:text-slate-300">
              SocialApp
            </span>
            <button
              type="button"
              onClick={() => setLegalTab('terms')}
              className="hover:text-[#0066D6] dark:hover:text-sky-400 underline underline-offset-2 cursor-pointer"
            >
              Điều khoản
            </button>
            <button
              type="button"
              onClick={() => setLegalTab('privacy')}
              className="hover:text-[#0066D6] dark:hover:text-sky-400 underline underline-offset-2 cursor-pointer"
            >
              Bảo mật
            </button>
            <button
              type="button"
              onClick={() => setLegalTab('cookies')}
              className="hover:text-[#0066D6] dark:hover:text-sky-400 underline underline-offset-2 cursor-pointer"
            >
              Cookie
            </button>
          </div>
          <span>
            {APP_OPERATOR.role}:{' '}
            <strong className="font-semibold text-slate-700 dark:text-slate-200">
              {APP_OPERATOR.name}
            </strong>
          </span>
        </footer>
      </main>

      <LegalModal
        openTab={legalTab}
        onChangeTab={setLegalTab}
        onClose={() => setLegalTab(null)}
      />

      <OfflineIndicator />

      {(outgoingCall || incomingCall) && (
        <CallOverlay
          key={
            outgoingCall
              ? `out_${outgoingCall.target.uid}_${outgoingCall.mode}`
              : `in_${incomingCall?.id}`
          }
          currentUser={currentUserProfile}
          outgoingTarget={outgoingCall}
          incomingCall={outgoingCall ? null : incomingCall}
          onClose={() => {
            setOutgoingCall(null);
            setIncomingCall(null);
          }}
        />
      )}

      {liveToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-16 right-4 left-4 sm:left-auto sm:w-96 z-40 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-lg p-3.5 flex items-start gap-3"
        >
          <button
            type="button"
            onClick={() => {
              if (liveToast.kind === 'message' && liveToast.targetGroupId) {
                openGroupChat(liveToast.targetGroupId);
              } else if (liveToast.kind === 'message' && liveToast.targetProfile) {
                openChatWith(liveToast.targetProfile);
              } else {
                setActiveTab(liveToast.navTab);
              }
              setLiveToast(null);
            }}
            className="flex items-start gap-3 flex-1 min-w-0 text-left cursor-pointer"
          >
            <Avatar
              src={liveToast.avatar}
              name={liveToast.title}
              size="md"
            />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-[#0066D6] dark:text-sky-400 truncate">
                {liveToast.title}
              </div>
              <p className="text-sm text-slate-800 dark:text-slate-200 line-clamp-2 mt-0.5 break-words">
                {liveToast.body}
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setLiveToast(null)}
            aria-label="Đóng thông báo"
            className="w-7 h-7 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Mobile Bottom Thumb-Zone Navigation Bar (<= 15% mobile height) */}
      <nav
        aria-label="Thanh điều hướng di động"
        className={`md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid h-14 ${
          isOperator ? 'grid-cols-6' : 'grid-cols-5'
        }`}
      >
        <button
          type="button"
          onClick={() => switchTab('feed')}
          className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            activeTab === 'feed'
              ? 'text-[#0066D6] dark:text-sky-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Home className="w-5 h-5" aria-hidden="true" />
          <span className="text-[10px] font-medium">Bảng tin</span>
        </button>

        <button
          type="button"
          onClick={() => switchTab('explore')}
          className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            activeTab === 'explore'
              ? 'text-[#0066D6] dark:text-sky-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Compass className="w-5 h-5" aria-hidden="true" />
          <span className="text-[10px] font-medium">
            Bạn bè{pendingFriendReqCount > 0 ? ` (${pendingFriendReqCount})` : ''}
          </span>
        </button>

        <button
          type="button"
          onClick={() => switchTab('messages')}
          className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            activeTab === 'messages'
              ? 'text-[#0066D6] dark:text-sky-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <MessageSquare className="w-5 h-5" aria-hidden="true" />
          <span className="text-[10px] font-medium">
            Tin nhắn{unreadMessagesCount > 0 ? ` (${unreadMessagesCount})` : ''}
          </span>
        </button>

        <button
          type="button"
          onClick={() => switchTab('notifications')}
          className={`relative flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            activeTab === 'notifications'
              ? 'text-[#0066D6] dark:text-sky-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Bell className="w-5 h-5" aria-hidden="true" />
          <span className="text-[10px] font-medium">
            Thông báo{unreadNotifCount > 0 ? ` (${unreadNotifCount})` : ''}
          </span>
        </button>

        <button
          type="button"
          onClick={() => openProfile(currentUserProfile.uid)}
          className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            activeTab === 'profile'
              ? 'text-[#0066D6] dark:text-sky-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <UserIcon className="w-5 h-5" aria-hidden="true" />
          <span className="text-[10px] font-medium">Hồ sơ</span>
        </button>

        {isOperator && (
          <button
            type="button"
            onClick={() => switchTab('operator')}
            className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
              activeTab === 'operator'
                ? 'text-[#0066D6] dark:text-sky-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            <span className="text-[10px] font-medium">Điều hành</span>
          </button>
        )}
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SocialAppContent />
    </ErrorBoundary>
  );
}
