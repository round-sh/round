// Inline copy of public/round-wordmark.svg so it inherits currentColor
// and follows the active theme (dark logo in light mode, white in dark).
export function RoundWordmark({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 142 54"
      fill="currentColor"
      className={className}
      role="img"
      aria-label="round"
    >
      <text
        x="6"
        y="40"
        fontFamily="ui-sans-serif, -apple-system, 'Helvetica Neue', Arial, sans-serif"
        fontSize="44"
        fontWeight="500"
        letterSpacing="-0.5"
        textLength="18"
        lengthAdjust="spacingAndGlyphs"
      >
        r
      </text>
      <path
        d="M52.3 25.9 A12 12 0 1 1 42.6 16.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <circle cx="49" cy="19.5" r="3.4" />
      <text
        x="57.5"
        y="40"
        fontFamily="ui-sans-serif, -apple-system, 'Helvetica Neue', Arial, sans-serif"
        fontSize="44"
        fontWeight="500"
        letterSpacing="-0.5"
        textLength="76"
        lengthAdjust="spacingAndGlyphs"
      >
        und
      </text>
    </svg>
  );
}
