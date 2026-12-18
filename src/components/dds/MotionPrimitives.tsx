import React from 'react';
import { LazyMotion, MotionConfig, domAnimation, m } from 'motion/react';

export const DDS_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function DDSMotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user" transition={{ duration: 0.2, ease: DDS_EASE }}>
        {children}
      </MotionConfig>
    </LazyMotion>
  );
}

interface DDSFadeInProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  yOffset?: number;
}

export function DDSFadeIn({ children, className, delay = 0, yOffset = 8 }: DDSFadeInProps) {
  return (
    <m.div
      initial={{ opacity: 0, y: yOffset }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, delay, ease: DDS_EASE }}
      className={className}
    >
      {children}
    </m.div>
  );
}

export { m };
