import Icon from './Icon';
import { Badge } from './ui';

/** Riga di un elenco: si tocca solo se porta da qualche parte, e allora ha la freccia. */
export function Riga({ icon, title, sub, tag, tone = 'grey', onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className="prow" {...(onClick ? { type: 'button', onClick } : { style: { cursor: 'default' } })}>
      {icon && <Icon name={icon} />}
      <span className="prow__body">
        <span className="prow__name">{title}</span>
        {sub && <span className="prow__meta"><span>{sub}</span></span>}
      </span>
      {tag && <Badge tone={tone}>{tag}</Badge>}
      {onClick && <Icon name="dx" size={20} />}
    </Tag>
  );
}

/**
 * I pezzi delle griglie di nomi (presenze, convocazione, scheda gara): due
 * colonne sul telefono, un nome per casella, lo stato scritto oltre che colorato.
 */
export const Griglia = ({ children, label }) => <div className="griglia" role="group" aria-label={label}>{children}</div>;

/** `stato`: in (dentro), out (assente), giu (giustificato), inf (infortunato), off (fuori lista), fermo (non disponibile). */
export function Nome({ stato = '', nota = '', notaTono = '', segno = null, children, ...rest }) {
  return (
    <button type="button" className={`nome ${stato ? `nome--${stato}` : ''}`} {...rest}>
      <span className="nome__testo">
        <span>{children}</span>
        {nota && <small className={notaTono ? `nome__nota--${notaTono}` : undefined}>{nota}</small>}
      </span>
      {segno && <Icon name={segno} size={18} />}
    </button>
  );
}
