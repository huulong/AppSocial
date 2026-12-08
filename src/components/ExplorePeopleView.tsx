import React, { useMemo, useState } from 'react';
import { doc, increment, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  Check,
  Clock,
  MapPin,
  MessageSquare,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { FriendRequest, PublicProfile } from '../types/social';
import {
  acceptFriendRequest,
  cancelOrRemoveFriend,
  getFriendRelation,
  sendFriendRequest,
} from '../utils/friends';
import { Avatar } from './Avatar';

interface ExplorePeopleViewProps {
  currentUser: PublicProfile;
  profiles: PublicProfile[];
  followingIds: Set<string>;
  friendRequests: FriendRequest[];
  onSelectProfile: (uid: string) => void;
  onStartChat: (target: PublicProfile) => void;
}

export function ExplorePeopleView({
  currentUser,
  profiles,
  followingIds,
  friendRequests,
  onSelectProfile,
  onStartChat,
}: ExplorePeopleViewProps) {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'all' | 'friends' | 'sent'>('all');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [friendBusyId, setFriendBusyId] = useState<string | null>(null);

  const incomingRequests = useMemo(
    () =>
      friendRequests.filter(
        (r) => r.toId === currentUser.uid && r.status === 'pending'
      ),
    [friendRequests, currentUser.uid]
  );

  const friendIds = useMemo(() => {
    const ids = new Set<string>();
    friendRequests.forEach((r) => {
      if (r.status === 'accepted') {
        const other = r.fromId === currentUser.uid ? r.toId : r.fromId;
        ids.add(other);
      }
    });
    return ids;
  }, [friendRequests, currentUser.uid]);

  const outgoingIds = useMemo(() => {
    const ids = new Set<string>();
    friendRequests.forEach((r) => {
      if (r.status === 'pending' && r.fromId === currentUser.uid) {
        ids.add(r.toId);
      }
    });
    return ids;
  }, [friendRequests, currentUser.uid]);

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return profiles
      .filter((p) => p.uid !== currentUser.uid)
      .filter((p) => {
        if (tab === 'friends' && !friendIds.has(p.uid)) return false;
        if (tab === 'sent' && !outgoingIds.has(p.uid)) return false;
        if (!q) return true;
        return (
          p.displayName.toLowerCase().includes(q) ||
          p.handle.toLowerCase().includes(q) ||
          p.bio.toLowerCase().includes(q) ||
          p.location.toLowerCase().includes(q)
        );
      });
  }, [profiles, currentUser.uid, search, tab, friendIds, outgoingIds]);

  const handleToggleFollow = async (target: PublicProfile) => {
    if (busyUid) return;
    setBusyUid(target.uid);
    const isFollowing = followingIds.has(target.uid);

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

    try {
      const batch = writeBatch(db);
      if (isFollowing) {
        batch.delete(followerDocRef);
        batch.delete(followingDocRef);
        batch.update(targetProfileRef, {
          followersCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
        batch.update(myProfileRef, {
          followingCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(followerDocRef, {
          followerId: currentUser.uid,
          followerName: currentUser.displayName.slice(0, 80),
          followerAvatar: currentUser.avatarUrl.slice(0, 500),
          createdAt: serverTimestamp(),
        });
        batch.set(followingDocRef, {
          targetId: target.uid,
          targetName: target.displayName.slice(0, 80),
          targetAvatar: target.avatarUrl.slice(0, 500),
          createdAt: serverTimestamp(),
        });
        batch.update(targetProfileRef, {
          followersCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        batch.update(myProfileRef, {
          followingCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        const notifId = `n_${Date.now()}_${currentUser.uid.slice(0, 5)}`;
        batch.set(doc(db, 'users', target.uid, 'notifications', notifId), {
          actorId: currentUser.uid,
          actorName: currentUser.displayName.slice(0, 80),
          actorAvatar: currentUser.avatarUrl.slice(0, 500),
          type: 'follow',
          postId: '',
          preview: 'đã bắt đầu theo dõi bạn',
          read: false,
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `publicProfiles/${target.uid}/followers/${currentUser.uid}`
      );
    } finally {
      setBusyUid(null);
    }
  };

  const handleFriendAction = async (target: PublicProfile) => {
    if (friendBusyId) return;
    setFriendBusyId(target.uid);
    try {
      const { relation, record } = getFriendRelation(
        currentUser.uid,
        target.uid,
        friendRequests
      );
      if (relation === 'none') {
        await sendFriendRequest(currentUser, target);
      } else if (relation === 'incoming' && record) {
        await acceptFriendRequest(currentUser, record);
      } else if (record) {
        await cancelOrRemoveFriend(record.id);
      }
    } finally {
      setFriendBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Incoming Friend Requests */}
      {incomingRequests.length > 0 && (
        <section
          aria-label="Lời mời kết bạn"
          className="bg-white dark:bg-slate-900 rounded-2xl border border-[#0066D6]/25 dark:border-sky-500/30 p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Users className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
              <span>Lời mời kết bạn ({incomingRequests.length})</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {incomingRequests.map((req) => (
              <div
                key={req.id}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-3.5 flex items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => onSelectProfile(req.fromId)}
                  className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                >
                  <Avatar
                    src={req.fromAvatar}
                    name={req.fromName}
                    size="md"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                      {req.fromName}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Muốn kết bạn với bạn
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={friendBusyId === req.fromId}
                    onClick={async () => {
                      setFriendBusyId(req.fromId);
                      try {
                        await acceptFriendRequest(currentUser, req);
                      } finally {
                        setFriendBusyId(null);
                      }
                    }}
                    className="min-h-[38px] px-3 rounded-xl bg-[#0066D6] hover:bg-[#0055B8] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Chấp nhận</span>
                  </button>
                  <button
                    type="button"
                    disabled={friendBusyId === req.fromId}
                    onClick={async () => {
                      setFriendBusyId(req.fromId);
                      try {
                        await cancelOrRemoveFriend(req.id);
                      } finally {
                        setFriendBusyId(null);
                      }
                    }}
                    aria-label="Từ chối lời mời"
                    className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Search & Tabs Header */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 space-y-3.5">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Bạn bè & Cộng đồng
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
            Kết bạn, theo dõi thành viên và trò chuyện trực tiếp.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-fit">
          <button
            type="button"
            onClick={() => setTab('all')}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
              tab === 'all'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Tất cả ({Math.max(0, profiles.length - 1)})
          </button>
          <button
            type="button"
            onClick={() => setTab('friends')}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
              tab === 'friends'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Bạn bè ({friendIds.size})
          </button>
          <button
            type="button"
            onClick={() => setTab('sent')}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
              tab === 'sent'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Đã gửi lời mời ({outgoingIds.size})
          </button>
        </div>

        <div className="relative">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo tên, @handle hoặc khu vực..."
            className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:border-[#0066D6] focus:outline-none"
          />
        </div>
      </div>

      {filteredProfiles.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-10 text-center text-sm text-slate-600 dark:text-slate-400">
          {tab === 'friends'
            ? 'Bạn chưa kết bạn với ai. Hãy gửi lời mời kết bạn cho thành viên bạn quen!'
            : tab === 'sent'
              ? 'Không có lời mời kết bạn nào đang chờ phản hồi.'
              : 'Chưa có thành viên nào khác phù hợp với tìm kiếm của bạn.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredProfiles.map((person) => {
            const isFollowing = followingIds.has(person.uid);
            const { relation } = getFriendRelation(
              currentUser.uid,
              person.uid,
              friendRequests
            );

            return (
              <div
                key={person.uid}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => onSelectProfile(person.uid)}
                    className="flex items-center gap-3.5 text-left group cursor-pointer w-full"
                  >
                    <Avatar
                      src={person.avatarUrl}
                      name={person.displayName}
                      size="lg"
                    />
                    <div className="min-w-0">
                      <div className="font-display font-bold text-base text-slate-900 dark:text-slate-100 group-hover:text-[#0066D6] dark:group-hover:text-sky-400 transition-colors truncate">
                        {person.displayName}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        @{person.handle}
                      </div>
                    </div>
                  </button>

                  {person.bio && (
                    <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed line-clamp-2">
                      {person.bio}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="tabular-nums">
                      <strong className="text-slate-900 dark:text-slate-100">
                        {person.followersCount}
                      </strong>{' '}
                      người theo dõi
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      <strong className="text-slate-900 dark:text-slate-100">
                        {person.postsCount}
                      </strong>{' '}
                      bài viết
                    </span>
                    {person.location && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3" aria-hidden="true" />
                          {person.location}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={friendBusyId === person.uid}
                    onClick={() => handleFriendAction(person)}
                    className={`flex-1 min-h-[42px] rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      relation === 'friends'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-400'
                        : relation === 'incoming'
                          ? 'bg-[#0066D6] text-white hover:bg-[#0055B8]'
                          : relation === 'outgoing'
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                            : 'bg-[#0066D6] text-white hover:bg-[#0055B8]'
                    }`}
                  >
                    {relation === 'friends' ? (
                      <>
                        <UserCheck className="w-4 h-4" aria-hidden="true" />
                        <span>Bạn bè</span>
                      </>
                    ) : relation === 'incoming' ? (
                      <>
                        <Check className="w-4 h-4" aria-hidden="true" />
                        <span>Chấp nhận kết bạn</span>
                      </>
                    ) : relation === 'outgoing' ? (
                      <>
                        <Clock className="w-4 h-4" aria-hidden="true" />
                        <span>Đã gửi lời mời</span>
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-4 h-4" aria-hidden="true" />
                        <span>Kết bạn</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={busyUid === person.uid}
                    onClick={() => handleToggleFollow(person)}
                    title={isFollowing ? 'Bỏ theo dõi' : 'Theo dõi'}
                    className={`min-h-[42px] px-3 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      isFollowing
                        ? 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {isFollowing ? (
                      <UserMinus className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <UserPlus className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span className="hidden sm:inline">
                      {isFollowing ? 'Đang theo dõi' : 'Theo dõi'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onStartChat(person)}
                    aria-label={`Nhắn tin với ${person.displayName}`}
                    className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4" aria-hidden="true" />
                    <span className="hidden sm:inline">Nhắn tin</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
