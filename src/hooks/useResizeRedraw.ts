import { type RefObject, useEffect } from "react";

/** Calls `draw` whenever the element changes size (window resize, layout change, rotation). */
export function useResizeRedraw(ref: RefObject<HTMLElement | null>, draw: () => void) {
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => draw());
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, draw]);
}
