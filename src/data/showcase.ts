export interface CreatorItem {
  uid: string;
  handle: string;
  displayName: string;
  category: string;
  bio: string;
  avatarUrl: string;
  coverUrl: string;
  email?: string;
  location?: string;
  zipCode?: string;
  followersCount: number;
  followingCount: number;
  likesCount: number;
  isLive?: boolean;
  liveViewers?: number;
}

export interface VideoItem {
  id: string;
  authorId: string;
  authorHandle: string;
  authorName: string;
  authorAvatar: string;
  title: string;
  caption: string;
  mediaUrl: string;
  thumbnailUrl?: string;
  visibility?: 'public' | 'followers' | 'private';
  mediaType: 'video' | 'photo' | 'text';
  postMode: 'post' | 'story' | 'template';
  soundTitle: string;
  durationLabel: string;
  effectName: string;
  isPublic: boolean;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  isLive?: boolean;
  liveViewers?: number;
  category: string;
  isShowcase?: boolean;
}

export interface CommentItem {
  id: string;
  videoId: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  authorAvatar?: string;
  text: string;
  sharedToWeedchat: boolean;
  createdAtLabel: string;
  likesCount?: number;
  dislikesCount?: number;
  reactions?: Record<string, number>;
  replies?: CommentItem[];
  stickerUrl?: string;
  stickerLabel?: string;
}

export const SHOWCASE_CREATORS: CreatorItem[] = [
  {
    uid: 'creator_jenny_wilson',
    handle: '@jenny_wilson',
    displayName: 'Jenny Wilson',
    category: 'Beauty & Wellness',
    bio: 'Actress & Singer · Festival looks, backstage moments, and daily glow routines.',
    avatarUrl: '/src/assets/images/creator_jenny_festival_1797511360912.jpg',
    coverUrl: '/src/assets/images/creator_jenny_festival_1797511360912.jpg',
    followersCount: 2400000,
    followingCount: 648,
    likesCount: 648000,
  },
  {
    uid: 'creator_lisa_blackp',
    handle: '@lisa_blackp',
    displayName: 'Lisa',
    category: 'Live Music',
    bio: 'Live stage vocals, midnight encores, and tour rehearsals.',
    avatarUrl: '/src/assets/images/creator_lisa_live_1797511359527.jpg',
    coverUrl: '/src/assets/images/creator_lisa_live_1797511359527.jpg',
    followersCount: 3400000,
    followingCount: 312,
    likesCount: 920000,
    isLive: true,
    liveViewers: 2300,
  },
  {
    uid: 'creator_milan',
    handle: '@milan',
    displayName: 'Milan',
    category: 'Street & Style',
    bio: 'Dusk alley lookbooks, film presets, and night walks.',
    avatarUrl: '/src/assets/images/creator_milan_street_1797511360093.jpg',
    coverUrl: '/src/assets/images/creator_milan_street_1797511360093.jpg',
    followersCount: 3400000,
    followingCount: 410,
    likesCount: 780000,
  },
  {
    uid: 'creator_rose',
    handle: '@rose',
    displayName: 'Rose',
    category: 'Lifestyle',
    bio: 'Celebration reels, travel diaries, and golden hour frames.',
    avatarUrl: '/src/assets/images/creator_friends_studio_1797511360596.jpg',
    coverUrl: '/src/assets/images/creator_friends_studio_1797511360596.jpg',
    followersCount: 3400000,
    followingCount: 522,
    likesCount: 810000,
  },
  {
    uid: 'creator_leslie',
    handle: '@leslie',
    displayName: 'Leslie',
    category: 'Choreography',
    bio: 'Contemporary movement, studio lighting tests, and rhythm studies.',
    avatarUrl: '/src/assets/images/creator_leslie_dance_1797511360036.jpg',
    coverUrl: '/src/assets/images/creator_leslie_dance_1797511360036.jpg',
    followersCount: 3400000,
    followingCount: 185,
    likesCount: 640000,
  },
  {
    uid: 'creator_flores',
    handle: '@flores',
    displayName: 'Flores',
    category: 'DJ & Vinyl',
    bio: 'Late-night vinyl sets, analog synth grooves, and beat breakdowns.',
    avatarUrl: '/src/assets/images/creator_flores_vinyl_1797511360906.jpg',
    coverUrl: '/src/assets/images/creator_flores_vinyl_1797511360906.jpg',
    followersCount: 3400000,
    followingCount: 294,
    likesCount: 530000,
  },
  {
    uid: 'creator_lily',
    handle: '@lily',
    displayName: 'Lily',
    category: 'Parties & Events',
    bio: 'Behind the scenes with friends and weekend city nights.',
    avatarUrl: '/src/assets/images/creator_friends_studio_1797511360596.jpg',
    coverUrl: '/src/assets/images/creator_friends_studio_1797511360596.jpg',
    followersCount: 3400000,
    followingCount: 390,
    likesCount: 412000,
  },
  {
    uid: 'creator_jennifer',
    handle: '@jennifer',
    displayName: 'Jennifer',
    category: 'Fashion',
    bio: 'Urban essentials, vintage denim, and night markets.',
    avatarUrl: '/src/assets/images/creator_milan_street_1797511360093.jpg',
    coverUrl: '/src/assets/images/creator_milan_street_1797511360093.jpg',
    followersCount: 3400000,
    followingCount: 470,
    likesCount: 498000,
  },
];

