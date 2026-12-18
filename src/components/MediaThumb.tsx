import React, { useEffect, useState } from 'react';
import { Film } from 'lucide-react';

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

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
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
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
