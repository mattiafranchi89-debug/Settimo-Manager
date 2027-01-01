import { useEffect, useMemo, useRef, useState } from 'react';
import { setDoc, deleteDoc, deleteField } from 'firebase/firestore';
import { useSearchParams } from 'react-router-dom';
import { db } from '../lib/firebase';
import { useAuth } from '../lib/auth';
import { useCollection, useDoc, useClub, doc, where, orderBy, limit, serverTimestamp } from '../lib/db';
import { Card, Button, Field, Input, Select, Sheet, Alert, Empty, Loading, Textarea, Badge, useToast } from '../components/ui';
import { fmtShort, fmtTime, capitalize, sortPlayers, seasonStart, toDate } from '../lib/format';
import { can } from '../lib/permissions';
import { sheetTotals } from '../lib/matchTotals';
import { mediaSquadra, rispetto } from '../lib/gps';
import { nomiCorti, cognomeNome } from '../lib/nomi';
import { copyText } from '../lib/callup';
import { scoutId } from '../lib/scouting';
import { ALTRE_SCHEDE, STUDI } from '../lib/esercizi';
import {
  BLOCCHI, CATEGORIE, OBIETTIVI, FUNZIONI, TIPI, STILI, CARICHI, ESITI, ESERCIZI, metaDi, situazionale, spazio, fonte, organizza,
  lunedi, carichiSettimana, obiettivoDi, scegli, componi, ripartisci, nuovaVoce, minuti, controlla, controllaSettimana, orari, pianoB,
  squadre, riallinea, scambia, nomiSulCampo, presentiDi, treSquadre, STIMOLI, stimoli, metriATesta, SOGLIA_MINUTI,
  apertureFisiche, COMPENSATIVI, garaPrima, gruppi, lavoroPortieri, righeNumeri, materiale, riprese, testoScheda, aFile, SCUOLE, scuola
} from '../lib/lavagna';
import Gps from '../components/Gps';
import CampoEsercizio from '../components/CampoEsercizio';
import { errorText } from './Rosa';
import './lavagna.css';

// I piani stanno in matchFiles (solo staff): uno per seduta, che se ne va con lei,
// più un documento con preferiti, esiti, stile degli avversari ed esercizi dello staff.
const COMUNE = 'lavagna_squadra';
const pianoId = (sid) => `${sid}_lavagna`;
const VISTE = [['settimana', 'Settimana'], ['esercizi', 'Esercizi'], ['gps', 'GPS'], ['metodo', 'Metodo']];
const GIORNO = 86400000;
const numeriTra = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const MOVIMENTO = numeriTra(4, 30).map((n) => ({ value: n, label: `${n} giocatori` }));
const PORTIERI = numeriTra(0, 4).map((n) => ({ value: n, label: n === 0 ? 'Nessun portiere' : n === 1 ? '1 portiere' : `${n} portieri` }));

/** Le spiegazioni complete stanno in un file a parte: arrivano appena si apre la pagina, così ci sono anche senza rete al campo. */
function useSpiegazioni() {
  const [tutte, setTutte] = useState(null);
  useEffect(() => { let vivo = true; import('../lib/spiegazioni').then((m) => { if (vivo) setTutte(m.SPIEGAZIONI); }).catch(() => {}); return () => { vivo = false; }; }, []);
  return tutte;
}

