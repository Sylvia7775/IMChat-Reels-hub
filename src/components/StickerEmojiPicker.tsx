import React, { useEffect, useState } from 'react';
import { Smile, Sticker, X } from 'lucide-react';
import { ANIMATED_EMOJIS, AppSticker, fetchAppStickers } from '../lib/stickers';

interface StickerEmojiPickerProps {
  initialTab?: 'emojis' | 'stickers';
  onSelectEmoji: (emoji: string) => void;
  onSelectSticker: (sticker: AppSticker) => void;
  onClose?: () => void;
  variant?: 'light' | 'auto';
}

export const StickerEmojiPicker: React.FC<StickerEmojiPickerProps> = ({
  initialTab = 'emojis',
  onSelectEmoji,
  onSelectSticker,
  onClose,
  variant = 'auto',
}) => {
  const [tab, setTab] = useState<'emojis' | 'stickers'>(initialTab);
  const [stickers, setStickers] = useState<AppSticker[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchAppStickers()
      .then((list) => {
        if (active) setStickers(list);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const surfaceClass =
    variant === 'light'
      ? 'bg-white border-t border-slate-200 text-slate-900'
      : 'bg-white dark:bg-[#14141B] border-t border-slate-200 dark:border-white/10 text-slate-900 dark:text-white';

  const tabIdleClass =
    variant === 'light'
      ? 'text-slate-500 hover:text-slate-900'
      : 'text-slate-500 dark:text-white/55 hover:text-slate-900 dark:hover:text-white';

  const tileClass =
    variant === 'light'
      ? 'bg-slate-50 hover:bg-purple-50 border border-slate-200/70'
      : 'bg-slate-50 dark:bg-[#1C1A24] hover:bg-purple-50 dark:hover:bg-[#9B1FE8]/20 border border-slate-200/70 dark:border-white/10';

  return (
    <div className={`shrink-0 ${surfaceClass} shadow-lg`}>
      {/* Header Tabs: Emojis | Stickers */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-slate-200/70 dark:border-white/10">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('emojis')}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              tab === 'emojis' ? 'bg-[#9B1FE8] text-white' : tabIdleClass
            }`}
          >
            <Smile className="w-3.5 h-3.5" />
            <span>Emojis</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('stickers')}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              tab === 'stickers' ? 'bg-[#9B1FE8] text-white' : tabIdleClass
            }`}
          >
            <Sticker className="w-3.5 h-3.5" />
            <span>Stickers</span>
          </button>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close picker"
            className="w-7 h-7 rounded-full hover:bg-slate-100 dark:hover:bg-white/10 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Picker Body */}
      <div className="p-2.5 max-h-48 overflow-y-auto no-scrollbar">
        {tab === 'emojis' ? (
          <div className="grid grid-cols-6 sm:grid-cols-8 gap-1.5">
            {ANIMATED_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => onSelectEmoji(emoji)}
                className="h-10 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-xl flex items-center justify-center transition-transform hover:scale-125 active:scale-95"
              >
                <span className="inline-block animate-[pulse_2.8s_ease-in-out_infinite]">
                  {emoji}
                </span>
              </button>
            ))}
          </div>
        ) : loading && stickers.length === 0 ? (
          <p className="text-xs text-center py-6 opacity-60">Loading stickers...</p>
        ) : (
          <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
            {stickers.map((stk) => (
              <button
                key={stk.id}
                type="button"
                onClick={() => onSelectSticker(stk)}
                title={stk.label}
                className={`rounded-2xl p-2 flex flex-col items-center justify-center gap-1 transition-transform hover:scale-105 active:scale-95 ${tileClass}`}
              >
                {stk.url ? (
                  <img
                    src={stk.url}
                    alt={stk.label}
                    className={`w-12 h-12 object-contain ${
                      stk.animated ? 'animate-[bounce_2.6s_ease-in-out_infinite]' : ''
                    }`}
                  />
                ) : (
                  <span className="text-3xl leading-none inline-block animate-[bounce_2.2s_ease-in-out_infinite]">
                    {stk.emoji || '✨'}
                  </span>
                )}
                <span className="text-[10px] font-semibold truncate w-full text-center opacity-75">
                  {stk.label}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
