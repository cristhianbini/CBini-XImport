import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Combina classes utilitárias e resolve conflitos do Tailwind via tailwind-merge. */
export const cn = (...inputs: ClassValue[]): string => twMerge(clsx(inputs));
