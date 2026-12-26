// Comunicati CRL nella versione del mister: stessi dati, con le icone di prima.
import { Badge } from '../components/ui';
import { fmtIso } from '../../lib/crl';

export * from '../../lib/crl';

export const CRL_TYPES = {
  sanzione: { label: 'Giudice Sportivo', tone: 'red', icon: '🟥' },
  risultato: { label: 'Risultato', tone: 'green', icon: '⚽' },
  calendario: { label: 'Calendario', tone: 'blue', icon: '📅' },
  variazione: { label: 'Variazione gara', tone: 'orange', icon: '🔁' },
  classifica: { label: 'Classifica', tone: 'purple', icon: '🏆' },
  altro: { label: 'Altro', tone: 'grey', icon: '📄' }
};

export function CrlItem({ item, showDoc }) {
  const t = CRL_TYPES[item.type] || CRL_TYPES.altro;
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
      <span aria-hidden="true" style={{ fontSize: 18, lineHeight: '22px' }}>{t.icon}</span>
      <div style={{ flex: 1 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 2 }}>
          <Badge tone={t.tone}>{t.label}</Badge>
          {item.category && <small style={{ color: 'var(--muted)' }}>{item.category}</small>}
        </div>
        <div style={{ fontSize: 14.5 }}>{item.text}</div>
        {showDoc && <small style={{ color: 'var(--muted)' }}>{item.doc} · {fmtIso(item.date)}</small>}
      </div>
    </div>
  );
}
