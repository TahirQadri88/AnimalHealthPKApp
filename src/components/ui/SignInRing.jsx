// What the Sign in button shows while a sign-in runs: the words, then a turning ring, then a ring that
// closes round a tick. Plain SVG so it is crisp at any size, and the motion lives in index.css under a
// prefers-reduced-motion guard (the tick then appears at once and the ring does not turn).
export const SignInRing = ({ state = 'idle', label = 'Sign in' }) => {
  if (state === 'busy') {
    return (
      <span className="inline-flex items-center justify-center gap-2.5" data-signin-state="busy">
        <svg width="20" height="20" viewBox="0 0 24 24" className="kt-ring-spin shrink-0" aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2.5" />
          <path d="M12 3a9 9 0 0 1 9 9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
        Signing in…
      </span>
    );
  }
  if (state === 'done') {
    return (
      <span className="inline-flex items-center justify-center gap-2.5" data-signin-state="done">
        <svg width="22" height="22" viewBox="0 0 24 24" className="shrink-0" aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="none" stroke="rgb(var(--kt-yellow))" strokeWidth="2.5" className="kt-ring-draw" />
          <path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="rgb(var(--kt-yellow))" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="kt-tick-draw" />
        </svg>
        You&apos;re in
      </span>
    );
  }
  return <span data-signin-state="idle">{label}</span>;
};
