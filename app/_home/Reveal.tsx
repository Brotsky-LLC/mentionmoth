'use client';
// transitions.dev "Texts reveal": add .is-shown after mount so the lines rise in with a staggered blur.
import { useEffect, useRef } from 'react';

export function Reveal({ children, className = '', as: Tag = 'div', ...rest }: { children: React.ReactNode; className?: string; as?: any; [k: string]: any }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.classList.remove('is-hiding', 'is-shown');
    void el.offsetHeight;
    el.classList.add('is-shown');
  }, []);
  return <Tag ref={ref} className={`t-stagger ${className}`} {...rest}>{children}</Tag>;
}
