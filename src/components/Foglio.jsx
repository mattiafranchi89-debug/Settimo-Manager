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

/** Un reparto in un riquadro: il titolo, quanti sono dentro, i nomi. */
export const Reparto = ({ titolo, conto, children }) => (
  <section className="card quadro" aria-label={titolo}>
    <h2 className="quadro__testa">{titolo}{conto != null && <span>{conto}</span>}</h2>
    <Griglia label={titolo}>{children}</Griglia>
  </section>
);

/** `stato`: in (dentro), out (assente), giu (giustificato), inf (infortunato), off (fuori lista), fermo (non disponibile). */
/** Con `levetta` lo stato è un interruttore: acceso è dentro, spento è fuori. */
export function Nome({ stato = '', nota = '', notaTono = '', segno = null, levetta, children, ...rest }) {
  return (
    <button type="button" className={`nome ${stato ? `nome--${stato}` : ''}`} {...rest}>
      <span className="nome__testo">
        <span>{children}</span>
        {nota && <small className={notaTono ? `nome__nota--${notaTono}` : undefined}>{nota}</small>}
      </span>
      {levetta !== undefined ? <i className={`levetta ${levetta ? 'levetta--su' : ''}`} aria-hidden="true" /> : segno && <Icon name={segno} size={18} />}
    </button>
  );
}

/** La maglia con la sigla del ruolo: i numeri cambiano a ogni gara, il ruolo no. */
export const Maglia = ({ testo }) => (
  <svg className="casacca" aria-hidden="true" width="58" height="53" viewBox="0 0 48 44">
    <path d="M16 3 4 9l4 10 5-2v24h22V17l5 2 4-10-12-6c-2 5-14 5-16 0z" />
    <text x="24" y="30" textAnchor="middle" fontSize={testo?.length > 2 ? 10 : 12}>{testo}</text>
  </svg>
);
