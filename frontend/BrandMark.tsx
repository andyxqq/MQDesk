type BrandMarkProps = {
  className?: string;
  title?: string;
};

export function BrandMark({ className, title }: BrandMarkProps) {
  return (
    <svg
      className={className}
      viewBox="0 0 256 256"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <rect x="24" y="24" width="208" height="208" rx="56" fill="#116CEB" />
      <path
        d="M52 142H82L100 92L126 164L150 108L170 142.64H204"
        fill="none"
        stroke="#fff"
        strokeWidth="16"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="52" cy="142" r="8" fill="#fff" />
    </svg>
  );
}
