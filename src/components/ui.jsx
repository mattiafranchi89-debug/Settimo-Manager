import { Children, cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useId, useState } from 'react';
import Icon from './Icon';

export const Card = ({ title, action, children, className = '' }) => (
  <section className={`card ${className}`}>
    {(title || action) && (
      <div className="card__head">
        {title && <h2>{title}</h2>}
        {action}
      </div>
    )}
    {children}
  </section>
);

export const Kpi = ({ value, label, accent = false, tone }) => (
  <div className={`kpi ${accent ? 'kpi--accent' : ''}`}>
    <div className="kpi__value" style={tone ? { color: `var(--${tone})` } : undefined}>{value}</div>
    <div className="kpi__label">{label}</div>
  </div>
);

export const Button = ({ variant = 'primary', size, block, icon, as: As = 'button', children, ...rest }) => (
  <As className={`btn btn--${variant} ${size ? `btn--${size}` : ''} ${block ? 'btn--block' : ''}`} {...rest}>
    {icon && <Icon name={icon} size={size === 'sm' ? 18 : 22} />}{children}
  </As>
);

/**
 * Etichetta e campo collegati: toccare l'etichetta apre il campo, e chi usa un
 * lettore di schermo la sente. Il collegamento va al primo campo dentro `Field`;
 * un gruppo di pulsanti (nessun campo da aprire) prende il nome dall'etichetta.
 */
const CAMPI = ['Input', 'Textarea', 'Select'];
const isCampo = (c) => isValidElement(c) && (['input', 'select', 'textarea'].includes(c.type) || (typeof c.type === 'function' && CAMPI.includes(c.type.campo)));

export function Field({ label, hint, error, children }) {
  const auto = useId();
  const list = Children.toArray(children);
  const at = list.findIndex(isCampo);
  const id = at >= 0 ? (list[at].props.id || auto) : undefined;
  const note = `${auto}-nota`;
  const linked = at < 0 ? children : list.map((c, i) => (i !== at ? c : cloneElement(c, {
    id, ...(hint || error ? { 'aria-describedby': note } : {}), ...(error ? { 'aria-invalid': true } : {})
  })));
  return (
    <div className="field" {...(at < 0 && label ? { role: 'group', 'aria-label': typeof label === 'string' ? label : undefined } : {})}>
      {label && (at >= 0 ? <label htmlFor={id}>{label}</label> : <div className="field__label">{label}</div>)}
      {linked}
      {hint && !error && <div className="field__hint" id={note}>{hint}</div>}
      {error && <div className="field__error" id={note}>{error}</div>}
    </div>
  );
}

/** I campi numerici aprono il tastierino: su iPhone `type="number"` da solo apre la tastiera intera. */
export const Input = (props) => <input className="input" inputMode={props.type === 'number' ? 'numeric' : undefined} {...props} />;
Input.campo = 'Input';
export const Textarea = (props) => <textarea className="textarea" {...props} />;
Textarea.campo = 'Textarea';
export const Select = ({ options = [], children, ...rest }) => (
  <select className="select" {...rest}>
    {children || options.map((o) => (
      <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? o}</option>
    ))}
  </select>
);
Select.campo = 'Select';

export const Badge = ({ tone = 'grey', children }) => <span className={`badge badge--${tone}`}>{children}</span>;

export const Alert = ({ level = 'info', children }) => (
  <div className={`alert alert--${level}`}>
    <Icon name={level === 'error' ? 'error' : level === 'warn' ? 'warn' : level === 'ok' ? 'ok' : 'info'} size={20} />
    <div style={{ minWidth: 0 }}>{children}</div>
  </div>
);

export const Empty = ({ title, children, action }) => (
  <div className="empty">
    <h3>{title}</h3>
    {children && <p>{children}</p>}
    {action}
  </div>
);

export const Loading = () => <div className="spinner" role="status" aria-label="Caricamento" />;

export function Sheet({ title, onClose, children, footer }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [onClose]);

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet__head">
          <h2>{title}</h2>
          <button className="iconbtn" onClick={onClose} aria-label="Chiudi"><Icon name="x" size={20} /></button>
        </div>
        {children}
        {footer && <div className="foot">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, message, confirmLabel = 'Conferma', destructive, onConfirm, onClose, requireReason }) {
  const [reason, setReason] = useState('');
  return (
    <Sheet title={title} onClose={onClose}>
      <p>{message}</p>
      {requireReason && (
        <Field label="Motivazione (resta nel registro)" hint="Obbligatoria per procedere.">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} placeholder="Es. portiere di riserva indisponibile, scelta tecnica…" />
        </Field>
      )}
      <div className="btnrow">
        <Button variant={destructive ? 'danger' : 'primary'} disabled={requireReason && reason.trim().length < 5}
          onClick={() => { onConfirm(reason.trim()); onClose(); }}>
          {confirmLabel}
        </Button>
        <Button variant="ghost" onClick={onClose}>Annulla</Button>
      </div>
    </Sheet>
  );
}

/* ---------- toast ---------- */
const ToastCtx = createContext(() => {});
/**
 * `toast(testo, tono, { annulla })`: con `annulla` compare il pulsante «Annulla»,
 * che resta più a lungo per dare il tempo di toccarlo.
 */
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const close = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback((message, tone = 'ok', { annulla } = {}) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, message, tone, annulla }]);
    setTimeout(() => close(id), annulla ? 8000 : 3200);
  }, [close]);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast--${t.tone}`} role="status">
            <Icon name={t.tone === 'error' ? 'error' : 'ok'} size={22} /><div>{t.message}</div>
            {t.annulla && <button type="button" className="toast__undo" onClick={() => { close(t.id); t.annulla(); }}>Annulla</button>}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ----------------------- barre disegnate senza librerie ----------------------- */

export function Bars({ rows, max, unit = '', tone = 'var(--ink-soft)', labelWidth = 92 }) {
  const top = max || Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="stack" style={{ gap: 6 }}>
      {/* Chiave: `key` se c'è, altrimenti etichetta e posizione (due etichette uguali non si scambiano). */}
      {rows.map((r, i) => (
        <div key={r.key ?? `${i}:${r.label}`} style={{ display: 'grid', gridTemplateColumns: `${labelWidth}px 1fr 48px`, gap: 8, alignItems: 'center', fontSize: 'var(--fs-small)' }}>
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.label}</span>
          <span style={{ background: 'var(--grey-50)', borderRadius: 6, height: 14, overflow: 'hidden' }}>
            <span style={{ display: 'block', height: '100%', width: `${Math.min(100, (r.value / top) * 100)}%`, background: r.color || tone, borderRadius: 6 }} />
          </span>
          <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{r.value}{unit}</span>
        </div>
      ))}
    </div>
  );
}
