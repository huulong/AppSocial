import React, { useMemo, useState } from 'react';
import { doc, increment, serverTimestamp, writeBatch } from 'firebase/firestore';
import { MapPin, MessageSquare, Search, UserCheck, UserPlus } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { PublicProfile } from '../types/social';
import { Avatar } from './Avatar';

interface ExplorePeopleViewProps {
  currentUser: PublicProfile;
  profiles: PublicProfile[];
  followingIds: Set<string>;
  onSelectProfile: (uid: string) => void;
  onStartChat: (target: PublicProfile) => void;
}

export function ExplorePeopleView({
  currentUser,
  profiles,
  followingIds,
  onSelectProfile,
  onStartChat,
}: ExplorePeopleViewProps) {
  const [search, setSearch] = useState('');
  const [busyUid, setBusyUid] = useState<string | null>(null);

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return profiles
      .filter((p) => p.uid !== currentUser.uid)
      .filter((p) => {
        if (!q) return true;
        return (
          p.displayName.toLowerCase().includes(q) ||
          p.handle.toLowerCase().includes(q) ||
          p.bio.toLowerCase().includes(q) ||
          p.location.toLowerCase().includes(q)
        );
      });
  }, [profiles, currentUser.uid, search]);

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

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-3">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Khám phá cộng đồng
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Tìm kiếm thành viên, theo dõi để cập nhật bảng tin và bắt đầu trò chuyện.
          </p>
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
            className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#0066D6] focus:outline-none"
          />
        </div>
      </div>

      {filteredProfiles.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center text-sm text-slate-600">
          Chưa có thành viên nào khác phù hợp với tìm kiếm của bạn. Khi bạn bè đăng nhập vào SocialApp, hồ sơ của họ sẽ xuất hiện tại đây.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredProfiles.map((person) => {
            const isFollowing = followingIds.has(person.uid);
            return (
              <div
                key={person.uid}
                className="bg-white rounded-2xl border border-slate-200/80 p-5 flex flex-col justify-between gap-4"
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
                      <div className="font-display font-bold text-base text-slate-900 group-hover:text-[#0066D6] transition-colors truncate">
                        {person.displayName}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        @{person.handle}
                      </div>
                    </div>
                  </button>

                  {person.bio && (
                    <p className="text-sm text-slate-700 leading-relaxed line-clamp-2">
                      {person.bio}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="tabular-nums">
                      <strong className="text-slate-900">{person.followersCount}</strong> người theo dõi
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      <strong className="text-slate-900">{person.postsCount}</strong> bài viết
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

                <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={busyUid === person.uid}
                    onClick={() => handleToggleFollow(person)}
                    className={`flex-1 min-h-[44px] rounded-xl px-4 py-2 text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      isFollowing
                        ? 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                        : 'bg-[#0066D6] text-white hover:bg-[#0055B8]'
                    }`}
                  >
                    {isFollowing ? (
                      <>
                        <UserCheck className="w-4 h-4" aria-hidden="true" />
                        <span>Đang theo dõi</span>
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-4 h-4" aria-hidden="true" />
                        <span>Theo dõi</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onStartChat(person)}
                    className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4" aria-hidden="true" />
                    <span>Nhắn tin</span>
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
