import type { CSSProperties, ReactNode } from 'react';

export type ScrollAnimationVariant =
  | 'fade-up'
  | 'fade-down'
  | 'fade-left'
  | 'fade-right'
  | 'zoom-in';

export interface ScrollAnimationProps {
  children?: ReactNode;
  className?: string;
  variant?: ScrollAnimationVariant;
  delay?: number;
  style?: CSSProperties;
}

export default function ScrollAnimation(props: ScrollAnimationProps): JSX.Element;

