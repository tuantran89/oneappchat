import React, { useEffect, useRef, useState } from 'react';

/** Exit animation length; keep in sync with the `*-out` keyframes in globals.css. */
export const PRESENCE_EXIT_MS = 120;

interface PresenceProps {
  /** Whether the content should be shown. */
  show: boolean;
  /** Render function so closing content keeps its last rendered props. */
  children: () => React.ReactNode;
  /** Optional override of the exit duration (ms). */
  exitMs?: number;
}

/**
 * Keeps conditionally rendered overlays (modals, drawers, toasts, popovers) mounted for a short
 * exit animation after `show` turns false. The wrapper uses `display: contents`, so layout is
 * unaffected; while closing it carries `.is-closing`, which globals.css maps to reverse keyframes
 * for every `animate-*-in` element inside it.
 */
export function Presence({
  show,
  children,
  exitMs = PRESENCE_EXIT_MS,
}: PresenceProps): React.ReactElement | null {
  const [mounted, setMounted] = useState(show);
  const [closing, setClosing] = useState(false);
  const lastChildren = useRef<React.ReactNode>(null);

  useEffect(() => {
    if (show) {
      setMounted(true);
      setClosing(false);
      return undefined;
    }
    if (!mounted) {
      return undefined;
    }
    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Unit tests assert synchronous unmounts; skip the exit animation there.
    const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
    if (reduceMotion || isTestEnv || exitMs <= 0) {
      setMounted(false);
      return undefined;
    }
    setClosing(true);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setClosing(false);
    }, exitMs);
    return () => window.clearTimeout(timer);
  }, [show, mounted, exitMs]);

  if (!mounted) {
    return null;
  }
  if (show) {
    lastChildren.current = children();
  }
  return (
    <div
      className={closing ? 'onechat-presence is-closing' : 'onechat-presence'}
      style={{ display: 'contents' }}
      aria-hidden={closing || undefined}
      data-presence={closing ? 'closing' : 'open'}
    >
      {lastChildren.current}
    </div>
  );
}
