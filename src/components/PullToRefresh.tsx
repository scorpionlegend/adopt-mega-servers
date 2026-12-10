import { useCallback, useEffect, useRef, useState } from "react";

const THRESHOLD = 64;
const MAX = 104;

export interface PullState {
  dist: number;
  busy: boolean;
  label: string;
}

// Attaches the original touch-drag gesture to a scroll container and reports the
// offset so the caller can render the indicator inside that same container.
export function usePullToRefresh<T extends HTMLElement>(
  onRefresh: () => Promise<unknown>,
) {
  const ref = useRef<T | null>(null);
  const [dist, setDist] = useState(0);
  const [busy, setBusy] = useState(false);

  const tracking = useRef(false);
  const startY = useRef(0);
  const current = useRef(0);
  const busyRef = useRef(false);
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;

  const paint = useCallback((d: number, isBusy: boolean) => {
    setDist(d);
    setBusy(isBusy);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const settle = () => {
      el.style.transition = "transform 0.22s ease";
      el.style.transform = "";
    };

    const onStart = (e: TouchEvent) => {
      if (busyRef.current || e.touches.length !== 1 || el.scrollTop > 0) {
        tracking.current = false;
        return;
      }
      tracking.current = true;
      current.current = 0;
      startY.current = e.touches[0].clientY;
    };

    const onMove = (e: TouchEvent) => {
      if (!tracking.current || busyRef.current) return;
      const dy = e.touches[0].clientY - startY.current;
      if (dy <= 0 || el.scrollTop > 0) {
        if (current.current) {
          current.current = 0;
          el.style.transition = "none";
          el.style.transform = "";
          paint(0, false);
        }
        return;
      }
      const d = Math.min(MAX, dy * 0.55);
      current.current = d;
      el.style.transition = "none";
      el.style.transform = "translateY(" + d + "px)";
      paint(d, false);
      if (e.cancelable) e.preventDefault();
    };

    const onEnd = () => {
      if (!tracking.current) return;
      tracking.current = false;
      if (current.current < THRESHOLD) {
        current.current = 0;
        settle();
        paint(0, false);
        return;
      }
      busyRef.current = true;
      el.style.transition = "transform 0.22s ease";
      el.style.transform = "translateY(" + THRESHOLD + "px)";
      paint(current.current, true);
      void Promise.resolve(refreshRef.current()).then(() => {
        busyRef.current = false;
        current.current = 0;
        settle();
        paint(0, false);
      });
    };

    const onCancel = () => {
      tracking.current = false;
      current.current = 0;
      settle();
      paint(0, false);
    };

    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onCancel);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onCancel);
    };
  }, [paint]);

  const label = busy ? "Refreshing..." : dist >= THRESHOLD ? "Release to refresh" : "Pull to refresh";
  return { ref, dist, busy, label };
}

export function PullIndicator({ dist, busy, label }: PullState) {
  return (
    <div className={"pull" + (busy || dist > 4 ? " is-on" : "") + (busy ? " is-busy" : "")} aria-hidden="true">
      <span className="pull-spin" />
      <span>{label}</span>
    </div>
  );
}
