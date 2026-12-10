import React from 'react';

interface FeedSkeletonProps {
  label?: string;
}

export function FeedSkeleton({
  label = 'Đang tải SocialApp...',
}: FeedSkeletonProps) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="min-h-screen bg-[#f0f2f5] dark:bg-slate-950"
    >
      <div className="h-14 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between">
        <div className="max-w-6xl w-full mx-auto flex items-center justify-between gap-6">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="w-24 h-5 rounded-md bg-slate-200 dark:bg-slate-800 animate-pulse" />
          </div>
          <div className="hidden md:flex items-center gap-5">
            <div className="w-16 h-4 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="w-14 h-4 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="w-16 h-4 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="w-20 h-4 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
          </div>
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="w-24 h-10 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="hidden lg:block lg:col-span-4 space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-full bg-slate-200 dark:bg-slate-800 animate-pulse shrink-0" />
              <div className="space-y-2 flex-1">
                <div className="h-4 w-3/4 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                <div className="h-3 w-1/2 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
              </div>
            </div>
            <div className="h-3 w-full rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <div className="h-8 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
              <div className="h-8 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
              <div className="h-8 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
            </div>
          </div>
        </aside>

        <div className="lg:col-span-8 space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 flex gap-3 overflow-hidden">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="w-24 h-32 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse shrink-0"
              />
            ))}
          </div>

          {[1, 2].map((card) => (
            <div
              key={card}
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-4"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-slate-200 dark:bg-slate-800 animate-pulse shrink-0" />
                <div className="space-y-1.5 flex-1">
                  <div className="h-4 w-40 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                  <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                </div>
              </div>
              <div className="space-y-2">
                <div className="h-3.5 w-full rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                <div className="h-3.5 w-5/6 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
              </div>
              <div className="h-52 w-full rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
            </div>
          ))}
        </div>
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}
