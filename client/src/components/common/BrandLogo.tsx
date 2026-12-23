interface BrandLogoProps {
  tone?: 'light' | 'dark';
  size?: 'sm' | 'md';
}

export function BrandLogo({ tone = 'light', size = 'md' }: BrandLogoProps) {
  const iconClass = size === 'sm' ? 'h-7 w-7' : 'h-8 w-8';
  const textClass = size === 'sm' ? 'text-base' : 'text-lg';
  const colorClass = tone === 'dark' ? 'text-white' : 'text-[#0F172A]';

  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg
        className={iconClass}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
      >
        <rect width="32" height="32" rx="8" fill="#4F46E5" />
        <path
          d="M8.5 11.5C8.5 10.3954 9.39543 9.5 10.5 9.5H17.5C18.6046 9.5 19.5 10.3954 19.5 11.5V20.5C19.5 21.6046 18.6046 22.5 17.5 22.5H10.5C9.39543 22.5 8.5 21.6046 8.5 20.5V11.5Z"
          fill="#FFFFFF"
        />
        <path d="M20.5 13.75L24.5 11.25V20.75L20.5 18.25V13.75Z" fill="#E0E7FF" />
      </svg>
      <span className={`font-semibold tracking-tight ${textClass} ${colorClass}`}>
        Meetly
      </span>
    </span>
  );
}
