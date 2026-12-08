import React, { useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Plus, Trash2, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  formatTimeAgo,
  PublicProfile,
  STORY_THEMES,
  Story,
  StoryTheme,
} from '../types/social';
import { Avatar } from './Avatar';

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
  const [storyTheme, setStoryTheme] = useState<StoryTheme>('ocean');
  const [submitting, setSubmitting] = useState(false);

  const handleCreateStory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = storyText.trim().slice(0, 280);
    if (!trimmed || submitting) return;

    setSubmitting(true);
    const storyId = `st_${Date.now()}_${currentUser.uid.slice(0, 6)}`;
    try {
      await setDoc(doc(db, 'stories', storyId), {
        authorId: currentUser.uid,
        authorName: currentUser.displayName.slice(0, 80),
        authorAvatar: currentUser.avatarUrl.slice(0, 500),
        text: trimmed,
        theme: storyTheme,
        visibility: 'public',
        createdAt: serverTimestamp(),
      });
      setStoryText('');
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
        className="bg-white rounded-2xl border border-slate-200/80 p-3.5 sm:p-4"
      >
        <div className="flex items-center gap-3 overflow-x-auto pb-1">
          {/* Add Story Card */}
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="w-[104px] h-[148px] rounded-2xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 transition-colors shrink-0 flex flex-col items-center justify-center gap-2.5 p-3 cursor-pointer"
          >
            <span className="w-10 h-10 rounded-full bg-[#0066D6] text-white flex items-center justify-center">
              <Plus className="w-5 h-5" aria-hidden="true" />
            </span>
            <span className="text-xs font-semibold text-slate-800 text-center leading-snug">
              Đăng tin nhanh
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
              <Avatar
                src={story.authorAvatar}
                name={story.authorName}
                size="sm"
                className="ring-2 ring-white/80"
              />
              <div>
                <p className="text-[11px] leading-snug line-clamp-3 text-white/95 font-medium mb-1">
                  {story.text}
                </p>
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
          aria-label="Tạo tin nhanh"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 border border-slate-200">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-slate-900">
                Chia sẻ khoảnh khắc nhanh
              </h3>
              <button
                type="button"
                onClick={() => setCreating(false)}
                aria-label="Đóng"
                className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleCreateStory} className="space-y-4">
              <div
                className={`rounded-2xl bg-gradient-to-br ${getThemeClass(
                  storyTheme
                )} p-5 min-h-[180px] flex items-center justify-center`}
              >
                <textarea
                  value={storyText}
                  onChange={(e) => setStoryText(e.target.value.slice(0, 280))}
                  placeholder="Bạn đang nghĩ gì ngay lúc này?"
                  rows={4}
                  maxLength={280}
                  className="w-full bg-transparent text-white placeholder:text-white/70 text-center font-display font-semibold text-lg resize-none focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {STORY_THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      aria-label={t.label}
                      onClick={() => setStoryTheme(t.id)}
                      className={`w-8 h-8 rounded-full bg-gradient-to-br ${t.bgClass} cursor-pointer ${
                        storyTheme === t.id
                          ? 'ring-2 ring-offset-2 ring-[#0066D6]'
                          : 'opacity-80 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>
                <span className="text-xs text-slate-500 tabular-nums">
                  {storyText.length}/280
                </span>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={!storyText.trim() || submitting}
                  className="min-h-[44px] px-5 rounded-xl bg-[#0066D6] text-white text-sm font-semibold hover:bg-[#0055B8] disabled:opacity-45 cursor-pointer"
                >
                  {submitting ? 'Đang đăng...' : 'Đăng tin'}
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
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            className={`relative w-full max-w-sm min-h-[440px] rounded-3xl bg-gradient-to-br ${getThemeClass(
              activeStory.theme
            )} text-white p-6 flex flex-col justify-between shadow-xl`}
          >
            <div className="flex items-center justify-between gap-3">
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
                    className="min-h-[40px] min-w-[40px] rounded-full bg-black/25 hover:bg-black/40 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveStory(null)}
                  aria-label="Đóng"
                  className="min-h-[40px] min-w-[40px] rounded-full bg-black/25 hover:bg-black/40 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="my-auto py-8 text-center">
              <p className="font-display text-2xl font-bold leading-relaxed whitespace-pre-wrap break-words">
                {activeStory.text}
              </p>
            </div>

            <div className="text-center text-xs text-white/75">
              Khoảnh khắc cộng đồng
            </div>
          </div>
        </div>
      )}
    </>
  );
}
