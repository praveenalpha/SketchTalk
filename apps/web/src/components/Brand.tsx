export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 36 36" fill="none">
        <path d="M18 5.5c-5.2 0-9.4 4.2-9.4 9.4 0 3.7 2.1 6.8 5.2 8.4l-.6 5.2h9.6l-.6-5.2c3.1-1.6 5.2-4.7 5.2-8.4 0-5.2-4.2-9.4-9.4-9.4Z" fill="currentColor" />
        <path d="M14.7 31.2h6.6M16.2 14.6l1.8-2.2 1.8 2.2M18 12.6v7.1" stroke="#FFFBF2" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M18 1.7v1.7M4.2 8.4l1.5.8M30.3 8.4l1.5-.8M3.5 20.1l1.7-.3M31 20.1l1.5.3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export function Brand({ href = '/', footer = false }: { href?: string; footer?: boolean }) {
  return (
    <a className={`brand${footer ? ' footer-brand' : ''}`} href={href} aria-label="SketchTalk home">
      <BrandMark />
      <span>sketch<span>talk</span></span>
    </a>
  );
}
