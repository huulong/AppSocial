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
  BarChart3,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  CornerDownRight,
  Flag,
  Heart,
  Image as ImageIcon,
  Lock,
  MessageCircle,
  Pencil,
  Repeat2,
  Send,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  formatTimeAgo,
  getPostImages,
  Post,
  PostComment,
  PostPollVote,
  POST_TOPICS,
  PostTopic,
  PostVisibility,
  PublicProfile,
  REACTION_OPTIONS,
  ReactionType,
  SharedPostSnapshot,
} from '../types/social';
import { deleteMediaByRefs } from '../utils/mediaUpload';
import { containsBlockedKeywords, extractHashtags } from '../utils/moderation';
import {
  addPostCommentTransaction,
  deletePostCommentTransaction,
  togglePostReactionTransaction,
} from '../utils/transactions';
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
  blockedIds?: Set<string>;
  isBookmarked: boolean;
  isOperator?: boolean;
  highlighted?: boolean;
  onSelectAuthor: (uid: string) => void;
  onSelectHashtag?: (tag: string) => void;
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
  blockedIds,
  isBookmarked,
  isOperator = false,
  highlighted = false,
  onSelectAuthor,
  onSelectHashtag,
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
  const [commentWarning, setCommentWarning] = useState('');
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editCommentText, setEditCommentText] = useState('');
  const [savingCommentEdit, setSavingCommentEdit] = useState(false);

  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(post.text);
  const [editWarning, setEditWarning] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [reportOpen, setReportOpen] = useState(false);
  const [reportSent, setReportSent] = useState(false);

  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [repostOpen, setRepostOpen] = useState(false);
  const [repostCaption, setRepostCaption] = useState('');
  const [repostTopic, setRepostTopic] = useState<PostTopic>(post.topic);
  const [repostVisibility, setRepostVisibility] = useState<PostVisibility>('public');
  const [submittingRepost, setSubmittingRepost] = useState(false);
  const [copied, setCopied] = useState(false);
  const [repostedToast, setRepostedToast] = useState(false);
  const [pollVotes, setPollVotes] = useState<PostPollVote[]>([]);
  const [votingPoll, setVotingPoll] = useState(false);

  const [lightboxState, setLightboxState] = useState<{
    images: string[];
    index: number;
  } | null>(null);

  const commentInputRef = useRef<HTMLInputElement>(null);
  const isOwner = post.authorId === currentUser.uid;
  const postImages = useMemo(() => getPostImages(post), [post]);
  const sharedImages = useMemo(
    () => (post.sharedPost ? getPostImages(post.sharedPost) : []),
    [post.sharedPost]
  );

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

  // Subscribe to poll votes if post contains a poll
  const hasPoll = Boolean(
    post.pollQuestion &&
      Array.isArray(post.pollOptions) &&
      post.pollOptions.length >= 2
  );
  useEffect(() => {
    if (!hasPoll) {
      setPollVotes([]);
      return;
    }
    const votesPath = `posts/${post.id}/pollVotes`;
    const unsubscribe = onSnapshot(
      query(collection(db, votesPath), limit(200)),
      (snap) => {
        setPollVotes(snap.docs.map((d) => d.data() as PostPollVote));
      },
      () => {
        // Ignore transient poll read failures
      }
    );
    return unsubscribe;
  }, [hasPoll, post.id]);

  const hashtags = useMemo(() => extractHashtags(post.text), [post.text]);

  // Organize comments into top-level and threaded replies (excluding blocked authors)
  const { topComments, repliesByParent } = useMemo(() => {
    const visibleList = comments.filter((c) => !blockedIds?.has(c.authorId));
    const topIds = new Set<string>();
    const tops: PostComment[] = [];
    const repliesMap = new Map<string, PostComment[]>();

    visibleList.forEach((c) => {
      if (!c.parentCommentId) {
        topIds.add(c.id);
        tops.push(c);
      }
    });

    visibleList.forEach((c) => {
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
  }, [comments, blockedIds]);

  const handleReact = async (type: ReactionType) => {
    setShowReactionPicker(false);
    const prev = myReaction;
    setMyReaction(prev === type ? null : type);

    try {
      const next = await togglePostReactionTransaction({
        postId: post.id,
        postAuthorId: post.authorId,
        postText: post.text,
        currentUser,
        type,
      });
      setMyReaction(next);
    } catch (error) {
      setMyReaction(prev);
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
    if (containsBlockedKeywords(trimmed)) {
      setCommentWarning('Bình luận chứa từ ngữ không phù hợp tiêu chuẩn cộng đồng.');
      return;
    }

    setCommentWarning('');
    setSubmittingComment(true);
    const commentId = `c_${Date.now()}_${currentUser.uid.slice(0, 6)}`;
    const mentions = extractMentionedUids(trimmed, profiles);
    const parentCommentId = replyTarget?.parentCommentId || '';
    const replyToUserId = replyTarget?.userId || '';
    const replyToName = replyTarget?.name?.slice(0, 80) || '';

    try {
      await addPostCommentTransaction({
        postId: post.id,
        postAuthorId: post.authorId,
        commentId,
        currentUser,
        text: trimmed,
        parentCommentId,
        replyToUserId,
        replyToName,
        mentions,
      });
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

  const handleSaveCommentEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCommentId || savingCommentEdit) return;
    const trimmed = editCommentText.trim().slice(0, 600);
    if (!trimmed) return;
    if (containsBlockedKeywords(trimmed)) {
      setCommentWarning('Bình luận chứa từ ngữ không phù hợp tiêu chuẩn cộng đồng.');
      return;
    }

    setCommentWarning('');
    setSavingCommentEdit(true);
    try {
      await updateDoc(doc(db, 'posts', post.id, 'comments', editingCommentId), {
        text: trimmed,
        updatedAt: serverTimestamp(),
      });
      setEditingCommentId(null);
      setEditCommentText('');
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `posts/${post.id}/comments/${editingCommentId}`
      );
    } finally {
      setSavingCommentEdit(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      await deletePostCommentTransaction(post.id, commentId);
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
    if ((!trimmed && !post.sharedPost) || savingEdit) return;
    if (containsBlockedKeywords(trimmed)) {
      setEditWarning('Nội dung chứa từ ngữ không phù hợp tiêu chuẩn cộng đồng.');
      return;
    }

    setEditWarning('');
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

  const handleVotePoll = async (optionIndex: number) => {
    if (!hasPoll || votingPoll) return;
    setVotingPoll(true);
    const voteRef = doc(db, 'posts', post.id, 'pollVotes', currentUser.uid);
    const existingVote = pollVotes.find((v) => v.voterId === currentUser.uid);
    try {
      if (existingVote) {
        if (existingVote.optionIndex === optionIndex) {
          await deleteDoc(voteRef);
        } else {
          await updateDoc(voteRef, {
            optionIndex,
            updatedAt: serverTimestamp(),
          });
        }
      } else {
        await setDoc(voteRef, {
          voterId: currentUser.uid,
          optionIndex,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `posts/${post.id}/pollVotes/${currentUser.uid}`
      );
    } finally {
      setVotingPoll(false);
    }
  };

  const handleDeletePost = async () => {
    try {
      const mediaRefs = getPostImages(post);
      const batch = writeBatch(db);
      batch.delete(doc(db, 'posts', post.id));
      batch.update(doc(db, 'publicProfiles', post.authorId), {
        postsCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      await deleteMediaByRefs(mediaRefs);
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
    setShareMenuOpen(false);
    const deepLink = `${window.location.origin}${window.location.pathname}?post=${encodeURIComponent(
      post.id
    )}`;
    try {
      await navigator.clipboard.writeText(deepLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const rootTarget: { sharedPostId: string; snapshot: SharedPostSnapshot } = useMemo(() => {
    if (post.sharedPost) {
      return {
        sharedPostId: post.sharedPostId || post.id,
        snapshot: post.sharedPost,
      };
    }
    const imgs = getPostImages(post);
    return {
      sharedPostId: post.id,
      snapshot: {
        authorId: post.authorId,
        authorName: post.authorName.slice(0, 80),
        authorHandle: post.authorHandle.slice(0, 40),
        authorAvatar: post.authorAvatar.slice(0, 500),
        text: post.text.slice(0, 2000),
        imageUrl: (imgs[0] || '').slice(0, 500),
        imageUrls: imgs.slice(0, 4),
        videoUrl: (post.videoUrl || '').slice(0, 500),
        topic: post.topic,
      },
    };
  }, [post]);

  const handleConfirmRepost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRepost) return;
    setSubmittingRepost(true);

    const newPostId = `p_${Date.now()}_${currentUser.uid.slice(0, 6)}`;
    const caption = repostCaption.trim().slice(0, 2000);
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'posts', newPostId), {
        authorId: currentUser.uid,
        authorName: currentUser.displayName.slice(0, 80),
        authorHandle: currentUser.handle.slice(0, 40),
        authorAvatar: currentUser.avatarUrl.slice(0, 500),
        text: caption,
        topic: repostTopic,
        mood: '',
        imageUrl: '',
        sharedPostId: rootTarget.sharedPostId.slice(0, 128),
        sharedPost: rootTarget.snapshot,
        visibility: repostVisibility,
        likesCount: 0,
        commentsCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'publicProfiles', currentUser.uid), {
        postsCount: increment(1),
        updatedAt: serverTimestamp(),
      });

      if (
        repostVisibility === 'public' &&
        rootTarget.snapshot.authorId !== currentUser.uid
      ) {
        const notifId = `n_${Date.now()}_${currentUser.uid.slice(0, 5)}`;
        batch.set(
          doc(db, 'users', rootTarget.snapshot.authorId, 'notifications', notifId),
          {
            actorId: currentUser.uid,
            actorName: currentUser.displayName.slice(0, 80),
            actorAvatar: currentUser.avatarUrl.slice(0, 500),
            type: 'mention',
            postId: newPostId,
            preview: (
              caption || 'Đã chia sẻ lại bài viết của bạn lên bảng tin'
            ).slice(0, 120),
            read: false,
            createdAt: serverTimestamp(),
          }
        );
      }

      await batch.commit();
      setRepostOpen(false);
      setRepostCaption('');
      setRepostedToast(true);
      window.setTimeout(() => setRepostedToast(false), 3000);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `posts/${newPostId}`);
    } finally {
      setSubmittingRepost(false);
    }
  };

  const activeReactionMeta = REACTION_OPTIONS.find((r) => r.type === myReaction);

  const renderImageGrid = (images: string[], altPrefix: string) => {
    if (images.length === 0) return null;

    if (images.length === 1) {
      return (
        <button
          type="button"
          onClick={() => setLightboxState({ images, index: 0 })}
          className="block w-full rounded-xl overflow-hidden border border-slate-200/80 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 cursor-pointer"
        >
          <ResolvedImage
            src={images[0]}
            alt={altPrefix}
            className="w-full max-h-[420px] object-cover"
            fallback={
              <div className="h-48 bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400 text-xs p-4">
                <ImageIcon className="w-6 h-6 text-slate-400" aria-hidden="true" />
                <span>Không thể hiển thị hình ảnh đính kèm</span>
              </div>
            }
          />
        </button>
      );
    }

    return (
      <div className="grid grid-cols-2 gap-1.5 rounded-xl overflow-hidden">
        {images.slice(0, 4).map((img, idx) => (
          <button
            key={`${img}_${idx}`}
            type="button"
            onClick={() => setLightboxState({ images, index: idx })}
            className={`relative overflow-hidden border border-slate-200/70 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 cursor-pointer ${
              images.length === 3 && idx === 0 ? 'col-span-2 h-60' : 'h-48 sm:h-52'
            }`}
          >
            <ResolvedImage
              src={img}
              alt={`${altPrefix} (${idx + 1}/${images.length})`}
              className="w-full h-full object-cover hover:scale-[1.02] transition-transform"
            />
          </button>
        ))}
      </div>
    );
  };

  const renderCommentItem = (c: PostComment, isReply = false) => {
    const canDelete = c.authorId === currentUser.uid || isOwner || isOperator;
    const isCommentOwner = c.authorId === currentUser.uid;
    const isEditingThis = editingCommentId === c.id;
    return (
      <div
        key={c.id}
        className={`flex items-start justify-between gap-2 rounded-xl px-3.5 py-2.5 text-sm ${
          isReply
            ? 'bg-slate-50/75 dark:bg-slate-800/60'
            : 'bg-slate-50 dark:bg-slate-800/90'
        }`}
      >
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onSelectAuthor(c.authorId)}
            className="shrink-0 cursor-pointer"
          >
            <Avatar src={c.authorAvatar} name={c.authorName} size="sm" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => onSelectAuthor(c.authorId)}
                className="font-semibold text-slate-900 dark:text-slate-100 hover:text-[#0066D6] dark:hover:text-sky-400 cursor-pointer"
              >
                {c.authorName}
              </button>
              <span aria-hidden="true" className="text-slate-400">
                ·
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                {formatTimeAgo(c.createdAt)}
                {c.updatedAt ? ' (đã sửa)' : ''}
              </span>
            </div>

            {isEditingThis ? (
              <form onSubmit={handleSaveCommentEdit} className="mt-1.5 flex items-center gap-1.5">
                <input
                  type="text"
                  value={editCommentText}
                  onChange={(e) => setEditCommentText(e.target.value.slice(0, 600))}
                  maxLength={600}
                  autoFocus
                  className="flex-1 min-h-[34px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100 focus:border-[#0066D6] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!editCommentText.trim() || savingCommentEdit}
                  className="min-h-[34px] px-2.5 rounded-lg bg-[#0066D6] text-white text-xs font-semibold disabled:opacity-45 cursor-pointer"
                >
                  Lưu
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingCommentId(null);
                    setEditCommentText('');
                  }}
                  className="min-h-[34px] px-2 rounded-lg text-xs text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Hủy
                </button>
              </form>
            ) : (
              <p className="text-slate-800 dark:text-slate-200 mt-0.5 break-words leading-snug">
                <MentionText
                  text={c.text}
                  profiles={profiles}
                  onSelectProfile={onSelectAuthor}
                />
              </p>
            )}

            <div className="mt-1 flex items-center gap-3">
              <button
                type="button"
                onClick={() => handleStartReply(c)}
                className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-[#0066D6] dark:hover:text-sky-400 inline-flex items-center gap-1 cursor-pointer py-0.5"
              >
                <CornerDownRight className="w-3 h-3" aria-hidden="true" />
                <span>Trả lời</span>
              </button>
              {isCommentOwner && !isEditingThis && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCommentId(c.id);
                    setEditCommentText(c.text);
                    setCommentWarning('');
                  }}
                  className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-[#0066D6] dark:hover:text-sky-400 inline-flex items-center gap-1 cursor-pointer py-0.5"
                >
                  <Pencil className="w-3 h-3" aria-hidden="true" />
                  <span>Sửa</span>
                </button>
              )}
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
    <>
      <article
        className={`bg-white dark:bg-slate-900 rounded-2xl border p-4 sm:p-5 space-y-3.5 ${
          highlighted
            ? 'border-[#0066D6] dark:border-sky-500 ring-2 ring-[#0066D6]/20 dark:ring-sky-500/25'
            : 'border-slate-200/80 dark:border-slate-800'
        }`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <button
            type="button"
            onClick={() => onSelectAuthor(post.authorId)}
            className="flex items-center gap-3 min-w-0 text-left group cursor-pointer"
          >
            <Avatar src={post.authorAvatar} name={post.authorName} size="md" />
            <div className="min-w-0">
              <div className="font-semibold text-[15px] text-slate-900 dark:text-slate-100 group-hover:text-[#0066D6] dark:group-hover:text-sky-400 transition-colors truncate flex items-center gap-1.5">
                <span className="truncate">{post.authorName}</span>
                {post.sharedPost && (
                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400 shrink-0">
                    đã chia sẻ lại
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <span className="truncate">@{post.authorHandle}</span>
                <span aria-hidden="true">·</span>
                <span>{formatTimeAgo(post.createdAt)}</span>
                <span aria-hidden="true">·</span>
                <span>{post.topic}</span>
                {post.visibility !== 'public' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 font-medium">
                      <Lock className="w-3 h-3" aria-hidden="true" />
                      {post.visibility === 'private' ? 'Chỉ mình tôi' : 'Người theo dõi'}
                    </span>
                  </>
                )}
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
                className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-slate-400 hover:text-[#0066D6] dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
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
                className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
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
                    ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40'
                    : 'text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                }`}
              >
                <Flag className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {reportOpen && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-3 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-amber-900 dark:text-amber-200">
              <span>Gửi báo cáo tới Người điều hành Phùng Hữu Long</span>
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="text-amber-700 dark:text-amber-300 hover:text-amber-950 cursor-pointer"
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
                  className="min-h-[34px] px-3 py-1 rounded-lg bg-white dark:bg-slate-800 border border-amber-200 dark:border-amber-800/60 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 cursor-pointer"
                >
                  {reason}
                </button>
              ))}
            </div>
          </div>
        )}

        {reportSent && (
          <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
            Đã gửi báo cáo tới người điều hành. Cảm ơn bạn đã đóng góp!
          </p>
        )}

        {repostedToast && (
          <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
            Đã chia sẻ lại bài viết lên bảng tin của bạn!
          </p>
        )}

        {/* Body or Inline Edit */}
        {editing ? (
          <form onSubmit={handleSaveEdit} className="space-y-2.5">
            <textarea
              value={editText}
              onChange={(e) => {
                setEditText(e.target.value.slice(0, 2000));
                if (editWarning) setEditWarning('');
              }}
              rows={3}
              maxLength={2000}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-[15px] text-slate-900 dark:text-slate-100 focus:border-[#0066D6] focus:outline-none"
            />
            {editWarning && (
              <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                {editWarning}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setEditWarning('');
                }}
                className="min-h-[40px] px-3.5 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={(!editText.trim() && !post.sharedPost) || savingEdit}
                className="min-h-[40px] px-4 rounded-lg bg-[#0066D6] text-white text-sm font-semibold hover:bg-[#0055B8] disabled:opacity-45 cursor-pointer"
              >
                {savingEdit ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            </div>
          </form>
        ) : (
          post.text && (
            <div className="space-y-2">
              <p className="text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 whitespace-pre-wrap break-words">
                <MentionText
                  text={post.text}
                  profiles={profiles}
                  onSelectProfile={onSelectAuthor}
                />
              </p>
              {hashtags.length > 0 && onSelectHashtag && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {hashtags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onSelectHashtag(tag)}
                      className="text-xs font-semibold text-[#0066D6] dark:text-sky-400 hover:underline cursor-pointer"
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        )}

        {/* Multi-image grid */}
        {renderImageGrid(postImages, `Ảnh bài viết của ${post.authorName}`)}

        {/* Optional Inline Video Player */}
        {post.videoUrl && <VideoPlayer url={post.videoUrl} />}

        {/* Optional Interactive Poll */}
        {hasPoll && post.pollOptions && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-3.5 sm:p-4 space-y-2.5">
            <div className="flex items-start gap-2">
              <BarChart3
                className="w-4 h-4 text-[#0066D6] dark:text-sky-400 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <h4 className="font-display font-bold text-sm sm:text-[15px] text-slate-900 dark:text-slate-100 leading-snug">
                {post.pollQuestion}
              </h4>
            </div>

            <div className="space-y-2">
              {(() => {
                const totalVotes = pollVotes.length;
                const myVote = pollVotes.find(
                  (v) => v.voterId === currentUser.uid
                );
                return post.pollOptions.map((optLabel, idx) => {
                  const count = pollVotes.filter(
                    (v) => v.optionIndex === idx
                  ).length;
                  const pct =
                    totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                  const isSelected = myVote?.optionIndex === idx;

                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={votingPoll}
                      onClick={() => handleVotePoll(idx)}
                      className={`relative w-full min-h-[44px] rounded-xl border overflow-hidden text-left px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#0066D6] dark:border-sky-500 bg-white dark:bg-slate-900'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        style={{ width: `${pct}%` }}
                        className={`absolute inset-y-0 left-0 transition-all duration-300 ${
                          isSelected
                            ? 'bg-[#0066D6]/18 dark:bg-sky-500/25'
                            : 'bg-slate-200/70 dark:bg-slate-700/60'
                        }`}
                      />
                      <span className="relative z-10 flex items-center gap-2 min-w-0 text-sm font-medium text-slate-900 dark:text-slate-100">
                        {isSelected && (
                          <Check
                            className="w-4 h-4 text-[#0066D6] dark:text-sky-400 shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <span className="truncate">{optLabel}</span>
                      </span>
                      <span className="relative z-10 text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
                        {pct}% ({count})
                      </span>
                    </button>
                  );
                });
              })()}
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {pollVotes.length} lượt bình chọn · Nhấn để chọn, đổi hoặc bỏ chọn
            </p>
          </div>
        )}

        {/* Embedded Shared/Reposted Post Card */}
        {post.sharedPost && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-3.5 space-y-2.5">
            <button
              type="button"
              onClick={() => onSelectAuthor(post.sharedPost!.authorId)}
              className="flex items-center gap-2.5 text-left group cursor-pointer"
            >
              <Avatar
                src={post.sharedPost.authorAvatar}
                name={post.sharedPost.authorName}
                size="sm"
              />
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-slate-100 group-hover:text-[#0066D6] dark:group-hover:text-sky-400 truncate">
                  {post.sharedPost.authorName}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  @{post.sharedPost.authorHandle} · {post.sharedPost.topic}
                </div>
              </div>
            </button>

            {post.sharedPost.text && (
              <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words">
                <MentionText
                  text={post.sharedPost.text}
                  profiles={profiles}
                  onSelectProfile={onSelectAuthor}
                />
              </p>
            )}

            {renderImageGrid(
              sharedImages,
              `Ảnh bài viết gốc của ${post.sharedPost.authorName}`
            )}

            {post.sharedPost.videoUrl && (
              <VideoPlayer url={post.sharedPost.videoUrl} />
            )}
          </div>
        )}

        {/* Action Bar */}
        <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 relative">
          <div className="flex items-center gap-1">
            <div className="relative">
              <button
                type="button"
                onClick={() => handleReact(myReaction || 'like')}
                onMouseEnter={() => setShowReactionPicker(true)}
                className={`min-h-[44px] px-3 rounded-xl inline-flex items-center gap-2 text-sm font-medium transition-colors cursor-pointer select-none ${
                  myReaction
                    ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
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
                  className="absolute bottom-full left-0 mb-1.5 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-lg px-2 py-1.5 flex items-center gap-1 z-20"
                >
                  {REACTION_OPTIONS.map((opt) => (
                    <button
                      key={opt.type}
                      type="button"
                      onClick={() => handleReact(opt.type)}
                      title={opt.label}
                      className={`min-h-[38px] min-w-[38px] rounded-xl text-lg flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-700 transition-transform hover:scale-110 cursor-pointer ${
                        myReaction === opt.type ? 'bg-slate-100 dark:bg-slate-700' : ''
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
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <MessageCircle className="w-4 h-4" aria-hidden="true" />
              <span className="tabular-nums">{post.commentsCount}</span>
              <span>Bình luận</span>
            </button>
          </div>

          <div className="flex items-center gap-1 relative">
            <button
              type="button"
              onClick={handleToggleBookmark}
              aria-pressed={isBookmarked}
              className={`min-h-[44px] px-3 rounded-xl inline-flex items-center gap-1.5 text-sm font-medium transition-colors cursor-pointer ${
                isBookmarked
                  ? 'text-[#0066D6] dark:text-sky-400 bg-[#0066D6]/10 dark:bg-sky-500/15'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Bookmark
                className={`w-4 h-4 ${
                  isBookmarked ? 'fill-[#0066D6] dark:fill-sky-400' : ''
                }`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">
                {isBookmarked ? 'Đã lưu' : 'Lưu'}
              </span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setShareMenuOpen((v) => !v)}
                className="min-h-[44px] px-3 rounded-xl inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span className="text-emerald-700 dark:text-emerald-400 text-xs font-semibold">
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

              {shareMenuOpen && (
                <div className="absolute right-0 bottom-full mb-1.5 w-56 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-lg py-1.5 z-20">
                  <button
                    type="button"
                    onClick={() => {
                      setShareMenuOpen(false);
                      setRepostTopic(post.topic);
                      setRepostOpen(true);
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/70 flex items-center gap-2 cursor-pointer"
                  >
                    <Repeat2 className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                    <span>Chia sẻ lên bảng tin</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyShare}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/70 flex items-center gap-2 cursor-pointer"
                  >
                    <Copy className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                    <span>Sao chép liên kết</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Comments Section */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
          {commentsOpen && (
            <div className="space-y-2.5">
              {topComments.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-1">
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
                          <ul className="ml-6 sm:ml-9 pl-3 border-l-2 border-slate-200 dark:border-slate-700 space-y-2">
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
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 bg-[#0066D6]/5 dark:bg-sky-500/10 border border-[#0066D6]/20 dark:border-sky-500/30 rounded-xl px-3 py-1.5">
                <span>
                  Đang trả lời{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {replyTarget.name}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setReplyTarget(null)}
                  aria-label="Hủy trả lời"
                  className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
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
                className="flex-1 min-h-[42px] rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-800 focus:border-[#0066D6] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#0066D6]/20"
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
            {commentWarning && (
              <p className="text-xs text-rose-600 dark:text-rose-400 font-medium px-1">
                {commentWarning}
              </p>
            )}
          </div>
        </div>
      </article>

      {/* Repost Modal */}
      {repostOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Chia sẻ bài viết lên bảng tin"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleConfirmRepost}
            className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full p-5 space-y-4 border border-slate-200 dark:border-slate-700 shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Repeat2 className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                <span>Chia sẻ lên bảng tin</span>
              </h3>
              <button
                type="button"
                onClick={() => setRepostOpen(false)}
                aria-label="Đóng"
                className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <textarea
              value={repostCaption}
              onChange={(e) => setRepostCaption(e.target.value.slice(0, 1000))}
              placeholder="Viết cảm nghĩ của bạn về bài viết này (không bắt buộc)..."
              rows={3}
              maxLength={1000}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-none focus:border-[#0066D6] focus:outline-none"
            />

            {/* Preview of root shared post */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3 space-y-1.5">
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                {rootTarget.snapshot.authorName}{' '}
                <span className="font-normal text-slate-500 dark:text-slate-400">
                  @{rootTarget.snapshot.authorHandle}
                </span>
              </div>
              {rootTarget.snapshot.text && (
                <p className="text-xs text-slate-700 dark:text-slate-300 line-clamp-3">
                  {rootTarget.snapshot.text}
                </p>
              )}
              {rootTarget.snapshot.imageUrl && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Kèm hình ảnh đính kèm
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <select
                  aria-label="Chủ đề"
                  value={repostTopic}
                  onChange={(e) => setRepostTopic(e.target.value as PostTopic)}
                  className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  {POST_TOPICS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Quyền riêng tư"
                  value={repostVisibility}
                  onChange={(e) =>
                    setRepostVisibility(e.target.value as PostVisibility)
                  }
                  className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  <option value="public">Công khai</option>
                  <option value="private">Chỉ mình tôi</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={submittingRepost}
                className="min-h-[42px] px-5 rounded-xl bg-[#0066D6] hover:bg-[#0055B8] text-white text-sm font-semibold disabled:opacity-45 cursor-pointer"
              >
                {submittingRepost ? 'Đang chia sẻ...' : 'Chia sẻ ngay'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Multi-Image Lightbox */}
      {lightboxState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xem ảnh bài viết"
          onClick={() => setLightboxState(null)}
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxState(null)}
            aria-label="Đóng ảnh"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>

          {lightboxState.images.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxState((prev) =>
                    prev
                      ? {
                          ...prev,
                          index:
                            (prev.index - 1 + prev.images.length) %
                            prev.images.length,
                        }
                      : null
                  );
                }}
                aria-label="Ảnh trước"
                className="absolute left-3 sm:left-6 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-6 h-6" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxState((prev) =>
                    prev
                      ? {
                          ...prev,
                          index: (prev.index + 1) % prev.images.length,
                        }
                      : null
                  );
                }}
                aria-label="Ảnh tiếp theo"
                className="absolute right-3 sm:right-6 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-6 h-6" aria-hidden="true" />
              </button>
              <div className="absolute bottom-5 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/65 text-white text-xs font-semibold tabular-nums">
                {lightboxState.index + 1} / {lightboxState.images.length}
              </div>
            </>
          )}

          <div onClick={(e) => e.stopPropagation()} className="max-w-full max-h-[88vh]">
            <ResolvedImage
              src={lightboxState.images[lightboxState.index]}
              alt="Xem ảnh phóng to"
              className="max-w-full max-h-[88vh] rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </>
  );
}
