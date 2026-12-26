/** What a color is used for; the same color is darkened as a background and lightened as text. */
export type ColorRole = 'bg' | 'fg' | 'line';

function parse(value: string): [number, number, number, number] | null {
  const hex = /^#([\da-f]{3}|[\da-f]{6})([\da-f]{2})?$/i.exec(value.trim());
  if (hex) {
    const full = hex[1].length === 3 ? [...hex[1]].map((digit) => digit + digit).join('') : hex[1];
    const channel = (at: number) => Number.parseInt(full.slice(at, at + 2), 16);
    return [channel(0), channel(2), channel(4), hex[2] ? Number.parseInt(hex[2], 16) / 255 : 1];
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(value.trim());
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])] : null;
}

/**
 * The dark-mode counterpart of a light-mode color: light surfaces and borders turn dark, dark text turns
 * light, and everything else (brand fills, white text on them, translucent overlays) stays as designed.
 * Values that are not hex or rgb() are returned unchanged.
 */
export function darkColor(value: string, role: ColorRole): string {
  const rgba = parse(value);
  if (!rgba || rgba[3] < 0.9) return value;
  const [r, g, b] = rgba.map((channel) => channel / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  if (role === 'fg' ? lightness >= 0.6 : lightness <= 0.5) return value;

  const delta = max - min;
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
  let hue = 0;
  if (delta !== 0) {
    if (max === r) hue = ((g - b) / delta + 6) % 6;
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
  }
  const nextLightness = role === 'fg' ? 0.92 - lightness * 0.45
    // Dark mode surfaces stay dark grey, never near black.
    : role === 'bg' ? 0.16 + (1 - lightness) * 0.45
      : 0.28 + (1 - lightness) * 0.5;
  const nextSaturation = Math.min(1, saturation) * (role === 'fg' ? 0.8 : 0.35);

  const chroma = (1 - Math.abs(2 * nextLightness - 1)) * nextSaturation;
  const second = chroma * (1 - Math.abs((hue % 2) - 1));
  const sextant = [[chroma, second, 0], [second, chroma, 0], [0, chroma, second], [0, second, chroma], [second, 0, chroma], [chroma, 0, second]][Math.floor(hue) % 6];
  const offset = nextLightness - chroma / 2;
  return `#${sextant.map((channel) => Math.round((channel + offset) * 255).toString(16).padStart(2, '0')).join('')}`;
}
