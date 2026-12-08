import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export function OfflineIndicator() {
  const [offline, setOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    const goOffline = () => setOffline(true);
    const goOnline = () => setOffline(false);

    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  if (!offline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-16 md:bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:w-auto z-40 rounded-xl bg-amber-950/95 text-amber-100 border border-amber-700/70 px-4 py-2.5 text-xs font-medium flex items-center gap-2 shadow-lg"
    >
      <WifiOff className="w-4 h-4 shrink-0 text-amber-300" aria-hidden="true" />
      <span>Mất kết nối mạng · Dữ liệu mới sẽ tự đồng bộ khi có mạng</span>
    </div>
  );
}
