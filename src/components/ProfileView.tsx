import React, { useEffect, useMemo, useRef, useState } from 'react';
import { deleteUser, reauthenticateWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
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
  AlertTriangle,
  Ban,
  Briefcase,
  Camera,
  Check,
  Clock,
  Download,
  Flag,
  MapPin,
  MessageSquare,
  Pencil,
  Phone,
  Share2,
  Shield,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import {
  BlockedUser,
  CallMode,
  DEFAULT_COVER_IMAGE,
  FriendRequest,
  getPostImages,
  Post,
  PublicProfile,
  Story,
} from '../types/social';
import {
  acceptFriendRequest,
  cancelOrRemoveFriend,
  getFriendRelation,
  sendFriendRequest,
} from '../utils/friends';
import { deleteMediaByRefs, uploadImageToMedia } from '../utils/mediaUpload';
import { formatExportFilename } from '../utils/moderation';
import { toggleFollowTransaction } from '../utils/transactions';
import { Avatar } from './Avatar';
import { PostCard } from './PostCard';
import { PWAInstallButton } from './PWAInstallButton';
import { ResolvedImage } from './ResolvedImage';

const USER_REPORT_REASONS = [
  'Tài khoản giả mạo',
  'Quấy rối hoặc xúc phạm',
  'Spam hoặc lừa đảo',
  'Nội dung không phù hợp',
];

interface ProfileViewProps {
  profile: PublicProfile;
  currentUser: PublicProfile;
  profiles: PublicProfile[];
  posts: Post[];
  bookmarkedIds: Set<string>;
  followingIds: Set<string>;
  blockedIds?: Set<string>;
  blockedUsers?: BlockedUser[];
  friendRequests: FriendRequest[];
  isOperator?: boolean;
  onSelectAuthor: (uid: string) => void;
  onSelectHashtag?: (tag: string) => void;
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
  blockedIds,
  blockedUsers = [],
  friendRequests,
  isOperator = false,
  onSelectAuthor,
  onSelectHashtag,
  onBookmarkChanged,
  onStartChat,
  onStartCall,
}: ProfileViewProps) {
  const isOwnProfile = profile.uid === currentUser.uid;
  const isFollowing = followingIds.has(profile.uid);
  const isBlocked = !isOwnProfile && Boolean(blockedIds?.has(profile.uid));

  const [tab, setTab] = useState<'posts' | 'friends' | 'saved'>('posts');
  const [editing, setEditing] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [copiedProfileLink, setCopiedProfileLink] = useState(false);
  const [profilePostsExtra, setProfilePostsExtra] = useState<Post[]>([]);
  const [savedPostsExtra, setSavedPostsExtra] = useState<Post[]>([]);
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
  const [blockBusy, setBlockBusy] = useState(false);
  const [reportUserOpen, setReportUserOpen] = useState(false);
  const [reportUserSent, setReportUserSent] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [privacyNotice, setPrivacyNotice] = useState('');

  const quickAvatarInputRef = useRef<HTMLInputElement>(null);
  const modalAvatarInputRef = useRef<HTMLInputElement>(null);
  const modalCoverInputRef = useRef<HTMLInputElement>(null);

  // Reset sub-tab and modals when switching between different profiles
  useEffect(() => {
    setTab('posts');
    setEditing(false);
    setPrivacyOpen(false);
    setReportUserOpen(false);
    setReportUserSent(false);
    setCopiedProfileLink(false);
  }, [profile.uid]);

  // Dedicated query for this member's posts so older posts outside feed slice still appear
  useEffect(() => {
    const q =
      isOwnProfile || isOperator
        ? query(collection(db, 'posts'), where('authorId', '==', profile.uid), limit(50))
        : query(
            collection(db, 'posts'),
            where('authorId', '==', profile.uid),
            where('visibility', '==', 'public'),
            limit(50)
          );

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        setProfilePostsExtra(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Post, 'id'>),
          }))
        );
      },
      () => {
        setProfilePostsExtra([]);
      }
    );
    return unsubscribe;
  }, [profile.uid, isOwnProfile, isOperator]);

  // Fetch missing bookmarked posts not present in current feed slice
  useEffect(() => {
    if (!isOwnProfile || tab !== 'saved') return;
    const loadedIds = new Set(posts.map((p) => p.id));
    const missingIds = Array.from(bookmarkedIds).filter((id) => !loadedIds.has(id));
    if (missingIds.length === 0) {
      setSavedPostsExtra([]);
      return;
    }

    let active = true;
    Promise.all(
      missingIds.slice(0, 30).map((id) =>
        getDoc(doc(db, 'posts', id))
          .then((snap) =>
            snap.exists()
              ? ({ id: snap.id, ...(snap.data() as Omit<Post, 'id'>) } as Post)
              : null
          )
          .catch(() => null)
      )
    ).then((loaded) => {
      if (!active) return;
      setSavedPostsExtra(loaded.filter((p): p is Post => p !== null));
    });

    return () => {
      active = false;
    };
  }, [isOwnProfile, tab, bookmarkedIds, posts]);

  const userPosts = useMemo(() => {
    const map = new Map<string, Post>();
    posts
      .filter((p) => p.authorId === profile.uid)
      .forEach((p) => map.set(p.id, p));
    profilePostsExtra.forEach((p) => map.set(p.id, p));
    const list = Array.from(map.values());
    list.sort((a, b) => {
      const ta = a.createdAt?.toMillis?.() ?? 0;
      const tb = b.createdAt?.toMillis?.() ?? 0;
      return tb - ta;
    });
    return list;
  }, [posts, profilePostsExtra, profile.uid]);

  const savedPosts = useMemo(() => {
    const map = new Map<string, Post>();
    posts
      .filter((p) => bookmarkedIds.has(p.id))
      .forEach((p) => map.set(p.id, p));
    savedPostsExtra
      .filter((p) => bookmarkedIds.has(p.id))
      .forEach((p) => map.set(p.id, p));
    const list = Array.from(map.values());
    list.sort((a, b) => {
      const ta = a.createdAt?.toMillis?.() ?? 0;
      const tb = b.createdAt?.toMillis?.() ?? 0;
      return tb - ta;
    });
    return list;
  }, [posts, savedPostsExtra, bookmarkedIds]);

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
    try {
      await toggleFollowTransaction(profile, currentUser);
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

  const handleToggleBlock = async () => {
    if (isOwnProfile || blockBusy) return;
    setBlockBusy(true);
    const blockRef = doc(db, 'users', currentUser.uid, 'blocked', profile.uid);
    try {
      if (isBlocked) {
        await deleteDoc(blockRef);
      } else {
        await setDoc(blockRef, {
          targetId: profile.uid,
          targetName: profile.displayName.slice(0, 80),
          targetAvatar: profile.avatarUrl.slice(0, 500),
          createdAt: serverTimestamp(),
        });
        if (isFollowing) {
          await toggleFollowTransaction(profile, currentUser);
        }
      }
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `users/${currentUser.uid}/blocked/${profile.uid}`
      );
    } finally {
      setBlockBusy(false);
    }
  };

  const handleUnblockTarget = async (targetUid: string) => {
    try {
      await deleteDoc(doc(db, 'users', currentUser.uid, 'blocked', targetUid));
      setPrivacyNotice('Đã bỏ chặn thành viên.');
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.DELETE,
        `users/${currentUser.uid}/blocked/${targetUid}`
      );
    }
  };

  const handleSubmitUserReport = async (reason: string) => {
    const reportId = `rep_u_${Date.now()}_${currentUser.uid.slice(0, 6)}`;
    try {
      await setDoc(doc(db, 'reports', reportId), {
        postId: profile.uid,
        postPreview: `Báo cáo tài khoản @${profile.handle} (${profile.displayName})`.slice(0, 200),
        postAuthorId: profile.uid,
        postAuthorName: profile.displayName.slice(0, 80),
        reporterId: currentUser.uid,
        reporterName: currentUser.displayName.slice(0, 80),
        reason: reason.slice(0, 160),
        targetType: 'user',
        targetId: profile.uid,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setReportUserOpen(false);
      setReportUserSent(true);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `reports/${reportId}`);
    }
  };

  const handleExportUserData = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      profile: {
        uid: currentUser.uid,
        displayName: currentUser.displayName,
        handle: currentUser.handle,
        bio: currentUser.bio,
        location: currentUser.location,
        work: currentUser.work,
        followersCount: currentUser.followersCount,
        followingCount: currentUser.followingCount,
        postsCount: currentUser.postsCount,
      },
      posts: userPosts.map((p) => ({
        id: p.id,
        text: p.text,
        topic: p.topic,
        mood: p.mood,
        visibility: p.visibility,
        likesCount: p.likesCount,
        commentsCount: p.commentsCount,
        createdAtMs: p.createdAt?.toMillis?.() ?? null,
      })),
      bookmarkedPostIds: Array.from(bookmarkedIds),
      followingIds: Array.from(followingIds),
      blockedUsers: blockedUsers.map((b) => ({
        targetId: b.targetId,
        targetName: b.targetName,
      })),
      friendRequestsCount: friendRequests.length,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = formatExportFilename(currentUser.uid);
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setPrivacyNotice('Đã tải xuống bản sao dữ liệu cá nhân (JSON).');
  };

  const handleDeleteOwnAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwnProfile || deletingAccount) return;
    if (deleteConfirmText.trim().toUpperCase() !== 'XOA TAI KHOAN') {
      setPrivacyNotice('Vui lòng nhập chính xác "XOA TAI KHOAN" để xác nhận.');
      return;
    }

    setDeletingAccount(true);
    setPrivacyNotice('');
    try {
      const uid = currentUser.uid;
      const [followingSnap, bookmarksSnap, blockedSnap, notifsSnap, myPostsSnap, myStoriesSnap] =
        await Promise.all([
          getDocs(query(collection(db, 'users', uid, 'following'), limit(100))),
          getDocs(query(collection(db, 'users', uid, 'bookmarks'), limit(100))),
          getDocs(query(collection(db, 'users', uid, 'blocked'), limit(100))),
          getDocs(query(collection(db, 'users', uid, 'notifications'), limit(100))),
          getDocs(query(collection(db, 'posts'), where('authorId', '==', uid), limit(100))),
          getDocs(query(collection(db, 'stories'), where('authorId', '==', uid), limit(50))),
        ]);

      const mediaRefsToClean: string[] = [currentUser.avatarUrl, currentUser.coverUrl];
      const deleteBatch = writeBatch(db);
      followingSnap.docs.forEach((d) => deleteBatch.delete(d.ref));
      bookmarksSnap.docs.forEach((d) => deleteBatch.delete(d.ref));
      blockedSnap.docs.forEach((d) => deleteBatch.delete(d.ref));
      notifsSnap.docs.forEach((d) => deleteBatch.delete(d.ref));
      myPostsSnap.docs.forEach((d) => {
        const data = d.data() as Post;
        mediaRefsToClean.push(...getPostImages(data));
        deleteBatch.delete(d.ref);
      });
      myStoriesSnap.docs.forEach((d) => {
        const data = d.data() as Story;
        if (data.imageUrl) mediaRefsToClean.push(data.imageUrl);
        deleteBatch.delete(d.ref);
      });
      deleteBatch.delete(doc(db, 'presence', uid));
      deleteBatch.delete(doc(db, 'publicProfiles', uid));
      deleteBatch.delete(doc(db, 'users', uid));

      await deleteBatch.commit();
      await deleteMediaByRefs(mediaRefsToClean);

      const activeAuthUser = auth.currentUser;
      if (activeAuthUser) {
        try {
          await deleteUser(activeAuthUser);
        } catch (err) {
          const code = (err as { code?: string })?.code || '';
          if (code === 'auth/requires-recent-login') {
            await reauthenticateWithPopup(activeAuthUser, googleProvider);
            await deleteUser(activeAuthUser);
          } else {
            await signOut(auth);
          }
        }
      }
    } catch (error) {
      setPrivacyNotice(
        error instanceof Error
          ? error.message
          : 'Không thể hoàn tất xóa tài khoản. Vui lòng thử lại.'
      );
      setDeletingAccount(false);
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

  const handleCopyProfileLink = async () => {
    const deepLink = `${window.location.origin}${window.location.pathname}?profile=${encodeURIComponent(
      profile.uid
    )}`;
    try {
      await navigator.clipboard.writeText(deepLink);
    } catch {
      // Ignore clipboard fallback failures
    }
    setCopiedProfileLink(true);
    window.setTimeout(() => setCopiedProfileLink(false), 2000);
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
                  <button
                    type="button"
                    onClick={handleCopyProfileLink}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedProfileLink ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                        <span className="text-emerald-700 dark:text-emerald-400">
                          Đã chép link
                        </span>
                      </>
                    ) : (
                      <>
                        <Share2 className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                        <span>Chia sẻ hồ sơ</span>
                      </>
                    )}
                  </button>
                  <PWAInstallButton compact />
                  <button
                    type="button"
                    onClick={() => {
                      setPrivacyNotice('');
                      setDeleteConfirmText('');
                      setPrivacyOpen(true);
                    }}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Shield className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                    <span>Quyền riêng tư</span>
                  </button>
                </>
              ) : (
                <>
                  {!isBlocked && (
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

                  <button
                    type="button"
                    onClick={handleCopyProfileLink}
                    aria-label="Sao chép liên kết hồ sơ"
                    title={copiedProfileLink ? 'Đã chép liên kết' : 'Sao chép liên kết hồ sơ'}
                    className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {copiedProfileLink ? (
                      <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    ) : (
                      <Share2 className="w-4 h-4 text-slate-600 dark:text-slate-300" aria-hidden="true" />
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={blockBusy}
                    onClick={handleToggleBlock}
                    aria-label={isBlocked ? 'Bỏ chặn người dùng' : 'Chặn người dùng'}
                    title={isBlocked ? 'Bỏ chặn người dùng này' : 'Chặn người dùng này'}
                    className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                      isBlocked
                        ? 'border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-700 dark:text-slate-200 hover:text-rose-700 dark:hover:text-rose-300'
                    }`}
                  >
                    <Ban className="w-4 h-4" aria-hidden="true" />
                    <span>{isBlocked ? 'Bỏ chặn' : 'Chặn'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setReportUserOpen((v) => !v)}
                    aria-label="Báo cáo người dùng"
                    title="Báo cáo người dùng tới người điều hành"
                    className={`min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl border text-sm font-semibold inline-flex items-center justify-center cursor-pointer ${
                      reportUserSent
                        ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-slate-600 dark:text-slate-300 hover:text-amber-700 dark:hover:text-amber-300'
                    }`}
                  >
                    <Flag className="w-4 h-4" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          </div>

          {reportUserOpen && !isOwnProfile && (
            <div className="mt-4 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-amber-900 dark:text-amber-200">
                <span>Báo cáo tài khoản @{profile.handle} tới Người điều hành</span>
                <button
                  type="button"
                  onClick={() => setReportUserOpen(false)}
                  className="text-amber-700 dark:text-amber-300 hover:text-amber-950 cursor-pointer"
                >
                  Đóng
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {USER_REPORT_REASONS.map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => handleSubmitUserReport(reason)}
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-white dark:bg-slate-800 border border-amber-200 dark:border-amber-800/60 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 cursor-pointer"
                  >
                    {reason}
                  </button>
                ))}
              </div>
            </div>
          )}

          {reportUserSent && !isOwnProfile && (
            <p className="mt-3 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
              Đã gửi báo cáo tài khoản tới người điều hành. Cảm ơn bạn đã phản hồi!
            </p>
          )}

          {isBlocked && (
            <div className="mt-4 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/30 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
              Bạn đã chặn {profile.displayName}. Bài viết, bình luận và tin nhắn từ tài khoản này đang được ẩn.
            </div>
          )}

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
                Đã lưu ({bookmarkedIds.size})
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
              blockedIds={blockedIds}
              isBookmarked={bookmarkedIds.has(post.id)}
              isOperator={isOperator}
              onSelectAuthor={onSelectAuthor}
              onSelectHashtag={onSelectHashtag}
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

      {/* Privacy, Blocked List, Data Export & Account Deletion Modal */}
      {privacyOpen && isOwnProfile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Quyền riêng tư và dữ liệu cá nhân"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full p-5 sm:p-6 space-y-5 border border-slate-200 dark:border-slate-700 max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Shield className="w-5 h-5 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                <span>Quyền riêng tư &amp; Dữ liệu</span>
              </h3>
              <button
                type="button"
                onClick={() => setPrivacyOpen(false)}
                aria-label="Đóng"
                className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {privacyNotice && (
              <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 px-3.5 py-2.5 text-xs font-medium text-sky-800 dark:text-sky-200">
                {privacyNotice}
              </div>
            )}

            {/* Blocked Users List */}
            <section className="space-y-2.5">
              <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Người dùng đã chặn ({blockedUsers.length})
              </h4>
              {blockedUsers.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Bạn chưa chặn tài khoản nào.
                </p>
              ) : (
                <ul className="space-y-2 max-h-44 overflow-y-auto">
                  {blockedUsers.map((b) => (
                    <li
                      key={b.targetId}
                      className="flex items-center justify-between gap-2.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 bg-slate-50/70 dark:bg-slate-800/50"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar src={b.targetAvatar} name={b.targetName} size="sm" />
                        <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {b.targetName}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleUnblockTarget(b.targetId)}
                        className="min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                      >
                        Bỏ chặn
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Export JSON Data */}
            <section className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Xuất dữ liệu cá nhân
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Tải về bản sao hồ sơ, bài viết, danh sách đã lưu và tài khoản đang theo dõi dưới định dạng JSON.
              </p>
              <button
                type="button"
                onClick={handleExportUserData}
                className="min-h-[42px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                <span>Tải xuống dữ liệu (JSON)</span>
              </button>
            </section>

            {/* Account Deletion */}
            <form
              onSubmit={handleDeleteOwnAccount}
              className="pt-3 border-t border-rose-200/80 dark:border-rose-900/50 space-y-2.5"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-rose-600 dark:text-rose-400">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Xóa vĩnh viễn tài khoản</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Hành động này sẽ xóa hồ sơ, bài viết, khoảnh khắc, dấu trang và tài khoản đăng nhập của bạn. Nhập{' '}
                <strong className="text-slate-900 dark:text-slate-100">XOA TAI KHOAN</strong> để xác nhận.
              </p>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="Nhập XOA TAI KHOAN"
                className="w-full min-h-[40px] rounded-xl border border-rose-200 dark:border-rose-800 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-rose-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={
                  deletingAccount ||
                  deleteConfirmText.trim().toUpperCase() !== 'XOA TAI KHOAN'
                }
                className="min-h-[42px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-45 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                <span>
                  {deletingAccount ? 'Đang xóa tài khoản...' : 'Xóa vĩnh viễn tài khoản'}
                </span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