export default function Lavagna() {
  const { user } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  // I dati GPS stanno con il carico: li vede chi può già leggerlo.
  const vedeGps = can(user?.role, 'load.read');
  const viste = VISTE.filter(([k]) => k !== 'gps' || vedeGps);
  const vista = viste.some(([k]) => k === params.get('vista')) ? params.get('vista') : 'settimana';
  const { club } = useClub();
  const { data: carichiGps } = useCollection('trainingLoad', useMemo(() => [where('date', '>=', seasonStart(club.season))], [club.season]), vedeGps);

  const da = useMemo(() => { const d = new Date(Date.now() - 13 * GIORNO); d.setHours(0, 0, 0, 0); return d; }, []);
  const { data: eventi, loading, error } = useCollection('events', useMemo(() => [where('date', '>=', da), orderBy('date'), limit(60)], [da]));
  const { data: rosa, loading: rosaLoading } = useCollection('players', useMemo(() => [where('active', '==', true)], []));
  const { data: comune } = useDoc('matchFiles', COMUNE);

  const sedute = useMemo(() => eventi.filter((e) => e.type === 'training' && !e.cancelled && toDate(e.date)), [eventi]);
  const gare = useMemo(() => eventi.filter((e) => e.type === 'match' && !e.cancelled && toDate(e.date)), [eventi]);
  const settimane = useMemo(() => [...new Set(sedute.map((s) => lunedi(s.date)))].sort(), [sedute]);
  const [scelta, setScelta] = useState(null);
  const [giorno, setGiorno] = useState(null);
  const corrente = useMemo(() => {
    const prossima = sedute.find((s) => toDate(s.date).getTime() > Date.now() - 4 * 3600000);
    return prossima ? lunedi(prossima.date) : settimane[settimane.length - 1];
  }, [sedute, settimane]);
  const sett = settimane.includes(scelta) ? scelta : corrente;
  const dellaSettimana = useMemo(() => sedute.filter((s) => lunedi(s.date) === sett), [sedute, sett]);
  // Anche i piani delle sedute appena prima: servono a non riproporre gli stessi esercizi.
  const ids = useMemo(() => {
    const k = sedute.indexOf(dellaSettimana[0]);
    return [...sedute.slice(Math.max(0, k - 8), Math.max(0, k)), ...dellaSettimana.slice(0, 10)].map((s) => s.id);
  }, [dellaSettimana, sedute]);
  const { data: piani, ready: pianiPronti, error: pianiErrore } = useCollection('matchFiles', useMemo(() => [where('eventId', 'in', ids.length ? ids : ['-'])], [ids]), ids.length > 0);
  const pianoDi = useMemo(() => Object.fromEntries(piani.filter((p) => p.slot === 'lavagna').map((p) => [p.eventId, p])), [piani]);

  // La gara che si prepara: la prima dopo oggi (o dopo l'inizio di quella settimana), entro sei giorni dall'ultima seduta.
  const inizio = Math.max(toDate(dellaSettimana[0]?.date)?.getTime() || 0, sett === corrente ? Date.now() : 0);
  const fine = (toDate(dellaSettimana[dellaSettimana.length - 1]?.date)?.getTime() || 0) + 6 * GIORNO;
  const gara = gare.find((x) => toDate(x.date).getTime() > inizio && toDate(x.date).getTime() < fine) || null;
  const carichi = carichiSettimana(dellaSettimana, gare);
  // La gara appena giocata prima di una seduta, con i minuti di ciascuno: divide l'apertura in due gruppi.
  const prima = useMemo(() => Object.fromEntries(dellaSettimana.map((s) => [s.id, garaPrima(s, gare)])), [dellaSettimana, gare]);
  const idGare = useMemo(() => [...new Set(Object.values(prima).filter(Boolean).map((m) => m.id))], [prima]);
  const { data: schede } = useCollection('matchStats', useMemo(() => [where('eventId', 'in', idGare.length ? idGare : ['-'])], [idGare]), idGare.length > 0);
  const minutiDi = useMemo(() => Object.fromEntries(schede.map((m) => [m.eventId || m.id, Object.fromEntries(Object.entries(sheetTotals(m) || {}).map(([pid, t]) => [pid, t.minutes || 0]))])), [schede]);
  const avv = gara?.opponent ? scoutId(gara.opponent) : null;
  const stile = (avv && comune?.stili?.[avv]) || 'nd';
  const durata = comune?.durata || 90;
  const fisico = comune?.fisico !== false;
  const fav = comune?.fav || {}, esiti = comune?.esiti || {};
  const tutti = useMemo(() => [...ESERCIZI, ...Object.values(comune?.esercizi || {})], [comune?.esercizi]);
  const perId = useMemo(() => Object.fromEntries(tutti.map((d) => [d.id, d])), [tutti]);
  const trova = (id) => perId[id];

  const spiegazioni = useSpiegazioni();
  const [aperto, setAperto] = useState(null); // { id, sid, j, chi: id dei giocatori a cui tocca, n e gk scelti in libreria }
  const [mancano, setMancano] = useState(null); // seduta
  const [modulo, setModulo] = useState(null); // esercizio dello staff da aggiungere o correggere
  const storia = useRef([]);
  const [indietro, setIndietro] = useState(0);
  const visti = useRef({});

  const nomi = useMemo(() => nomiCorti(rosa), [rosa]);
  const byId = useMemo(() => Object.fromEntries(rosa.map((p) => [p.id, p])), [rosa]);

  const fallito = (e) => toast(errorText(e), 'error');
  const scriviComune = (data) => setDoc(doc(db, 'matchFiles', COMUNE), { slot: 'lavagna-comune', kind: 'lavagna', ...data, by: user.name, byId: user.uid, at: serverTimestamp() }, { merge: true });
  const scrivi = (s, piano) => (piano
    ? setDoc(doc(db, 'matchFiles', pianoId(s.id)), {
      eventId: s.id, slot: 'lavagna', kind: 'lavagna', obiettivo: piano.obiettivo, voci: piano.voci, mancano: piano.mancano || [], por: piano.por || null, num: piano.num || null,
      by: user.name, byId: user.uid, at: serverTimestamp()
    })
    : deleteDoc(doc(db, 'matchFiles', pianoId(s.id))));
  /** Salva una o più sedute e ricorda com'erano, per «Annulla». Non aspetta la rete: la coda del telefono pensa al resto. */
  const salva = (lista) => {
    storia.current = [...storia.current.slice(-19), lista.map(([s]) => [s, pianoDi[s.id] || null])];
    setIndietro(storia.current.length);
    lista.forEach(([s, p]) => scrivi(s, p).catch(fallito));
  };
  const annulla = () => {
    const ultimo = storia.current.pop();
    setIndietro(storia.current.length);
    ultimo?.forEach(([s, p]) => scrivi(s, p).catch(fallito));
  };

  const info = (s, i) => {
    const piano = pianoDi[s.id];
    const { lista, registrate } = presentiDi(s, rosa, piano?.mancano);
    const portieri = lista.filter((p) => p.position === 'POR').length, movimento = lista.length - portieri;
    // I numeri scelti a mano valgono finché il mister non segna le presenze; dopo, solo se ritoccati ancora.
    const num = piano?.num && (!registrate || piano.num.reg) ? piano.num : null;
    const n = num?.n ?? movimento, gk = num?.gk ?? portieri;
    const gara0 = prima[s.id];
    // Con un numero diverso dalla rosa prevista non si sa chi c'è: squadre a numero, senza nomi.
    return { s, piano, lista, registrate, num, movimento, portieri, aNumero: n !== movimento, gk, gara0, gruppi: gara0 && gruppi(lista, minutiDi[gara0.id]), n, carico: carichi[i], obiettivo: (piano?.voci.length && piano.obiettivo) || obiettivoDi(stile, carichi[i]) };
  };
  const giorni = dellaSettimana.map(info);
  const recenti = new Set(piani.filter((p) => p.slot === 'lavagna' && !dellaSettimana.some((s) => s.id === p.eventId)).flatMap((p) => [...p.voci.map((v) => v.id), p.por]));
  const contesto = (g, obiettivo = g.obiettivo) => ({ n: g.n, gk: g.gk, obiettivo, carico: g.carico, stile, fav, fb: esiti, tutti, fisico, dopoGara: !!g.gara0, recenti });
  const usatiFuori = (sid) => new Set(giorni.filter((g) => g.s.id !== sid).flatMap((g) => g.piano?.voci.map((v) => v.id) || []));

  const creaSettimana = () => {
    const ora = Date.now();
    const futuri = giorni.filter((g) => toDate(g.s.date).getTime() > ora - 3 * 3600000);
    if (!futuri.length) { toast('Le sedute di questa settimana sono già passate', 'error'); return; }
    const usati = new Set(giorni.filter((g) => !futuri.includes(g)).flatMap((g) => g.piano?.voci.map((v) => v.id) || []));
    salva(futuri.map((g) => {
      const obiettivo = obiettivoDi(stile, g.carico);
      const voci = componi(contesto(g, obiettivo), durata, usati), por = lavoroPortieri(g.carico, g.gk, new Set([...usati, ...recenti]));
      usati.add(por);
      return [g.s, { obiettivo, voci, mancano: g.piano?.mancano, num: g.piano?.num, por }];
    }));
    toast(futuri.length === 1 ? 'Seduta pronta' : `${futuri.length} sedute pronte`);
  };
  const creaSeduta = (g, obiettivo = g.obiettivo) => salva([[g.s, { obiettivo, voci: componi(contesto(g, obiettivo), durata, usatiFuori(g.s.id)), mancano: g.piano?.mancano, num: g.piano?.num, por: lavoroPortieri(g.carico, g.gk, recenti) }]]);
  const cambiaVoci = (g, fn) => salva([[g.s, { ...g.piano, obiettivo: g.obiettivo, voci: fn(g.piano?.voci || []) }]]);
  const dopo = (lista, id) => lista[(lista.indexOf(id) + 1) % lista.length];
  const cambia = (g, j, secondo) => {
    const v = g.piano.voci[j], chiave = `${g.s.id}-${v.b}`;
    // La parte fisica ha le sue alternative, diverse per chi ha giocato e chi no.
    if (v.fi) {
      cambiaVoci(g, (voci) => voci.map((x, k) => (k !== j ? x : secondo ? { ...x, alt: dopo(COMPENSATIVI, x.alt) } : { ...x, id: dopo(apertureFisiche(g.carico, !!g.gara0), x.id) })));
      return;
    }
    const gia = (visti.current[chiave] ||= []);
    const inUso = [...usatiFuori(g.s.id), ...g.piano.voci.map((x) => x.id)];
    let d = scegli(v.b, contesto(g), new Set([...inUso, ...gia]));
    if (!d) { visti.current[chiave] = []; d = scegli(v.b, contesto(g), new Set(inUso)); }
    if (!d) { toast('Nessun altro esercizio adatto con questi presenti', 'error'); return; }
    visti.current[chiave].push(v.id);
    cambiaVoci(g, (voci) => voci.map((x, k) => (k === j ? nuovaVoce(d.id, v.b, v.m) : x)));
  };
  /** Giocatori di movimento (`n`) o portieri (`gk`) di una o più sedute; vuoto torna a contare la rosa. */
  const scegliNumeri = (lista, campo, v) => salva(lista.map((g) => {
    const num = { ...g.num, [campo]: v === '' ? null : +v, reg: g.registrate };
    return [g.s, { ...g.piano, obiettivo: g.obiettivo, voci: g.piano?.voci || [], num: num.n == null && num.gk == null ? null : num }];
  }));
  const stretta = (g, v) => { const d = trova(v.id); if (!d || v.fi) return false; const o = organizza(d, g.n, g.gk); return o.no || o.fuori > Math.max(3, g.n * 0.2); };
  /** Cambia solo gli esercizi che con quei numeri non si possono fare, o che lascerebbero fuori troppi. */
  const adatta = (g) => {
    const inUso = new Set([...usatiFuori(g.s.id), ...g.piano.voci.map((v) => v.id)]);
    let fatti = 0;
    const voci = g.piano.voci.map((v) => {
      if (!stretta(g, v)) return v;
      const d = scegli(v.b, contesto(g), inUso);
      if (!d || stretta(g, { id: d.id })) return v;
      inUso.add(d.id); fatti++;
      return nuovaVoce(d.id, v.b, v.m);
    });
    if (!fatti) { toast('Non ho esercizi più adatti a questi numeri', 'error'); return; }
    cambiaVoci(g, () => voci);
    toast(fatti === 1 ? 'Cambiato un esercizio' : `Cambiati ${fatti} esercizi`);
  };
  const aggiungi = (g, d) => {
    const m = metaDi(d), ordine = 'APSGX';
    cambiaVoci(g, (voci) => {
      const k = voci.findIndex((x) => ordine.indexOf(x.b) > ordine.indexOf(m.b));
      const out = [...voci]; out.splice(k < 0 ? voci.length : k, 0, nuovaVoce(d.id, m.b, d.m || 15)); return out;
    });
    toast(`Aggiunto a ${fmtShort(g.s.date)}`);
  };

  const cambiaPortieri = (g) => salva([[g.s, { ...g.piano, por: lavoroPortieri(g.carico, g.gk, new Set([g.piano.por])) }]]);
  const squadreDi = (g, v) => {
    const d = trova(v.id);
    if (!d || g.aNumero) return null;
    return v.sq ? riallinea(v.sq, g.lista) : squadre(d, g.lista, v.sd);
  };
  const copia = async () => {
    const pronti = giorni.filter((g) => g.piano?.voci.length);
    if (!pronti.length) { toast('Prima crea la settimana', 'error'); return; }
    const elenco = (l) => l.map((id) => nomi[id]).filter(Boolean).join(', ');
    const testo = [`*Allenamenti${gara?.opponent ? `: prepariamo ${gara.opponent}` : ''}*`, ...pronti.map((g) => {
      const h = orari(g.piano.voci, g.s.date, durata);
      const portieri = g.gk > 0 && trova(g.piano.por);
      return [`\n*${capitalize(fmtShort(g.s.date))}* · ${OBIETTIVI[g.obiettivo][0]} (${g.n} più ${g.gk === 1 ? '1 portiere' : `${g.gk} portieri`})`, portieri && `\nPortieri a parte: ${portieri.t}`, ...g.piano.voci.map((v, j) => {
        const d = trova(v.id);
        if (!d) return null;
        if (v.fi) {
          const a = trova(v.alt), dosi = (x) => `${x.t}${x.ds ? ` (${x.ds})` : ''}`;
          return [`\n${h[j]} *Parte fisica*, ${v.m} minuti`, ...(a ? [`Almeno ${SOGLIA_MINUTI}' in gara: ${dosi(d)}`, g.gruppi && elenco(g.gruppi.tanto), `Meno di ${SOGLIA_MINUTI}': ${dosi(a)}`, g.gruppi && elenco(g.gruppi.poco)] : [dosi(d)])].filter(Boolean).join('\n');
        }
        const sq = squadreDi(g, v), righe = [`\n${h[j]} *${BLOCCHI[v.b]}*, ${v.m} minuti\n${d.t} (${d.f || 'campo libero'})`];
        if (sq && situazionale(d)) {
          sq.campi.forEach((c, k) => righe.push(...[sq.campi.length > 1 && `Campo ${k + 1}`, `Arancio: ${elenco(c.o)}`, c.w.length && `Bianchi: ${elenco(c.w)}`, c.j.length && `${treSquadre(d) ? 'Gialli' : aFile(d) ? 'In più' : 'Jolly'}: ${elenco(c.j)}`].filter(Boolean)));
          if (sq.fuori.length) righe.push(`A rotazione: ${elenco(sq.fuori)}`);
        } else if (situazionale(d)) righe.push(...righeNumeri(d, g.n, g.gk));
        return righe.join('\n');
      }).filter(Boolean)].join('\n');
    })].join('\n');
    toast((await copyText(testo)) ? 'Copiato: incollalo nel gruppo dello staff' : 'Copia non riuscita', 'ok');
  };

  if (loading || rosaLoading) return <Loading />;
  const sel = giorni.find((g) => g.s.id === giorno) || giorni.find((g) => toDate(g.s.date).getTime() > Date.now() - 4 * 3600000) || giorni[giorni.length - 1];
  const gAperto = aperto?.sid ? giorni.find((g) => g.s.id === aperto.sid) : sel;
  const voceAperta = aperto?.sid ? gAperto?.piano?.voci[aperto.j] : null;
  const posizione = settimane.indexOf(sett);
  const daFare = giorni.filter((g) => toDate(g.s.date).getTime() > Date.now() - 3 * 3600000);

  return (
    <>
      <div className="pagehead">
        <div><h1>Idee per seduta</h1><p>{gara?.opponent ? `Prossima gara: ${gara.opponent}, ${fmtShort(gara.date)}` : 'Sedute in quattro blocchi, con le squadre già fatte'}</p></div>
      </div>
      <div className="chiprow" role="group" aria-label="Viste">
        {viste.map(([k, l]) => <button key={k} className={`chip ${vista === k ? 'chip--on' : ''}`} aria-pressed={vista === k} onClick={() => setParams(k === 'settimana' ? {} : { vista: k }, { replace: true })}>{l}</button>)}
      </div>
      {(error || pianiErrore) && <Alert level="error">Lettura non riuscita: {(error || pianiErrore).code || (error || pianiErrore).message}</Alert>}

      {vista === 'settimana' && (!sel ? (
        <Card><Empty title="Nessuna seduta in calendario">Le sedute delle prossime settimane si creano da sole nei giorni fissi, oppure da Allenamenti.</Empty></Card>
      ) : (
        <>
          <div className="lv-settimana">
            <Button size="sm" variant="ghost" aria-label="Settimana prima" disabled={posizione <= 0} onClick={() => { setScelta(settimane[posizione - 1]); setGiorno(null); }}>‹</Button>
            <b>{intervallo(dellaSettimana)}</b>
            <Button size="sm" variant="ghost" aria-label="Settimana dopo" disabled={posizione >= settimane.length - 1} onClick={() => { setScelta(settimane[posizione + 1]); setGiorno(null); }}>›</Button>
          </div>
          <Card>
            <div className="row2">
              <Field label={gara?.opponent ? `Come gioca ${gara.opponent}` : 'Come gioca l\'avversario'}>
                <Select id="lv-stile" value={stile} disabled={!avv} onChange={(e) => scriviComune({ stili: { [avv]: e.target.value } }).catch(fallito)}
                  options={Object.entries(STILI).map(([value, v]) => ({ value, label: v[0] }))} />
              </Field>
              <Field label="Durata">
                <Select id="lv-durata" value={durata} onChange={(e) => {
                  const nuova = +e.target.value;
                  scriviComune({ durata: nuova }).catch(fallito);
                  const conPiano = giorni.filter((g) => g.piano?.voci.length && toDate(g.s.date) > new Date());
                  if (conPiano.length) salva(conPiano.map((g) => [g.s, { ...g.piano, voci: ripartisci(g.piano.voci, nuova) }]));
                }} options={[75, 90, 105].map((v) => ({ value: v, label: `${v} minuti` }))} />
              </Field>
            </div>
            <div className="row2">
              {[['n', 'Giocatori di movimento', MOVIMENTO], ['gk', 'Portieri', PORTIERI]].map(([k, l, opzioni]) => {
                const valori = [...new Set(daFare.map((g) => g.num?.[k] ?? ''))], misto = valori.length > 1;
                return (
                  <Field key={k} label={l}>
                    <Select id={`lv-${k}`} value={misto ? 'misto' : valori[0] ?? ''} disabled={!pianiPronti || !daFare.length} onChange={(e) => scegliNumeri(daFare, k, e.target.value)}
                      options={[...(misto ? [{ value: 'misto', label: 'Diversi per giorno' }] : []), { value: '', label: 'Dalla rosa' }, ...opzioni]} />
                  </Field>
                );
              })}
            </div>
            <p style={{ color: 'var(--muted)', fontSize: 13, margin: '-4px 0 12px' }}>Valgono per tutte le sedute della settimana ancora da fare. Ogni giorno si può cambiare più sotto.</p>
            <label className="lv-spunta"><input type="checkbox" checked={fisico} onChange={(e) => scriviComune({ fisico: e.target.checked }).catch(fallito)} /><span>Apri con la parte fisica, da concordare con il preparatore</span></label>
            <p style={{ color: 'var(--ink-soft)', fontSize: 14 }}>{gara?.opponent ? STILI[stile][1] : 'Nessuna gara in calendario dopo queste sedute: gli obiettivi restano generali.'}</p>
            <div className="btnrow">
              <Button onClick={creaSettimana} disabled={!pianiPronti}>{giorni.some((g) => g.piano?.voci.length) ? 'Rifai la settimana' : 'Crea la settimana'}</Button>
              <Button variant="ghost" onClick={annulla} disabled={!indietro}>Annulla</Button>
              <Button variant="secondary" onClick={copia}>Copia per lo staff</Button>
            </div>
          </Card>

          {giorni.every((g) => g.piano?.voci.length) && controllaSettimana(giorni.map((g) => g.piano.voci), trova).map((x) => <div key={x} style={{ marginTop: 12 }}><Alert level="warn">{x}.</Alert></div>)}
          <div className="chiprow" style={{ marginTop: 12 }} role="group" aria-label="Sedute">
            {giorni.map((g) => <button key={g.s.id} className={`chip ${g === sel ? 'chip--on' : ''}`} aria-pressed={g === sel} onClick={() => setGiorno(g.s.id)}>{capitalize(fmtShort(g.s.date))}</button>)}
          </div>
          <Seduta g={sel} durata={durata} trova={trova} esiti={esiti} pronti={pianiPronti} gps={carichiGps.find((l) => (l.eventId || l.id) === sel.s.id)?.gps}
            onMancano={() => setMancano(sel.s)} onCrea={() => creaSeduta(sel)} onObiettivo={(o) => creaSeduta(sel, o)}
            onApri={(j) => setAperto({ id: sel.piano.voci[j].id, sid: sel.s.id, j })} onApriFisica={(id, chi) => setAperto({ id, chi })} onPortieri={() => cambiaPortieri(sel)}
            onNumeri={(k, v) => scegliNumeri([sel], k, v)} onAdatta={sel.piano?.voci.some((v) => stretta(sel, v)) ? () => adatta(sel) : null}
            onMinuti={(j, q) => cambiaVoci(sel, (voci) => voci.map((v, k) => (k === j ? { ...v, m: Math.max(5, Math.min(60, q > 0 ? Math.floor(v.m / 5) * 5 + 5 : Math.ceil(v.m / 5) * 5 - 5)) } : v)))}
            onCambia={(j, secondo) => cambia(sel, j, secondo)}
            onSu={(j) => cambiaVoci(sel, (voci) => { const o = [...voci]; [o[j - 1], o[j]] = [o[j], o[j - 1]]; return o; })}
            onTogli={(j) => cambiaVoci(sel, (voci) => voci.filter((_, k) => k !== j))} />
        </>
      ))}

      {vista === 'esercizi' && <Libreria tutti={tutti} fav={fav} onApri={(id, numeri) => setAperto({ id, ...numeri })} onNuovo={() => setModulo({})} />}
      {vista === 'gps' && <Gps eventi={eventi} carichi={carichiGps} rosa={rosa} user={user} scrive={can(user?.role, 'load.write')} />}
      {vista === 'metodo' && <Metodo />}

      {aperto && trova(aperto.id) && (
        <Scheda key={`${aperto.id}-${aperto.sid || ''}-${aperto.j ?? ''}`} d={trova(aperto.id)} g={gAperto} voce={voceAperta} sq={voceAperta ? squadreDi(gAperto, voceAperta) : null}
          nomi={nomi} byId={byId} tutti={tutti} fav={!!fav[aperto.id]} esito={esiti[aperto.id]} giorni={giorni} chi={aperto.chi} sp={spiegazioni?.[aperto.id]} iniziali={aperto}
          onClose={() => setAperto(null)} onApri={(id, numeri) => setAperto({ id, ...numeri })}
          onSquadre={(patch) => cambiaVoci(gAperto, (voci) => voci.map((v, k) => (k === aperto.j ? patch(v) : v)))}
          onFav={() => scriviComune({ fav: { [aperto.id]: fav[aperto.id] ? deleteField() : true } }).catch(fallito)}
          onEsito={(k) => scriviComune({ esiti: { [aperto.id]: esiti[aperto.id] === k ? deleteField() : k } }).catch(fallito)}
          onAggiungi={(g) => aggiungi(g, trova(aperto.id))}
          onModifica={() => { setModulo(trova(aperto.id)); setAperto(null); }}
          onElimina={() => scriviComune({ esercizi: { [aperto.id]: deleteField() } }).then(() => toast('Esercizio eliminato')).catch(fallito).finally(() => setAperto(null))} />
      )}
      {mancano && <ChiManca g={giorni.find((g) => g.s.id === mancano.id)} rosa={rosa} onClose={() => setMancano(null)}
        onSalva={(out) => { const g = giorni.find((x) => x.s.id === mancano.id); salva([[g.s, { ...g.piano, obiettivo: g.obiettivo, voci: g.piano?.voci || [], mancano: out }]]); setMancano(null); }} />}
      {modulo && <ModuloEsercizio d={modulo} onClose={() => setModulo(null)}
        onSalva={(e) => { scriviComune({ esercizi: { [e.id]: e } }).catch(fallito); toast('Esercizio salvato'); setModulo(null); }} />}
    </>
  );
}

