import React, { useMemo, useState } from 'react';
import {
  doc,
  increment,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Briefcase,
  MapPin,
  MessageSquare,
  Pencil,
  Phone,
  UserCheck,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  CallMode,
  DEFAULT_COVER_IMAGE,
  Post,
  PublicProfile,
} from '../types/social';
import { Avatar } from './Avatar';
import { PostCard } from './PostCard';

interface ProfileViewProps {
  profile: PublicProfile;
  currentUser: PublicProfile;
  posts: Post[];
  bookmarkedIds: Set<string>;
  followingIds: Set<string>;
  isOperator?: boolean;
  onSelectAuthor: (uid: string) => void;
  onBookmarkChanged: (postId: string, saved: boolean) => void;
  onStartChat: (target: PublicProfile) => void;
  onStartCall: (target: PublicProfile, mode: CallMode) => void;
}

export function ProfileView({
  profile,
  currentUser,
  posts,
  bookmarkedIds,
  followingIds,
  isOperator = false,
  onSelectAuthor,
  onBookmarkChanged,
  onStartChat,
  onStartCall,
}: ProfileViewProps) {
  const isOwnProfile = profile.uid === currentUser.uid;
  const isFollowing = followingIds.has(profile.uid);

  const [tab, setTab] = useState<'posts' | 'saved'>('posts');
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [handle, setHandle] = useState(profile.handle);
  const [bio, setBio] = useState(profile.bio);
  const [location, setLocation] = useState(profile.location);
  const [work, setWork] = useState(profile.work);
  const [coverUrl, setCoverUrl] = useState(profile.coverUrl);
  const [saving, setSaving] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [coverError, setCoverError] = useState(false);

  const userPosts = useMemo(
    () => posts.filter((p) => p.authorId === profile.uid),
    [posts, profile.uid]
  );

  const savedPosts = useMemo(
    () => posts.filter((p) => bookmarkedIds.has(p.id)),
    [posts, bookmarkedIds]
  );

  const openEditModal = () => {
    setDisplayName(profile.displayName);
    setHandle(profile.handle);
    setBio(profile.bio);
    setLocation(profile.location);
    setWork(profile.work);
    setCoverUrl(profile.coverUrl);
    setEditing(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = displayName.trim().slice(0, 80);
    let cleanHandle = handle
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_.\-]/g, '')
      .slice(0, 40);
    if (cleanHandle.length < 2) {
      cleanHandle = profile.handle;
    }
    if (!cleanName || saving) return;

    setSaving(true);
    try {
      await updateDoc(doc(db, 'publicProfiles', currentUser.uid), {
        displayName: cleanName,
        handle: cleanHandle,
        bio: bio.trim().slice(0, 300),
        location: location.trim().slice(0, 80),
        work: work.trim().slice(0, 100),
        avatarUrl: currentUser.avatarUrl.slice(0, 500),
        coverUrl: (coverUrl.trim() || DEFAULT_COVER_IMAGE).slice(0, 500),
        updatedAt: serverTimestamp(),
      });
      setEditing(false);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `publicProfiles/${currentUser.uid}`
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFollow = async () => {
    if (isOwnProfile || followBusy) return;
    setFollowBusy(true);

    const followerDocRef = doc(
      db,
      'publicProfiles',
      profile.uid,
      'followers',
      currentUser.uid
    );
    const followingDocRef = doc(
      db,
      'users',
      currentUser.uid,
      'following',
      profile.uid
    );
    const targetProfileRef = doc(db, 'publicProfiles', profile.uid);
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
          targetId: profile.uid,
          targetName: profile.displayName.slice(0, 80),
          targetAvatar: profile.avatarUrl.slice(0, 500),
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
        batch.set(doc(db, 'users', profile.uid, 'notifications', notifId), {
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
        `publicProfiles/${profile.uid}/followers/${currentUser.uid}`
      );
    } finally {
      setFollowBusy(false);
    }
  };

  const displayedPosts = tab === 'saved' && isOwnProfile ? savedPosts : userPosts;

  return (
    <div className="space-y-5">
      {/* Cover & Identity Card */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        <div className="h-44 sm:h-56 bg-slate-200 relative">
          {!coverError ? (
            <img
              src={profile.coverUrl || DEFAULT_COVER_IMAGE}
              alt={`Ảnh bìa của ${profile.displayName}`}
              referrerPolicy="no-referrer"
              onError={() => setCoverError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-r from-sky-700 to-blue-900" />
          )}
        </div>

        <div className="px-5 sm:px-7 pb-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-10 relative z-10">
            <Avatar
              src={profile.avatarUrl}
              name={profile.displayName}
              size="xl"
              className="ring-4 ring-white"
            />

            <div className="flex items-center gap-2">
              {isOwnProfile ? (
                <button
                  type="button"
                  onClick={openEditModal}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800 inline-flex items-center gap-2 cursor-pointer"
                >
                  <Pencil className="w-4 h-4" aria-hidden="true" />
                  <span>Chỉnh sửa hồ sơ</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={followBusy}
                    onClick={handleToggleFollow}
                    className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${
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
                    onClick={() => onStartChat(profile)}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800 inline-flex items-center gap-2 cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4" aria-hidden="true" />
                    <span>Nhắn tin</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onStartCall(profile, 'audio')}
                    aria-label="Gọi thoại"
                    className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Phone className="w-4 h-4 text-[#0066D6]" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onStartCall(profile, 'video')}
                    aria-label="Gọi video"
                    className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Video className="w-4 h-4 text-[#0066D6]" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="mt-4 space-y-2.5">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                {profile.displayName}
              </h1>
              <p className="text-sm text-slate-500">@{profile.handle}</p>
            </div>

            {profile.bio && (
              <p className="text-[15px] text-slate-800 leading-relaxed max-w-2xl">
                {profile.bio}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs sm:text-sm text-slate-600">
              {profile.work && (
                <span className="inline-flex items-center gap-1.5">
                  <Briefcase className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  {profile.work}
                </span>
              )}
              {profile.location && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  {profile.location}
                </span>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-6 text-sm">
              <span className="tabular-nums text-slate-600">
                <strong className="text-slate-900 font-bold">
                  {userPosts.length}
                </strong>{' '}
                bài viết
              </span>
              <span className="tabular-nums text-slate-600">
                <strong className="text-slate-900 font-bold">
                  {profile.followersCount}
                </strong>{' '}
                người theo dõi
              </span>
              <span className="tabular-nums text-slate-600">
                <strong className="text-slate-900 font-bold">
                  {profile.followingCount}
                </strong>{' '}
                đang theo dõi
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      {isOwnProfile && (
        <div className="flex items-center gap-1 p-1 bg-white rounded-xl border border-slate-200/80 w-fit">
          <button
            type="button"
            onClick={() => setTab('posts')}
            className={`min-h-[40px] px-4 py-1.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
              tab === 'posts'
                ? 'bg-[#0066D6] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Bài viết ({userPosts.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('saved')}
            className={`min-h-[40px] px-4 py-1.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
              tab === 'saved'
                ? 'bg-[#0066D6] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Đã lưu ({savedPosts.length})
          </button>
        </div>
      )}

      {/* Post List */}
      {displayedPosts.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center text-sm text-slate-600">
          {tab === 'saved'
            ? 'Bạn chưa lưu bài viết nào.'
            : 'Chưa có bài viết nào được đăng.'}
        </div>
      ) : (
        <div className="space-y-4">
          {displayedPosts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              currentUser={currentUser}
              isBookmarked={bookmarkedIds.has(post.id)}
              isOperator={isOperator}
              onSelectAuthor={onSelectAuthor}
              onBookmarkChanged={onBookmarkChanged}
            />
          ))}
        </div>
      )}

      {/* Edit Profile Modal */}
      {editing && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Chỉnh sửa hồ sơ"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">
                Chỉnh sửa hồ sơ cá nhân
              </h3>
              <button
                type="button"
                onClick={() => setEditing(false)}
                aria-label="Đóng"
                className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tên hiển thị
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value.slice(0, 80))}
                  maxLength={80}
                  required
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-[#0066D6] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tên người dùng (@handle)
                </label>
                <input
                  type="text"
                  value={handle}
                  onChange={(e) => setHandle(e.target.value.slice(0, 40))}
                  maxLength={40}
                  required
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-[#0066D6] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Giới thiệu bản thân
                </label>
                <textarea
                  value={bio}
                  onChange={(e) => setBio(e.target.value.slice(0, 300))}
                  rows={3}
                  maxLength={300}
                  placeholder="Chia sẻ đôi nét về bạn..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 resize-none focus:border-[#0066D6] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Công việc / Học tập
                  </label>
                  <input
                    type="text"
                    value={work}
                    onChange={(e) => setWork(e.target.value.slice(0, 100))}
                    maxLength={100}
                    placeholder="VD: Kỹ sư phần mềm"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-[#0066D6] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nơi ở hiện tại
                  </label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value.slice(0, 80))}
                    maxLength={80}
                    placeholder="VD: TP. Hồ Chí Minh"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-[#0066D6] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Đường dẫn ảnh bìa
                </label>
                <input
                  type="text"
                  value={coverUrl}
                  onChange={(e) => setCoverUrl(e.target.value.slice(0, 500))}
                  maxLength={500}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-[#0066D6] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={!displayName.trim() || saving}
                  className="min-h-[44px] px-5 rounded-xl bg-[#0066D6] text-white text-sm font-semibold hover:bg-[#0055B8] disabled:opacity-45 cursor-pointer"
                >
                  {saving ? 'Đang lưu...' : 'Lưu hồ sơ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
