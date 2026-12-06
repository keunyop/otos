import { useEffect, useEffectEvent, type RefObject } from "react";

// A single horizontal stroke turns the page. Vertical scrolling, pinch zoom
// and panning an enlarged image remain native browser gestures.
export function useSheetSwipe(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean,
  turn: (direction: -1 | 1, target: Element) => void,
) {
  const onTurn = useEffectEvent(turn);
  useEffect(() => {
    const main = ref.current?.closest("main");
    if (!main || !enabled) return;
    let start: { x: number; y: number; target: Element } | null = null;
    function reset() {
      start = null;
    }
    function begin(e: TouchEvent) {
      reset();
      const target = e.target;
      if (
        e.touches.length !== 1 ||
        !(target instanceof Element) ||
        (window.visualViewport?.scale ?? 1) > 1.01
      )
        return;
      if (
        target.closest(
          "a, input, textarea, select, audio, video, iframe, form, button:not(.sheetButton)",
        )
      )
        return;
      if (target.closest("dialog") && !target.closest(".viewer")) return;
      const point = e.touches[0];
      start = { x: point.clientX, y: point.clientY, target };
    }
    function move(e: TouchEvent) {
      if (!start) return;
      if (e.touches.length !== 1) return reset();
      const dx = Math.abs(e.touches[0].clientX - start.x),
        dy = Math.abs(e.touches[0].clientY - start.y);
      if (dy > 12 && dy >= dx) return reset();
      if (dx > 12 && dx > 1.5 * dy && e.cancelable) e.preventDefault();
    }
    function end(e: TouchEvent) {
      if (!start) return;
      const { x, y, target } = start;
      reset();
      if (e.touches.length || e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - x,
        dy = e.changedTouches[0].clientY - y;
      if (Math.abs(dx) < 50 || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
      if (e.cancelable) e.preventDefault();
      onTurn(dx < 0 ? 1 : -1, target);
    }
    main.addEventListener("touchstart", begin, { passive: true });
    main.addEventListener("touchmove", move, { passive: false });
    main.addEventListener("touchend", end, { passive: false });
    main.addEventListener("touchcancel", reset);
    return () => {
      main.removeEventListener("touchstart", begin);
      main.removeEventListener("touchmove", move);
      main.removeEventListener("touchend", end);
      main.removeEventListener("touchcancel", reset);
    };
  }, [ref, enabled]);
}
