import React, { useState } from 'react';
import { useResolvedMediaUrl } from '../utils/mediaUpload';

interface ResolvedImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  fallback?: React.ReactNode;
}

export function ResolvedImage({
  src,
  alt,
  className = '',
  fallback = null,
}: ResolvedImageProps) {
  const resolvedSrc = useResolvedMediaUrl(src);
  const [failed, setFailed] = useState(false);

  if (!src) return null;

  if (failed) {
    return <>{fallback}</>;
  }

  if (!resolvedSrc) {
    return <div className={`bg-slate-200 ${className}`} aria-label={alt} />;
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
