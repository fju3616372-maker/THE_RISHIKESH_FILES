/**
 * Meta AI-inspired gradient ring glyph for MATHI AI (parody of Meta AI).
 */
export default function MathiAiRing({ size = 20, className = '' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="mathi-ai-ring-grad" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0095F6" />
          <stop offset="50%" stopColor="#8B5CF6" />
          <stop offset="100%" stopColor="#EC4899" />
        </linearGradient>
      </defs>
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="url(#mathi-ai-ring-grad)"
        strokeWidth="3.2"
      />
      <circle
        cx="12"
        cy="12"
        r="5.6"
        stroke="url(#mathi-ai-ring-grad)"
        strokeOpacity="0.35"
        strokeWidth="1.2"
      />
    </svg>
  );
}
