import { useEffect, useState } from 'react';
import { Card, Badge } from './ui';
import { capitalize } from '../../lib/format';

// Programma giorno per giorno della sosta natalizia (20 dicembre 2026 –
// 10 gennaio 2027), comunicato dallo staff. Sta in un file statico
// (public/data/sosta-natalizia.json), come scheda avversario e comunicati
// CRL: si aggiorna da repository, senza toccare gli eventi in Firestore.
// Dopo l'ultimo giorno la sezione sparisce da sola.
const TYPES = {
  campionato: { icon: '⚽', tone: 'green' },
  amichevole: { icon: '🤝', tone: 'blue' },
  allenamento: { icon: '🏃', tone: 'orange' },
  riposo: { icon: '😴', tone: 'grey' }
};

const isoToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());

const fmtDay = (iso) =>
  capitalize(new Intl.DateTimeFormat('it-IT', {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Rome'
  }).format(new Date(`${iso}T12:00:00`)));

export default function SostaNatalizia() {
  const [data, setData] = useState(null);

  useEffect(() => {
    let alive = true;
    fetch('/data/sosta-natalizia.json', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((d) => alive && setData(d));
    return () => { alive = false; };
  }, []);

  if (!data?.days?.length) return null;
  const today = isoToday();
  if (today > data.to) return null;

  return (
    <Card>
      <div className="grouphead" style={{ marginTop: 0 }}>
        🎄 {data.title} <small>{fmtDay(data.from)} – {fmtDay(data.to)}</small>
      </div>
      <div className="plist">
        {data.days.map((d) => {
          const t = TYPES[d.type] || TYPES.riposo;
          const isToday = d.date === today;
          const past = d.date < today;
          return (
            <div key={d.date} className="prow"
              style={{ ...(past ? { opacity: .55 } : {}), ...(isToday ? { outline: '2px solid var(--accent, #D40000)', outlineOffset: -2 } : {}) }}>
              <span className="prow__num">{t.icon}</span>
              <span className="prow__body">
                <span className="prow__name">{fmtDay(d.date)}{isToday ? ' · oggi' : ''}</span>
                {d.detail && <span className="prow__meta"><span>{d.detail}</span></span>}
              </span>
              <Badge tone={t.tone}>{d.label}</Badge>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
