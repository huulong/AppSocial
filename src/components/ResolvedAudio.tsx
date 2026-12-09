import React from 'react';
import { Mic } from 'lucide-react';
import { useResolvedMediaUrl } from '../utils/mediaUpload';

interface ResolvedAudioProps {
  src: string;
  isMine?: boolean;
}

export function ResolvedAudio({ src, isMine = false }: ResolvedAudioProps) {
  const resolved = useResolvedMediaUrl(src);

  if (!resolved) {
    return (
      <div
        className={`flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs ${
          isMine
            ? 'bg-white/15 text-white/90'
            : 'bg-slate-100 dark:bg-slate-700/70 text-slate-500 dark:text-slate-300'
        }`}
      >
        <Mic className="w-3.5 h-3.5 animate-pulse" aria-hidden="true" />
        <span>Đang tải tin nhắn thoại...</span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 min-w-[210px] sm:min-w-[240px]">
      <audio
        controls
        preload="metadata"
        src={resolved}
        className="h-9 w-full max-w-[260px]"
      />
    </div>
  );
}
