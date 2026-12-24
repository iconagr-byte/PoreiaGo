import { useEffect, useLayoutEffect, useRef } from 'react';
import '../../styles/ios-menu-scroller.css';

const WHEEL_ROW = 40;

/**
 * Phone picker. The row that settles in the center bar is the selection.
 * Hidden from 1024px up, where the rail list stays.
 */
export default function IosMenuWheel({ items, activeId, onSelect, label = 'Μενού' }) {
  const wheelRef = useRef(null);
  const activeRef = useRef(activeId);
  const fromWheel = useRef(false);
  const onSelectRef = useRef(onSelect);
  const itemsRef = useRef(items);
  activeRef.current = activeId;
  onSelectRef.current = onSelect;
  itemsRef.current = items;

  const paintWheel = () => {
    const col = wheelRef.current;
    if (!col) return;
    const mid = col.scrollTop + col.clientHeight / 2;
    col.querySelectorAll('[data-wheel-item]').forEach((btn) => {
      const btnMid = btn.offsetTop + btn.offsetHeight / 2;
      const dist = (btnMid - mid) / WHEEL_ROW;
      const abs = Math.min(Math.abs(dist), 3);
      const rot = Math.max(-50, Math.min(50, dist * -18));
      btn.style.transform = `perspective(900px) rotateX(${rot}deg)`;
      btn.style.opacity = String(Math.max(0.22, 1 - abs * 0.3));
      btn.classList.toggle('is-selected', abs < 0.45);
    });
  };

  const commitWheel = () => {
    const col = wheelRef.current;
    const list = itemsRef.current;
    if (!col || !list.length) return;
    const index = Math.max(0, Math.min(list.length - 1, Math.round(col.scrollTop / WHEEL_ROW)));
    const next = list[index];
    if (!next || next.id === activeRef.current) return;
    fromWheel.current = true;
    onSelectRef.current?.(next.id);
  };

  const itemKey = items.map((item) => item.id).join('|');

  useLayoutEffect(() => {
    const col = wheelRef.current;
    if (!col || window.innerWidth >= 1024) return;
    if (fromWheel.current) {
      fromWheel.current = false;
      paintWheel();
      return;
    }
    const index = Math.max(0, items.findIndex((item) => item.id === activeId));
    col.scrollTop = index * WHEEL_ROW;
    paintWheel();
  }, [activeId, itemKey]);

  useEffect(() => {
    const col = wheelRef.current;
    if (!col) return undefined;
    let timer = 0;
    const onScroll = () => {
      paintWheel();
      window.clearTimeout(timer);
      timer = window.setTimeout(commitWheel, 80);
    };
    const onEnd = () => {
      window.clearTimeout(timer);
      commitWheel();
    };
    col.addEventListener('scroll', onScroll, { passive: true });
    col.addEventListener('scrollend', onEnd);
    return () => {
      col.removeEventListener('scroll', onScroll);
      col.removeEventListener('scrollend', onEnd);
      window.clearTimeout(timer);
    };
  }, [items.length]);

  return (
    <div className="ios-wheel lg:hidden" aria-label={label}>
      <div className="ios-wheel-bar" aria-hidden />
      <div ref={wheelRef} className="ios-wheel-col">
        <div className="ios-wheel-pad" />
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            data-wheel-item
            className="ios-wheel-item"
            onClick={() => {
              const col = wheelRef.current;
              const index = items.findIndex((entry) => entry.id === item.id);
              if (!col || index < 0) return;
              col.scrollTo({ top: index * WHEEL_ROW, behavior: 'smooth' });
            }}
          >
            <span className="material-symbols-outlined">{item.icon}</span>
            <span title={item.label}>{item.label}</span>
          </button>
        ))}
        <div className="ios-wheel-pad" />
      </div>
    </div>
  );
}
