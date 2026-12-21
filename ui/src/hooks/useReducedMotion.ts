import { useMediaQuery } from './useMediaQuery';

/** Whether the user asked for less motion (system setting). */
export function useReducedMotion(): boolean {
  return useMediaQuery('(prefers-reduced-motion: reduce)');
}
