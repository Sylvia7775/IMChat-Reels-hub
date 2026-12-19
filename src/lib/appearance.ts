export type AppearanceColorId =
  | 'imchat'
  | 'sunset'
  | 'emerald'
  | 'cobalt'
  | 'amber'
  | 'crimson'
  | 'electric'
  | 'fuchsia';

export interface AppearanceColorOption {
  id: AppearanceColorId;
  label: string;
  badgeLabel: string;
  accent: string;
  accentHover: string;
  gradientFrom: string;
  gradientVia: string;
  gradientTo: string;
  swatchStyle: string;
}

export const APPEARANCE_STORAGE_KEY = 'imchat_app_appearance_color_v1';

export const APPEARANCE_COLORS: AppearanceColorOption[] = [
  {
    id: 'imchat',
    label: 'IMChat',
    badgeLabel: 'IMChat Purple',
    accent: '#8B2CF5',
    accentHover: '#9B1FE8',
    gradientFrom: '#6B21A8',
    gradientVia: '#8B2FA8',
    gradientTo: '#A855C8',
    swatchStyle: 'linear-gradient(135deg, #7C3AED 0%, #8B2CF5 100%)',
  },
  {
    id: 'sunset',
    label: 'Sunset',
    badgeLabel: 'Sunset Glow',
    accent: '#EC4899',
    accentHover: '#F43F5E',
    gradientFrom: '#FB7185',
    gradientVia: '#EC4899',
    gradientTo: '#FDE047',
    swatchStyle: 'linear-gradient(135deg, #FDE047 0%, #FB7185 52%, #EC4899 100%)',
  },
  {
    id: 'emerald',
    label: 'Emerald',
    badgeLabel: 'Emerald Pulse',
    accent: '#10B981',
    accentHover: '#059669',
    gradientFrom: '#047857',
    gradientVia: '#10B981',
    gradientTo: '#34D399',
    swatchStyle: 'linear-gradient(135deg, #10B981 0%, #059669 100%)',
  },
  {
    id: 'cobalt',
    label: 'Cobalt',
    badgeLabel: 'Cobalt Blue',
    accent: '#2563EB',
    accentHover: '#1D4ED8',
    gradientFrom: '#1E40AF',
    gradientVia: '#2563EB',
    gradientTo: '#60A5FA',
    swatchStyle: 'linear-gradient(135deg, #3B82F6 0%, #2563EB 100%)',
  },
  {
    id: 'amber',
    label: 'Amber',
    badgeLabel: 'Amber Warm',
    accent: '#F59E0B',
    accentHover: '#D97706',
    gradientFrom: '#B45309',
    gradientVia: '#F59E0B',
    gradientTo: '#FCD34D',
    swatchStyle: 'linear-gradient(135deg, #FBBF24 0%, #F59E0B 100%)',
  },
  {
    id: 'crimson',
    label: 'Crimson',
    badgeLabel: 'Crimson Glow',
    accent: '#EF4444',
    accentHover: '#DC2626',
    gradientFrom: '#B91C1C',
    gradientVia: '#EF4444',
    gradientTo: '#F87171',
    swatchStyle: 'linear-gradient(135deg, #F87171 0%, #DC2626 100%)',
  },
  {
    id: 'electric',
    label: 'Electric',
    badgeLabel: 'Electric Cyan',
    accent: '#06B6D4',
    accentHover: '#0891B2',
    gradientFrom: '#0E7490',
    gradientVia: '#06B6D4',
    gradientTo: '#22D3EE',
    swatchStyle: 'linear-gradient(135deg, #22D3EE 0%, #0891B2 100%)',
  },
  {
    id: 'fuchsia',
    label: 'Fuchsia',
    badgeLabel: 'Fuchsia Pop',
    accent: '#D946EF',
    accentHover: '#C026D3',
    gradientFrom: '#A21CAF',
    gradientVia: '#D946EF',
    gradientTo: '#F0ABFC',
    swatchStyle: 'linear-gradient(135deg, #E879F9 0%, #C026D3 100%)',
  },
];

export function getAppearanceColor(id: string | null | undefined): AppearanceColorOption {
  return APPEARANCE_COLORS.find((c) => c.id === id) || APPEARANCE_COLORS[0];
}

export function loadSavedAppearanceColor(): AppearanceColorId {
  try {
    const raw = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (APPEARANCE_COLORS.some((c) => c.id === raw)) {
      return raw as AppearanceColorId;
    }
  } catch {
    // ignore storage errors
  }
  return 'imchat';
}

export function applyAppearanceColor(id: AppearanceColorId): AppearanceColorOption {
  const option = getAppearanceColor(id);
  const root = document.documentElement;
  root.style.setProperty('--app-accent', option.accent);
  root.style.setProperty('--app-accent-hover', option.accentHover);
  root.style.setProperty('--app-gradient-from', option.gradientFrom);
  root.style.setProperty('--app-gradient-via', option.gradientVia);
  root.style.setProperty('--app-gradient-to', option.gradientTo);
  root.dataset.appearance = option.id;
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, option.id);
  } catch {
    // ignore storage errors
  }
  return option;
}
