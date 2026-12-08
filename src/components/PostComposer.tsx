import React, { useState } from 'react';
import { doc, increment, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Image as ImageIcon, Smile, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  CURATED_GALLERY,
  POST_TOPICS,
  PostTopic,
  PublicProfile,
} from '../types/social';
import { Avatar } from './Avatar';

interface PostComposerProps {
  currentUser: PublicProfile;
  onPostCreated?: () => void;
}

const MOOD_SUGGESTIONS = ['Vui vẻ', 'Hào hứng', 'Thư giãn', 'Suy tư', 'Bận rộn'];

export function PostComposer({ currentUser, onPostCreated }: PostComposerProps) {
  const [text, setText] = useState('');
  const [topic, setTopic] = useState<PostTopic>('Cuộc sống');
  const [mood, setMood] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'followers'>('public');
  const [showMediaPanel, setShowMediaPanel] = useState(false);
  const [showMoodPanel, setShowMoodPanel] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedText = text.trim().slice(0, 2000);
    if (!trimmedText || submitting) return;

    setSubmitting(true);
    const postId = `p_${Date.now()}_${currentUser.uid.slice(0, 6)}`;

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
        imageUrl: imageUrl.trim().slice(0, 500),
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
      await batch.commit();

      setText('');
      setMood('');
      setImageUrl('');
      setShowMediaPanel(false);
      setShowMoodPanel(false);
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
      className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-3.5"
    >
      <div className="flex items-start gap-3">
        <Avatar
          src={currentUser.avatarUrl}
          name={currentUser.displayName}
          size="md"
        />
        <div className="flex-1 min-w-0 space-y-3">
          <label htmlFor="composer-textarea" className="sr-only">
            Nội dung bài viết
          </label>
          <textarea
            id="composer-textarea"
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, 2000))}
            placeholder={`${currentUser.displayName} ơi, hôm nay bạn muốn chia sẻ điều gì?`}
            rows={3}
            maxLength={2000}
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-[15px] text-slate-900 placeholder:text-slate-500 resize-none focus:bg-white focus:border-[#0066D6] focus:outline-none focus:ring-2 focus:ring-[#0066D6]/20"
          />

          {/* Selected Mood or Image Preview */}
          {(mood || imageUrl) && (
            <div className="space-y-2.5">
              {mood && (
                <div className="flex items-center justify-between text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-2">
                  <span>
                    Cảm xúc hiện tại: <strong className="text-slate-900">{mood}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setMood('')}
                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label="Xóa cảm xúc"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}

              {imageUrl && (
                <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 max-h-64">
                  <img
                    src={imageUrl}
                    alt="Xem trước ảnh bài viết"
                    referrerPolicy="no-referrer"
                    className="w-full max-h-64 object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setImageUrl('')}
                    aria-label="Gỡ ảnh"
                    className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Media Picker Panel */}
          {showMediaPanel && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
              <label className="block text-xs font-semibold text-slate-700">
                Dán liên kết ảnh hoặc chọn ảnh mẫu
              </label>
              <input
                type="url"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value.slice(0, 500))}
                placeholder="https://..."
                maxLength={500}
                className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0066D6] focus:outline-none"
              />
              <div className="grid grid-cols-3 gap-2">
                {CURATED_GALLERY.map((item) => (
                  <button
                    key={item.url}
                    type="button"
                    onClick={() => setImageUrl(item.url)}
                    className="group relative rounded-lg overflow-hidden border border-slate-200 h-16 cursor-pointer"
                  >
                    <img
                      src={item.url}
                      alt={item.label}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                    />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Mood Panel */}
          {showMoodPanel && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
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
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {m}
                  </button>
                ))}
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
                  setShowMoodPanel(false);
                }}
                className="min-h-[40px] px-3 rounded-xl text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ImageIcon className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                <span>Ảnh</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowMoodPanel((v) => !v);
                  setShowMediaPanel(false);
                }}
                className="min-h-[40px] px-3 rounded-xl text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Smile className="w-4 h-4 text-amber-500" aria-hidden="true" />
                <span>Cảm xúc</span>
              </button>

              <select
                aria-label="Chủ đề bài viết"
                value={topic}
                onChange={(e) => setTopic(e.target.value as PostTopic)}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs sm:text-sm font-medium text-slate-700 focus:border-[#0066D6] focus:outline-none cursor-pointer"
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
                  setVisibility(e.target.value as 'public' | 'followers')
                }
                className="min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs sm:text-sm font-medium text-slate-700 focus:border-[#0066D6] focus:outline-none cursor-pointer"
              >
                <option value="public">Công khai</option>
                <option value="followers">Chỉ mình tôi</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={!text.trim() || submitting}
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
