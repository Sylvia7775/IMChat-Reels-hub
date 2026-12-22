import React, { useEffect, useState } from 'react';
import {
  Send,
  Smile,
  SmilePlus,
  Sticker,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import { CommentItem, formatCompactCount } from '../data/showcase';
import { AppSticker } from '../lib/stickers';
import { MediaThumb } from './MediaThumb';
import { StickerEmojiPicker } from './StickerEmojiPicker';

const QUICK_REACTIONS = ['❤️', '🔥', '💯', '😍', '😂', '👏'] as const;

type VoteValue = 'like' | 'dislike' | null;

interface CommentEngagementState {
  votes: Record<string, VoteValue>;
  myReactions: Record<string, string[]>;
  reactionCounts: Record<string, Record<string, number>>;
  repliesByParent: Record<string, CommentItem[]>;
  stickerComments: CommentItem[];
}

const EMPTY_STATE: CommentEngagementState = {
  votes: {},
  myReactions: {},
  reactionCounts: {},
  repliesByParent: {},
  stickerComments: [],
};

function getEngagementStorageKey(videoId: string): string {
  return `imchat_comment_engagement_v1_${videoId}`;
}

function loadEngagement(videoId: string): CommentEngagementState {
  try {
    const raw = localStorage.getItem(getEngagementStorageKey(videoId));
    if (!raw) return EMPTY_STATE;
    const parsed = JSON.parse(raw) as Partial<CommentEngagementState>;
    return {
      votes: parsed.votes || {},
      myReactions: parsed.myReactions || {},
      reactionCounts: parsed.reactionCounts || {},
      repliesByParent: parsed.repliesByParent || {},
      stickerComments: Array.isArray(parsed.stickerComments) ? parsed.stickerComments : [],
    };
  } catch {
    return EMPTY_STATE;
  }
}

function saveEngagement(videoId: string, state: CommentEngagementState): void {
  try {
    localStorage.setItem(getEngagementStorageKey(videoId), JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

interface CommentsPanelProps {
  videoId: string;
  comments: CommentItem[];
  currentUserName: string;
  currentUserHandle: string;
  currentUserAvatar?: string;
  commentText: string;
  onChangeCommentText: (val: string) => void;
  onSubmitComment: (e: React.FormEvent) => void;
  showWeedchatCheckbox?: boolean;
  commentAlsoWeedchat?: boolean;
  onToggleWeedchatCheckbox?: (checked: boolean) => void;
  onBeforeInteract?: () => boolean;
}

export const CommentsPanel: React.FC<CommentsPanelProps> = ({
  videoId,
  comments,
  currentUserName,
  currentUserHandle,
  currentUserAvatar,
  commentText,
  onChangeCommentText,
  onSubmitComment,
  showWeedchatCheckbox = false,
  commentAlsoWeedchat = false,
  onToggleWeedchatCheckbox,
  onBeforeInteract,
}) => {
  const [engagement, setEngagement] = useState<CommentEngagementState>(() =>
    loadEngagement(videoId)
  );
  const [openReactionId, setOpenReactionId] = useState<string | null>(null);
  const [replyTargetId, setReplyTargetId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [pickerOpenTab, setPickerOpenTab] = useState<'emojis' | 'stickers' | null>(null);

  useEffect(() => {
    setEngagement(loadEngagement(videoId));
    setOpenReactionId(null);
    setReplyTargetId(null);
    setReplyText('');
    setPickerOpenTab(null);
  }, [videoId]);

  const handleSendStickerComment = (sticker: AppSticker) => {
    if (onBeforeInteract && !onBeforeInteract()) return;
    const newComment: CommentItem = {
      id: `stk_c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      videoId,
      authorId: 'self',
      authorName: currentUserName || 'User',
      authorHandle: currentUserHandle || '',
      authorAvatar: currentUserAvatar,
      text: sticker.emoji || sticker.label || 'Sticker',
      sharedToWeedchat: false,
      createdAtLabel: 'Just now',
      likesCount: 0,
      dislikesCount: 0,
      reactions: {},
      stickerUrl: sticker.url,
      stickerLabel: sticker.label,
    };
    updateEngagement((prev) => ({
      ...prev,
      stickerComments: [newComment, ...(prev.stickerComments || [])],
    }));
    setPickerOpenTab(null);
  };

  const updateEngagement = (
    updater: (prev: CommentEngagementState) => CommentEngagementState
  ) => {
    setEngagement((prev) => {
      const next = updater(prev);
      saveEngagement(videoId, next);
      return next;
    });
  };

  const handleToggleVote = (commentId: string, vote: 'like' | 'dislike') => {
    if (onBeforeInteract && !onBeforeInteract()) return;
    updateEngagement((prev) => {
      const current = prev.votes[commentId] || null;
      return {
        ...prev,
        votes: {
          ...prev.votes,
          [commentId]: current === vote ? null : vote,
        },
      };
    });
  };

  const handleToggleReaction = (comment: CommentItem, emoji: string) => {
    if (onBeforeInteract && !onBeforeInteract()) return;
    updateEngagement((prev) => {
      const existingMine = prev.myReactions[comment.id] || [];
      const hasReacted = existingMine.includes(emoji);
      const baseCounts = {
        ...(comment.reactions || {}),
        ...(prev.reactionCounts[comment.id] || {}),
      };
      const prevCount = baseCounts[emoji] || 0;
      const nextCount = hasReacted ? Math.max(0, prevCount - 1) : prevCount + 1;

      const nextMine = hasReacted
        ? existingMine.filter((item) => item !== emoji)
        : [...existingMine, emoji];

      const nextCounts = { ...baseCounts };
      if (nextCount > 0) {
        nextCounts[emoji] = nextCount;
      } else {
        delete nextCounts[emoji];
      }

      return {
        ...prev,
        myReactions: {
          ...prev.myReactions,
          [comment.id]: nextMine,
        },
        reactionCounts: {
          ...prev.reactionCounts,
          [comment.id]: nextCounts,
        },
      };
    });
    setOpenReactionId(null);
  };

  const handleSubmitReply = (e: React.FormEvent, parentId: string) => {
    e.preventDefault();
    if (onBeforeInteract && !onBeforeInteract()) return;
    const trimmed = replyText.trim();
    if (!trimmed) return;

    const newReply: CommentItem = {
      id: `reply_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      videoId,
      authorId: 'self',
      authorName: currentUserName || 'User',
      authorHandle: currentUserHandle || '',
      authorAvatar: currentUserAvatar,
      text: trimmed,
      sharedToWeedchat: false,
      createdAtLabel: 'Just now',
      likesCount: 0,
      dislikesCount: 0,
      reactions: {},
    };

    updateEngagement((prev) => ({
      ...prev,
      repliesByParent: {
        ...prev.repliesByParent,
        [parentId]: [...(prev.repliesByParent[parentId] || []), newReply],
      },
    }));
    setReplyText('');
    setReplyTargetId(null);
  };

  const renderCommentItem = (comment: CommentItem, isReply = false) => {
    const myVote = engagement.votes[comment.id] || null;
    const likeCount = (comment.likesCount || 0) + (myVote === 'like' ? 1 : 0);
    const dislikeCount =
      (comment.dislikesCount || 0) + (myVote === 'dislike' ? 1 : 0);

    const mergedReactions: Record<string, number> = {
      ...(comment.reactions || {}),
      ...(engagement.reactionCounts[comment.id] || {}),
    };
    const myEmojis = engagement.myReactions[comment.id] || [];
    const activeReactionEntries = Object.entries(mergedReactions).filter(
      ([, count]) => count > 0
    );

    const mergedReplies: CommentItem[] = isReply
      ? []
      : [
          ...(comment.replies || []),
          ...(engagement.repliesByParent[comment.id] || []),
        ];

    return (
      <div key={comment.id} className={isReply ? 'pt-3' : 'py-3.5'}>
        <div className="flex items-start gap-3">
          <div
            className={`${
              isReply ? 'w-7 h-7' : 'w-9 h-9'
            } rounded-full overflow-hidden bg-white/10 ring-1 ring-white/10 shrink-0`}
          >
            <MediaThumb
              src={comment.authorAvatar || ''}
              alt={comment.authorName}
              fallbackLabel={comment.authorName}
              className="w-full h-full object-cover"
            />
          </div>

          <div className="flex-1 min-w-0 space-y-1">
            {/* Author Name + Timestamp matching screenshot */}
            <div className="leading-tight">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[13px] font-bold text-slate-900 dark:text-white">
                  {comment.authorName}
                </span>
                {comment.sharedToWeedchat && (
                  <span className="text-[10px] font-semibold text-[#9B1FE8] dark:text-[#D946EF]">
                    · imchat
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-white/45 mt-0.5">
                {comment.createdAtLabel}
              </p>
            </div>

            {/* Comment Body or Sticker */}
            {comment.stickerUrl ? (
              <img
                src={comment.stickerUrl}
                alt={comment.stickerLabel || 'Sticker'}
                className="w-24 h-24 object-contain pt-1"
              />
            ) : comment.stickerLabel ? (
              <span className="text-5xl leading-none inline-block pt-1 animate-[bounce_2.4s_ease-in-out_infinite]">
                {comment.text}
              </span>
            ) : (
              <p className="text-[13px] text-slate-800 dark:text-white/90 leading-relaxed break-words pt-0.5">
                {comment.text}
              </p>
            )}

            {/* Active Emoji Reactions */}
            {activeReactionEntries.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                {activeReactionEntries.map(([emoji, count]) => {
                  const selected = myEmojis.includes(emoji);
                  return (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => handleToggleReaction(comment, emoji)}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border transition-colors ${
                        selected
                          ? 'bg-[#9B1FE8]/20 border-[#D946EF]/60 text-[#9B1FE8] dark:text-white'
                          : 'bg-slate-100 dark:bg-white/[0.06] border-slate-200 dark:border-white/10 text-slate-700 dark:text-white/80 hover:bg-slate-200 dark:hover:bg-white/10'
                      }`}
                    >
                      <span>{emoji}</span>
                      <span className="tabular-nums">{formatCompactCount(count)}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Inline Action Row: Like | Dislike | Reply | React */}
            <div className="flex items-center gap-4 pt-1.5 relative">
              <button
                type="button"
                onClick={() => handleToggleVote(comment.id, 'like')}
                aria-label="Like comment"
                className={`inline-flex items-center gap-1.5 text-[11px] font-semibold transition-colors ${
                  myVote === 'like'
                    ? 'text-[#9B1FE8] dark:text-[#D946EF]'
                    : 'text-slate-500 dark:text-white/55 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <ThumbsUp
                  className={`w-3.5 h-3.5 ${
                    myVote === 'like' ? 'fill-current' : ''
                  }`}
                />
                <span className="tabular-nums">{formatCompactCount(likeCount)}</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleVote(comment.id, 'dislike')}
                aria-label="Dislike comment"
                className={`inline-flex items-center gap-1.5 text-[11px] font-semibold transition-colors ${
                  myVote === 'dislike'
                    ? 'text-rose-500 dark:text-rose-400'
                    : 'text-slate-500 dark:text-white/55 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <ThumbsDown
                  className={`w-3.5 h-3.5 ${
                    myVote === 'dislike' ? 'fill-current' : ''
                  }`}
                />
                <span className="tabular-nums">{formatCompactCount(dislikeCount)}</span>
              </button>

              {!isReply && (
                <button
                  type="button"
                  onClick={() => {
                    setReplyTargetId((prev) =>
                      prev === comment.id ? null : comment.id
                    );
                    setReplyText('');
                  }}
                  className={`text-[11px] font-semibold transition-colors ${
                    replyTargetId === comment.id
                      ? 'text-[#9B1FE8] dark:text-[#D946EF]'
                      : 'text-slate-500 dark:text-white/55 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Reply
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  setOpenReactionId((prev) =>
                    prev === comment.id ? null : comment.id
                  )
                }
                aria-label="Add reaction"
                className={`inline-flex items-center gap-1 text-[11px] font-semibold transition-colors ${
                  openReactionId === comment.id
                    ? 'text-[#9B1FE8] dark:text-[#D946EF]'
                    : 'text-slate-500 dark:text-white/55 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <SmilePlus className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Inline Quick Emoji Reaction Picker */}
            {openReactionId === comment.id && (
              <div className="inline-flex items-center gap-1 px-2.5 py-1.5 mt-1.5 rounded-full bg-white dark:bg-[#1D1A23] border border-slate-200 dark:border-white/15 shadow-lg">
                {QUICK_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => handleToggleReaction(comment, emoji)}
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-base transition-transform hover:scale-125 ${
                      myEmojis.includes(emoji)
                        ? 'bg-[#9B1FE8]/25 ring-1 ring-[#D946EF]/60'
                        : 'hover:bg-white/10'
                    }`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}

            {/* Inline Reply Composer */}
            {!isReply && replyTargetId === comment.id && (
              <form
                onSubmit={(e) => handleSubmitReply(e, comment.id)}
                className="flex items-center gap-2 pt-2"
              >
                <input
                  type="text"
                  autoFocus
                  maxLength={240}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={`Reply to ${comment.authorName}...`}
                  className="flex-1 min-w-0 px-3.5 py-2 rounded-full bg-slate-100 dark:bg-[#18161E] border border-slate-200 dark:border-white/12 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/40 focus:outline-none focus:border-[#9B1FE8]"
                />
                <button
                  type="submit"
                  disabled={!replyText.trim()}
                  aria-label="Send reply"
                  className="w-8 h-8 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white flex items-center justify-center shrink-0 disabled:opacity-40"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReplyTargetId(null);
                    setReplyText('');
                  }}
                  aria-label="Cancel reply"
                  className="w-8 h-8 rounded-full bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-white/70 flex items-center justify-center shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </form>
            )}

            {/* Nested Replies */}
            {mergedReplies.length > 0 && (
              <div className="pl-3 mt-2 border-l border-slate-200 dark:border-white/10 space-y-1">
                {mergedReplies.map((reply) => renderCommentItem(reply, true))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#0D0D12]">
      {/* Comments Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-white/10 shrink-0">
        <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white tracking-wide">
          Comments
        </h3>
      </div>

      {/* Comments Thread */}
      <div className="flex-1 overflow-y-auto px-4 divide-y divide-slate-200/80 dark:divide-white/8 no-scrollbar">
        {comments.length === 0 && (engagement.stickerComments?.length || 0) === 0 ? (
          <p className="text-xs text-slate-500 dark:text-white/50 text-center py-10">
            Be the first to comment on this reel.
          </p>
        ) : (
          <>
            {(engagement.stickerComments || []).map((c) => renderCommentItem(c))}
            {comments.map((c) => renderCommentItem(c))}
          </>
        )}
      </div>

      {/* Animated Emoji & App Sticker Picker */}
      {pickerOpenTab && (
        <StickerEmojiPicker
          initialTab={pickerOpenTab}
          onSelectEmoji={(emoji) => onChangeCommentText(`${commentText}${emoji}`)}
          onSelectSticker={handleSendStickerComment}
          onClose={() => setPickerOpenTab(null)}
        />
      )}

      {/* Bottom Sticky Comment Composer with Emoji & Sticker buttons */}
      <form
        onSubmit={onSubmitComment}
        className="p-3 border-t border-slate-200 dark:border-white/10 bg-white dark:bg-[#09090D] space-y-2 shrink-0"
      >
        {showWeedchatCheckbox && onToggleWeedchatCheckbox && (
          <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-white/70 cursor-pointer">
            <input
              type="checkbox"
              checked={commentAlsoWeedchat}
              onChange={(e) => onToggleWeedchatCheckbox(e.target.checked)}
              className="accent-[#9B1FE8]"
            />
            <span>Also post reply to WeedChat (imchat)</span>
          </label>
        )}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              setPickerOpenTab((prev) => (prev === 'emojis' ? null : 'emojis'))
            }
            aria-label="Open emojis"
            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
              pickerOpenTab === 'emojis'
                ? 'bg-[#9B1FE8] text-white'
                : 'bg-slate-100 dark:bg-[#16151C] text-slate-600 dark:text-white/75 hover:text-[#9B1FE8]'
            }`}
          >
            <Smile className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              setPickerOpenTab((prev) => (prev === 'stickers' ? null : 'stickers'))
            }
            aria-label="Open stickers"
            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
              pickerOpenTab === 'stickers'
                ? 'bg-[#9B1FE8] text-white'
                : 'bg-slate-100 dark:bg-[#16151C] text-slate-600 dark:text-white/75 hover:text-[#9B1FE8]'
            }`}
          >
            <Sticker className="w-4 h-4" />
          </button>
          <input
            type="text"
            maxLength={300}
            value={commentText}
            onChange={(e) => onChangeCommentText(e.target.value)}
            placeholder="Add a comment..."
            className="flex-1 min-w-0 px-3.5 py-2.5 rounded-full bg-slate-100 dark:bg-[#16151C] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/40 focus:outline-none focus:border-[#9B1FE8]"
          />
          <button
            type="submit"
            disabled={!commentText.trim()}
            aria-label="Post comment"
            className="w-10 h-10 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white flex items-center justify-center shrink-0 disabled:opacity-45 transition-colors"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
};
