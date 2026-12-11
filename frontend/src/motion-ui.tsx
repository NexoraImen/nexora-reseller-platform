import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import {
  animate,
  useMotionValue,
  useReducedMotion,
} from "motion/react";
import * as m from "motion/react-m";
import { digits } from "./api";

/**
 * Animated numeric counter adapted from Magic UI NumberTicker (MIT license)
 * using Motion keyframes + Persian numeral formatting and reduced-motion bypass.
 */
export function NumberTicker({
  value,
  duration = 0.42,
}: {
  value: number;
  duration?: number;
}) {
  const reducedMotion = useReducedMotion();
  const motionValue = useMotionValue(reducedMotion ? value : 0);
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    if (reducedMotion) {
      motionValue.set(value);
      setDisplay(value);
      return;
    }
    const controls = animate(motionValue, value, {
      duration,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => setDisplay(Math.round(latest)),
    });
    return () => controls.stop();
  }, [value, duration, reducedMotion, motionValue]);

  return <>{digits(reducedMotion ? value : display)}</>;
}

/**
 * Reusable interactive button primitive using Motion whileHover / whileTap
 * while strictly keeping transforms disabled under prefers-reduced-motion.
 */
export function MotionButton({
  children,
  className = "secondary",
  hoverY = -1,
  ...props
}: Omit<
  React.ComponentPropsWithoutRef<typeof m.button>,
  "whileHover" | "whileTap"
> & {
  hoverY?: number;
}) {
  const reducedMotion = useReducedMotion();
  return (
    <m.button
      {...props}
      className={className}
      whileHover={
        reducedMotion || props.disabled ? undefined : { y: hoverY }
      }
      whileTap={
        reducedMotion || props.disabled ? undefined : { scale: 0.985 }
      }
      transition={{ duration: reducedMotion ? 0 : 0.14 }}
    >
      {children}
    </m.button>
  );
}

/**
 * Shared-layout animated tab bar adapted from Motion Primitives
 * AnimatedBackground (MIT license) with accessible RTL keyboard navigation.
 */
export function AnimatedTabs<T extends string>({
  items,
  value,
  onChange,
  label,
  layoutPrefix,
}: {
  items: readonly { id: T; label: string; icon?: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  layoutPrefix?: string;
}) {
  const generatedId = useId();
  const layoutId = layoutPrefix ?? `tabs-${generatedId}`;
  const reducedMotion = useReducedMotion();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function selectIndex(nextIndex: number) {
    if (!items.length) return;
    const normalized = ((nextIndex % items.length) + items.length) % items.length;
    onChange(items[normalized].id);
    tabRefs.current[normalized]?.focus();
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      className="inline-flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-control border border-border bg-surface-tertiary p-1 sm:flex-wrap"
    >
      {items.map((item, index) => {
        const selected = item.id === value;
        return (
          <m.button
            key={item.id}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft") {
                event.preventDefault();
                selectIndex(index + 1);
              } else if (event.key === "ArrowRight") {
                event.preventDefault();
                selectIndex(index - 1);
              } else if (event.key === "Home") {
                event.preventDefault();
                selectIndex(0);
              } else if (event.key === "End") {
                event.preventDefault();
                selectIndex(items.length - 1);
              }
            }}
            whileTap={reducedMotion ? undefined : { scale: 0.98 }}
            className={`relative min-h-9 shrink-0 whitespace-nowrap rounded-[8px] border-0 px-3 py-1.5 text-xs font-semibold transition-colors ${
              selected
                ? "text-accent-ink"
                : "bg-transparent text-muted hover:text-foreground"
            }`}
          >
            {selected && (
              <m.span
                layoutId={layoutId}
                aria-hidden="true"
                className="absolute inset-0 rounded-[8px] border border-accent-border bg-surface shadow-xs"
                transition={{
                  type: "spring",
                  stiffness: 420,
                  damping: 32,
                  duration: reducedMotion ? 0 : undefined,
                }}
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {item.icon}
              {item.label}
            </span>
          </m.button>
        );
      })}
    </div>
  );
}

/**
 * Calm operational pulse dot for live local service telemetry.
 */
export function StatusPulse({ active }: { active: boolean }) {
  const reducedMotion = useReducedMotion();
  if (!active) {
    return (
      <span
        aria-hidden="true"
        className="inline-block size-2 rounded-full bg-muted/60"
      />
    );
  }
  return (
    <span className="relative inline-flex size-2.5 items-center justify-center" aria-hidden="true">
      {!reducedMotion && (
        <m.span
          className="absolute inline-flex size-full rounded-full bg-success/55"
          animate={{ scale: [1, 1.85, 1], opacity: [0.75, 0, 0.75] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
        />
      )}
      <span className="relative inline-block size-2 rounded-full bg-success" />
    </span>
  );
}
