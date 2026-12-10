import React, { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { AlertCircle, Globe, Heart, MessageSquare, ShieldCheck, Users } from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import { APP_OPERATOR, DEFAULT_COVER_IMAGE } from '../types/social';
import { LegalModal, LegalTab } from './LegalModal';
import { PWAInstallButton } from './PWAInstallButton';

export function AuthGate() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [heroError, setHeroError] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTab | null>(null);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('popup-closed-by-user')) {
        setError('Bạn đã đóng cửa sổ đăng nhập. Vui lòng thử lại.');
      } else if (msg.includes('popup-blocked')) {
        setError('Trình duyệt đang chặn cửa sổ bật lên. Hãy cho phép popup và thử lại.');
      } else {
        setError('Không thể đăng nhập bằng Google lúc này. Vui lòng thử lại.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f0f2f5] dark:bg-slate-950 flex items-center justify-center px-4 py-8 sm:py-12">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 overflow-hidden shadow-sm items-stretch">
        {/* Left Editorial Visual */}
        <div className="lg:col-span-7 relative min-h-[260px] lg:min-h-[540px] bg-slate-900 flex flex-col justify-end">
          {!heroError ? (
            <img
              src={DEFAULT_COVER_IMAGE}
              alt="Hoàng hôn sông Sài Gòn"
              referrerPolicy="no-referrer"
              onError={() => setHeroError(true)}
              className="absolute inset-0 w-full h-full object-cover"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-slate-800 via-blue-900 to-slate-950" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/15" />

          <div className="relative z-10 p-6 sm:p-10 text-white space-y-5">
            <div className="inline-flex items-center gap-2.5">
              <span className="w-10 h-10 rounded-xl bg-[#0066D6] flex items-center justify-center">
                <Globe className="w-5 h-5" aria-hidden="true" />
              </span>
              <span className="font-display text-2xl font-extrabold tracking-tight">
                SocialApp
              </span>
            </div>

            <h1 className="font-display text-2xl sm:text-4xl font-bold leading-tight text-balance max-w-xl">
              Kết nối bạn bè, chia sẻ khoảnh khắc và trò chuyện theo thời gian thực.
            </h1>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 text-sm text-white/90">
              <div className="flex items-center gap-2.5">
                <Heart className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
                <span>Bảng tin &amp; Khoảnh khắc 24h</span>
              </div>
              <div className="flex items-center gap-2.5">
                <MessageSquare className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
                <span>Nhắn tin 1-1 &amp; Nhóm</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Users className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>Theo dõi &amp; Lưu bài viết</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right Sign-In Column */}
        <div className="lg:col-span-5 p-6 sm:p-10 flex flex-col justify-center">
          <div className="max-w-sm w-full mx-auto space-y-6">
            <div>
              <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
                Tham gia SocialApp
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                Đăng nhập nhanh bằng tài khoản Google để đồng bộ hồ sơ, bài viết, thông báo và tin nhắn trên mọi thiết bị.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-3 text-sm font-medium text-rose-700 dark:text-rose-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="w-full min-h-[48px] rounded-xl bg-[#0066D6] hover:bg-[#0055B8] text-white font-semibold text-[15px] px-5 py-3 transition-colors flex items-center justify-center gap-3 disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066D6]"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                  />
                </svg>
                <span>{loading ? 'Đang kết nối...' : 'Đăng nhập với Google'}</span>
              </button>

              <PWAInstallButton />
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Email cá nhân của bạn được bảo vệ riêng tư; chỉ tên hiển thị và hồ sơ công khai xuất hiện trên cộng đồng.
                </span>
              </div>
              <p className="text-slate-600 dark:text-slate-300 pl-6.5">
                {APP_OPERATOR.role}:{' '}
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  {APP_OPERATOR.name}
                </strong>
              </p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-6.5 pt-1">
                <button
                  type="button"
                  onClick={() => setLegalTab('terms')}
                  className="hover:text-[#0066D6] dark:hover:text-sky-400 underline underline-offset-2 cursor-pointer"
                >
                  Điều khoản sử dụng
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setLegalTab('privacy')}
                  className="hover:text-[#0066D6] dark:hover:text-sky-400 underline underline-offset-2 cursor-pointer"
                >
                  Chính sách bảo mật
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setLegalTab('cookies')}
                  className="hover:text-[#0066D6] dark:hover:text-sky-400 underline underline-offset-2 cursor-pointer"
                >
                  Cookie &amp; Lưu trữ
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <LegalModal
        openTab={legalTab}
        onChangeTab={setLegalTab}
        onClose={() => setLegalTab(null)}
      />
    </div>
  );
}
