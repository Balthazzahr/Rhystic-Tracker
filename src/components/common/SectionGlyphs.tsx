import React from 'react';

interface GlyphProps {
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Custom monochrome Booster Pack glyph matching the mana-font style:
 * crimped zig-zag foil top & bottom edges with a center MTG spark cutout.
 */
export const BoosterPackGlyph: React.FC<GlyphProps> = ({ className = 'w-4 h-4', style }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`inline-block shrink-0 ${className}`}
    style={style}
    aria-hidden="true"
  >
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      fill="currentColor"
      d="M5 3.5L6.75 1.5L8.5 3.5L10.25 1.5L12 3.5L13.75 1.5L15.5 3.5L17.25 1.5L19 3.5V20.5L17.25 22.5L15.5 20.5L13.75 22.5L12 20.5L10.25 22.5L8.5 20.5L6.75 22.5L5 20.5V3.5ZM6.5 6.2H17.5V5.1H6.5V6.2ZM6.5 18.9H17.5V17.8H6.5V18.9ZM12 8.2L13.15 10.85L15.8 12L13.15 13.15L12 15.8L10.85 13.15L8.2 12L10.85 10.85L12 8.2Z"
    />
  </svg>
);

/**
 * Custom monochrome Draft glyph matching the mana-font style:
 * 3 staggered/fanned cards representing picking from a draft pack.
 */
export const DraftCardsGlyph: React.FC<GlyphProps> = ({ className = 'w-4 h-4', style }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`inline-block shrink-0 ${className}`}
    style={style}
    aria-hidden="true"
  >
    {/* Back card */}
    <path fill="currentColor" d="M3 2.5H12.5V5H6.5V15.5H3V2.5Z" />
    {/* Middle card */}
    <path fill="currentColor" d="M7.5 6H17V8.5H11V19H7.5V6Z" />
    {/* Front card with inner art frame cutout */}
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      fill="currentColor"
      d="M12 9.5H21.5V22H12V9.5ZM13.7 11.2V16.2H19.8V11.2H13.7Z"
    />
  </svg>
);

/**
 * Custom monochrome Card Reward History glyph: a stacked card silhouette
 * with a centre reward sparkle, matching the Packs and Draft glyphs.
 */
export const RewardHistoryGlyph: React.FC<GlyphProps> = ({ className = 'w-4 h-4', style }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`inline-block shrink-0 ${className}`}
    style={style}
    aria-hidden="true"
  >
    {/* Back card */}
    <path fill="currentColor" d="M3.5 2.5H13.5V4.8H6V15.5H3.5V2.5Z" />
    {/* Front reward card with sparkle cutout */}
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      fill="currentColor"
      d="M7 6.5H19.5V21.5H7V6.5ZM13.25 9.4L12.1 11.85L9.65 13L12.1 14.15L13.25 16.6L14.4 14.15L16.85 13L14.4 11.85L13.25 9.4Z"
    />
  </svg>
);
