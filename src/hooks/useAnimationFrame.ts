import { useEffect, useLayoutEffect, useRef } from "react";

/**
 * Calls `callback` once per display frame (requestAnimationFrame) while `active` is true.
 * The latest callback is kept in a ref, so the loop is not restarted on every render.
 */
export function useAnimationFrame(callback: () => void, active: boolean) {
  const callbackRef = useRef(callback);
  useLayoutEffect(() => {
    callbackRef.current = callback;
  });

  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const loop = () => {
      callbackRef.current();
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [active]);
}
