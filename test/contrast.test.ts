import { expect, test } from "bun:test";
import { THEME_COLORS } from "../src/ui/styles";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

for (const [name, c] of Object.entries(THEME_COLORS)) {
  test(`${name}: 文字・リンク・補足・ハイライトは 7:1 以上、枠線は 3:1 以上`, () => {
    expect(ratio(c.fg, c.bg)).toBeGreaterThanOrEqual(7);
    expect(ratio(c.link, c.bg)).toBeGreaterThanOrEqual(7);
    expect(ratio(c.muted, c.bg)).toBeGreaterThanOrEqual(7);
    expect(ratio(c.hlfg, c.hl)).toBeGreaterThanOrEqual(7);
    expect(ratio(c.fg, c.bar)).toBeGreaterThanOrEqual(7);
    expect(ratio(c.border, c.bg)).toBeGreaterThanOrEqual(3);
  });
}
