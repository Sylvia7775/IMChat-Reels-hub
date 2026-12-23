import React, { useEffect, useMemo, useState } from 'react';
import { Film } from 'lucide-react';
import { parseExternalMediaUrl } from '../lib/externalMedia';

interface MediaThumbProps {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export const MediaThumb: React.FC<MediaThumbProps> = ({
  src,
  alt,
  className = '',
  fallbackLabel,
}) => {
  const [failed, setFailed] = useState(false);

  const resolvedSrc = useMemo(() => {
    if (!src) return '';
    const parsed = parseExternalMediaUrl(src);
    if (parsed && (parsed.provider === 'youtube' || parsed.provider === 'gdrive')) {
      return parsed.thumbnailUrl;
    }
    if (parsed && (parsed.provider === 'dropbox' || parsed.provider === 'direct_video')) {
      return '';
    }
    return src;
  }, [src]);

  useEffect(() => {
    setFailed(false);
  }, [resolvedSrc]);

  if (!resolvedSrc || failed) {
    return (
      <div
        className={`bg-gradient-to-br from-[#231433] via-[#151320] to-[#0D0D12] flex flex-col items-center justify-center text-white/60 p-3 select-none ${className}`}
        aria-label={alt}
      >
        <Film className="w-6 h-6 text-[#B656F5] mb-1.5" />
        {fallbackLabel && (
          <span className="text-xs font-medium text-center line-clamp-2 text-white/80">
            {fallbackLabel}
          </span>
        )}
      </div>
    );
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
};