function intervallo(sedute) {
  const a = toDate(sedute[0]?.date), b = toDate(sedute[sedute.length - 1]?.date);
  if (!a) return '';
  const f = (d, o) => d.toLocaleDateString('it-IT', o);
  const stesso = a.getMonth() === b.getMonth();
  return a.getTime() === b.getTime() ? f(a, { day: 'numeric', month: 'long' }) : `${f(a, stesso ? { day: 'numeric' } : { day: 'numeric', month: 'long' })} – ${f(b, { day: 'numeric', month: 'long' })}`;
}

/* ------------------------------- la seduta ------------------------------- */

function Seduta({ g, durata, trova, esiti, pronti, gps, onMancano, onCrea, onObiettivo, onApri, onApriFisica, onPortieri, onNumeri, onAdatta, onMinuti, onCambia, onSu, onTogli }) {
  const voci = g.piano?.voci || [];
  const tot = minuti(voci), pausa = durata - tot;
  const avvisi = voci.length ? controlla(voci, trova, { n: g.n, gk: g.gk, durata, carico: g.carico }) : [];
  const portieri = voci.length && g.gk > 0 ? trova(g.piano.por) : null;
  const mm = gps && mediaSquadra(gps).mm, esito = gps && rispetto(g.carico, mm);
  const ore = orari(voci, g.s.date, durata);
  let prima = '';
  return (
    <Card>
      <div className="spread" style={{ alignItems: 'flex-start' }}>
        <div>
          <h2 style={{ marginBottom: 2 }}>{capitalize(fmtShort(g.s.date))}, {fmtTime(g.s.date)}</h2>
          <small style={{ color: 'var(--muted)' }}>{CARICHI[g.carico].label}</small>
        </div>
        <div style={{ textAlign: 'right' }}>
          <Badge tone={g.registrate ? 'green' : 'grey'}>{g.n} + {g.gk} {g.gk === 1 ? 'portiere' : 'portieri'}</Badge>
          {!g.registrate && <div style={{ marginTop: 6 }}><Button size="sm" variant="secondary" onClick={onMancano}>Chi manca</Button></div>}
        </div>
      </div>
      {mm != null && <Alert level={esito === 'giusto' ? 'ok' : 'warn'}>Misurato con il GPS: {Math.round(mm)} metri al minuto{esito === 'sotto' ? ', sotto l\'obiettivo del giorno' : esito === 'sopra' ? ', più del previsto per la vigilia' : ''}.</Alert>}
      <p style={{ color: 'var(--muted)', fontSize: 13, margin: '6px 0 12px' }}>
        {g.registrate ? 'Presenze segnate dal mister in Allenamenti.' : 'Previsti: la rosa senza infortunati e senza chi hai tolto. Quando il mister segna le presenze valgono quelle.'}
      </p>
      <div className="row2">
        <Field label="Giocatori di movimento"><Select id="lv-n-giorno" value={g.num?.n ?? ''} disabled={!pronti} onChange={(e) => onNumeri('n', e.target.value)} options={[{ value: '', label: `${g.registrate ? 'Presenti' : 'Dalla rosa'}: ${g.movimento}` }, ...MOVIMENTO]} /></Field>
        <Field label="Portieri"><Select id="lv-gk-giorno" value={g.num?.gk ?? ''} disabled={!pronti} onChange={(e) => onNumeri('gk', e.target.value)} options={[{ value: '', label: `${g.registrate ? 'Presenti' : 'Dalla rosa'}: ${g.portieri}` }, ...PORTIERI]} /></Field>
      </div>
      {g.aNumero && <p style={{ color: 'var(--muted)', fontSize: 13, margin: '-4px 0 12px' }}>Hai scelto {g.n} invece di {g.movimento}: le squadre sono a numero. Per avere i nomi rimetti la prima voce e indica chi manca.</p>}
      <Field label="Obiettivo della seduta" hint={OBIETTIVI[g.obiettivo][1]}>
        <Select id="lv-obiettivo" value={g.obiettivo} disabled={!pronti} onChange={(e) => onObiettivo(e.target.value)} options={Object.entries(OBIETTIVI).map(([value, v]) => ({ value, label: v[0] }))} />
      </Field>

      {!voci.length ? (
        pronti ? <Empty title="Seduta ancora da preparare" action={<Button onClick={onCrea}>Crea questa seduta</Button>}>Quattro blocchi pronti in un tocco, da ritoccare come vuoi.</Empty> : <Loading />
      ) : (
        <>
          <div className="lv-barra" aria-hidden="true">{voci.map((v, i) => <i key={i} className={v.b === 'X' ? 'x' : ''} style={{ width: `${(v.m / Math.max(durata, tot)) * 100}%` }} />)}</div>
          <p style={{ fontSize: 13, color: 'var(--muted)' }}>{tot} min di lavoro, {pausa >= 0 ? `${pausa} di pause` : 'oltre la durata'}</p>
          {avvisi.length ? (
            <Alert level="warn"><strong>Da sistemare</strong><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{avvisi.map((a) => <li key={a}>{a}</li>)}</ul></Alert>
          ) : <Alert level="ok">In regola con il metodo: quattro blocchi, almeno tre con avversari, pause sotto controllo.</Alert>}
          {onAdatta && <div className="btnrow" style={{ marginTop: 10 }}><Button onClick={onAdatta}>Adatta a {g.n} giocatori e {g.gk} {g.gk === 1 ? 'portiere' : 'portieri'}</Button></div>}
          <Attese voci={voci} trova={trova} n={g.n} />
          {portieri && (
            <div className="lv-voce" style={{ marginTop: 12 }}>
              <div className="lv-gruppo"><b>Portieri, in parallelo</b><Button size="sm" variant="ghost" onClick={onPortieri}>Cambia</Button></div>
              <Riga d={portieri} onClick={() => onApriFisica(portieri.id, g.lista.filter((p) => p.position === 'POR').map((p) => p.id))}><small>{portieri.f}</small></Riga>
            </div>
          )}
          {voci.map((v, j) => {
            const d = trova(v.id), nuovo = v.b !== prima;
            prima = v.b;
            const o = d && organizza(d, g.n, g.gk);
            return (
              <div key={`${v.id}-${j}`}>
                {nuovo && <div className="lv-blocco"><span>{v.fi ? 'Parte fisica' : BLOCCHI[v.b]}</span><small>{ore[j]}</small></div>}
                <div className="lv-voce" style={nuovo ? { marginTop: 0 } : undefined}>
                  {!d ? <small>Esercizio non più disponibile</small> : v.fi && v.alt && trova(v.alt) ? (
                    <>
                      {[['tanto', d, `Almeno ${SOGLIA_MINUTI}′`], ['poco', trova(v.alt), `Meno di ${SOGLIA_MINUTI}′`]].map(([k, x, chi]) => (
                        <div key={k} className="lv-meta">
                          <div className="lv-gruppo"><b>{chi} in gara{g.gruppi && !g.aNumero ? `: ${g.gruppi[k].length}` : ''}</b><Button size="sm" variant="ghost" onClick={() => onCambia(j, k === 'poco')}>Cambia</Button></div>
                          <Riga d={x} onClick={() => onApriFisica(x.id, g.gruppi?.[k])}><small>{x.ds || x.f}</small></Riga>
                        </div>
                      ))}
                      {!g.gruppi && <small style={{ color: 'var(--muted)' }}>I nomi compaiono quando la scheda{g.gara0?.opponent ? ` con ${g.gara0.opponent}` : ' gara'} ha i minuti.</small>}
                    </>
                  ) : (
                    <Riga d={d} onClick={() => onApri(j)}>
                      <small>{TIPI[metaDi(d).t]?.[0] || CATEGORIE[d.c]}, {d.f || 'campo libero'}</small><small className={o.no ? 'lv-no' : ''}>{o.testo}</small>{esiti[d.id] && <small>{ESITI[esiti[d.id]][1]}</small>}
                    </Riga>
                  )}
                  <div className="lv-comandi">
                    <Button size="sm" variant="ghost" aria-label="Meno minuti" onClick={() => onMinuti(j, -5)}>−</Button><b>{v.m}′</b>
                    <Button size="sm" variant="ghost" aria-label="Più minuti" onClick={() => onMinuti(j, 5)}>+</Button>
                    {!(v.fi && v.alt) && <Button size="sm" variant="ghost" onClick={() => onCambia(j)}>Cambia</Button>}
                    {j > 0 && <Button size="sm" variant="ghost" aria-label="Sposta su" onClick={() => onSu(j)}>↑</Button>}
                    <Button size="sm" variant="ghost" onClick={() => onTogli(j)}>Togli</Button>
                  </div>
                </div>
              </div>
            );
          })}
        </>
      )}
    </Card>
  );
}

