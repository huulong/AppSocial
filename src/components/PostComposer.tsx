import React, { useRef, useState } from 'react';
import { doc, increment, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  AtSign,
  BarChart3,
  Film,
  Image as ImageIcon,
  Plus,
  Smile,
  Upload,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  CURATED_GALLERY,
  POST_TOPICS,
  PostTopic,
  PostVisibility,
  PublicProfile,
} from '../types/social';
import { uploadImageToMedia } from '../utils/mediaUpload';
import { containsBlockedKeywords } from '../utils/moderation';
import { Avatar } from './Avatar';
import { MentionAutocomplete } from './MentionAutocomplete';
import { extractMentionedUids, getActiveMentionQuery } from './MentionText';
import { ResolvedImage } from './ResolvedImage';
import { VideoPlayer } from './VideoPlayer';

interface PostComposerProps {
  currentUser: PublicProfile;
  profiles?: PublicProfile[];
  onPostCreated?: () => void;
}

const MOOD_SUGGESTIONS = ['Vui vẻ', 'Hào hứng', 'Thư giãn', 'Suy tư', 'Bận rộn'];
const MAX_IMAGES = 4;

export function PostComposer({
  currentUser,
  profiles = [],
  onPostCreated,
}: PostComposerProps) {
  const [text, setText] = useState('');
  const [topic, setTopic] = useState<PostTopic>('Cuộc sống');
  const [mood, setMood] = useState('');
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [videoUrl, setVideoUrl] = useState('');
  const [visibility, setVisibility] = useState<PostVisibility>('public');
  const [showMediaPanel, setShowMediaPanel] = useState(false);
  const [showVideoPanel, setShowVideoPanel] = useState(false);
  const [showMoodPanel, setShowMoodPanel] = useState(false);
  const [showPollPanel, setShowPollPanel] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [mentionState, setMentionState] = useState<{
    start: number;
    end: number;
    query: string;
  } | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value.slice(0, 2000);
    setText(val);
    const cursor = e.target.selectionStart ?? val.length;
    const active = getActiveMentionQuery(val, cursor);
    setMentionState(active ? { ...active, end: cursor } : null);
  };

  const handleSelectMention = (profile: PublicProfile) => {
    if (!mentionState) return;
    const before = text.slice(0, mentionState.start);
    const after = text.slice(mentionState.end);
    const inserted = `@${profile.displayName} `;
    const nextText = `${before}${inserted}${after}`.slice(0, 2000);
    setText(nextText);
    setMentionState(null);
    window.setTimeout(() => {
      if (textareaRef.current) {
        const pos = before.length + inserted.length;
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(pos, pos);
      }
    }, 0);
  };

  const handleInsertAtSymbol = () => {
    const el = textareaRef.current;
    const cursor = el?.selectionStart ?? text.length;
    const prefix = cursor > 0 && !/\s/.test(text.charAt(cursor - 1)) ? ' @' : '@';
    const nextText = (
      text.slice(0, cursor) +
      prefix +
      text.slice(cursor)
    ).slice(0, 2000);
    setText(nextText);
    const nextCursor = cursor + prefix.length;
    setMentionState({ start: nextCursor - 1, end: nextCursor, query: '' });
    window.setTimeout(() => {
      el?.focus();
      el?.setSelectionRange(nextCursor, nextCursor);
    }, 0);
  };

  const handleUploadPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remainingSlots = MAX_IMAGES - imageUrls.length;
    if (remainingSlots <= 0) {
      setUploadError(`Mỗi bài viết tối đa ${MAX_IMAGES} ảnh.`);
      return;
    }

    const toUpload = files.slice(0, remainingSlots);
    setUploadError(
      files.length > remainingSlots
        ? `Chỉ thêm tối đa ${remainingSlots} ảnh nữa (tối đa ${MAX_IMAGES} ảnh/bài).`
        : ''
    );
    setUploadingImage(true);
    try {
      const uploadedRefs = await Promise.all(
        toUpload.map((file) => uploadImageToMedia(file, currentUser.uid, 'post'))
      );
      setImageUrls((prev) => [...prev, ...uploadedRefs].slice(0, MAX_IMAGES));
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Không thể tải ảnh lên.'
      );
    } finally {
      setUploadingImage(false);
    }
  };

  const toggleCuratedImage = (url: string) => {
    setUploadError('');
    setImageUrls((prev) => {
      if (prev.includes(url)) {
        return prev.filter((item) => item !== url);
      }
      if (prev.length >= MAX_IMAGES) {
        setUploadError(`Mỗi bài viết tối đa ${MAX_IMAGES} ảnh.`);
        return prev;
      }
      return [...prev, url];
    });
  };

  const removeImageAt = (index: number) => {
    setImageUrls((prev) => prev.filter((_, idx) => idx !== index));
    setUploadError('');
  };

  const trimmedPollQuestion = pollQuestion.trim().slice(0, 160);
  const cleanPollOptions = pollOptions
    .map((o) => o.trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, 4);
  const hasValidPoll =
    showPollPanel &&
    trimmedPollQuestion.length > 0 &&
    cleanPollOptions.length >= 2;
  const pollIncomplete = showPollPanel && !hasValidPoll;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedText = text.trim().slice(0, 2000);
    const cleanImages = imageUrls
      .map((u) => u.trim().slice(0, 500))
      .filter(Boolean)
      .slice(0, MAX_IMAGES);
    const cleanVideo = videoUrl.trim().slice(0, 500);
    if (
      pollIncomplete ||
      (!trimmedText && cleanImages.length === 0 && !cleanVideo && !hasValidPoll) ||
      submitting ||
      uploadingImage
    ) {
      return;
    }

    if (
      containsBlockedKeywords(trimmedText) ||
      containsBlockedKeywords(trimmedPollQuestion)
    ) {
      setUploadError(
        'Nội dung có chứa từ ngữ không phù hợp tiêu chuẩn cộng đồng. Vui lòng chỉnh sửa trước khi đăng.'
      );
      return;
    }

    setUploadError('');
    setSubmitting(true);
    const postId = `p_${Date.now()}_${currentUser.uid.slice(0, 6)}`;
    const mentionedUids = extractMentionedUids(trimmedText, profiles).filter(
      (id) => id !== currentUser.uid
    );

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'posts', postId), {
        authorId: currentUser.uid,
        authorName: currentUser.displayName.slice(0, 80),
        authorHandle: currentUser.handle.slice(0, 40),
        authorAvatar: currentUser.avatarUrl.slice(0, 500),
        text: trimmedText,
        topic,
        mood: mood.trim().slice(0, 40),
        imageUrl: cleanImages[0] || '',
        imageUrls: cleanImages,
        videoUrl: cleanVideo,
        ...(hasValidPoll
          ? {
              pollQuestion: trimmedPollQuestion,
              pollOptions: cleanPollOptions,
            }
          : {}),
        visibility,
        likesCount: 0,
        commentsCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'publicProfiles', currentUser.uid), {
        postsCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      if (visibility === 'public') {
        mentionedUids.slice(0, 5).forEach((targetUid, idx) => {
          const notifId = `n_${Date.now()}_${idx}_${currentUser.uid.slice(0, 4)}`;
          batch.set(doc(db, 'users', targetUid, 'notifications', notifId), {
            actorId: currentUser.uid,
            actorName: currentUser.displayName.slice(0, 80),
            actorAvatar: currentUser.avatarUrl.slice(0, 500),
            type: 'mention',
            postId,
            preview: (
              trimmedText ||
              trimmedPollQuestion ||
              'Đã gắn thẻ bạn trong một bài viết'
            ).slice(0, 120),
            read: false,
            createdAt: serverTimestamp(),
          });
        });
      }
      await batch.commit();

      setText('');
      setMood('');
      setImageUrls([]);
      setVideoUrl('');
      setPollQuestion('');
      setPollOptions(['', '']);
      setUploadError('');
      setMentionState(null);
      setShowMediaPanel(false);
      setShowVideoPanel(false);
      setShowMoodPanel(false);
      setShowPollPanel(false);
      onPostCreated?.();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `posts/${postId}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 space-y-3.5"
    >
      <div className="flex items-start gap-3">
        <Avatar
          src={currentUser.avatarUrl}
          name={currentUser.displayName}
          size="md"
        />
        <div className="flex-1 min-w-0 space-y-3">
          <div className="relative">
            <label htmlFor="composer-textarea" className="sr-only">
              Nội dung bài viết
            </label>
            <textarea
              ref={textareaRef}
              id="composer-textarea"
              value={text}
              onChange={handleTextChange}
              placeholder={`${currentUser.displayName} ơi, hôm nay bạn muốn chia sẻ điều gì? (Gõ @ để gắn thẻ)`}
              rows={3}
              maxLength={2000}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800 px-3.5 py-2.5 text-[15px] text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 resize-none focus:bg-white dark:focus:bg-slate-800 focus:border-[#0066D6] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#0066D6]/20"
            />
            {mentionState && (
              <MentionAutocomplete
                query={mentionState.query}
                profiles={profiles}
                currentUserId={currentUser.uid}
                onSelect={handleSelectMention}
                position="bottom"
              />
            )}
          </div>

          {uploadError && !showMediaPanel && (
            <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
              {uploadError}
            </p>
          )}

          {/* Selected Mood, Multi-Image, or Video Preview */}
          {(mood || imageUrls.length > 0 || videoUrl.trim()) && (
            <div className="space-y-2.5">
              {mood && (
                <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 rounded-lg px-3 py-2">
                  <span>
                    Cảm xúc hiện tại:{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {mood}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setMood('')}
                    className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    aria-label="Xóa cảm xúc"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}

              {imageUrls.length > 0 && (
                <div
                  className={`grid gap-2 ${
                    imageUrls.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                  }`}
                >
                  {imageUrls.map((url, idx) => (
                    <div
                      key={`${url}_${idx}`}
                      className={`relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 ${
                        imageUrls.length === 1
                          ? 'max-h-64'
                          : imageUrls.length === 3 && idx === 0
                            ? 'col-span-2 h-48'
                            : 'h-40'
                      }`}
                    >
                      <ResolvedImage
                        src={url}
                        alt={`Ảnh đính kèm ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => removeImageAt(idx)}
                        aria-label={`Gỡ ảnh ${idx + 1}`}
                        className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/65 text-white flex items-center justify-center hover:bg-black/85 cursor-pointer"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {videoUrl.trim() && (
                <div className="relative">
                  <VideoPlayer url={videoUrl} autoPlayInView={false} />
                  <button
                    type="button"
                    onClick={() => setVideoUrl('')}
                    aria-label="Gỡ video"
                    className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-black/90 cursor-pointer z-10"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Media Picker Panel */}
          {showMediaPanel && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Tải tối đa {MAX_IMAGES} ảnh ({imageUrls.length}/{MAX_IMAGES})
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleUploadPhotos}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingImage || imageUrls.length >= MAX_IMAGES}
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[36px] px-3 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                  <span>{uploadingImage ? 'Đang tải...' : 'Chọn nhiều ảnh từ máy'}</span>
                </button>
              </div>

              {uploadError && (
                <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                  {uploadError}
                </p>
              )}

              <div className="grid grid-cols-3 gap-2">
                {CURATED_GALLERY.map((item) => {
                  const selected = imageUrls.includes(item.url);
                  return (
                    <button
                      key={item.url}
                      type="button"
                      onClick={() => toggleCuratedImage(item.url)}
                      className={`group relative rounded-lg overflow-hidden border h-16 cursor-pointer ${
                        selected
                          ? 'border-[#0066D6] ring-2 ring-[#0066D6]'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <img
                        src={item.url}
                        alt={item.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Video Link Panel */}
          {showVideoPanel && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-3 space-y-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Dán link video (TikTok, YouTube, YouTube Shorts hoặc link .mp4/.webm)
              </label>
              <input
                type="url"
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value.slice(0, 500))}
                placeholder="https://www.tiktok.com/@.../video/... hoặc YouTube"
                maxLength={500}
                className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#0066D6] focus:outline-none"
              />
            </div>
          )}

          {/* Mood Panel */}
          {showMoodPanel && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-3 space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {MOOD_SUGGESTIONS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setMood(m);
                      setShowMoodPanel(false);
                    }}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      mood === m
                        ? 'bg-[#0066D6] text-white'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Poll Builder Panel */}
          {showPollPanel && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <BarChart3 className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                  <span>Cuộc bình chọn</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowPollPanel(false);
                    setPollQuestion('');
                    setPollOptions(['', '']);
                  }}
                  className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                >
                  Gỡ bình chọn
                </button>
              </div>

              <input
                type="text"
                value={pollQuestion}
                onChange={(e) => setPollQuestion(e.target.value.slice(0, 160))}
                placeholder="Đặt câu hỏi bình chọn..."
                maxLength={160}
                className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#0066D6] focus:outline-none"
              />

              <div className="space-y-2">
                {pollOptions.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={opt}
                      onChange={(e) => {
                        const val = e.target.value.slice(0, 60);
                        setPollOptions((prev) =>
                          prev.map((item, i) => (i === idx ? val : item))
                        );
                      }}
                      placeholder={`Lựa chọn ${idx + 1}`}
                      maxLength={60}
                      className="flex-1 min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#0066D6] focus:outline-none"
                    />
                    {pollOptions.length > 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPollOptions((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label={`Xóa lựa chọn ${idx + 1}`}
                        className="min-h-[40px] min-w-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-400 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                {pollOptions.length < 4 ? (
                  <button
                    type="button"
                    onClick={() => setPollOptions((prev) => [...prev, ''])}
                    className="min-h-[36px] px-3 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Thêm lựa chọn (tối đa 4)</span>
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Đã đạt tối đa 4 lựa chọn
                  </span>
                )}
                {pollIncomplete && (
                  <span className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                    Nhập câu hỏi và ít nhất 2 lựa chọn
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setShowMediaPanel((v) => !v);
                  setShowVideoPanel(false);
                  setShowMoodPanel(false);
                }}
                className="min-h-[40px] px-3 rounded-xl text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ImageIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Ảnh{imageUrls.length > 0 ? ` (${imageUrls.length})` : ''}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowVideoPanel((v) => !v);
                  setShowMediaPanel(false);
                  setShowMoodPanel(false);
                }}
                className="min-h-[40px] px-3 rounded-xl text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Film className="w-4 h-4 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                <span>Video</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowPollPanel((v) => !v);
                  setShowMediaPanel(false);
                  setShowVideoPanel(false);
                  setShowMoodPanel(false);
                }}
                className={`min-h-[40px] px-3 rounded-xl text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  showPollPanel
                    ? 'bg-[#0066D6]/10 dark:bg-sky-500/15 text-[#0066D6] dark:text-sky-400'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <BarChart3 className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                <span>Bình chọn</span>
              </button>

              <button
                type="button"
                onClick={handleInsertAtSymbol}
                className="min-h-[40px] px-3 rounded-xl text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <AtSign className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                <span>Gắn thẻ</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowMoodPanel((v) => !v);
                  setShowMediaPanel(false);
                  setShowVideoPanel(false);
                }}
                className="min-h-[40px] px-3 rounded-xl text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Smile className="w-4 h-4 text-amber-500" aria-hidden="true" />
                <span>Cảm xúc</span>
              </button>

              <select
                aria-label="Chủ đề bài viết"
                value={topic}
                onChange={(e) => setTopic(e.target.value as PostTopic)}
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 focus:border-[#0066D6] focus:outline-none cursor-pointer"
              >
                {POST_TOPICS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              <select
                aria-label="Quyền riêng tư"
                value={visibility}
                onChange={(e) =>
                  setVisibility(e.target.value as PostVisibility)
                }
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 focus:border-[#0066D6] focus:outline-none cursor-pointer"
              >
                <option value="public">Công khai</option>
                <option value="private">Chỉ mình tôi</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={
                pollIncomplete ||
                (!text.trim() &&
                  imageUrls.length === 0 &&
                  !videoUrl.trim() &&
                  !hasValidPoll) ||
                submitting ||
                uploadingImage
              }
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0066D6] text-white text-sm font-semibold hover:bg-[#0055B8] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {submitting ? 'Đang đăng...' : 'Đăng bài'}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
