import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Bookmark,
  Check,
  CornerDownRight,
  Flag,
  Heart,
  Image as ImageIcon,
  MessageCircle,
  Pencil,
  Send,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  formatTimeAgo,
  Post,
  PostComment,
  PublicProfile,
  REACTION_OPTIONS,
  ReactionType,
} from '../types/social';
import { Avatar } from './Avatar';
import { MentionAutocomplete } from './MentionAutocomplete';
import {
  extractMentionedUids,
  getActiveMentionQuery,
  MentionText,
} from './MentionText';
import { ResolvedImage } from './ResolvedImage';
import { VideoPlayer } from './VideoPlayer';

interface PostCardProps {
  post: Post;
  currentUser: PublicProfile;
  profiles?: PublicProfile[];
  isBookmarked: boolean;
  isOperator?: boolean;
  onSelectAuthor: (uid: string) => void;
  onBookmarkChanged: (postId: string, saved: boolean) => void;
}

interface ReplyTarget {
  parentCommentId: string;
  userId: string;
  name: string;
}

const REPORT_REASONS = [
  'Nội dung không phù hợp',
  'Spam hoặc quảng cáo',
  'Ngôn từ gây thù ghét',
  'Thông tin sai lệch',
];

export function PostCard({
  post,
  currentUser,
  profiles = [],
  isBookmarked,
  isOperator = false,
  onSelectAuthor,
  onBookmarkChanged,
}: PostCardProps) {
  const [myReaction, setMyReaction] = useState<ReactionType | null>(null);
  const [showReactionPicker, setShowReactionPicker] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [mentionState, setMentionState] = useState<{
    start: number;
    end: number;
    query: string;
  } | null>(null);
  const [submittingComment, setSubmittingComment] = useState(false);

  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(post.text);
  const [savingEdit, setSavingEdit] = useState(false);

  const [reportOpen, setReportOpen] = useState(false);
  const [reportSent, setReportSent] = useState(false);

  const [copied, setCopied] = useState(false);

  const commentInputRef = useRef<HTMLInputElement>(null);
  const isOwner = post.authorId === currentUser.uid;

  // Load user's own reaction once per post mount
  useEffect(() => {
    let active = true;
    const reactionRef = doc(db, 'posts', post.id, 'reactions', currentUser.uid);
    getDoc(reactionRef)
      .then((snap) => {
        if (!active) return;
        if (snap.exists()) {
          setMyReaction((snap.data().type as ReactionType) || 'like');
        } else {
          setMyReaction(null);
        }
      })
      .catch(() => {
        // Ignore silent probe failures if post deleted concurrently
      });
    return () => {
      active = false;
    };
  }, [post.id, currentUser.uid]);

  // Subscribe to comments only when expanded
  useEffect(() => {
    if (!commentsOpen) return;
    const commentsPath = `posts/${post.id}/comments`;
    const q = query(collection(db, commentsPath), limit(80));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: PostComment[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PostComment, 'id'>),
        }));
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
          return ta - tb;
        });
        setComments(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, commentsPath);
      }
    );
    return unsubscribe;
  }, [commentsOpen, post.id]);

  // Organize comments into top-level and threaded replies
  const { topComments, repliesByParent } = useMemo(() => {
    const topIds = new Set<string>();
    const tops: PostComment[] = [];
    const repliesMap = new Map<string, PostComment[]>();

    comments.forEach((c) => {
      if (!c.parentCommentId) {
        topIds.add(c.id);
        tops.push(c);
      }
    });

    comments.forEach((c) => {
      if (c.parentCommentId) {
        if (topIds.has(c.parentCommentId)) {
          const arr = repliesMap.get(c.parentCommentId) || [];
          arr.push(c);
          repliesMap.set(c.parentCommentId, arr);
        } else {
          tops.push(c);
        }
      }
    });

    return { topComments: tops, repliesByParent: repliesMap };
  }, [comments]);

  const handleReact = async (type: ReactionType) => {
    setShowReactionPicker(false);
    const reactionRef = doc(db, 'posts', post.id, 'reactions', currentUser.uid);
    const postRef = doc(db, 'posts', post.id);

    try {
      if (myReaction === type) {
        setMyReaction(null);
        const batch = writeBatch(db);
        batch.delete(reactionRef);
        batch.update(postRef, {
          likesCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } else if (myReaction) {
        setMyReaction(type);
        await updateDoc(reactionRef, { type });
      } else {
        setMyReaction(type);
        const batch = writeBatch(db);
        batch.set(reactionRef, {
          userId: currentUser.uid,
          userName: currentUser.displayName.slice(0, 80),
          type,
          createdAt: serverTimestamp(),
        });
        batch.update(postRef, {
          likesCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        if (post.authorId !== currentUser.uid) {
          const notifId = `n_${Date.now()}_${currentUser.uid.slice(0, 5)}`;
          batch.set(doc(db, 'users', post.authorId, 'notifications', notifId), {
            actorId: currentUser.uid,
            actorName: currentUser.displayName.slice(0, 80),
            actorAvatar: currentUser.avatarUrl.slice(0, 500),
            type: 'like',
            postId: post.id,
            preview: post.text.slice(0, 120),
            read: false,
            createdAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `posts/${post.id}/reactions/${currentUser.uid}`
      );
    }
  };

  const handleCommentInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.slice(0, 600);
    setCommentText(val);
    const cursor = e.target.selectionStart ?? val.length;
    const active = getActiveMentionQuery(val, cursor);
    setMentionState(active ? { ...active, end: cursor } : null);
  };

  const handleSelectMention = (profile: PublicProfile) => {
    if (!mentionState) return;
    const before = commentText.slice(0, mentionState.start);
    const after = commentText.slice(mentionState.end);
    const inserted = `@${profile.displayName} `;
    const nextText = `${before}${inserted}${after}`.slice(0, 600);
    setCommentText(nextText);
    setMentionState(null);
    window.setTimeout(() => {
      if (commentInputRef.current) {
        const pos = before.length + inserted.length;
        commentInputRef.current.focus();
        commentInputRef.current.setSelectionRange(pos, pos);
      }
    }, 0);
  };

  const handleStartReply = (comment: PostComment) => {
    const parentId = comment.parentCommentId || comment.id;
    setReplyTarget({
      parentCommentId: parentId,
      userId: comment.authorId,
      name: comment.authorName,
    });
    const tagPrefix = `@${comment.authorName} `;
    if (!commentText.startsWith(tagPrefix)) {
      setCommentText((prev) => `${tagPrefix}${prev}`.slice(0, 600));
    }
    if (!commentsOpen) setCommentsOpen(true);
    window.setTimeout(() => commentInputRef.current?.focus(), 40);
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commentText.trim().slice(0, 600);
    if (!trimmed || submittingComment) return;

    setSubmittingComment(true);
    const commentId = `c_${Date.now()}_${currentUser.uid.slice(0, 6)}`;
    const mentions = extractMentionedUids(trimmed, profiles);
    const parentCommentId = replyTarget?.parentCommentId || '';
    const replyToUserId = replyTarget?.userId || '';
    const replyToName = replyTarget?.name?.slice(0, 80) || '';

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'posts', post.id, 'comments', commentId), {
        authorId: currentUser.uid,
        authorName: currentUser.displayName.slice(0, 80),
        authorAvatar: currentUser.avatarUrl.slice(0, 500),
        text: trimmed,
        parentCommentId,
        replyToUserId,
        replyToName,
        mentions,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'posts', post.id), {
        commentsCount: increment(1),
        updatedAt: serverTimestamp(),
      });

      const notifiedUsers = new Set<string>([currentUser.uid]);
      const nowMs = Date.now();

      if (replyToUserId && !notifiedUsers.has(replyToUserId)) {
        notifiedUsers.add(replyToUserId);
        const notifId = `n_${nowMs}_r_${currentUser.uid.slice(0, 4)}`;
        batch.set(doc(db, 'users', replyToUserId, 'notifications', notifId), {
          actorId: currentUser.uid,
          actorName: currentUser.displayName.slice(0, 80),
          actorAvatar: currentUser.avatarUrl.slice(0, 500),
          type: 'reply',
          postId: post.id,
          preview: trimmed.slice(0, 120),
          read: false,
          createdAt: serverTimestamp(),
        });
      }

      if (!notifiedUsers.has(post.authorId)) {
        notifiedUsers.add(post.authorId);
        const notifId = `n_${nowMs}_c_${currentUser.uid.slice(0, 4)}`;
        batch.set(doc(db, 'users', post.authorId, 'notifications', notifId), {
          actorId: currentUser.uid,
          actorName: currentUser.displayName.slice(0, 80),
          actorAvatar: currentUser.avatarUrl.slice(0, 500),
          type: 'comment',
          postId: post.id,
          preview: trimmed.slice(0, 120),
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
          batch.set(doc(db, 'users', mUid, 'notifications', notifId), {
            actorId: currentUser.uid,
            actorName: currentUser.displayName.slice(0, 80),
            actorAvatar: currentUser.avatarUrl.slice(0, 500),
            type: 'mention',
            postId: post.id,
            preview: trimmed.slice(0, 120),
            read: false,
            createdAt: serverTimestamp(),
          });
        });

      await batch.commit();
      setCommentText('');
      setReplyTarget(null);
      setMentionState(null);
      if (!commentsOpen) setCommentsOpen(true);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `posts/${post.id}/comments/${commentId}`
      );
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'posts', post.id, 'comments', commentId));
      batch.update(doc(db, 'posts', post.id), {
        commentsCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.DELETE,
        `posts/${post.id}/comments/${commentId}`
      );
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = editText.trim().slice(0, 2000);
    if (!trimmed || savingEdit) return;

    setSavingEdit(true);
    try {
      await updateDoc(doc(db, 'posts', post.id), {
        text: trimmed,
        updatedAt: serverTimestamp(),
      });
      setEditing(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `posts/${post.id}`);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeletePost = async () => {
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'posts', post.id));
      batch.update(doc(db, 'publicProfiles', post.authorId), {
        postsCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `posts/${post.id}`);
    }
  };

  const handleSubmitReport = async (reason: string) => {
    const reportId = `rep_${Date.now()}_${currentUser.uid.slice(0, 6)}`;
    try {
      await setDoc(doc(db, 'reports', reportId), {
        postId: post.id,
        postPreview: post.text.slice(0, 200),
        postAuthorId: post.authorId,
        postAuthorName: post.authorName.slice(0, 80),
        reporterId: currentUser.uid,
        reporterName: currentUser.displayName.slice(0, 80),
        reason: reason.slice(0, 160),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setReportOpen(false);
      setReportSent(true);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `reports/${reportId}`);
    }
  };

  const handleToggleBookmark = async () => {
    const bmRef = doc(db, 'users', currentUser.uid, 'bookmarks', post.id);
    try {
      if (isBookmarked) {
        await deleteDoc(bmRef);
        onBookmarkChanged(post.id, false);
      } else {
        await setDoc(bmRef, {
          postId: post.id,
          createdAt: serverTimestamp(),
        });
        onBookmarkChanged(post.id, true);
      }
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `users/${currentUser.uid}/bookmarks/${post.id}`
      );
    }
  };

  const handleCopyShare = async () => {
    const shareText = `${post.authorName}: "${post.text.slice(0, 100)}" — ${window.location.href}`;
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const activeReactionMeta = REACTION_OPTIONS.find((r) => r.type === myReaction);

  const renderCommentItem = (c: PostComment, isReply = false) => {
    const canDelete = c.authorId === currentUser.uid || isOwner || isOperator;
    return (
      <div
        key={c.id}
        className={`flex items-start justify-between gap-2 rounded-xl px-3.5 py-2.5 text-sm ${
          isReply ? 'bg-slate-50/75' : 'bg-slate-50'
        }`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => onSelectAuthor(c.authorId)}
            className="shrink-0 cursor-pointer"
          >
            <Avatar src={c.authorAvatar} name={c.authorName} size="sm" />
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => onSelectAuthor(c.authorId)}
                className="font-semibold text-slate-900 hover:text-[#0066D6] cursor-pointer"
              >
                {c.authorName}
              </button>
              <span aria-hidden="true" className="text-slate-400">
                ·
              </span>
              <span className="text-slate-500">
                {formatTimeAgo(c.createdAt)}
              </span>
            </div>
            <p className="text-slate-800 mt-0.5 break-words leading-snug">
              <MentionText
                text={c.text}
                profiles={profiles}
                onSelectProfile={onSelectAuthor}
              />
            </p>
            <div className="mt-1 flex items-center gap-3">
              <button
                type="button"
                onClick={() => handleStartReply(c)}
                className="text-xs font-semibold text-slate-500 hover:text-[#0066D6] inline-flex items-center gap-1 cursor-pointer py-0.5"
              >
                <CornerDownRight className="w-3 h-3" aria-hidden="true" />
                <span>Trả lời</span>
              </button>
            </div>
          </div>
        </div>

        {canDelete && (
          <button
            type="button"
            onClick={() => handleDeleteComment(c.id)}
            aria-label="Xóa bình luận"
            className="min-h-[32px] min-w-[32px] rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    );
  };

  return (
    <article className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-3.5">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <button
          type="button"
          onClick={() => onSelectAuthor(post.authorId)}
          className="flex items-center gap-3 min-w-0 text-left group cursor-pointer"
        >
          <Avatar src={post.authorAvatar} name={post.authorName} size="md" />
          <div className="min-w-0">
            <div className="font-semibold text-[15px] text-slate-900 group-hover:text-[#0066D6] transition-colors truncate">
              {post.authorName}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
              <span className="truncate">@{post.authorHandle}</span>
              <span aria-hidden="true">·</span>
              <span>{formatTimeAgo(post.createdAt)}</span>
              <span aria-hidden="true">·</span>
              <span>{post.topic}</span>
              {post.mood && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Đang cảm thấy {post.mood.toLowerCase()}</span>
                </>
              )}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {isOwner && (
            <button
              type="button"
              onClick={() => {
                setEditText(post.text);
                setEditing((v) => !v);
              }}
              aria-label="Chỉnh sửa bài viết"
              className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-slate-400 hover:text-[#0066D6] hover:bg-slate-100 cursor-pointer"
            >
              <Pencil className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          {(isOwner || isOperator) && (
            <button
              type="button"
              onClick={handleDeletePost}
              aria-label="Xóa bài viết"
              title={isOperator && !isOwner ? 'Gỡ bài viết (Điều hành)' : 'Xóa bài viết'}
              className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          {!isOwner && (
            <button
              type="button"
              onClick={() => setReportOpen((v) => !v)}
              aria-label="Báo cáo bài viết"
              title="Báo cáo tới người điều hành"
              className={`min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center cursor-pointer ${
                reportSent
                  ? 'text-emerald-600 bg-emerald-50'
                  : 'text-slate-400 hover:text-amber-600 hover:bg-amber-50'
              }`}
            >
              <Flag className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {reportOpen && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-amber-900">
            <span>Gửi báo cáo tới Người điều hành Phùng Hữu Long</span>
            <button
              type="button"
              onClick={() => setReportOpen(false)}
              className="text-amber-700 hover:text-amber-950 cursor-pointer"
            >
              Đóng
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {REPORT_REASONS.map((reason) => (
              <button
                key={reason}
                type="button"
                onClick={() => handleSubmitReport(reason)}
                className="min-h-[34px] px-3 py-1 rounded-lg bg-white border border-amber-200 text-xs font-medium text-slate-800 hover:bg-amber-100 cursor-pointer"
              >
                {reason}
              </button>
            ))}
          </div>
        </div>
      )}

      {reportSent && (
        <p className="text-xs text-emerald-700 font-medium">
          Đã gửi báo cáo tới người điều hành. Cảm ơn bạn đã đóng góp!
        </p>
      )}

      {/* Body or Inline Edit */}
      {editing ? (
        <form onSubmit={handleSaveEdit} className="space-y-2.5">
          <textarea
            value={editText}
            onChange={(e) => setEditText(e.target.value.slice(0, 2000))}
            rows={3}
            maxLength={2000}
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-[15px] text-slate-900 focus:border-[#0066D6] focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="min-h-[40px] px-3.5 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={!editText.trim() || savingEdit}
              className="min-h-[40px] px-4 rounded-lg bg-[#0066D6] text-white text-sm font-semibold hover:bg-[#0055B8] disabled:opacity-45 cursor-pointer"
            >
              {savingEdit ? 'Đang lưu...' : 'Lưu thay đổi'}
            </button>
          </div>
        </form>
      ) : (
        post.text && (
          <p className="text-[15px] leading-relaxed text-slate-900 whitespace-pre-wrap break-words">
            <MentionText
              text={post.text}
              profiles={profiles}
              onSelectProfile={onSelectAuthor}
            />
          </p>
        )
      )}

      {/* Optional Post Image with Media Resolver + Fallback */}
      {post.imageUrl && (
        <div className="rounded-xl overflow-hidden border border-slate-200/80 bg-slate-100">
          <ResolvedImage
            src={post.imageUrl}
            alt={`Ảnh bài viết của ${post.authorName}`}
            className="w-full max-h-[420px] object-cover"
            fallback={
              <div className="h-48 bg-gradient-to-br from-slate-100 to-slate-200 flex flex-col items-center justify-center gap-2 text-slate-500 text-xs p-4">
                <ImageIcon className="w-6 h-6 text-slate-400" aria-hidden="true" />
                <span>Không thể hiển thị hình ảnh đính kèm</span>
              </div>
            }
          />
        </div>
      )}

      {/* Optional Inline Video Player */}
      {post.videoUrl && <VideoPlayer url={post.videoUrl} />}

      {/* Action Bar */}
      <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 relative">
        <div className="flex items-center gap-1">
          <div className="relative">
            <button
              type="button"
              onClick={() => handleReact(myReaction || 'like')}
              onMouseEnter={() => setShowReactionPicker(true)}
              className={`min-h-[44px] px-3 rounded-xl inline-flex items-center gap-2 text-sm font-medium transition-colors cursor-pointer select-none ${
                myReaction
                  ? 'bg-rose-50 text-rose-600 font-semibold'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {activeReactionMeta ? (
                <span aria-hidden="true">{activeReactionMeta.emoji}</span>
              ) : (
                <Heart className="w-4 h-4" aria-hidden="true" />
              )}
              <span className="tabular-nums">{post.likesCount}</span>
              <span>{activeReactionMeta ? activeReactionMeta.label : 'Thích'}</span>
            </button>

            {showReactionPicker && (
              <div
                onMouseLeave={() => setShowReactionPicker(false)}
                className="absolute bottom-full left-0 mb-1.5 bg-white rounded-2xl border border-slate-200 shadow-lg px-2 py-1.5 flex items-center gap-1 z-20"
              >
                {REACTION_OPTIONS.map((opt) => (
                  <button
                    key={opt.type}
                    type="button"
                    onClick={() => handleReact(opt.type)}
                    title={opt.label}
                    className={`min-h-[38px] min-w-[38px] rounded-xl text-lg flex items-center justify-center hover:bg-slate-100 transition-transform hover:scale-110 cursor-pointer ${
                      myReaction === opt.type ? 'bg-slate-100' : ''
                    }`}
                  >
                    {opt.emoji}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setCommentsOpen((v) => !v);
              if (!commentsOpen) {
                window.setTimeout(() => commentInputRef.current?.focus(), 60);
              }
            }}
            className={`min-h-[44px] px-3 rounded-xl inline-flex items-center gap-2 text-sm font-medium transition-colors cursor-pointer select-none ${
              commentsOpen
                ? 'bg-slate-100 text-slate-900'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <MessageCircle className="w-4 h-4" aria-hidden="true" />
            <span className="tabular-nums">{post.commentsCount}</span>
            <span>Bình luận</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleToggleBookmark}
            aria-pressed={isBookmarked}
            className={`min-h-[44px] px-3 rounded-xl inline-flex items-center gap-1.5 text-sm font-medium transition-colors cursor-pointer ${
              isBookmarked
                ? 'text-[#0066D6] bg-[#0066D6]/10'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Bookmark
              className={`w-4 h-4 ${isBookmarked ? 'fill-[#0066D6]' : ''}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">
              {isBookmarked ? 'Đã lưu' : 'Lưu'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleCopyShare}
            className="min-h-[44px] px-3 rounded-xl inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                <span className="text-emerald-700 text-xs font-semibold">
                  Đã chép
                </span>
              </>
            ) : (
              <>
                <Share2 className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Chia sẻ</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Comments Section */}
      <div className="pt-2 border-t border-slate-100 space-y-3">
        {commentsOpen && (
          <div className="space-y-2.5">
            {topComments.length === 0 ? (
              <p className="text-xs text-slate-500 py-1">
                Chưa có bình luận nào. Hãy là người đầu tiên!
              </p>
            ) : (
              <ul className="space-y-2.5">
                {topComments.map((c) => {
                  const replies = repliesByParent.get(c.id) || [];
                  return (
                    <li key={c.id} className="space-y-2">
                      {renderCommentItem(c, false)}
                      {replies.length > 0 && (
                        <ul className="ml-6 sm:ml-9 pl-3 border-l-2 border-slate-200 space-y-2">
                          {replies.map((r) => (
                            <li key={r.id}>{renderCommentItem(r, true)}</li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        <div className="space-y-1.5">
          {replyTarget && (
            <div className="flex items-center justify-between text-xs text-slate-600 bg-[#0066D6]/5 border border-[#0066D6]/20 rounded-xl px-3 py-1.5">
              <span>
                Đang trả lời{' '}
                <strong className="text-slate-900">{replyTarget.name}</strong>
              </span>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                aria-label="Hủy trả lời"
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          <form
            onSubmit={handleAddComment}
            className="flex items-center gap-2 relative"
          >
            {mentionState && (
              <MentionAutocomplete
                query={mentionState.query}
                profiles={profiles}
                currentUserId={currentUser.uid}
                onSelect={handleSelectMention}
                position="top"
              />
            )}
            <label htmlFor={`cmt-${post.id}`} className="sr-only">
              Viết bình luận
            </label>
            <input
              ref={commentInputRef}
              id={`cmt-${post.id}`}
              type="text"
              value={commentText}
              onChange={handleCommentInputChange}
              placeholder={
                replyTarget
                  ? `Trả lời ${replyTarget.name} (gõ @ để gắn thẻ)...`
                  : 'Viết bình luận (gõ @ để gắn thẻ bạn bè)...'
              }
              maxLength={600}
              className="flex-1 min-h-[42px] rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#0066D6] focus:outline-none focus:ring-2 focus:ring-[#0066D6]/20"
            />
            <button
              type="submit"
              disabled={!commentText.trim() || submittingComment}
              className="min-h-[42px] px-4 rounded-full bg-[#0066D6] text-white text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-[#0055B8] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer shrink-0"
            >
              <span>Gửi</span>
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </form>
        </div>
      </div>
    </article>
  );
}