export const SHOWCASE_VIDEOS: VideoItem[] = [
  {
    id: 'reel_jenny_festival',
    authorId: 'creator_jenny_wilson',
    authorHandle: '@jenny_wilson',
    authorName: 'Jenny Wilson',
    authorAvatar: '/src/assets/images/creator_jenny_festival_1797511360912.jpg',
    title: 'Golden Carnival Lights',
    caption: 'Backstage at the midnight carnival with golden lights and glitter paint.',
    mediaUrl: '/src/assets/images/creator_jenny_festival_1797511360912.jpg',
    mediaType: 'photo',
    postMode: 'post',
    soundTitle: 'Carnival Glow · Jenny Wilson',
    durationLabel: '0:15',
    effectName: 'Warm Gold',
    isPublic: true,
    likesCount: 142800,
    commentsCount: 1840,
    sharesCount: 4120,
    category: 'Beauty & Wellness',
    isShowcase: true,
  },
  {
    id: 'reel_lisa_live',
    authorId: 'creator_lisa_blackp',
    authorHandle: '@lisa_blackp',
    authorName: 'Lisa',
    authorAvatar: '/src/assets/images/creator_lisa_live_1797511359527.jpg',
    title: 'Midnight Encore Live',
    caption: 'Live from the main stage — drop your favorite song in WeedChat right now.',
    mediaUrl: '/src/assets/images/creator_lisa_live_1797511359527.jpg',
    mediaType: 'photo',
    postMode: 'post',
    soundTitle: 'Midnight Encore (Live Audio)',
    durationLabel: 'LIVE',
    effectName: 'Violet Stage',
    isPublic: true,
    likesCount: 289400,
    commentsCount: 6420,
    sharesCount: 9310,
    isLive: true,
    liveViewers: 2300,
    category: 'Live Music',
    isShowcase: true,
  },
  {
    id: 'reel_rose_confetti',
    authorId: 'creator_rose',
    authorHandle: '@rose',
    authorName: 'Rose',
    authorAvatar: '/src/assets/images/creator_friends_studio_1797511360596.jpg',
    title: 'Confetti & Late Laughs',
    caption: 'Countdown celebration clip with the crew — swipe for the full 60s cut.',
    mediaUrl: '/src/assets/images/creator_friends_studio_1797511360596.jpg',
    mediaType: 'photo',
    postMode: 'post',
    soundTitle: 'Golden Confetti · Rose',
    durationLabel: '0:60',
    effectName: 'Natural',
    isPublic: true,
    likesCount: 98300,
    commentsCount: 912,
    sharesCount: 2150,
    category: 'Lifestyle',
    isShowcase: true,
  },
  {
    id: 'reel_leslie_dance',
    authorId: 'creator_leslie',
    authorHandle: '@leslie',
    authorName: 'Leslie',
    authorAvatar: '/src/assets/images/creator_leslie_dance_1797511360036.jpg',
    title: 'Violet Rim Choreography',
    caption: 'One-take studio jump sequence timed to the synth drop.',
    mediaUrl: '/src/assets/images/creator_leslie_dance_1797511360036.jpg',
    mediaType: 'photo',
    postMode: 'post',
    soundTitle: 'Violet Pulse · Studio Beat',
    durationLabel: '0:15',
    effectName: 'Violet Stage',
    isPublic: true,
    likesCount: 176200,
    commentsCount: 2310,
    sharesCount: 5490,
    category: 'Choreography',
    isShowcase: true,
  },
  {
    id: 'reel_milan_alley',
    authorId: 'creator_milan',
    authorHandle: '@milan',
    authorName: 'Milan',
    authorAvatar: '/src/assets/images/creator_milan_street_1797511360093.jpg',
    title: 'Dusk Alley Lookbook',
    caption: 'Rain-slicked reflections and olive utility layers at twilight.',
    mediaUrl: '/src/assets/images/creator_milan_street_1797511360093.jpg',
    mediaType: 'photo',
    postMode: 'post',
    soundTitle: 'Dusk Alley · Lo-Fi Mix',
    durationLabel: '0:15',
    effectName: 'Film Noir',
    isPublic: true,
    likesCount: 84100,
    commentsCount: 740,
    sharesCount: 1890,
    category: 'Street & Style',
    isShowcase: true,
  },
  {
    id: 'reel_flores_vinyl',
    authorId: 'creator_flores',
    authorHandle: '@flores',
    authorName: 'Flores',
    authorAvatar: '/src/assets/images/creator_flores_vinyl_1797511360906.jpg',
    title: 'Vinyl Nights 118 BPM',
    caption: 'Blending two warm house pressings live from the studio desk.',
    mediaUrl: '/src/assets/images/creator_flores_vinyl_1797511360906.jpg',
    mediaType: 'photo',
    postMode: 'post',
    soundTitle: 'Vinyl Nights · Flores',
    durationLabel: '0:60',
    effectName: 'Warm Gold',
    isPublic: true,
    likesCount: 112500,
    commentsCount: 1420,
    sharesCount: 3200,
    category: 'DJ & Vinyl',
    isShowcase: true,
  },
];

