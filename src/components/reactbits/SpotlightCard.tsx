import React, { CSSProperties, PointerEvent, ReactNode, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { useCanHover } from '../common/MotionPrimitives';

interface SpotlightCardProps {
  children: ReactNode;
  className?: string;
  delay?: number;
}

type SpotlightStyle = CSSProperties & {
  '--spotlight-x': string;
  '--spotlight-y': string;
};

export const SpotlightCard: React.FC<SpotlightCardProps> = ({
  children,
  className = '',
  delay = 0,
}) => {
  const shouldReduceMotion = useReducedMotion();
  const canHover = useCanHover();
  const [pointer, setPointer] = useState({ x: 50, y: 50 });

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!canHover || event.pointerType === 'touch') return;

    const bounds = event.currentTarget.getBoundingClientRect();
    setPointer({
      x: ((event.clientX - bounds.left) / bounds.width) * 100,
      y: ((event.clientY - bounds.top) / bounds.height) * 100,
    });
  };

  const spotlightStyle: SpotlightStyle | undefined = canHover
    ? {
        '--spotlight-x': `${pointer.x}%`,
        '--spotlight-y': `${pointer.y}%`,
      }
    : undefined;

  return (
    <motion.div
      initial={shouldReduceMotion ? false : { opacity: 0, y: canHover ? 12 : 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.05 }}
      transition={{
        duration: shouldReduceMotion ? 0 : canHover ? 0.3 : 0.22,
        delay: shouldReduceMotion ? 0 : Math.min(delay, canHover ? 0.25 : 0.14),
      }}
      whileHover={shouldReduceMotion || !canHover ? undefined : { y: -2, scale: 1.012 }}
      whileTap={shouldReduceMotion ? undefined : { scale: canHover ? 1.03 : 1.018 }}
      onPointerMove={canHover ? handlePointerMove : undefined}
      style={spotlightStyle}
      className={`group/spotlight relative isolate overflow-hidden [-webkit-tap-highlight-color:transparent] active:shadow-md ${className}`}
    >
      {canHover && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 opacity-0 transition-opacity duration-300 group-hover/spotlight:opacity-100"
          style={{
            background:
              'radial-gradient(280px circle at var(--spotlight-x) var(--spotlight-y), rgb(170 139 86 / 0.10), transparent 70%)',
          }}
        />
      )}
      <div className="relative z-10 flex h-full min-h-0 flex-1 flex-col justify-between">{children}</div>
    </motion.div>
  );
};
