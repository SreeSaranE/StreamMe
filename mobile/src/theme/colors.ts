export interface ThemeColors {
  bg: string;
  surface: string;
  hover: string;
  active: string;
  border: string;
  borderStrong: string;
  text: string;
  muted: string;
  invBg: string;
  invFg: string;
  danger: string;
  radius: number;
}

export const LIGHT_COLORS: ThemeColors = {
  bg: '#f7f7f7',
  surface: '#ffffff',
  hover: 'rgba(0, 0, 0, 0.04)',
  active: 'rgba(0, 0, 0, 0.08)',
  border: 'rgba(0, 0, 0, 0.1)',
  borderStrong: 'rgba(0, 0, 0, 0.24)',
  text: '#111111',
  muted: '#666666',
  invBg: '#111111',
  invFg: '#ffffff',
  danger: '#b91c1c',
  radius: 6,
};

export const DARK_COLORS: ThemeColors = {
  bg: '#0a0a0a',
  surface: '#121212',
  hover: 'rgba(255, 255, 255, 0.06)',
  active: 'rgba(255, 255, 255, 0.11)',
  border: 'rgba(255, 255, 255, 0.1)',
  borderStrong: 'rgba(255, 255, 255, 0.24)',
  text: '#f5f5f5',
  muted: '#888888',
  invBg: '#f5f5f5',
  invFg: '#0a0a0a',
  danger: '#f87171',
  radius: 6,
};

export function getThemeColors(resolvedTheme: 'light' | 'dark'): ThemeColors {
  return resolvedTheme === 'dark' ? DARK_COLORS : LIGHT_COLORS;
}
