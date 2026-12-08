import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { canPromptInstall, isIOS, isInstalled, promptInstall } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || (!canPromptInstall && !isIOS)) {
    return null;
  }

  const handleClick = async () => {
    if (canPromptInstall) {
      await promptInstall();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={
          compact
            ? 'min-h-[40px] px-3 rounded-xl bg-[#0066D6]/10 dark:bg-sky-500/15 hover:bg-[#0066D6]/15 dark:hover:bg-sky-500/25 text-[#0066D6] dark:text-sky-400 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0'
            : 'w-full min-h-[42px] px-4 rounded-xl bg-[#0066D6]/10 dark:bg-sky-500/15 hover:bg-[#0066D6]/15 dark:hover:bg-sky-500/25 text-[#0066D6] dark:text-sky-400 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors'
        }
      >
        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Cài đặt SocialApp</span>
      </button>

      {showIOSGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Hướng dẫn cài đặt ứng dụng trên iOS"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-sm w-full p-5 space-y-4 border border-slate-200 dark:border-slate-700 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                Cài đặt SocialApp trên iPhone/iPad
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Đóng"
                className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <ol className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
              <li className="flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#0066D6]/10 dark:bg-sky-500/20 text-[#0066D6] dark:text-sky-400 font-bold text-xs flex items-center justify-center shrink-0">
                  1
                </span>
                <span>
                  Chạm biểu tượng{' '}
                  <Share className="w-4 h-4 inline text-[#0066D6] dark:text-sky-400 mx-0.5" aria-hidden="true" />{' '}
                  <strong>Chia sẻ</strong> trên thanh công cụ Safari.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#0066D6]/10 dark:bg-sky-500/20 text-[#0066D6] dark:text-sky-400 font-bold text-xs flex items-center justify-center shrink-0">
                  2
                </span>
                <span>
                  Cuộn xuống và chọn <strong>Thêm vào MH chính</strong> (Add to Home Screen).
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#0066D6]/10 dark:bg-sky-500/20 text-[#0066D6] dark:text-sky-400 font-bold text-xs flex items-center justify-center shrink-0">
                  3
                </span>
                <span>
                  Nhấn <strong>Thêm</strong> ở góc trên bên phải để sử dụng như ứng dụng riêng.
                </span>
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[42px] rounded-xl bg-[#0066D6] hover:bg-[#0055B8] text-white text-sm font-semibold cursor-pointer"
            >
              Đã hiểu
            </button>
          </div>
        </div>
      )}
    </>
  );
}
