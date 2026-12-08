import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ExternalLink, Film } from 'lucide-react';

interface VideoPlayerProps {
  url: string;
  autoPlayInView?: boolean;
}

function parseYouTubeEmbed(
  rawUrl: string
): { videoId: string; isShorts: boolean } | null {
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
      return { videoId, isShorts };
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

function useShouldPlayInView(
  containerRef: React.RefObject<HTMLDivElement | null>,
  enabled: boolean
): boolean {
  const [inView, setInView] = useState(false);
  const [tabVisible, setTabVisible] = useState(() =>
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'
  );

  useEffect(() => {
    if (!enabled) {
      setInView(false);
      return;
    }

    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const viewportH = typeof window !== 'undefined' ? window.innerHeight : 800;
        const isTallVideo = entry.boundingClientRect.height > viewportH * 0.7;
        const playThreshold = isTallVideo ? 0.35 : 0.55;

        setInView((prev) => {
          if (!entry.isIntersecting || entry.intersectionRatio < 0.2) {
            return false;
          }
          if (entry.intersectionRatio >= playThreshold) {
            return true;
          }
          return prev;
        });
      },
      { threshold: [0, 0.2, 0.35, 0.55, 0.75] }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [containerRef, enabled]);

  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return;
    const handleVisibility = () => {
      setTabVisible(document.visibilityState !== 'hidden');
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [enabled]);

  return enabled && inView && tabVisible;
}

function YouTubeVideo({
  videoId,
  isShorts,
  autoPlayInView,
}: {
  videoId: string;
  isShorts: boolean;
  autoPlayInView: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const playerId = useId();
  const isReadyRef = useRef(false);
  const shouldPlay = useShouldPlayInView(containerRef, autoPlayInView);
  const shouldPlayRef = useRef(shouldPlay);
  shouldPlayRef.current = shouldPlay;

  const sendCommand = useCallback((func: 'playVideo' | 'pauseVideo') => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      JSON.stringify({ event: 'command', func, args: [] }),
      'https://www.youtube.com'
    );
  }, []);

  const registerListening = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      JSON.stringify({ event: 'listening', id: playerId }),
      'https://www.youtube.com'
    );
  }, [playerId]);

  useEffect(() => {
    if (!autoPlayInView) return;

    const handleMessage = (event: MessageEvent) => {
      if (
        event.origin !== 'https://www.youtube.com' &&
        event.origin !== 'https://www.youtube-nocookie.com'
      ) {
        return;
      }

      let data: Record<string, unknown> | null = null;
      if (typeof event.data === 'string') {
        try {
          data = JSON.parse(event.data) as Record<string, unknown>;
        } catch {
          return;
        }
      } else if (event.data && typeof event.data === 'object') {
        data = event.data as Record<string, unknown>;
      }
      if (!data) return;
      if (data.id && data.id !== playerId) return;

      if (data.event === 'onReady' || data.event === 'initialDelivery') {
        isReadyRef.current = true;
        sendCommand(shouldPlayRef.current ? 'playVideo' : 'pauseVideo');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [autoPlayInView, playerId, sendCommand]);

  useEffect(() => {
    if (!autoPlayInView) return;
    sendCommand(shouldPlay ? 'playVideo' : 'pauseVideo');
  }, [autoPlayInView, shouldPlay, sendCommand]);

  const handleLoad = () => {
    if (!autoPlayInView) return;
    registerListening();
    window.setTimeout(() => {
      registerListening();
      if (shouldPlayRef.current) {
        sendCommand('playVideo');
      }
    }, 250);
    window.setTimeout(() => {
      if (!isReadyRef.current) {
        registerListening();
      }
      if (shouldPlayRef.current) {
        sendCommand('playVideo');
      }
    }, 750);
  };

  const originParam =
    typeof window !== 'undefined'
      ? `&origin=${encodeURIComponent(window.location.origin)}`
      : '';
  const embedUrl = `https://www.youtube.com/embed/${videoId}?enablejsapi=1&mute=1&playsinline=1&rel=0${originParam}`;

  return (
    <div
      ref={containerRef}
      className={`rounded-xl overflow-hidden border border-slate-200/80 dark:border-slate-700 bg-black ${
        isShorts ? 'max-w-[300px] mx-auto aspect-[9/16]' : 'w-full aspect-video'
      }`}
    >
      <iframe
        ref={iframeRef}
        src={embedUrl}
        onLoad={handleLoad}
        title="Video nhúng YouTube"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
        className="w-full h-full border-0"
      />
    </div>
  );
}

function TikTokVideo({
  videoId,
  originalUrl,
  autoPlayInView,
}: {
  videoId: string;
  originalUrl: string;
  autoPlayInView: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const hasAutoMutedRef = useRef(false);
  const shouldPlay = useShouldPlayInView(containerRef, autoPlayInView);
  const shouldPlayRef = useRef(shouldPlay);
  shouldPlayRef.current = shouldPlay;

  const sendTikTokCommand = useCallback(
    (type: 'play' | 'pause' | 'mute') => {
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      win.postMessage(
        { 'x-tiktok-player': true, type },
        'https://www.tiktok.com'
      );
    },
    []
  );

  const syncPlayback = useCallback(
    (play: boolean) => {
      if (play) {
        if (!hasAutoMutedRef.current) {
          sendTikTokCommand('mute');
          hasAutoMutedRef.current = true;
        }
        sendTikTokCommand('play');
      } else {
        sendTikTokCommand('pause');
      }
    },
    [sendTikTokCommand]
  );

  useEffect(() => {
    if (!autoPlayInView) return;

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== 'https://www.tiktok.com') return;
      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data !== 'object') return;
      if (data['x-tiktok-player'] !== true) return;

      if (data.type === 'onPlayerReady') {
        syncPlayback(shouldPlayRef.current);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [autoPlayInView, syncPlayback]);

  useEffect(() => {
    if (!autoPlayInView) return;
    syncPlayback(shouldPlay);
  }, [autoPlayInView, shouldPlay, syncPlayback]);

  const handleLoad = () => {
    if (!autoPlayInView) return;
    window.setTimeout(() => {
      syncPlayback(shouldPlayRef.current);
    }, 300);
    window.setTimeout(() => {
      syncPlayback(shouldPlayRef.current);
    }, 850);
  };

  return (
    <div ref={containerRef} className="space-y-2">
      <div className="max-w-[340px] mx-auto rounded-xl overflow-hidden border border-slate-200/80 dark:border-slate-700 bg-black aspect-[9/16]">
        <iframe
          ref={iframeRef}
          src={`https://www.tiktok.com/player/v1/${videoId}?autoplay=0&loop=1&controls=1&progress_bar=1&play_button=1&volume_control=1&fullscreen_button=1&music_info=1&description=1`}
          onLoad={handleLoad}
          title="Video nhúng TikTok"
          allow="autoplay; encrypted-media; fullscreen"
          allowFullScreen
          className="w-full h-full border-0"
        />
      </div>
      <div className="text-center">
        <a
          href={originalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-[#0066D6] dark:hover:text-sky-400 inline-flex items-center gap-1"
        >
          <span>Mở trên TikTok</span>
          <ExternalLink className="w-3 h-3" aria-hidden="true" />
        </a>
      </div>
    </div>
  );
}

function DirectHtmlVideo({
  url,
  autoPlayInView,
  onError,
}: {
  url: string;
  autoPlayInView: boolean;
  onError: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const userPausedRef = useRef(false);
  const programmaticPauseRef = useRef(false);
  const shouldPlay = useShouldPlayInView(containerRef, autoPlayInView);
  const shouldPlayRef = useRef(shouldPlay);
  shouldPlayRef.current = shouldPlay;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (autoPlayInView) {
      video.defaultMuted = true;
      video.muted = true;
    }
  }, [autoPlayInView]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !autoPlayInView) return;

    if (shouldPlay) {
      if (!userPausedRef.current) {
        video.play().catch(() => {
          video.muted = true;
          video.play().catch(() => {});
        });
      }
    } else {
      userPausedRef.current = false;
      if (!video.paused) {
        programmaticPauseRef.current = true;
        video.pause();
      }
    }
  }, [autoPlayInView, shouldPlay]);

  return (
    <div
      ref={containerRef}
      className="rounded-xl overflow-hidden border border-slate-200/80 dark:border-slate-700 bg-black"
    >
      <video
        ref={videoRef}
        src={url}
        controls
        muted={autoPlayInView}
        playsInline
        preload="metadata"
        onPlay={() => {
          userPausedRef.current = false;
        }}
        onPause={() => {
          if (programmaticPauseRef.current) {
            programmaticPauseRef.current = false;
            return;
          }
          if (shouldPlayRef.current) {
            userPausedRef.current = true;
          }
        }}
        onError={onError}
        className="w-full max-h-[460px] mx-auto"
      />
    </div>
  );
}

export function VideoPlayer({ url, autoPlayInView = true }: VideoPlayerProps) {
  const [videoFailed, setVideoFailed] = useState(false);
  const trimmed = url.trim();
  if (!trimmed) return null;

  const yt = parseYouTubeEmbed(trimmed);
  if (yt) {
    return (
      <YouTubeVideo
        videoId={yt.videoId}
        isShorts={yt.isShorts}
        autoPlayInView={autoPlayInView}
      />
    );
  }

  const tiktok = parseTikTokUrl(trimmed);
  if (tiktok) {
    if (tiktok.videoId) {
      return (
        <TikTokVideo
          videoId={tiktok.videoId}
          originalUrl={tiktok.originalUrl}
          autoPlayInView={autoPlayInView}
        />
      );
    }

    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-lg bg-slate-900 dark:bg-slate-700 text-white flex items-center justify-center shrink-0">
            <Film className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Video TikTok đính kèm
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
              Link rút gọn TikTok (dán link đầy đủ có /video/... để phát trực tiếp)
            </div>
          </div>
        </div>
        <a
          href={tiktok.originalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[38px] px-3.5 rounded-lg bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
        >
          <span>Xem trên TikTok</span>
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      </div>
    );
  }

  if (videoFailed) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/70 p-4 flex items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
        <div className="flex items-center gap-2 min-w-0">
          <Film className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
          <span className="truncate">Không phát trực tiếp được liên kết video này</span>
        </div>
        <a
          href={trimmed}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 font-semibold text-[#0066D6] dark:text-sky-400 hover:underline inline-flex items-center gap-1"
        >
          <span>Mở liên kết</span>
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      </div>
    );
  }

  return (
    <DirectHtmlVideo
      url={trimmed}
      autoPlayInView={autoPlayInView}
      onError={() => setVideoFailed(true)}
    />
  );
}
