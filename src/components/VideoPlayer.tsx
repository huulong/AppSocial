import React, { useState } from 'react';
import { ExternalLink, Film } from 'lucide-react';

interface VideoPlayerProps {
  url: string;
}

function parseYouTubeEmbed(
  rawUrl: string
): { embedUrl: string; isShorts: boolean } | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();

    let videoId = '';
    let isShorts = false;

    if (host === 'youtu.be') {
      videoId = parsed.pathname.split('/').filter(Boolean)[0] || '';
    } else if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      if (parsed.pathname.startsWith('/watch')) {
        videoId = parsed.searchParams.get('v') || '';
      } else if (parsed.pathname.startsWith('/shorts/')) {
        videoId = parsed.pathname.split('/')[2] || '';
        isShorts = true;
      } else if (parsed.pathname.startsWith('/embed/')) {
        videoId = parsed.pathname.split('/')[2] || '';
      }
    }

    if (videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      return {
        embedUrl: `https://www.youtube.com/embed/${videoId}`,
        isShorts,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function parseTikTokUrl(
  rawUrl: string
): { videoId: string | null; originalUrl: string } | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (
      host !== 'tiktok.com' &&
      host !== 'm.tiktok.com' &&
      host !== 'vt.tiktok.com' &&
      host !== 'vm.tiktok.com'
    ) {
      return null;
    }

    const match = parsed.pathname.match(/\/video\/(\d{10,25})/);
    if (match?.[1]) {
      return { videoId: match[1], originalUrl: parsed.toString() };
    }
    return { videoId: null, originalUrl: parsed.toString() };
  } catch {
    return null;
  }
}

export function VideoPlayer({ url }: VideoPlayerProps) {
  const [videoFailed, setVideoFailed] = useState(false);
  const trimmed = url.trim();
  if (!trimmed) return null;

  const yt = parseYouTubeEmbed(trimmed);
  if (yt) {
    return (
      <div
        className={`rounded-xl overflow-hidden border border-slate-200/80 bg-black ${
          yt.isShorts ? 'max-w-[300px] mx-auto aspect-[9/16]' : 'w-full aspect-video'
        }`}
      >
        <iframe
          src={yt.embedUrl}
          title="Video nhúng YouTube"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          className="w-full h-full border-0"
        />
      </div>
    );
  }

  const tiktok = parseTikTokUrl(trimmed);
  if (tiktok) {
    if (tiktok.videoId) {
      return (
        <div className="space-y-2">
          <div className="max-w-[340px] mx-auto rounded-xl overflow-hidden border border-slate-200/80 bg-black aspect-[9/16]">
            <iframe
              src={`https://www.tiktok.com/embed/v2/${tiktok.videoId}`}
              title="Video nhúng TikTok"
              allow="encrypted-media; fullscreen"
              allowFullScreen
              className="w-full h-full border-0"
            />
          </div>
          <div className="text-center">
            <a
              href={tiktok.originalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-medium text-slate-500 hover:text-[#0066D6] inline-flex items-center gap-1"
            >
              <span>Mở trên TikTok</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          </div>
        </div>
      );
    }

    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Film className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900">
              Video TikTok đính kèm
            </div>
            <div className="text-xs text-slate-500 truncate">
              Link rút gọn TikTok (dán link đầy đủ có /video/... để phát trực tiếp)
            </div>
          </div>
        </div>
        <a
          href={tiktok.originalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[38px] px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
        >
          <span>Xem trên TikTok</span>
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      </div>
    );
  }

  if (videoFailed) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-100 p-4 flex items-center justify-between gap-3 text-xs text-slate-600">
        <div className="flex items-center gap-2 min-w-0">
          <Film className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
          <span className="truncate">Không phát trực tiếp được liên kết video này</span>
        </div>
        <a
          href={trimmed}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 font-semibold text-[#0066D6] hover:underline inline-flex items-center gap-1"
        >
          <span>Mở liên kết</span>
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      </div>
    );
  }

  return (
    <div className="rounded-xl overflow-hidden border border-slate-200/80 bg-black">
      <video
        src={trimmed}
        controls
        playsInline
        preload="metadata"
        onError={() => setVideoFailed(true)}
        className="w-full max-h-[460px] mx-auto"
      />
    </div>
  );
}
