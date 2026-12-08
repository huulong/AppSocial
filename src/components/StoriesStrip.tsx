import React, { useRef, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Image as ImageIcon, Plus, Trash2, Upload, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  formatTimeAgo,
  PublicProfile,
  STORY_THEMES,
  Story,
  StoryTheme,
} from '../types/social';
import { uploadImageToMedia } from '../utils/mediaUpload';
import { Avatar } from './Avatar';
import { ResolvedImage } from './ResolvedImage';

interface StoriesStripProps {
  stories: Story[];
  currentUser: PublicProfile;
  isOperator?: boolean;
}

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
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const handleDeleteStory = async (storyId: string) => {
    try {
      await deleteDoc(doc(db, 'stories', storyId));
      setActiveStory(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `stories/${storyId}`);
    }
  };

  const getThemeClass = (themeId: StoryTheme) =>
    STORY_THEMES.find((t) => t.id === themeId)?.bgClass || 'from-sky-600 to-blue-700';

  return (
    <>
      <section
        aria-label="Khoảnh khắc"
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3.5 sm:p-4"
      >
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

          {/* Existing Stories */}
          {stories.map((story) => (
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
                  className="ring-2 ring-white/80"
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
          ))}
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
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                Chia sẻ khoảnh khắc nhanh
              </h3>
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
            className={`relative w-full max-w-sm min-h-[480px] rounded-3xl bg-gradient-to-br ${getThemeClass(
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
                    {formatTimeAgo(activeStory.createdAt)}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1">
                {(activeStory.authorId === currentUser.uid || isOperator) && (
                  <button
                    type="button"
                    onClick={() => handleDeleteStory(activeStory.id)}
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

            <div className="relative z-10 text-center text-xs text-white/75 pt-2">
              Khoảnh khắc cộng đồng
            </div>
          </div>
        </div>
      )}
    </>
  );
}
