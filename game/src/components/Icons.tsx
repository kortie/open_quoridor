import React from 'react';

/** Small stroke icons drawn inline (no emoji, no icon font) so they render offline everywhere. */
const base = {
  width: 22,
  height: 22,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

export const HomeIcon: React.FC = () => (
  <svg {...base}>
    <path d="M3 11.5 12 4l9 7.5" />
    <path d="M5.5 9.5V20h13V9.5" />
    <path d="M10 20v-5.5h4V20" />
  </svg>
);

/** A pawn silhouette in the given fill, matching the pieces on the board. */
export const PawnMark: React.FC<{ color: string; size?: number }> = ({ color, size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
    <circle cx="12" cy="7" r="4.5" fill={color} stroke="#2E2419" strokeWidth="1.4" />
    <path d="M6 21c0-5 2.5-8.5 6-8.5s6 3.5 6 8.5z" fill={color} stroke="#2E2419" strokeWidth="1.4" strokeLinejoin="round" />
  </svg>
);
