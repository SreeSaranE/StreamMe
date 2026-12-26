interface TypographyConfig {
  family: string;
  fallback: string;
  weights: {
    regular: number;
    medium: number;
    semibold: number;
    bold: number;
  };
}

/**
 * Single source of truth for the app's font family and weights.
 * Update the family or weights here to change them everywhere.
 */
export const FONT_CONFIG: TypographyConfig = {
  family: 'Inter',
  fallback: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  weights: {
    regular: 400,
    medium: 500,
    semibold: 600,
    bold: 700,
  },
};

export function buildGoogleFontsUrl(config: TypographyConfig = FONT_CONFIG): string {
  const family = encodeURIComponent(config.family.trim()).replace(/%20/g, '+');
  const weights = [...new Set(Object.values(config.weights))]
    .sort((a, b) => a - b)
    .join(';');
  return `https://fonts.googleapis.com/css2?family=${family}:wght@${weights}&display=swap`;
}

export function applyTypographyToDom(config: TypographyConfig = FONT_CONFIG): void {
  const root = document.documentElement;
  root.style.setProperty('--font-sans', `"${config.family}", ${config.fallback}`);
  root.style.setProperty('--fw-regular', String(config.weights.regular));
  root.style.setProperty('--fw-medium', String(config.weights.medium));
  root.style.setProperty('--fw-semibold', String(config.weights.semibold));
  root.style.setProperty('--fw-bold', String(config.weights.bold));
}
