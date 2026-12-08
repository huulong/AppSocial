import React, { useMemo, useRef, useState } from 'react';
import {
  doc,
  increment,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Briefcase,
  Camera,
  Check,
  Clock,
  MapPin,
  MessageSquare,
  Pencil,
  Phone,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  CallMode,
  DEFAULT_COVER_IMAGE,
  FriendRequest,
  Post,
  PublicProfile,
} from '../types/social';
import {
  acceptFriendRequest,
  cancelOrRemoveFriend,
  getFriendRelation,
  sendFriendRequest,
} from '../utils/friends';
import { uploadImageToMedia } from '../utils/mediaUpload';
import { Avatar } from './Avatar';
import { PostCard } from './PostCard';
import { PWAInstallButton } from './PWAInstallButton';
import { ResolvedImage } from './ResolvedImage';

interface ProfileViewProps {
  profile: PublicProfile;
  currentUser: PublicProfile;
  profiles: PublicProfile[];
  posts: Post[];
  bookmarkedIds: Set<string>;
  followingIds: Set<string>;
  friendRequests: FriendRequest[];
  isOperator?: boolean;
  onSelectAuthor: (uid: string) => void;
  onBookmarkChanged: (postId: string, saved: boolean) => void;
  onStartChat: (target: PublicProfile) => void;
  onStartCall: (target: PublicProfile, mode: CallMode) => void;
}