export const INITIAL_COMMENTS: Record<string, CommentItem[]> = {
  reel_jenny_festival: [
    {
      id: 'c_1',
      videoId: 'reel_jenny_festival',
      authorId: 'creator_rose',
      authorName: 'Rose',
      authorHandle: '@rose',
      authorAvatar: '/src/assets/images/creator_friends_studio_1797511360596.jpg',
      text: 'The lighting on this clip is unreal!',
      sharedToWeedchat: true,
      createdAtLabel: '30 mins ago',
      likesCount: 312,
      dislikesCount: 4,
      reactions: { '❤️': 18, '🔥': 9 },
      replies: [
        {
          id: 'c_1_r1',
          videoId: 'reel_jenny_festival',
          authorId: 'creator_jenny_wilson',
          authorName: 'Jenny Wilson',
          authorHandle: '@jenny_wilson',
          authorAvatar: '/src/assets/images/creator_jenny_festival_1797511360912.jpg',
          text: 'Thank you so much! Golden hour hit right on time.',
          sharedToWeedchat: false,
          createdAtLabel: '12 mins ago',
          likesCount: 64,
          dislikesCount: 0,
          reactions: { '😍': 6 },
        },
      ],
    },
    {
      id: 'c_2',
      videoId: 'reel_jenny_festival',
      authorId: 'creator_milan',
      authorName: 'Milan',
      authorHandle: '@milan',
      authorAvatar: '/src/assets/images/creator_milan_street_1797511360093.jpg',
      text: 'Shared this straight to our WeedChat #general room.',
      sharedToWeedchat: true,
      createdAtLabel: '5 mins ago',
      likesCount: 84,
      dislikesCount: 1,
      reactions: { '💯': 7 },
    },
  ],
  reel_lisa_live: [
    {
      id: 'c_3',
      videoId: 'reel_lisa_live',
      authorId: 'creator_jenny_wilson',
      authorName: 'Jenny Wilson',
      authorHandle: '@jenny_wilson',
      authorAvatar: '/src/assets/images/creator_jenny_festival_1797511360912.jpg',
      text: 'Vocals sounding crystal clear tonight!',
      sharedToWeedchat: false,
      createdAtLabel: '1 min ago',
      likesCount: 240,
      dislikesCount: 2,
      reactions: { '🔥': 14, '👏': 8 },
    },
  ],
  reel_milan_street: [
    {
      id: 'c_4',
      videoId: 'reel_milan_street',
      authorId: 'creator_rose',
      authorName: 'Rose',
      authorHandle: '@rose',
      authorAvatar: '/src/assets/images/creator_friends_studio_1797511360596.jpg',
      text: 'Rain-slicked alley frames and that utility jacket are pure perfection.',
      sharedToWeedchat: false,
      createdAtLabel: '30 mins ago',
      likesCount: 3000,
      dislikesCount: 12,
      reactions: { '🔥': 24, '❤️': 41, '💯': 11 },
    },
    {
      id: 'c_5',
      videoId: 'reel_milan_street',
      authorId: 'creator_flores',
      authorName: 'Flores',
      authorHandle: '@flores',
      authorAvatar: '/src/assets/images/creator_flores_vinyl_1797511360906.jpg',
      text: 'The lo-fi mix fits this night lookbook so smoothly.',
      sharedToWeedchat: false,
      createdAtLabel: '1 min ago',
      likesCount: 194,
      dislikesCount: 2,
      reactions: { '😍': 12 },
    },
  ],
};

export function formatCompactCount(count: number): string {
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (count >= 1_000) {
    return `${(count / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return String(count);
}
