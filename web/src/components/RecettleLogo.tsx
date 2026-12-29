interface RecettleLogoProps {
  size?: number;
  className?: string;
}

/**
 * Flat geometric Recettle "R" monogram on solid deep emerald (#047857).
 */
export function RecettleLogo({ size = 28, className }: RecettleLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="Recettle logo"
      style={{ borderRadius: Math.round(size * 0.24), flexShrink: 0, display: 'block' }}
    >
      <rect width="100" height="100" fill="#047857" />
      <polygon points="24,33 40,15 40,86 24,86" fill="#FFFFFF" />
      <path
        d="M44 15 H51 C63.5 15 73 24.5 73 37 C73 49.5 63.5 59 51 59 H44 V46 H50.5 C56.2 46 60 42.2 60 37 C60 31.8 56.2 28 50.5 28 H44 Z"
        fill="#FFFFFF"
      />
      <polygon points="48,64 62,64 76,86 61,86" fill="#FFFFFF" />
    </svg>
  );
}
