import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  Clock,
  Eye,
  Image as ImageIcon,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  formatTimeAgo,
  PublicProfile,
  STORY_THEMES,
  Story,
  StoryTheme,
  StoryView,
} from '../types/social';
import { deleteMediaByRefs, uploadImageToMedia } from '../utils/mediaUpload';
import { Avatar } from './Avatar';
import { ResolvedImage } from './ResolvedImage';

interface StoriesStripProps {
  stories: Story[];
  currentUser: PublicProfile;
  isOperator?: boolean;
}

const STORY_TTL_MS = 24 * 60 * 60 * 1000;

export function StoriesStrip({
  stories,
  currentUser,
  isOperator = false,
}: StoriesStripProps) {
  const [creating, setCreating] = useState(false);
  const [activeStory, setActiveStory] = useState<Story | null>(null);
  const [storyText, setStoryText] = useState('');
  const [storyImageUrl, setStoryImageUrl] = useState('');
  const [storyTheme, setStoryTheme] = useState<StoryTheme>('ocean');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [viewers, setViewers] = useState<StoryView[]>([]);
  const [loadingViewers, setLoadingViewers] = useState(false);
  const [viewersSheetOpen, setViewersSheetOpen] = useState(false);
  const [viewedStoryIds, setViewedStoryIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(`socialapp_viewed_stories_${currentUser.uid}`);
      if (raw) {
        const parsed = JSON.parse(raw) as string[];
        if (Array.isArray(parsed)) return new Set(parsed);
      }
    } catch {
      // Ignore storage failures
    }
    return new Set();
  });

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Filter stories to active 24h window
  const activeStories = useMemo(() => {
    const now = Date.now();
    return stories.filter((s) => {
      const createdMs = s.createdAt?.toMillis?.();
      if (!createdMs) return true;
      return now - createdMs < STORY_TTL_MS;
    });
  }, [stories]);

  // Record story view (non-author) and load viewers list (author or operator)
  useEffect(() => {
    if (!activeStory) {
      setViewers([]);
      setViewersSheetOpen(false);
      return;
    }

    const canSeeViewers =
      activeStory.authorId === currentUser.uid || isOperator;

    if (canSeeViewers) {
      let active = true;
      setLoadingViewers(true);
      getDocs(query(collection(db, 'stories', activeStory.id, 'views'), limit(50)))
        .then((snap) => {
          if (!active) return;
          const list = snap.docs.map((d) => d.data() as StoryView);
          list.sort((a, b) => {
            const ta = a.viewedAt?.toMillis?.() ?? 0;
            const tb = b.viewedAt?.toMillis?.() ?? 0;
            return tb - ta;
          });
          setViewers(list);
        })
        .catch(() => {
          // Ignore transient failure
        })
        .finally(() => {
          if (active) setLoadingViewers(false);
        });
      return () => {
        active = false;
      };
    } else {
      // Mark story viewed locally & create view record once if not already present
      const markLocally = (storyId: string) => {
        setViewedStoryIds((prev) => {
          if (prev.has(storyId)) return prev;
          const next = new Set(prev);
          next.add(storyId);
          try {
            localStorage.setItem(
              `socialapp_viewed_stories_${currentUser.uid}`,
              JSON.stringify(Array.from(next).slice(-120))
            );
          } catch {
            // Ignore storage errors
          }
          return next;
        });
      };

      markLocally(activeStory.id);

      const viewRef = doc(
        db,
        'stories',
        activeStory.id,
        'views',
        currentUser.uid
      );
      getDoc(viewRef)
        .then((snap) => {
          if (!snap.exists()) {
            return setDoc(viewRef, {
              viewerId: currentUser.uid,
              viewerName: currentUser.displayName.slice(0, 80),
              viewerAvatar: currentUser.avatarUrl.slice(0, 500),
              viewedAt: serverTimestamp(),
            });
          }
          return undefined;
        })
        .catch(() => {
          // Ignore duplicate / offline view record errors
        });
    }
  }, [activeStory, currentUser.uid, currentUser.displayName, currentUser.avatarUrl, isOperator]);

  const handleSelectPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadError('');
    setUploadingImage(true);
    try {
      const mediaRef = await uploadImageToMedia(file, currentUser.uid, 'story');
      setStoryImageUrl(mediaRef);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Không thể tải ảnh lên.'
      );
    } finally {
      setUploadingImage(false);
    }
  };

  const handleCreateStory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = storyText.trim().slice(0, 280);
    const cleanImg = storyImageUrl.trim().slice(0, 500);
    if ((!trimmed && !cleanImg) || submitting || uploadingImage) return;

    setSubmitting(true);
    const storyId = `st_${Date.now()}_${currentUser.uid.slice(0, 6)}`;
    try {
      await setDoc(doc(db, 'stories', storyId), {
        authorId: currentUser.uid,
        authorName: currentUser.displayName.slice(0, 80),
        authorAvatar: currentUser.avatarUrl.slice(0, 500),
        text: trimmed,
        imageUrl: cleanImg,
        theme: storyTheme,
        visibility: 'public',
        createdAt: serverTimestamp(),
      });
      setStoryText('');
      setStoryImageUrl('');
      setUploadError('');
      setCreating(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `stories/${storyId}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteStory = async (story: Story) => {
    try {
      await deleteDoc(doc(db, 'stories', story.id));
      await deleteMediaByRefs([story.imageUrl]);
      setActiveStory(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `stories/${story.id}`);
    }
  };

  const getThemeClass = (themeId: StoryTheme) =>
    STORY_THEMES.find((t) => t.id === themeId)?.bgClass || 'from-sky-600 to-blue-700';

  const getRemainingHoursLabel = (story: Story): string => {
    const createdMs = story.createdAt?.toMillis?.();
    if (!createdMs) return 'Hiển thị 24 giờ';
    const remMs = Math.max(0, STORY_TTL_MS - (Date.now() - createdMs));
    const remHours = Math.max(1, Math.ceil(remMs / (60 * 60 * 1000)));
    return `Còn ${remHours} giờ`;
  };

  return (
    <>
      <section
        aria-label="Khoảnh khắc 24 giờ"
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3.5 sm:p-4 space-y-2.5"
      >
        <div className="flex items-center justify-between px-0.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <Clock className="w-3.5 h-3.5 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
            <span>Khoảnh khắc 24 giờ</span>
          </div>
          {activeStories.length > 0 && (
            <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
              {activeStories.length} tin đang hiển thị
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 overflow-x-auto pb-1">
          {/* Add Story Card */}
          <button
            type="button"
            onClick={() => {
              setUploadError('');
              setCreating(true);
            }}
            className="w-[104px] h-[148px] rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 flex flex-col items-center justify-center gap-2.5 p-3 cursor-pointer"
          >
            <span className="w-10 h-10 rounded-full bg-[#0066D6] text-white flex items-center justify-center">
              <Plus className="w-5 h-5" aria-hidden="true" />
            </span>
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 text-center leading-snug">
              Đăng khoảnh khắc
            </span>
          </button>

          {/* Existing 24h Stories */}
          {activeStories.map((story) => {
            const isSeen =
              story.authorId === currentUser.uid || viewedStoryIds.has(story.id);
            return (
              <button
                key={story.id}
                type="button"
                onClick={() => setActiveStory(story)}
                className={`w-[104px] h-[148px] rounded-2xl bg-gradient-to-br ${getThemeClass(
                  story.theme
                )} text-white shrink-0 p-2.5 flex flex-col justify-between text-left transition-transform hover:scale-[1.02] cursor-pointer relative overflow-hidden`}
              >
                {story.imageUrl && (
                  <>
                    <ResolvedImage
                      src={story.imageUrl}
                      alt={`Khoảnh khắc của ${story.authorName}`}
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-black/30" />
                  </>
                )}

                <div className="relative z-10">
                  <Avatar
                    src={story.authorAvatar}
                    name={story.authorName}
                    size="sm"
                    className={
                      isSeen
                        ? 'ring-2 ring-white/75'
                        : 'ring-2 ring-sky-400 ring-offset-1 ring-offset-black/20'
                    }
                  />
                </div>

                <div className="relative z-10">
                  {story.text && (
                    <p className="text-[11px] leading-snug line-clamp-2 text-white/95 font-medium mb-1">
                      {story.text}
                    </p>
                  )}
                  <p className="text-[11px] font-bold truncate text-white">
                    {story.authorName}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Create Story Modal */}
      {creating && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Tạo khoảnh khắc"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 space-y-4 border border-slate-200 dark:border-slate-700 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                  Chia sẻ khoảnh khắc 24h
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tự động ẩn sau 24 giờ kể từ lúc đăng
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreating(false)}
                aria-label="Đóng"
                className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleCreateStory} className="space-y-4">
              <div
                className={`relative rounded-2xl bg-gradient-to-br ${getThemeClass(
                  storyTheme
                )} p-5 min-h-[240px] flex flex-col justify-end overflow-hidden`}
              >
                {storyImageUrl && (
                  <>
                    <ResolvedImage
                      src={storyImageUrl}
                      alt="Xem trước ảnh khoảnh khắc"
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-black/20" />
                    <button
                      type="button"
                      onClick={() => setStoryImageUrl('')}
                      aria-label="Gỡ ảnh khoảnh khắc"
                      className="absolute top-3 right-3 z-20 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 cursor-pointer"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </>
                )}

                <textarea
                  value={storyText}
                  onChange={(e) => setStoryText(e.target.value.slice(0, 280))}
                  placeholder={
                    storyImageUrl
                      ? 'Thêm chú thích cho ảnh (không bắt buộc)...'
                      : 'Bạn đang nghĩ gì ngay lúc này?'
                  }
                  rows={storyImageUrl ? 2 : 4}
                  maxLength={280}
                  className={`relative z-10 w-full bg-transparent text-white placeholder:text-white/75 text-center font-display font-semibold resize-none focus:outline-none ${
                    storyImageUrl ? 'text-sm' : 'text-lg my-auto'
                  }`}
                />
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleSelectPhoto}
                className="hidden"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={uploadingImage}
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-2 cursor-pointer"
                >
                  {uploadingImage ? (
                    <>
                      <Upload className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                      <span>Đang xử lý ảnh...</span>
                    </>
                  ) : (
                    <>
                      <ImageIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      <span>{storyImageUrl ? 'Đổi ảnh khác' : 'Chọn ảnh từ máy'}</span>
                    </>
                  )}
                </button>

                <div className="flex items-center gap-2">
                  {!storyImageUrl &&
                    STORY_THEMES.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        aria-label={t.label}
                        onClick={() => setStoryTheme(t.id)}
                        className={`w-7 h-7 rounded-full bg-gradient-to-br ${t.bgClass} cursor-pointer ${
                          storyTheme === t.id
                            ? 'ring-2 ring-offset-2 ring-[#0066D6] dark:ring-offset-slate-900'
                            : 'opacity-80 hover:opacity-100'
                        }`}
                      />
                    ))}
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums ml-1">
                    {storyText.length}/280
                  </span>
                </div>
              </div>

              {uploadError && (
                <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                  {uploadError}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={
                    (!storyText.trim() && !storyImageUrl) ||
                    submitting ||
                    uploadingImage
                  }
                  className="min-h-[44px] px-5 rounded-xl bg-[#0066D6] text-white text-sm font-semibold hover:bg-[#0055B8] disabled:opacity-45 cursor-pointer"
                >
                  {submitting ? 'Đang đăng...' : 'Đăng khoảnh khắc'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Story Viewer Modal */}
      {activeStory && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Tin của ${activeStory.authorName}`}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            className={`relative w-full max-w-sm min-h-[490px] rounded-3xl bg-gradient-to-br ${getThemeClass(
              activeStory.theme
            )} text-white p-6 flex flex-col justify-between shadow-xl overflow-hidden`}
          >
            {activeStory.imageUrl && (
              <>
                <ResolvedImage
                  src={activeStory.imageUrl}
                  alt={`Khoảnh khắc của ${activeStory.authorName}`}
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-black/50" />
              </>
            )}

            <div className="relative z-10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Avatar
                  src={activeStory.authorAvatar}
                  name={activeStory.authorName}
                  size="sm"
                  className="ring-2 ring-white/70"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">
                    {activeStory.authorName}
                  </div>
                  <div className="text-xs text-white/80">
                    {formatTimeAgo(activeStory.createdAt)} · {getRemainingHoursLabel(activeStory)}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1">
                {(activeStory.authorId === currentUser.uid || isOperator) && (
                  <button
                    type="button"
                    onClick={() => handleDeleteStory(activeStory)}
                    aria-label="Xóa tin"
                    className="min-h-[40px] min-w-[40px] rounded-full bg-black/35 hover:bg-black/55 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveStory(null)}
                  aria-label="Đóng"
                  className="min-h-[40px] min-w-[40px] rounded-full bg-black/35 hover:bg-black/55 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {activeStory.text && (
              <div
                className={`relative z-10 text-center ${
                  activeStory.imageUrl ? 'mt-auto pb-2' : 'my-auto py-8'
                }`}
              >
                <p
                  className={`font-display font-bold leading-relaxed whitespace-pre-wrap break-words ${
                    activeStory.imageUrl ? 'text-base drop-shadow-sm' : 'text-2xl'
                  }`}
                >
                  {activeStory.text}
                </p>
              </div>
            )}

            <div className="relative z-10 flex items-center justify-center pt-2">
              {activeStory.authorId === currentUser.uid || isOperator ? (
                <button
                  type="button"
                  onClick={() => setViewersSheetOpen(true)}
                  className="min-h-[40px] px-4 rounded-full bg-black/45 hover:bg-black/65 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer backdrop-blur-xs"
                >
                  <Eye className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {loadingViewers
                      ? 'Đang tải lượt xem...'
                      : `${viewers.length} người đã xem`}
                  </span>
                </button>
              ) : (
                <span className="text-xs text-white/75">
                  Khoảnh khắc cộng đồng · 24 giờ
                </span>
              )}
            </div>

            {/* Author Viewers Bottom Sheet Overlay */}
            {viewersSheetOpen && (
              <div className="absolute inset-x-0 bottom-0 z-20 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl p-4 space-y-3 shadow-2xl border-t border-slate-200 dark:border-slate-700 max-h-[68%] flex flex-col">
                <div className="w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto shrink-0" />
                <div className="flex items-center justify-between shrink-0">
                  <div className="text-sm font-bold flex items-center gap-1.5">
                    <Eye className="w-4 h-4 text-[#0066D6] dark:text-sky-400" aria-hidden="true" />
                    <span>Người đã xem ({viewers.length})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewersSheetOpen(false)}
                    aria-label="Đóng danh sách"
                    className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                {viewers.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                    Chưa có ai xem khoảnh khắc này.
                  </p>
                ) : (
                  <ul className="space-y-2 overflow-y-auto pr-1">
                    {viewers.map((v) => (
                      <li
                        key={v.viewerId}
                        className="flex items-center justify-between gap-2.5 py-1.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar
                            src={v.viewerAvatar}
                            name={v.viewerName}
                            size="sm"
                          />
                          <span className="text-sm font-semibold truncate">
                            {v.viewerName}
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                          {formatTimeAgo(v.viewedAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