export function ProfileView({
  profile,
  currentUser,
  profiles,
  posts,
  bookmarkedIds,
  followingIds,
  friendRequests,
  isOperator = false,
  onSelectAuthor,
  onBookmarkChanged,
  onStartChat,
  onStartCall,
}: ProfileViewProps) {
  const isOwnProfile = profile.uid === currentUser.uid;
  const isFollowing = followingIds.has(profile.uid);

  const [tab, setTab] = useState<'posts' | 'friends' | 'saved'>('posts');
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [handle, setHandle] = useState(profile.handle);
  const [bio, setBio] = useState(profile.bio);
  const [location, setLocation] = useState(profile.location);
  const [work, setWork] = useState(profile.work);
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl);
  const [coverUrl, setCoverUrl] = useState(profile.coverUrl);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [friendBusy, setFriendBusy] = useState(false);

  const quickAvatarInputRef = useRef<HTMLInputElement>(null);
  const modalAvatarInputRef = useRef<HTMLInputElement>(null);
  const modalCoverInputRef = useRef<HTMLInputElement>(null);

  const userPosts = useMemo(
    () => posts.filter((p) => p.authorId === profile.uid),
    [posts, profile.uid]
  );

  const savedPosts = useMemo(
    () => posts.filter((p) => bookmarkedIds.has(p.id)),
    [posts, bookmarkedIds]
  );

  const myFriends = useMemo(() => {
    if (!isOwnProfile) return [];
    const ids = new Set<string>();
    friendRequests.forEach((r) => {
      if (r.status === 'accepted') {
        ids.add(r.fromId === currentUser.uid ? r.toId : r.fromId);
      }
    });
    return profiles.filter((p) => ids.has(p.uid));
  }, [isOwnProfile, friendRequests, currentUser.uid, profiles]);

  const { relation: friendRelation, record: friendRecord } = useMemo(
    () => getFriendRelation(currentUser.uid, profile.uid, friendRequests),
    [currentUser.uid, profile.uid, friendRequests]
  );

  const openEditModal = () => {
    setDisplayName(profile.displayName);
    setHandle(profile.handle);
    setBio(profile.bio);
    setLocation(profile.location);
    setWork(profile.work);
    setAvatarUrl(profile.avatarUrl);
    setCoverUrl(profile.coverUrl);
    setUploadError('');
    setEditing(true);
  };

  const handleQuickAvatarUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploadingAvatar) return;

    setUploadError('');
    setUploadingAvatar(true);
    try {
      const mediaRef = await uploadImageToMedia(file, currentUser.uid, 'avatar');
      await updateDoc(doc(db, 'publicProfiles', currentUser.uid), {
        avatarUrl: mediaRef.slice(0, 500),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      setUploadError(
        error instanceof Error ? error.message : 'Không thể cập nhật ảnh đại diện.'
      );
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleModalAvatarUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploadingAvatar) return;

    setUploadError('');
    setUploadingAvatar(true);
    try {
      const mediaRef = await uploadImageToMedia(file, currentUser.uid, 'avatar');
      setAvatarUrl(mediaRef);
    } catch (error) {
      setUploadError(
        error instanceof Error ? error.message : 'Không thể tải ảnh đại diện.'
      );
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleModalCoverUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploadingCover) return;

    setUploadError('');
    setUploadingCover(true);
    try {
      const mediaRef = await uploadImageToMedia(file, currentUser.uid, 'cover');
      setCoverUrl(mediaRef);
    } catch (error) {
      setUploadError(
        error instanceof Error ? error.message : 'Không thể tải ảnh bìa.'
      );
    } finally {
      setUploadingCover(false);
    }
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
    if (!cleanName || saving || uploadingAvatar || uploadingCover) return;

    setSaving(true);
    try {
      await updateDoc(doc(db, 'publicProfiles', currentUser.uid), {
        displayName: cleanName,
        handle: cleanHandle,
        bio: bio.trim().slice(0, 300),
        location: location.trim().slice(0, 80),
        work: work.trim().slice(0, 100),
        avatarUrl: avatarUrl.trim().slice(0, 500),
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

  const handleFriendButton = async () => {
    if (isOwnProfile || friendBusy) return;
    setFriendBusy(true);
    try {
      if (friendRelation === 'none') {
        await sendFriendRequest(currentUser, profile);
      } else if (friendRelation === 'incoming' && friendRecord) {
        await acceptFriendRequest(currentUser, friendRecord);
      } else if (friendRecord) {
        await cancelOrRemoveFriend(friendRecord.id);
      }
    } finally {
      setFriendBusy(false);
    }
  };

  const displayedPosts = tab === 'saved' && isOwnProfile ? savedPosts : userPosts;

  return (
    <div className="space-y-5">
      {/* Cover & Identity Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="h-44 sm:h-56 bg-slate-200 dark:bg-slate-800 relative">
          <ResolvedImage
            src={profile.coverUrl || DEFAULT_COVER_IMAGE}
            alt={`Ảnh bìa của ${profile.displayName}`}
            className="w-full h-full object-cover"
            fallback={
              <div className="w-full h-full bg-gradient-to-r from-sky-700 to-blue-900" />
            }
          />
        </div>

        <div className="px-5 sm:px-7 pb-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-10 relative z-10">
            <div className="relative w-fit">
              <Avatar
                src={profile.avatarUrl}
                name={profile.displayName}
                size="xl"
                className="ring-4 ring-white dark:ring-slate-900"
              />
              {isOwnProfile && (
                <>
                  <input
                    ref={quickAvatarInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleQuickAvatarUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={() => quickAvatarInputRef.current?.click()}
                    aria-label="Tải ảnh đại diện từ máy"
                    title="Đổi ảnh đại diện từ máy"
                    className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-[#0066D6] hover:bg-[#0055B8] text-white border-2 border-white dark:border-slate-900 flex items-center justify-center shadow-sm cursor-pointer disabled:opacity-60"
                  >
                    <Camera className="w-4 h-4" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isOwnProfile ? (
                <>
                  <button
                    type="button"
                    onClick={openEditModal}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Pencil className="w-4 h-4" aria-hidden="true" />
                    <span>Chỉnh sửa hồ sơ</span>
                  </button>
                  <PWAInstallButton compact />
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={friendBusy}
                    onClick={handleFriendButton}
                    className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${
                      friendRelation === 'friends'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-400'
                        : friendRelation === 'outgoing'
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                          : 'bg-[#0066D6] text-white hover:bg-[#0055B8]'
                    }`}
                  >
                    {friendRelation === 'friends' ? (
                      <>
                        <UserCheck className="w-4 h-4" aria-hidden="true" />
                        <span>Bạn bè</span>
                      </>
                    ) : friendRelation === 'incoming' ? (
                      <>
                        <Check className="w-4 h-4" aria-hidden="true" />
                        <span>Chấp nhận kết bạn</span>
                      </>
                    ) : friendRelation === 'outgoing' ? (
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
                    disabled={followBusy}
                    onClick={handleToggleFollow}
                    className={`min-h-[44px] px-4 py-2 rounded-xl border text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${
                      isFollowing
                        ? 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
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
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-2 cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4" aria-hidden="true" />
                    <span>Nhắn tin</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onStartCall(profile, 'audio')}
                    aria-label="Gọi thoại"
                    className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Phone className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onStartCall(profile, 'video')}
                    aria-label="Gọi video"
                    className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Video className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          </div>

          {uploadError && !editing && (
            <p className="mt-3 text-xs text-rose-600 dark:text-rose-400 font-medium">
              {uploadError}
            </p>
          )}

          <div className="mt-4 space-y-2.5">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
                {profile.displayName}
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                @{profile.handle}
              </p>
            </div>

            {profile.bio && (
              <p className="text-[15px] text-slate-800 dark:text-slate-200 leading-relaxed max-w-2xl">
                {profile.bio}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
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

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-6 text-sm">
              <span className="tabular-nums text-slate-600 dark:text-slate-400">
                <strong className="text-slate-900 dark:text-slate-100 font-bold">
                  {userPosts.length}
                </strong>{' '}
                bài viết
              </span>
              {isOwnProfile && (
                <span className="tabular-nums text-slate-600 dark:text-slate-400">
                  <strong className="text-slate-900 dark:text-slate-100 font-bold">
                    {myFriends.length}
                  </strong>{' '}
                  bạn bè
                </span>
              )}
              <span className="tabular-nums text-slate-600 dark:text-slate-400">
                <strong className="text-slate-900 dark:text-slate-100 font-bold">
                  {profile.followersCount}
                </strong>{' '}
                người theo dõi
              </span>
              <span className="tabular-nums text-slate-600 dark:text-slate-400">
                <strong className="text-slate-900 dark:text-slate-100 font-bold">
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
        <div className="flex flex-wrap items-center gap-1 p-1 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 w-fit">
          <button
            type="button"
            onClick={() => setTab('posts')}
            className={`min-h-[40px] px-4 py-1.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
              tab === 'posts'
                ? 'bg-[#0066D6] text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Bài viết ({userPosts.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('friends')}
            className={`min-h-[40px] px-4 py-1.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
              tab === 'friends'
                ? 'bg-[#0066D6] text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Bạn bè ({myFriends.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('saved')}
            className={`min-h-[40px] px-4 py-1.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
              tab === 'saved'
                ? 'bg-[#0066D6] text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Đã lưu ({savedPosts.length})
          </button>
        </div>
      )}

      {/* Friends Grid or Posts List */}
      {tab === 'friends' && isOwnProfile ? (
        myFriends.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-10 text-center space-y-2">
            <Users className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" aria-hidden="true" />
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Bạn chưa kết bạn với ai. Hãy qua mục Bạn bè để gửi lời mời kết bạn!
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {myFriends.map((friend) => (
              <div
                key={friend.uid}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 flex items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => onSelectAuthor(friend.uid)}
                  className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                >
                  <Avatar
                    src={friend.avatarUrl}
                    name={friend.displayName}
                    size="md"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                      {friend.displayName}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      @{friend.handle}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onStartChat(friend)}
                  className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Nhắn tin</span>
                </button>
              </div>
            ))}
          </div>
        )
      ) : displayedPosts.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-10 text-center text-sm text-slate-600 dark:text-slate-400">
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
              profiles={profiles}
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
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 border border-slate-200 dark:border-slate-700 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                Chỉnh sửa hồ sơ cá nhân
              </h3>
              <button
                type="button"
                onClick={() => setEditing(false)}
                aria-label="Đóng"
                className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              {/* Avatar Upload Block */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar
                    src={avatarUrl}
                    name={displayName || profile.displayName}
                    size="lg"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      Ảnh đại diện
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Tải trực tiếp ảnh từ thiết bị của bạn
                    </div>
                  </div>
                </div>
                <input
                  ref={modalAvatarInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleModalAvatarUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => modalAvatarInputRef.current?.click()}
                  className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Upload className="w-3.5 h-3.5 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                  <span>{uploadingAvatar ? 'Đang tải...' : 'Tải ảnh lên'}</span>
                </button>
              </div>

              {/* Cover Upload Block */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      Ảnh bìa trang cá nhân
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Chọn ảnh ngang từ máy của bạn
                    </div>
                  </div>
                  <input
                    ref={modalCoverInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleModalCoverUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingCover}
                    onClick={() => modalCoverInputRef.current?.click()}
                    className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                    <span>{uploadingCover ? 'Đang tải...' : 'Đổi ảnh bìa'}</span>
                  </button>
                </div>
                <div className="h-24 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-200 dark:bg-slate-800">
                  <ResolvedImage
                    src={coverUrl || DEFAULT_COVER_IMAGE}
                    alt="Xem trước ảnh bìa"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>

              {uploadError && (
                <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                  {uploadError}
                </p>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Tên hiển thị
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value.slice(0, 80))}
                  maxLength={80}
                  required
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-[#0066D6] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Tên người dùng (@handle)
                </label>
                <input
                  type="text"
                  value={handle}
                  onChange={(e) => setHandle(e.target.value.slice(0, 40))}
                  maxLength={40}
                  required
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-[#0066D6] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Giới thiệu bản thân
                </label>
                <textarea
                  value={bio}
                  onChange={(e) => setBio(e.target.value.slice(0, 300))}
                  rows={3}
                  maxLength={300}
                  placeholder="Chia sẻ đôi nét về bạn..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 resize-none focus:border-[#0066D6] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Công việc / Học tập
                  </label>
                  <input
                    type="text"
                    value={work}
                    onChange={(e) => setWork(e.target.value.slice(0, 100))}
                    maxLength={100}
                    placeholder="VD: Kỹ sư phần mềm"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-[#0066D6] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Nơi ở hiện tại
                  </label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value.slice(0, 80))}
                    maxLength={80}
                    placeholder="VD: TP. Hồ Chí Minh"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-[#0066D6] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={
                    !displayName.trim() ||
                    saving ||
                    uploadingAvatar ||
                    uploadingCover
                  }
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
