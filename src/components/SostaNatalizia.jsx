import { useEffect, useState } from 'react';
import { Card, Badge } from './ui';
import Icon from './Icon';
import { capitalize } from '../lib/format';

// Programma giorno per giorno della sosta natalizia (20 dicembre 2026 –
// 10 gennaio 2027), comunicato dallo staff. Sta in un file statico
// (public/data/sosta-natalizia.json), come scheda avversario e comunicati
// CRL: si aggiorna da repository, senza toccare gli eventi in Firestore.
// Dopo l'ultimo giorno la sezione sparisce da sola.
const TYPES = {
  campionato: { icon: 'ball', tone: 'green' },
  amichevole: { icon: 'users', tone: 'blue' },
  allenamento: { icon: 'watch', tone: 'orange' },
  riposo: { icon: 'moon', tone: 'grey' }
};

const isoToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());

const fmtDay = (iso) =>
  capitalize(new Intl.DateTimeFormat('it-IT', {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Rome'
  }).format(new Date(`${iso}T12:00:00`)));

export default function SostaNatalizia({ aperta = false }) {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(aperta);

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
    <>
    <button type="button" className="grouphead grouphead--toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
      <Icon name={open ? 'giu' : 'dx'} size={20} /><span>{data.title}</span>
    </button>
    {open && <Card>
      <small>Da {fmtDay(data.from).toLowerCase()} a {fmtDay(data.to).toLowerCase()}</small>
      <div>
        {data.days.map((d) => {
          const t = TYPES[d.type] || TYPES.riposo;
          const isToday = d.date === today;
          const past = d.date < today;
          return (
            <div key={d.date} className={`prow prow--flat ${past ? 'prow--past' : ''}`} aria-current={isToday ? 'date' : undefined}>
              <span className="prow__num"><Icon name={t.icon} size={20} /></span>
              <span className="prow__body">
                <span className="prow__name">{fmtDay(d.date)}{isToday ? <Badge tone="green">oggi</Badge> : ''}</span>
                {d.detail && <span className="prow__meta"><span>{d.detail}</span></span>}
              </span>
              <Badge tone={t.tone}>{d.label}</Badge>
            </div>
          );
        })}
      </div>
    </Card>}
    </>
  );
}
