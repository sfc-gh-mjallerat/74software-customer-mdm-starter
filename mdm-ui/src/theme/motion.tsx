// Motion: shared timings and the provider. Animate only what explains a change of state (a pair leaving
// the review list, a count changing, a pipeline step appearing); never the reading of a table.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LazyMotion, MotionConfig, animate, domAnimation, useReducedMotion } from 'motion/react';

export const motionTokens = {
  fast: 0.15,
  base: 0.2,
  ease: [0.22, 1, 0.36, 1] as const,   // ease-out
};

/** Lazy feature bundle (dom animations only) and the user's reduced-motion preference for the whole app. */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user" transition={{ duration: motionTokens.base, ease: motionTokens.ease }}>
        {children}
      </MotionConfig>
    </LazyMotion>
  );
}

/** A number that counts to its new value instead of jumping (reduced motion: no animation).
 *  `countFrom` makes the first render count up too (KPI tiles on page load). */
export function AnimatedNumber({ value, format = (n: number) => String(n), countFrom, decimals = 0 }: {
  value: number; format?: (n: number) => string; countFrom?: number; decimals?: number;
}) {
  const reduce = useReducedMotion();
  const start = countFrom ?? value;
  const [shown, setShown] = useState(reduce ? value : start);
  const from = useRef(start);
  useEffect(() => {
    if (reduce || from.current === value) { from.current = value; setShown(value); return; }
    const f = 10 ** decimals;
    const controls = animate(from.current, value, { duration: countFrom != null ? 0.8 : 0.4, ease: motionTokens.ease, onUpdate: v => setShown(Math.round(v * f) / f) });
    from.current = value;
    return () => controls.stop();
  }, [value, reduce, decimals, countFrom]);
  return <>{format(shown)}</>;
}
