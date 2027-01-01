import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { CaretDown, Check } from './icons';
import { getUiScale } from '../utils/appearance';

export interface DropdownOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

interface DropdownProps {
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
  style?: CSSProperties;
  ariaLabel?: string;
  menuClassName?: string;
}

interface MenuPosition {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
}

/** Custom in-app dropdown (never a native select popover). */
export function Dropdown({
  value,
  options,
  onChange,
  placeholder = 'Select...',
  disabled = false,
  compact = false,
  className = '',
  style,
  ariaLabel,
  menuClassName = '',
}: DropdownProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    // The menu is portaled to <body>, which is globally zoomed by --ui-scale.
    // Measure in visual viewport pixels, then convert back to pre-zoom CSS units.
    const scale = getUiScale();
    const rect = el.getBoundingClientRect();
    const margin = 8;
    const gap = 4;
    const viewportH = window.innerHeight;
    const viewportW = window.innerWidth;
    const width = Math.min(Math.max(rect.width, 190 * scale), viewportW - margin * 2);
    const left = Math.max(margin, Math.min(rect.left, viewportW - width - margin));
    const spaceBelow = viewportH - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    const maxMenu = 320 * scale;
    const openUp = spaceBelow < Math.min(maxMenu, 220 * scale) && spaceAbove > spaceBelow;
    const available = Math.max(
      120 * scale,
      Math.min(maxMenu, openUp ? spaceAbove : spaceBelow),
    );
    const toCss = (visualPx: number) => visualPx / scale;
    if (openUp) {
      setPosition({
        left: toCss(left),
        width: toCss(width),
        maxHeight: toCss(available),
        bottom: toCss(viewportH - rect.top + gap),
      });
    } else {
      setPosition({
        left: toCss(left),
        width: toCss(width),
        maxHeight: toCss(available),
        top: toCss(rect.bottom + gap),
      });
    }
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const onResize = () => updatePosition();
    const onScroll = () => updatePosition();
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const selectOption = (next: string) => {
    setOpen(false);
    onChange(next);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`dropdown-trigger ${compact ? 'compact' : ''} ${open ? 'open' : ''} ${className}`.trim()}
        style={style}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((cur) => !cur)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className={`dropdown-value ${!selected ? 'placeholder' : ''}`}>
          {selected ? selected.label : placeholder}
        </span>
        <CaretDown size={14} className="dropdown-caret" />
      </button>
      {open &&
        position &&
        createPortal(
          <div
            ref={menuRef}
            className={`dropdown-menu ${menuClassName}`.trim()}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              left: position.left,
              top: position.top,
              bottom: position.bottom,
              width: position.width,
              maxHeight: position.maxHeight,
            }}
          >
            {options.length === 0 ? (
              <div className="dropdown-empty">No options</div>
            ) : (
              options.map((option) => {
                const active = option.value === value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={active}
                    disabled={option.disabled}
                    className={`dropdown-item ${active ? 'active' : ''}`}
                    onClick={() => selectOption(option.value)}
                  >
                    <span className="dropdown-item-text">
                      <span className="dropdown-item-label">{option.label}</span>
                      {option.description && (
                        <span className="dropdown-item-desc">{option.description}</span>
                      )}
                    </span>
                    {active && <Check size={14} className="dropdown-check" />}
                  </button>
                );
              })
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
