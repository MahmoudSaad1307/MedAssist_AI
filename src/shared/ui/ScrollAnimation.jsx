import { useEffect, useRef, useState } from 'react';

export default function ScrollAnimation({
    children,
    className = '',
    variant = 'fade-up',
    delay = 0,
    style
}) {
    const [isVisible, setIsVisible] = useState(() => typeof IntersectionObserver === 'undefined');
    const ref = useRef(null);

    useEffect(() => {
        if (typeof IntersectionObserver === 'undefined') {
            return;
        }
        const el = ref.current;
        if (!el) return;

        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight && rect.bottom > 0) {
            setIsVisible(true);
            return;
        }

        const observer = new IntersectionObserver(([entry]) => {
            if (!entry) return;
            if (entry.isIntersecting) {
                setIsVisible(true);
                observer.disconnect();
            }
        }, { threshold: 0, rootMargin: '50px 0px' });

        observer.observe(el);
        const fallbackTimer = window.setTimeout(() => {
            setIsVisible(true);
            observer.disconnect();
        }, 400);

        return () => {
            window.clearTimeout(fallbackTimer);
            observer.disconnect();
        };
    }, []);

    const variants = {
        'fade-up': 'translate-y-10',
        'fade-down': '-translate-y-10',
        'fade-left': 'translate-x-10',
        'fade-right': '-translate-x-10',
        'zoom-in': 'scale-95'
    };

    return (
        <div
            ref={ref}
            className={`transition-all duration-700 ease-out ${isVisible
                ? 'opacity-100 transform-none'
                : `opacity-0 ${variants[variant]}`
            } ${className}`}
            style={{ transitionDelay: `${delay}ms`, ...style }}
        >
            {children}
        </div>
    );
}