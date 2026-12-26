import { expect, it } from 'vitest';
import { colors } from '../../../config/brand.json';

type Color = keyof typeof colors;

function luminance(name: Color) {
  const hex = colors[name];
  expect(hex).toMatch(/^#[\da-f]{6}$/i);
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Color, b: Color) {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const textPairs: [Color, Color][] = [
  ['ink', 'paper'], ['ink', 'surface'], ['ink', 'pink'],
  ['muted', 'paper'], ['muted', 'surface'],
  ['green', 'paper'], ['green', 'surface'], ['green', 'action-soft'],
  ['surface', 'action-8'], ['surface', 'terracotta'],
  ['action-ink', 'action-soft'], ['action-ink', 'action-2'],
  ['gratitude-ink', 'gratitude-soft'], ['surface', 'gratitude-ink'],
  ['notice-ink', 'gratitude-soft'], ['error', 'surface'],
  ['error-ink', 'error-soft'], ['warning-ink', 'warning-soft'],
];

it.each(textPairs)('keeps %s text readable on %s', (text, background) => {
  expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
});

it.each(['action-soft', 'action-hover', 'action-pressed'] as const)(
  'keeps quick action text and controls distinguishable on %s', background => {
    expect(contrast('ink', background)).toBeGreaterThanOrEqual(4.5);
    expect(contrast('action-meta', background)).toBeGreaterThanOrEqual(4.5);
    expect(contrast('green', background)).toBeGreaterThanOrEqual(3);
  },
);