const Riga = ({ d, onClick, children }) => (
  <button className="lv-apri" onClick={onClick}><CampoEsercizio d={d} /><span><strong>{d.t}</strong>{children}</span></button>
);

/** Gli stimoli più alti della seduta per tutta la squadra: cosa ci si aspetta di leggere poi sul GPS. */
function Attese({ voci, trova, n }) {
  const l = voci.map((v) => trova(v.id)).filter(Boolean).map((d) => stimoli(d, n));
  return <Stimoli s={Object.fromEntries(Object.keys(STIMOLI).map((k) => [k, Math.max(0, ...l.map((x) => x[k]))]))} />;
}
const LIVELLO = ['quasi niente', 'poco', 'abbastanza', 'molto'];
const Stimoli = ({ s }) => (
  <dl className="lv-stimoli">{Object.entries(STIMOLI).map(([k, [nome, cosa]]) => (
    <div key={k}><dt>{nome}<small>{cosa}</small></dt><dd aria-label={LIVELLO[s[k]]}>{[1, 2, 3].map((i) => <i key={i} className={i <= s[k] ? 'on' : ''} />)}</dd></div>
  ))}</dl>
);

function ChiManca({ g, rosa, onSalva, onClose }) {
  const [via, setVia] = useState(() => new Set(g?.piano?.mancano || []));
  const tocca = (id) => setVia((v) => { const n = new Set(v); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <Sheet title={`Chi manca · ${fmtShort(g.s.date)}`} onClose={onClose}>
      <Alert level="info">Serve solo a fare le squadre. Le presenze vere si segnano sempre in Allenamenti.</Alert>
      <div className="plist">
        {sortPlayers(rosa).map((p) => {
          const inf = !!p.injury?.active, no = inf || via.has(p.id);
          return (
            <button key={p.id} className={`prow ${no ? 'prow--selected' : ''}`} disabled={inf} aria-pressed={no} onClick={() => tocca(p.id)}>
              <span className="prow__num">{p.position}</span>
              <span className="prow__body"><span className="prow__name">{p.fullName}</span><span className="prow__meta"><span>{inf ? 'Infortunato' : no ? 'Manca' : 'C\'è'}</span></span></span>
            </button>
          );
        })}
      </div>
      <div className="btnrow" style={{ marginTop: 12 }}><Button onClick={() => onSalva([...via])}>Salva</Button><Button variant="ghost" onClick={onClose}>Annulla</Button></div>
    </Sheet>
  );
}

/* ------------------------------- la scheda ------------------------------- */

function Scheda({ d, g, voce, sq, nomi, byId, tutti, fav, esito, giorni, chi, sp, iniziali, onClose, onApri, onSquadre, onFav, onEsito, onAggiungi, onModifica, onElimina }) {
  const [avvio, setAvvio] = useState(0);
  const [campo, setCampo] = useState(0);
  const [primo, setPrimo] = useState(null);
  const [sicuro, setSicuro] = useState(false);
  const m = metaDi(d), ty = TIPI[m.t], [fTesto, fLink] = fonte(d);
  const toast = useToast();
  // Nella seduta valgono i numeri di quel giorno; aperta dalla libreria si provano qui.
  const [numeri, setNumeri] = useState({ n: iniziali?.n ?? g?.n ?? 18, gk: iniziali?.gk ?? g?.gk ?? 2 });
  const { n, gk } = voce ? g : numeri;
  const o = organizza(d, n, gk);
  // Metri a testa con chi gioca, o con il minimo se non bastano.
  const nCampo = !o.no ? Math.round((n - o.fuori) / o.campi) : d.lo, mq = metriATesta(d, nCampo), st = stimoli(d, nCampo);
  const pb = pianoB(d, n, tutti), minutiOggi = voce?.m || d.m;
  const aParte = ['fis', 'por'].includes(d.c);
  const portieri = useMemo(() => (g?.lista || []).filter((p) => p.position === 'POR').map((p) => p.id).slice(0, g?.gk), [g]);
  const gira = portieri.length ? portieri.slice((voce?.sd || 0) % portieri.length).concat(portieri.slice(0, (voce?.sd || 0) % portieri.length)) : [];
  const c = sq?.campi[Math.min(campo, sq.campi.length - 1)];
  const conSquadre = !!c && c.w.length > 0;
  // Sul disegno basta il cognome.
  const sul = conSquadre ? nomiSulCampo(d, c, gira, byId).map((id) => id && accorcia(byId[id], byId)) : null;
  const tocca = (id) => {
    if (!primo) { setPrimo(id); return; }
    if (primo !== id) onSquadre((v) => ({ ...v, sq: scambia(sq, primo, id) }));
    setPrimo(null);
  };
  const nomeTerzi = treSquadre(d) ? 'Gialli' : aFile(d) ? 'In più' : 'Jolly';
  const gruppo = (colore, nome, ids) => (ids?.length ? (
    <div key={nome} className="lv-squadra"><span><i style={{ background: colore }} />{nome} ({ids.length})</span>
      <div>{ids.map((id) => <button key={id} className={`chip ${primo === id ? 'chip--on' : ''}`} aria-pressed={primo === id} onClick={() => tocca(id)}>{nomi[id] || 'Non in rosa'}</button>)}</div></div>
  ) : null);

  const copia = async () => {
    const elenco = (l) => l.map((id) => nomi[id]).filter(Boolean).join(', ');
    const squadre0 = conSquadre ? sq.campi.flatMap((x, i) => [sq.campi.length > 1 && `Campo ${i + 1}`, `Arancio: ${elenco(x.o)}`, `Bianchi: ${elenco(x.w)}`, x.j.length && `${nomeTerzi}: ${elenco(x.j)}`]).concat(sq.fuori.length && `A rotazione: ${elenco(sq.fuori)}`).filter(Boolean) : [];
    toast((await copyText(testoScheda(d, sp, { n: chi?.length || n, gk, m: minutiOggi, squadre: squadre0 }))) ? 'Copiata: incollala nel gruppo dello staff' : 'Copia non riuscita', 'ok');
  };

  return (
    <Sheet title={d.t} onClose={onClose}>
      <div className="lv-scheda">
        <p style={{ color: 'var(--muted)', fontSize: 13.5 }}>{BLOCCHI[m.b]}{ty ? `, ${ty[0].toLowerCase()}` : ''}{m.f.length ? `. ${m.f.map((f) => OBIETTIVI[f][0]).join(', ')}` : ''}{scuola(d) ? `. Scuola: ${SCUOLE[scuola(d)]}` : ''}</p>
        <CampoEsercizio d={d} nomi={sul} avvio={avvio} grande />
        {d.g && <p style={{ color: 'var(--muted)', fontSize: 12.5, margin: '6px 0 10px' }}>{d.c === 'por' || d.c === 'fis' ? '' : treSquadre(d) ? 'Arancio, bianco e giallo: le tre squadre.' : 'Arancio: noi. Bianco: avversari. Giallo: jolly.'} Linea continua: palla. Tratteggio: corsa.</p>}
        <div className="btnrow">
          {/[>~=!]/.test(d.g || '') && <Button size="sm" onClick={() => setAvvio((v) => v + 1)}>Guarda il movimento</Button>}
          <Button size="sm" variant={fav ? 'primary' : 'ghost'} aria-pressed={fav} onClick={onFav}>{fav ? '★ Preferito' : '☆ Preferito'}</Button>
          <Button size="sm" variant="ghost" onClick={copia}>Copia scheda</Button>
          {d.own && <Button size="sm" variant="ghost" onClick={onModifica}>Modifica</Button>}
          {d.own && <Button size="sm" variant="ghost" onClick={() => (sicuro ? onElimina() : setSicuro(true))}>{sicuro ? 'Tocca ancora per eliminare' : 'Elimina'}</Button>}
        </div>

        {!d.own && <><h3>In breve</h3><p>{d.set} {d.how}</p></>}
        {sp && <><h3>A cosa serve</h3><p>{sp.serve}</p></>}

        {chi?.length > 0 ? <><h3>Tocca a</h3><p>{chi.map((id) => nomi[id]).filter(Boolean).join(', ')}</p></> : (
          <>
            <h3>{voce ? `${capitalize(fmtShort(g.s.date))}: ${n} di movimento e ${gk === 1 ? '1 portiere' : `${gk} portieri`}` : 'Quanti siete'}</h3>
            {!voce && !aParte && (
              <div className="row2">
                <Field label="Giocatori di movimento"><Select id="lv-n-scheda" value={n} onChange={(e) => setNumeri((v) => ({ ...v, n: +e.target.value }))} options={MOVIMENTO} /></Field>
                <Field label="Portieri"><Select id="lv-gk-scheda" value={gk} onChange={(e) => setNumeri((v) => ({ ...v, gk: +e.target.value }))} options={PORTIERI} /></Field>
              </div>
            )}
            <ul className={o.no ? 'lv-no' : undefined}>{righeNumeri(d, n, gk).map((x) => <li key={x}>{x}.</li>)}</ul>
            {!d.own && !aParte && <p style={{ color: 'var(--muted)', fontSize: 13, marginTop: 6 }}>Funziona da {d.lo} a {d.hi * d.s} giocatori di movimento.</p>}
          </>
        )}
        {voce && conSquadre && (
          <>
            <div className="spread" style={{ marginTop: 16 }}><h3 style={{ margin: 0 }}>Squadre</h3>
              <Button size="sm" variant="secondary" onClick={() => { setPrimo(null); onSquadre(({ sq: _, ...v }) => ({ ...v, sd: Math.floor(Math.random() * 1e6) })); }}>Rimescola</Button></div>
            <p style={{ color: 'var(--muted)', fontSize: 13, margin: '4px 0 0' }}>{primo ? `Ora tocca chi scambiare con ${nomi[primo]}.` : 'Tocca due nomi per scambiarli.'}</p>
            {sq.campi.length > 1 && <div className="chiprow" style={{ margin: '8px 0 0' }}>{sq.campi.map((_, i) => <button key={i} className={`chip ${i === campo ? 'chip--on' : ''}`} aria-pressed={i === campo} onClick={() => setCampo(i)}>Campo {i + 1}</button>)}</div>}
            {gruppo('#FF6A1A', 'Arancio', c.o)}
            {gruppo('#fff', 'Bianchi', c.w)}
            {gruppo('#FFD23F', nomeTerzi, c.j)}
            {gruppo('var(--grey-bg)', 'A rotazione', sq.fuori)}
            {sul.filter(Boolean).length < c.o.length + c.w.length && <p style={{ color: 'var(--muted)', fontSize: 13, marginTop: 8 }}>Nel disegno c'è chi parte: gli altri della stessa squadra si alternano.</p>}
          </>
        )}

        {pb && !chi && <p style={{ marginTop: 10 }}>Se all'ultimo siete {pb.max} o meno: <button className="chip" onClick={() => onApri(pb.d.id, { n: pb.max, gk })} style={{ whiteSpace: 'normal', textAlign: 'left' }}>{pb.d.t}</button></p>}

        <h3>Cosa preparare</h3>
        <div className="lv-dati"><div><small>Campo</small><b>{d.f || 'Libero'}</b></div><div><small>Spazio</small><b>{spazio(d, nCampo)}{mq && d.c !== 'fis' ? `, ${mq} m² a testa` : ''}</b></div><div><small>Intensità</small><b>{['', 'Bassa', 'Media', 'Alta'][d.i] || 'Media'}</b></div></div>
        {!d.own && <ul>{materiale(d, chi?.length || n, gk).map((x) => <li key={x}>{x}</li>)}</ul>}

        <h3>{sp ? 'Passo per passo' : 'Svolgimento'}</h3>
        {sp ? <ol className="lv-passi">{sp.passi.map((x) => <li key={x}>{x}</li>)}</ol> : <p style={{ whiteSpace: 'pre-line' }}>{d.own ? d.how : 'Sto caricando la spiegazione completa. Se non arriva, serve la rete.'}</p>}
        {sp && <><h3>Regole e punti</h3><p>{sp.regole}</p></>}
        {!d.own && <><h3>Serie e tempi, {minutiOggi} minuti</h3><p>{riprese(d, minutiOggi)}</p></>}

        {d.pt?.length > 0 && <><h3>Cosa guardare</h3><ul>{d.pt.map((p) => <li key={p}>{p}</li>)}</ul></>}
        {sp && <><h3>Errori frequenti e come correggerli</h3><dl className="lv-errori">{sp.errori.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{capitalize(b)}</dd></div>)}</dl></>}
        {sp && <><h3>Cosa dire</h3><p>{sp.frasi.join(' ')}</p><h3>Dove stare</h3><p>{sp.dove}</p></>}
        {ty && <><h3>Come condurla</h3><p>{ty[1]}</p></>}
        {sp && <><h3>Troppo difficile?</h3><p>{sp.facile}</p></>}
        {d.va && <><h3>{aParte ? 'Variante' : 'Variante, quando riesce 7 volte su 10'}</h3><p>{d.va}</p></>}
        {m.n && <><h3>Funzioni da osservare</h3><ul>{[...m.n].map((k) => <li key={k}><strong>{FUNZIONI[k][0]}</strong>: {FUNZIONI[k][1]}.</li>)}</ul></>}
        {d.c !== 'por' && <><h3>Cosa cercare sul GPS</h3><Stimoli s={st} />{st.rif && <p style={{ color: 'var(--muted)', fontSize: 13 }}>{st.rif} Per noi saranno valori più bassi: conta il confronto tra un esercizio e l'altro.</p>}</>}
        <h3>Com'è andata in campo?</h3>
        <div className="btnrow">{Object.entries(ESITI).map(([k, v]) => <button key={k} className={`chip ${esito === k ? 'chip--on' : ''}`} aria-pressed={esito === k} onClick={() => onEsito(k)}>{v[0]}</button>)}</div>
        {!voce && giorni.length > 0 && <><h3>Aggiungi alla seduta</h3><div className="btnrow">{giorni.map((x) => <button key={x.s.id} className="chip" onClick={() => onAggiungi(x)}>{capitalize(fmtShort(x.s.date))}</button>)}</div></>}
        <h3>Fonte</h3><p>{/^https:\/\//.test(fLink || '') ? <a href={fLink} target="_blank" rel="noreferrer">{fTesto}</a> : fTesto}</p>
        {sp && <p style={{ color: 'var(--muted)', fontSize: 13 }}>La fonte dà l'idea e le misure. Passaggi, correzioni e frasi sono scritti da noi.</p>}
      </div>
    </Sheet>
  );
}

/** Per il disegno: il cognome, con le prime lettere del nome se in rosa ce n'è un altro uguale. */
const accorcia = (p, byId) => {
  if (!p) return '';
  const { cognome, nome } = cognomeNome(p.fullName);
  const doppio = Object.values(byId).some((x) => x.id !== p.id && cognomeNome(x.fullName).cognome === cognome);
  const t = cognome.length > 11 ? `${cognome.slice(0, 10)}.` : cognome;
  return doppio && nome ? `${t} ${nome.slice(0, 3)}.` : t;
};

/* ------------------------------- libreria ------------------------------- */

function Libreria({ tutti, fav, onApri, onNuovo }) {
  const [q, setQ] = useState('');
  const [tipo, setTipo] = useState('');
  const [stimolo, setStimolo] = useState('');
  const [paese, setPaese] = useState('');
  const [quanti, setQuanti] = useState(24);
  const [ob, setOb] = useState('');
  const [n, setN] = useState('');
  const [gk, setGk] = useState('');
  const [soloFav, setSoloFav] = useState(false);
  const t = q.trim().toLowerCase();
  // Con i numeri scelti restano gli esercizi che si possono fare senza tenerne fuori troppi.
  const adatto = (d) => {
    if (d.c === 'por') return gk === '' ? n === '' || tipo === 'por' : +gk > 0;
    if (gk !== '' && d.gk > +gk) return false;
    if (n === '') return true;
    const o = organizza(d, +n, gk === '' ? 2 : +gk);
    return !o.no && o.fuori <= Math.max(3, +n * 0.25);
  };
  const scelti = { ...(n !== '' && { n: +n }), ...(gk !== '' && { gk: +gk }) };
  const lista = tutti.filter((d) => {
    const m = metaDi(d);
    return (!tipo || d.c === tipo) && (!paese || scuola(d) === paese) && (!stimolo || stimoli(d)[stimolo] >= (stimolo === 'sprint' ? 2 : 3)) && (!ob || m.f.includes(ob)) && adatto(d) && (!soloFav || fav[d.id])
      && (!t || [d.t, d.set, d.how, d.va, CATEGORIE[d.c], TIPI[m.t]?.[0], ...(d.pt || [])].join(' ').toLowerCase().includes(t));
  });
  const scelte = (vuoto, mappa) => [{ value: '', label: vuoto }, ...Object.entries(mappa).map(([value, v]) => ({ value, label: Array.isArray(v) ? v[0] : v }))];
  return (
    <>
      <div className="lv-filtri">
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cerca: pressing, cross, terzino" aria-label="Cerca esercizi" />
        <Select aria-label="Giocatori di movimento" value={n} onChange={(e) => setN(e.target.value)} options={[{ value: '', label: 'Giocatori' }, ...MOVIMENTO]} />
        <Select aria-label="Portieri" value={gk} onChange={(e) => setGk(e.target.value)} options={[{ value: '', label: 'Portieri' }, ...PORTIERI]} />
        <Select aria-label="Tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} options={scelte('Tipo', CATEGORIE)} />
        <Select aria-label="Obiettivo" value={ob} onChange={(e) => setOb(e.target.value)} options={scelte('Obiettivo', OBIETTIVI)} />
        <Select aria-label="Scuola" value={paese} onChange={(e) => setPaese(e.target.value)} options={scelte('Scuola', SCUOLE)} />
        <Select aria-label="Stimolo per il GPS" value={stimolo} onChange={(e) => setStimolo(e.target.value)} options={scelte('Stimolo GPS', STIMOLI)} />
      </div>
      <div className="spread">
        <small>{lista.length === 1 ? '1 esercizio' : `${lista.length} esercizi`}</small>
        <div className="btnrow"><button className={`chip ${soloFav ? 'chip--on' : ''}`} aria-pressed={soloFav} onClick={() => setSoloFav((v) => !v)}>★ Preferiti</button><Button size="sm" variant="secondary" onClick={onNuovo}>＋ Esercizio</Button></div>
      </div>
      {!lista.length && <Empty title="Nessun esercizio">Togli un filtro o una parola.</Empty>}
      <div className="lv-griglia">
        {lista.slice(0, quanti).map((d) => <button key={d.id} className="lv-apri" onClick={() => onApri(d.id, scelti)}><CampoEsercizio d={d} /><strong>{d.t}</strong><small>{BLOCCHI[metaDi(d).b]}, {d.c === 'por' ? 'portieri' : `da ${d.lo} a ${d.hi * d.s} giocatori`}{scuola(d) ? `. ${SCUOLE[scuola(d)]}` : ''}{fav[d.id] ? ' ★' : ''}</small></button>)}
      </div>
      {lista.length > quanti && <div className="btnrow" style={{ margin: '16px 0', justifyContent: 'center' }}><Button variant="secondary" onClick={() => setQuanti((q0) => q0 + 48)}>Mostra altri {Math.min(48, lista.length - quanti)}</Button></div>}
      <Card title="Altre schede FIFA da consultare" className="lv-altre">
        <p>Gratuite, in inglese. Se una ti convince, riportala qui con «＋ Esercizio».</p>
        <ul style={{ paddingLeft: 18, margin: 0 }}>{ALTRE_SCHEDE.map(([x, u]) => <li key={u} style={{ marginBottom: 6 }}><a href={u} target="_blank" rel="noreferrer">{x}</a></li>)}</ul>
      </Card>
    </>
  );
}

function ModuloEsercizio({ d, onSalva, onClose }) {
  const [f, setF] = useState({ t: d.t || '', c: d.c || 'pos', b: d.id ? metaDi(d).b : 'P', lo: d.lo || 8, m: d.m || 15, f: d.f || '', how: d.how || '', u: d.u || '' });
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
  const ok = f.t.trim() && f.how.trim() && +f.lo > 0 && +f.m > 0 && (!f.u.trim() || /^https:\/\//.test(f.u.trim()));
  const scelte = (o) => Object.entries(o).map(([value, label]) => ({ value, label }));
  return (
    <Sheet title={d.id ? 'Modifica esercizio' : 'Nuovo esercizio'} onClose={onClose}>
      <Field label="Nome"><Input value={f.t} maxLength={80} onChange={set('t')} /></Field>
      <div className="row2"><Field label="Tipo"><Select value={f.c} onChange={set('c')} options={scelte(CATEGORIE)} /></Field><Field label="Blocco"><Select value={f.b} onChange={set('b')} options={scelte(BLOCCHI)} /></Field></div>
      <div className="row2"><Field label="Giocatori minimi"><Input type="number" min="1" max="30" value={f.lo} onChange={set('lo')} /></Field><Field label="Minuti"><Input type="number" min="5" max="60" step="5" value={f.m} onChange={set('m')} /></Field></div>
      <Field label="Campo" hint="Es. 30×20 m"><Input value={f.f} maxLength={40} onChange={set('f')} /></Field>
      <Field label="Come si svolge"><Textarea rows={5} maxLength={2000} value={f.how} onChange={set('how')} /></Field>
      <Field label="Link alla fonte (facoltativo)" hint="Deve iniziare con https://"><Input type="url" value={f.u} onChange={set('u')} /></Field>
      <div className="btnrow">
        <Button disabled={!ok} onClick={() => onSalva({ ...f, t: f.t.trim(), how: f.how.trim(), u: f.u.trim(), lo: +f.lo, m: +f.m, id: d.id || `mio${Date.now().toString(36)}`, own: true, hi: 30, s: 1, i: 2, gk: 0 })}>Salva esercizio</Button>
        <Button variant="ghost" onClick={onClose}>Annulla</Button>
      </div>
    </Sheet>
  );
}

/* -------------------------------- metodo -------------------------------- */

const Elenco = ({ voci }) => <ul style={{ margin: 0, paddingLeft: 20 }}>{voci.map((v) => <li key={v} style={{ marginBottom: 4 }}>{v}</li>)}</ul>;
function Metodo() {
  const f = (k) => [...k].map((x) => `${FUNZIONI[x][0]}: ${FUNZIONI[x][1]}.`);
  return (
    <>
      <Card title="Quattro blocchi, almeno tre con avversari">
        <p style={{ margin: 0 }}>Su 90 minuti se ne giocano circa 79: il resto è acqua, cambi e spiegazioni. L'obiettivo è stare sotto il 12% di tempi morti.</p>
        <div className="lv-quattro">
          <div><b>Attivazione</b>Motoria, tecnica o situazionale. La forza va qui.</div><div><b>Principi</b>Giochi di posizione, possessi finalizzati, lavori a settori.</div>
          <div><b>Scenari</b>Vicini alla gara, con ruoli e moduli veri.</div><div><b>Partita</b>Verifica, apprendimento, divertimento.</div>
        </div>
      </Card>
      <Card title="Un giorno medio, uno forte, uno leggero"><Elenco voci={['Giorno medio: almeno 80 metri al minuto. Spazi medi, frenate e scatti.', 'Giorno forte: oltre 90, due sedute prima della gara. Principi in spazi stretti, poi campo ampio e sprint veri.', 'Vigilia: sotto 80. Campi corti, tempi brevi, palle inattive.']} />
        <p style={{ marginTop: 8, color: 'var(--muted)', fontSize: 13.5 }}>Riferimenti del corso UEFA C, da dati GPS di Allievi del Milan. Dopo qualche settimana di pettorine valgono di più i nostri numeri.</p></Card>
      <Card title="Che spazio serve"><Elenco voci={['Fino a 80 m² a testa: scelte rapide e duelli, quasi niente corsa veloce.', 'Da 80 a 150: tante frenate e accelerazioni.', 'Oltre 225: comincia la corsa veloce vera. Oltre 300: lo sprint.', 'Le transizioni a onde danno più velocità di punta di una partita, a parità di campo.', 'Le partite piccole da sole non bastano a ricreare gli sprint della gara.']} />
        <p style={{ marginTop: 8, color: 'var(--muted)', fontSize: 13.5 }}>Si conta il campo diviso tutti quelli che giocano, portieri compresi. Studi su professionisti e giovani di alto livello.</p></Card>
      <Card title="Parte fisica, da concordare con il preparatore"><Elenco voci={[`Dopo la gara: chi ha giocato almeno ${SOGLIA_MINUTI} minuti recupera, gli altri fanno corse lunghe e sprint. I minuti arrivano dalla scheda gara.`, 'Giorno forte: sprint da freschi, poi nordic e adduttori.', 'Settimane senza gara alle spalle: forza, pacchetto A o B.', 'Vigilia: otto minuti e tre allunghi.', 'Resistenza (sprint ripetuti, Aeroporto, 4 × 4): al massimo un lavoro a settimana, meglio in preparazione o nella sosta.', 'Chi ha fastidi o rientra da un infortunio segue il preparatore, non la scheda.']} /></Card>
      <Card title="Cosa guardare sul GPS"><Elenco voci={['Metri al minuto: quanto è stata densa la seduta.', 'Corsa veloce e sprint: chi ne ha fatta poca in settimana rischia di trovarla solo in gara.', 'Velocità massima: ognuno torna vicino alla propria ogni settimana, mai il giorno prima della gara.', 'Accelerazioni e decelerazioni: il costo nascosto degli spazi stretti.', 'Numeri e RPE si leggono insieme: l\'uno non sostituisce l\'altro.', 'Le soglie di corsa veloce e sprint cambiano da marca a marca: sceglietele una volta e non toccatele più.']} />
        <p style={{ marginTop: 8, color: 'var(--muted)', fontSize: 13.5 }}>Sono dati personali dei ragazzi: prima servono informativa e consenso. In gara il dispositivo va autorizzato dall'organizzatore.</p></Card>
      <Card title="Prima di entrare in campo"><Elenco voci={['Scrivi perché proponi quell\'esercizio e quale comportamento vuoi vedere.', 'Disegnalo con i nomi dei giocatori, le rotazioni e le pause.', 'Prepara un piano B per chi manca all\'ultimo.', 'Campi, palloni e casacche pronti in anticipo.', 'Ogni collaboratore sa cosa fa e quando.']} /></Card>
      <Card title="Mentre si gioca"><Elenco voci={['Stai fuori dal campo, da dove vedi tutti.', 'Correggi sul gioco. Ferma tutti solo se il concetto è nuovo.', 'Correggi l\'azione, mai la persona.', 'Poni il problema e lascia che trovino la soluzione.', 'L\'obiettivo deve ripresentarsi spesso, altrimenti l\'esercizio non serve.']} /></Card>
      <Card title="La difficoltà giusta è 7 su 10"><Elenco voci={['Riesce sempre: passa alla variante.', 'Riesce 6 o 7 volte su 10: tienilo e ripetilo.', 'Non riesce quasi mai: aggiungi un jolly o togli un vincolo.', 'Meglio variare un esercizio conosciuto che cambiarlo del tutto.']} /></Card>
      <Card title="Il possesso è un mezzo"><Elenco voci={['I giochi di posizione allenano le scelte, ma da soli portano a un possesso fine a sé stesso.', 'I possessi finalizzati aggiungono una meta, i lavori a settori collegano una fase all\'altra.', 'Senza avversari si ripassa soltanto.', 'Alterna spazi stretti e spazi ampi.']} /></Card>
      <Card title="Funzioni, non solo ruoli"><h3>Quando abbiamo palla</h3><Elenco voci={f('AFIE')} /><h3 style={{ marginTop: 12 }}>Quando non l'abbiamo</h3><Elenco voci={f('PMQV')} /></Card>
      <Card title="Studi usati per spazi e carichi"><ul style={{ margin: 0, paddingLeft: 20 }}>{STUDI.map(([t, u]) => <li key={u} style={{ marginBottom: 6 }}><a href={u} target="_blank" rel="noreferrer">{t}</a></li>)}</ul></Card>
    </>
  );
}
