import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons.jsx';
import { displayDate, normalizeName } from './finance.js';

const modalStack = [];
let previousOverflow = '';
let pickerSequence = 0;
export function Modal({ title, children, onClose, variant = '' }) {
  const panel = useRef(null);
  const overlay = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useLayoutEffect(() => {
    if (variant !== 'picker' || !overlay.current) return;
    const element = overlay.current;
    const viewport = window.visualViewport;
    const update = () => {
      element.style.setProperty('--picker-height', (viewport?.height || window.innerHeight) + 'px');
      element.style.setProperty('--picker-top', (viewport?.offsetTop || 0) + 'px');
    };
    update();
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [variant]);
  useEffect(() => {
    const previous = document.activeElement;
    const current = panel.current;
    if (!modalStack.length) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    modalStack.push(current);
    const handler = e => {
      if (modalStack.at(-1) !== current) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeRef.current(); return; }
      if (e.key === 'Tab' && panel.current) {
        const items = [...panel.current.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]')].filter(el => el.getClientRects().length);
        if (!items.length) return;
        if (e.shiftKey && document.activeElement === items[0]) { e.preventDefault(); items.at(-1).focus(); }
        else if (!e.shiftKey && document.activeElement === items.at(-1)) { e.preventDefault(); items[0].focus(); }
      }
    };
    document.addEventListener('keydown', handler);
    const initial = current?.querySelector('[data-autofocus]');
    if (initial && !window.matchMedia('(pointer: coarse)').matches) initial.focus();
    else if (!current?.contains(document.activeElement)) current?.focus();
    return () => {
      document.removeEventListener('keydown', handler);
      const index = modalStack.indexOf(current);
      if (index !== -1) modalStack.splice(index, 1);
      if (!modalStack.length) document.body.style.overflow = previousOverflow;
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return createPortal(<div ref={overlay} className={`overlay ${variant ? variant + '-overlay' : ''}`} onPointerDown={e => { if (e.target === e.currentTarget) closeRef.current(); }}>
    <section className={`modal ${variant ? variant + '-panel' : ''}`} ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}>
      <header className="modal-head"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close"><Icon name="close" /></button></header>
      {children}
    </section>
  </div>, document.body);
}
export function DateField({ value, onChange, label = 'Date' }) {
  return <label className="field"><span>{label}</span><span className="date-field">
    <span>{displayDate(value)}</span><Icon name="calendar" size={20} />
    <input aria-label={label} type="date" value={value} onChange={e => { if (e.target.value) onChange(e.target.value); }} required />
  </span></label>;
}
export function Selector({ label, options, value, onChange, allowNew = false }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const pickerToken = useRef(null);
  const closing = useRef(false);
  const listRef = useRef(null);
  const filtered = options.filter(o => normalizeName(o.name).includes(normalizeName(search)))
    .sort((a, b) => (b.lastDate || '').localeCompare(a.lastDate || '') || a.name.localeCompare(b.name));
  const exact = options.some(o => normalizeName(o.name) === normalizeName(search));
  useEffect(() => {
    if (!open) return;
    closing.current = false;
    const token = 'picker-' + (++pickerSequence);
    pickerToken.current = token;
    window.history.pushState({ ...window.history.state, hisabPicker: token }, '');
    const back = event => {
      event.stopImmediatePropagation();
      pickerToken.current = null;
      setOpen(false);
    };
    window.addEventListener('popstate', back, true);
    return () => {
      window.removeEventListener('popstate', back, true);
      if (window.history.state?.hisabPicker === token) {
        const { hisabPicker, ...state } = window.history.state;
        window.history.replaceState(state, '');
      }
      pickerToken.current = null;
    };
  }, [open]);
  useEffect(() => { if (listRef.current) listRef.current.scrollTop = 0; }, [search]);
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    if (pickerToken.current && window.history.state?.hisabPicker === pickerToken.current) window.history.back();
    else setOpen(false);
  };
  const add = () => { onChange({ name: search.trim(), isNew: true }); close(); };
  const select = option => { onChange(option); close(); };
  return <div className="field"><span>{label}</span>
    <button type="button" className="select-button" onClick={() => { setSearch(''); setOpen(true); }}>
      <span className={value ? '' : 'muted'}>{value?.name || `Select ${label.toLowerCase()}`}</span><Icon name="down" size={19} />
    </button>
    {open && <Modal title={`Select ${label.toLowerCase()}`} onClose={close} variant="picker">
      <div className="modal-body"><div className="search-box"><Icon name="search" size={20} /><input data-autofocus="true" value={search} onChange={e => setSearch(e.target.value)}
        onKeyDown={e => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          const match = options.find(o => normalizeName(o.name) === normalizeName(search));
          if (match) select(match);
          else if (allowNew && search.trim()) add();
          else if (filtered.length === 1) select(filtered[0]);
        }} placeholder="Search by name" aria-label={`Search ${label.toLowerCase()}`} /></div>
        <div className="option-list" ref={listRef}>
          {allowNew && search.trim() && !exact && <button type="button" className="option add-option" onClick={add}><Icon name="plus" size={20} /> Add “{search.trim()}”</button>}
          {filtered.map(o => <button type="button" key={o.id} className="option" onClick={() => select(o)}>
          <span>{o.name}</span><span>{value?.id === o.id ? 'Selected' : <Icon name="chevron" size={18} />}</span></button>)}
          {!filtered.length && <p className="muted">No matching options.</p>}
        </div>
      </div>
    </Modal>}
  </div>;
}
export function Empty({ title, children }) {
  return <div className="empty"><span className="empty-icon"><Icon name="list" size={24} /></span><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}
