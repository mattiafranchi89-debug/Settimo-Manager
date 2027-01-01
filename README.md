# Settimo Milanese Team Manager

Gestione della prima squadra per la stagione 2026/2027: disponibilità, convocazioni, allenamenti, formazioni, quote e multe. Interfaccia in italiano, pensata prima di tutto per il telefono a bordo campo.

Stack: React 18 + Vite, Firebase Auth, Firestore, Storage, Firebase Hosting. Nessun backend da mantenere.

---

## 1. Architettura

```
Browser (React SPA, mobile-first)
  ├── Firebase Auth ............ email + password, sessione persistente
  ├── Firestore ................ dati live via onSnapshot (nessun refresh manuale)
  ├── Storage .................. logo società, foto giocatori, documenti
  └── Hosting .................. build statica + rewrite SPA
```

Tre livelli di controllo accessi, non uno:

| Livello | Dove | A cosa serve |
|---|---|---|
| Rotte | `src/main.jsx` (`<Protected perm=…>`) | nasconde le sezioni non pertinenti al ruolo |
| Interfaccia | `src/lib/permissions.js` | abilita azioni e voci di menu |
| Dati | `firestore.rules` / `storage.rules` | l'unico che conta davvero |

La matrice dei permessi vive in un solo file (`permissions.js`) e le regole Firestore la rispecchiano: se cambi un ruolo, aggiorna entrambi.

---

## 2. Modello dati Firestore

| Collezione | Documento | Contenuto |
|---|---|---|
| `config/club` | singleton | nome, stagione, logo, colori, staff, default gara, competizioni |
| `users/{uid}` | utente | `name`, `role`, `playerId`, `active` — il ruolo lo scrive solo un admin |
| `players/{slug}` | giocatore | anagrafica, ruolo, maglia, `stats`, `injury` (**solo** `active` ed `expectedReturn`): lo legge ogni account attivo |
| `players/{slug}/medical/infortuni` | infortuni | `current` (tipo, data, rientro, nota) e `history[]`: solo amministratore e allenatore |
| `players/{slug}/riservato/contatti` | contatti | telefono, email, indirizzo, contatto d'emergenza: solo amministratore, allenatore, dirigente |
| `events/{id}` | partita **o** allenamento | `type: match\|training`, `date`, logistica, risultato |
| `availability/{eventId}_{playerId}` | risposta | `status`, `comment`, `source`, `updatedBy` |
| `availabilityTokens/{token}` | link pubblico | `playerId`, `eventId`, `expiresAt`, `revoked`, `response` |
| `attendance/{eventId}_{playerId}` | presenza allenamento | `status`: lo staff e il giocatore interessato |
| `attendance/motivi_{eventId}` | riepilogo di seduta | motivi delle assenze di tutta la rosa: solo staff. Su `events.attendanceSummary` resta «presente/assente» |
| `matchFiles/{eventId}_lavagna` | piano della seduta («Idee per seduta») | `slot: lavagna`, obiettivo, esercizi con minuti e squadre, parte fisica (`fi`, `alt`), lavoro dei portieri (`por`), chi manca, giocatori e portieri scelti a mano (`num`): solo staff. Se ne va con la seduta |
| `matchFiles/lavagna_squadra` | dati comuni di «Idee per seduta» | stile degli avversari, durata, parte fisica sì/no, preferiti, esiti, esercizi aggiunti dallo staff: solo staff |
| `callups/{id}` | convocazione | `players[]`, `logistics`, `message`, `status`, `version` |
| `callups/{id}/versions/{v}` | storico | append-only: chi, quando, cosa è cambiato, **motivazione e avvisi forzati**: solo staff |
| `lineups/{eventId}` | formazione | `module`, `slots`, `captain`, panchina: staff e direttore sportivo |
| `matchFiles/{eventId}_nota` | nota tecnica | nota post gara e nota al risultato: staff e direttore sportivo |
| `matchStats/{eventId}` | scheda gara | `events[]` (gol, assist, cartellini, cambi, cartellini allo staff), `totals` per giocatore, `closed` |
| `ratings/{eventId}_{playerId}` | voto | `value`, `note`, autore |
| `public/data/crl-settimo.json` | file statico | estratti dei comunicati CRL che citano la società (vedi sotto) |
| `public/data/fixtures.json` | file statico | data, ora e campo ufficiali delle partite del Settimo dai programmi gare CRL (vedi sotto) |
| `public/data/disciplina.json` | file statico | provvedimenti del Giudice Sportivo a carico del Settimo, staff compreso, dai comunicati CRL (vedi sotto) |
| `scouting/{slug}` | scheda avversario | `standing`, `results[]`, `players[]` (anche `assists`, `minutes`, `starts`, `mvp` da Tuttocampo), `suspended[]`, `notes`, `tuttocampoUrl`, `tcStats` (numeri della pagina «Stats») |
| `documents`, `payments`, `fines` | — | scadenze e partite economiche |
| `auditLogs/{id}` | log | append-only: pubblicazioni, forzature, cambi ruolo |

Scelte da conoscere:

- **Partite e allenamenti nella stessa collezione.** Il calendario, la dashboard e le disponibilità leggono una query sola. Il campo `type` separa i due mondi.
- **Id compositi per disponibilità e presenze** (`{eventId}_{playerId}`): una risposta per giocatore per evento, senza query di deduplica.
- **Le statistiche stanno denormalizzate su `players.stats`.** La rosa e la dashboard non devono aggregare centinaia di documenti a ogni apertura. Vengono ricostruite da zero con «Ricalcola» (pagina Statistiche o scheda gara): il ricalcolo legge tutte le gare chiuse, i voti, le presenze e le convocazioni pubblicate, quindi è idempotente — niente doppi conteggi.

---

## 3. Ruoli e permessi

| Ruolo | Cosa può fare in più rispetto al precedente |
|---|---|
| Giocatore / Sola lettura | vista dedicata: home con la propria convocazione, calendario, squadra, campionato, profilo personale e cassa. Nessuna sezione di gestione |
| Direttore sportivo | **sola lettura** di convocazioni inviate, formazioni, schede gara, quote e multe |
| Dirigente accompagnatore | logistica, contatti, documenti, quote e multe, condivisione convocazioni |
| Preparatore portieri | note e presenze dei portieri, valutazioni |
| Preparatore atletico | **vista dedicata**: solo allenamenti e **carico interno (sRPE)** dopo le presenze del mister, con export Excel. Non vede rosa, convocazioni, avversari, partite, statistiche di presenze e minutaggio, documenti; dei giocatori solo i nomi dei presenti da compilare |
| Vice allenatore | presenze, proposte di convocazione e formazione |
| Allenatore | **pubblica** le convocazioni, forza gli avvisi, formazione e voti |
| Amministratore | configurazione società, utenti e ruoli, archiviazione giocatori, log |

Il preparatore atletico è fuori da questa scala: ha una vista a parte (Home, Allenamenti, Carico) e ogni altra pagina riporta alla Home; le regole Firestore e Storage gli negano convocazioni, formazioni, schede gara, presenze, avversari, distinte, documenti e utenti, e le notifiche gli arrivano solo per gli allenamenti. Le schede dei giocatori (`players`) restano leggibili a ogni account attivo, come per i giocatori: per i nomi servono, e l'app non gli mostra il resto.

Due regole non negoziabili: i dati sanitari sono visibili solo a chi è autorizzato (`medical.read`), e la responsabilità finale della lista resta dell'allenatore — l'app avvisa, non decide.

---

## 4. Percorsi principali

1. **Convocazione (il flusso centrale).** Partita → logistica precompilata dalla gara → selezione per reparto con la disponibilità accanto a ogni nome → controlli sulla lista (infortunati, squalificati, diffidati, reparti scoperti) → messaggio WhatsApp → pubblicazione. Gli avvisi bloccanti si superano solo con la motivazione dell'allenatore, che resta nel registro; chi invia poi la stessa lista (il dirigente) non viene bloccato dagli avvisi già motivati.
2. **Disponibilità della rosa.** Infortuni, squalifiche (dalle schede chiuse e dai comunicati CRL) e assenze della settimana compaiono accanto a ogni nome in convocazione e nella scheda Disponibilità di Andamento (vedi la sezione dedicata più sotto).
3. **Allenamento.** Crea la seduta → «Segna tutti presenti» → correggi le eccezioni. Tre tap per una seduta.
4. **Carico interno (sRPE).** Il mister salva le presenze → il preparatore atletico apre la seduta (Allenamenti, chip «RPE», o Statistiche → Carico) → durata della seduta e RPE 0–10 di ogni presente, minuti propri per chi è entrato tardi o uscito prima → TL = RPE × minuti. Si può salvare a metà: chi non ha risposto resta «voto mancante», e la Home del preparatore lo ricorda. Con «Importa elenco» i voti entrano in blocco: un elenco incollato (da Excel, Fogli, WhatsApp: nome, RPE, minuti, nota) o un file .xlsx/.csv, compreso il foglio del preparatore (si prendono le righe del giorno della seduta); i nomi si abbinano ai presenti (anche solo cognome o «Cognome N.»), gli omonimi e i nomi sconosciuti si scelgono a mano, gli assenti per il mister non entrano. Le righe riempiono il modulo: si controlla e si salva. Uno storico intero (il foglio del preparatore con più giorni, data in «Data» o «Giorno») si carica da Carico → «⬆ Importa»: ogni giorno va sulla seduta di quel giorno, solo dove il mister ha registrato le presenze, e nelle sedute già compilate si aggiornano solo i giocatori del file. In Carico c'è anche il «TL settimanale medio» del vecchio foglio (media per giocatore). Il tipo di file si riconosce dal contenuto (anche un Excel scaricato senza estensione); vanno bene anche le risposte di un modulo («Cognome Nome», «Valore RPE», «Giorno allenamento»: se un giocatore risponde due volte vale l'ultima). In Carico: settimana per seduta e per giocatore, andamento della «settimana tipo» e il file Excel con registro (stesse colonne del foglio del preparatore), sedute, giocatori e andamento. Dati in `trainingLoad/{eventId}`: li scrivono solo preparatore e amministratore, e solo su sedute con le presenze registrate; li legge anche l'allenatore.
5. **Giorno gara.** Formazione sul campo verticale → messaggio con i titolari per chi compila la distinta → scheda gara con gol, cartellini e cambi in tempo reale → «Chiudi gara» → statistiche aggiornate. I minuti si calcolano da soli: i titolari giocano fino al cambio, all'espulsione (anche per doppia ammonizione) o al fischio finale; chi entra conta dal minuto del cambio. Due ammonizioni nella stessa gara contano come un'espulsione ovunque (scheda, statistiche, report, disciplina), anche se il rosso non è segnato.
6. **Statistiche alla squadra.** Statistiche → Giocatori → «📤 Manda alla squadra» (amministratore, allenatore, dirigente accompagnatore): la tabella nell'ordine scelto, con le colonne da tenere (presenze, minuti, gol, cartellini, allenamenti), diventa un'immagine col logo e i totali, da condividere su WhatsApp o scaricare, oppure un testo da incollare. Solo i numeri della tabella: nessun dato sanitario né contatto.
7. **La stagione del giocatore nel dettaglio.** Nel profilo del giocatore («Il mio profilo», `/io`) la sezione «La tua stagione nel dettaglio» ha due viste (`/io?vista=allenamenti`, `/io?vista=partite`). **Allenamenti**: percentuale di presenza con la media dei compagni, ultime 10 sedute, striscia in corso e migliore, sedute per motivo (presente, giustificato, infortunato, assente), percentuale senza le sedute saltate per infortunio, mese per mese e tutte le sedute del mese con il motivo delle assenze. **Partite**: ogni gara di stagione con risultato, casa/trasferta, competizione, ruolo (titolare fino al minuto dell'uscita, entrato al minuto, in panchina, non convocato, scheda ancora aperta), minuti con la barra del tempo in campo, gol, assist e cartellini; campionato e coppa separati dalle amichevoli, come nelle statistiche. La home del giocatore mostra le ultime sedute e porta alle due viste. I numeri si calcolano con le stesse regole del ricalcolo (`src/lib/playerLog.js`) e tornano con i totali della scheda; si vedono solo i propri dati.
8. **Scheda gara in PDF.** Scheda gara → «📄 PDF»: un PDF A4 da condividere dal telefono (WhatsApp, mail) o scaricare. Contiene:
   - intestazione con il logo, risultato ed esito, data, competizione e giornata, campo, migliore in campo;
   - numeri della gara (gol fatti e subiti, ammonizioni, espulsioni comprese le doppie ammonizioni, cambi, durata);
   - formazione nell'ordine del modulo, con numero, ruolo, minuti, gol, assist, cartellini, uscite ed entrate;
   - subentrati e panchina non entrata;
   - cronologia con il punteggio dopo ogni gol.

   Le cause dei gol si possono togliere; la nota post-gara entra solo se si spunta. Il file si scrive senza librerie (`src/lib/pdf.js`, font standard Helvetica con le larghezze in `src/lib/pdfFonts.js`). Pochi KB, testo selezionabile; una gara normale sta in una pagina.

---

### Interfaccia

Schermate, menu e grafica sono quelli di prima del 23 dicembre 2026: li ha voluti la squadra dopo aver provato due versioni nuove (le 21 modifiche del 23 e il look «Settimana» del 26). Le due versioni restano nella storia (`99a8f52` e `81bc492`). Rispetto ad allora ci sono in più: presenze e convocazione che senza rete restano in coda sul telefono (`lib/salva.js`) e l'importazione dal QR dell'orologio Settimo Gara (`pages/Orologio.jsx`, `components/SchedaOrologio.jsx`): inquadrandolo si apre la scheda della gara di quel giorno e si confermano gol, cambi, cartellini e risultato.

## 5. Perimetro MVP

Incluso e funzionante: autenticazione e ruoli, rosa precaricata, disponibilità della rosa, allenamenti e presenze, carico interno (sRPE), convocazioni con controlli e versioning, messaggio WhatsApp, formazione con numeri di maglia e messaggio per la distinta, scheda gara con eventi e minutaggio (anche in PDF), statistiche stagionali ricalcolabili, calendario, documenti, quote e multe, notifiche push (worker Cloudflare), impostazioni con upload logo, dark mode, log delle azioni sensibili.

Fuori perimetro, consapevolmente:

| Fuori | Perché | Come arrivarci |
|---|---|---|
| Invio automatico su WhatsApp | serve WhatsApp Business API e numero verificato | l'app genera il testo e apre la chat: l'invio è tuo |
| Conferme dei convocati via link senza account | rimosse: i giocatori usano il proprio account | da riprogettare (token, regole Firestore, scadenza) se servisse di nuovo |

---

## 6. Sicurezza

- Ruoli in `users/{uid}.role`, scritti solo dall'amministratore; un account con `active: false` perde ogni accesso, anche i permessi del dirigente accompagnatore (documenti d'identità, documenti, eliminazione delle gare).
- Il registro delle azioni (`auditLogs`) è in sola aggiunta e ognuno scrive solo a proprio nome.
- Il voto del migliore in campo è uno per gara e per persona (documento «gara_utente»).
- **Regola di fondo:** ciò che un documento contiene, chi può leggerlo lo legge tutto, anche se l'app non lo mostra. `players`, `events`, `matchStats` e le convocazioni inviate sono leggibili da ogni account attivo: niente dettagli sanitari, contatti, motivi delle assenze, note tecniche o motivazioni lì dentro. Le regole rifiutano le scritture che provano a rimetterceli.
- Chi non è dello staff legge solo le convocazioni inviate: la ricerca **deve** filtrare per stato (`visibleCallups` in `lib/db.js`), altrimenti Firestore la nega per intero.
- I dati salvati prima di questa separazione si spostano da **Diagnostica → Dati riservati**: copia, spostamento, ricontrollo; dalla stessa scheda si torna indietro con la copia (con le regole vecchie pubblicate). Prima si spostano i dati, poi si pubblicano le regole.
- Dopo ogni modifica di `firestore.rules` o `storage.rules` le regole vanno pubblicate (console Firebase o `npm run deploy:rules`): il deploy del sito non le aggiorna.

---

## 7. Avvio in locale

```bash
npm install
cp .env.example .env        # incolla le chiavi del progetto Firebase
npm run dev                 # http://localhost:5173
```

Nella console Firebase servono: **Authentication** con provider Email/Password, **Firestore** in modalità produzione, **Storage** attivo.

Caricamento della rosa:

```bash
# scarica la chiave del service account in serviceAccount.json
ADMIN_UID=<uid-del-tuo-utente> npm run seed
```

Lo script scrive `config/club` e il tuo utente come amministratore. La rosa si importa
dall'app (Impostazioni → Importazioni, file CSV) oppure da `scripts/rosa.local.json`,
che git ignora: **nomi e date di nascita non vanno mai nel codice**, perché il codice
finisce nel sito pubblico, leggibile senza accesso.

## 8. Deploy

```bash
npm i -g firebase-tools
firebase login
firebase use --add           # seleziona il progetto
npm run deploy               # build + hosting + regole
```

Solo le regole: `npm run deploy:rules`.

Le regole non partono con Cloudflare: dopo una modifica a `firestore.rules` o `storage.rules` vanno pubblicate a mano (`npm run deploy:rules`, oppure copiate nella console Firebase, sezioni Firestore → Regole e Storage → Regole).

Dopo il primo deploy, prova il percorso completo su telefono: convocazione, messaggio WhatsApp, scheda gara. È lì che l'app vive.

---

## Comunicati CRL

La sezione «Comunicati CRL» e il riquadro in Dashboard leggono `public/data/crl-settimo.json`.
Il file lo aggiorna ogni due giorni un'attività programmata di Claude: legge i nuovi comunicati
su crlombardia.it, estrae le righe che citano il Settimo Milanese e pubblica il file su `main`,
così Cloudflare ricompila il sito. Schema di ogni voce:

```json
{ "id": "cu35-coppa-cassolese", "doc": "Comunicato Ufficiale n. 35", "date": "2026-10-09",
  "url": "https://www.crlombardia.it/documenti/…", "category": "Coppa Lombardia Prima Categoria",
  "type": "sanzione | risultato | calendario | variazione | classifica | altro", "text": "…" }
```

Sono dati pubblici del CRL, per questo stanno in un file statico e non in Firestore.

## Orari ufficiali delle partite

La GitHub Action «Cache comunicati CRL» legge, insieme ai comunicati, i
«Programma gare» del CRL e scrive in `public/data/fixtures.json` data, ora
d'inizio, campo, località e indirizzo delle gare del Settimo (Prima
Categoria girone A e Coppa Lombardia Prima Categoria; script
`scripts/crl_fixtures.py`). Vale il programma pubblicato per ultimo, quindi
anticipi e posticipi entrano da soli.

All'apertura dell'app, chi può modificare il calendario allinea le prossime
partite non ancora giocate (stessa competizione, stesso avversario, data
entro dieci giorni): inizio, ritrovo spostato della stessa differenza,
campo e indirizzo. Un cambio d'orario arriva a tutti come notifica e finisce
nel registro. Una correzione fatta a mano dopo l'allineamento resta finché
il CRL non pubblica un dato diverso. In «Partite» compaiono le gare ufficiali
non ancora in calendario, da aggiungere con un tocco.

## Andamento rispetto al campionato

Andamento › **Campionato** (la prima scheda) legge solo dati ufficiali:
classifica e risultati di tutto il girone in `public/data/girone.json`
(GitHub Action «Cache comunicati CRL», script `scripts/crl_girone.py`).
Calcoli in `src/lib/trend.js`, pagina in `src/components/LeagueTrend.jsx`.

- **Lettura in poche frasi**: tendenza delle ultime giornate (ultime 3 fino
  alla 9ª, poi ultime 5) contro quelle prima, con la voce che pesa di più
  (attacco o difesa), posizione e ritmo necessario. Con meno di 10 giornate
  avverte che il campione è piccolo.
- **Sei numeri con la freccia**: posizione e distacco, punti, gol fatti e
  subiti a partita, proiezione a fine stagione (al ritmo della stagione e a
  quello recente), partite senza subire gol.
- **Corsa al vertice**: punti giornata per giornata nostri e della seconda
  (o della prima), con il ritmo che serve per chiudere davanti a lei se tiene
  il suo; dati anche in tabella.
- **Forma del girone**: classifica delle ultime 5 gare di ogni squadra.
- **Contro chi facciamo punti**: fasce della classifica di oggi, casa e
  trasferta.
- **Calendario**: le prossime gare con posizione, ritmo e forma
  dell'avversaria (difficoltà alta/media/bassa) e la forza media delle
  avversarie che restano, confrontata con quella delle inseguitrici.

La classifica giornata per giornata è ricostruita dai risultati (punti, poi
differenza reti): l'ordine ufficiale può differire per gli scontri diretti.

## Situazioni di gara e impatto dei giocatori

Due schede di Andamento (solo staff) leggono le schede gara chiuse delle gare
ufficiali con risultato.

- **Partite** (`src/lib/gameStates.js`, `src/components/GameSituations.jsx`):
  minuti in vantaggio, in parità e sotto, vittorie-pareggi-sconfitte quando
  segniamo o subiamo per primi, punti persi da vantaggio e presi da sotto, gol
  degli ultimi 15', con la tendenza (ultime 3 o 5 gare contro le precedenti)
  e una barra per ogni partita. Una gara si ricostruisce solo se i gol della
  scheda tornano con il risultato e hanno tutti il minuto: le altre compaiono
  in «Gare da completare» con il motivo.
- **Giocatori** (`src/lib/playerImpact.js`, `src/components/PlayerImpact.jsx`):
  gol fatti e subiti con il giocatore in campo (con le regole del minutaggio:
  chi entra al minuto del gol c'è, chi esce no), differenza reti ogni 90' e
  confronto con quando non è in campo (almeno 270'); punti a partita con lui
  titolare e senza; rendimento per modulo (dalla formazione salvata); gol e
  assist dei subentrati e gol fatti e subiti prima e dopo il primo cambio.
  Servono anche i minuti di cambi ed espulsioni.

Anche i nostri gol hanno la causa («Come è nato»: in «Gol», in «Chi ha
segnato?» e nella cronologia), con le stesse chiavi dei gol subiti e
l'etichetta vista da noi (es. «Palla recuperata alta»). In Andamento › Gol:
come nascono i nostri gol e il bilancio delle palle inattive.

## Disponibilità e settimana prima della gara

La scheda **Disponibilità** di Andamento (solo staff; `src/lib/availability.js`,
`src/components/Availability.jsx`) mette accanto al risultato di ogni gara
ufficiale la settimana che la precede (dalla gara precedente, come l'avviso
assenze della convocazione):

- **presenza in settimana** della rosa disponibile (gli infortunati non
  contano: sono già fra gli indisponibili) e dei titolari, sedute, assenze non
  giustificate, dal riepilogo salvato su ogni seduta;
- **indisponibili**: infortunati dalla Rosa (periodi aperti e chiusi, storico
  compreso) o «infortunato» all'ultima seduta prima della gara; squalificati
  rigiocando in ordine i cartellini delle schede chiuse con le regole della
  disciplina, più le squalifiche dei comunicati confermate in Rosa. Chi era in
  distinta conta come disponibile;
- **diffidati** e diffidati ammoniti (squalifica alla gara dopo).

Poi la tendenza (ultime 3 o 5 gare contro le precedenti), la presenza gara per
gara in un grafico, i punti a partita con la settimana sopra o sotto la media e
con pochi o tanti indisponibili (confronto mostrato solo con almeno 3 gare per
parte) e le settimane senza presenze registrate.

## Squalifiche dei giocatori

Una squalifica si sconta **giocando** le gare della stessa competizione: conta
la scheda chiusa o il risultato registrato, come per lo staff. Quando arriva un
risultato (dal comunicato, da Tuttocampo o a mano) le statistiche si
ricalcolano, così la squalifica scade senza aspettare la chiusura della scheda.
Le squalifiche confermate dai comunicati scadono da sole; quelle «segnate a
mano» nella scheda del giocatore restano finché non si tolgono.

Gli avvisi «non gioca da N settimane» e «scelta tecnica» contano anche le gare
saltate: durante una sosta le settimane passano, le partite no.

## Programma della sosta

`public/data/sosta-natalizia.json` elenca giorno per giorno allenamenti,
riposi, amichevoli e gare; il Calendario lo mostra fino all'ultimo giorno.
All'apertura dell'app, chi gestisce il calendario allinea le sedute
automatiche: annulla quelle nei giorni senza allenamento e crea quelle
mancanti (`src/lib/trainings.js`). Ciò che decide lo staff vince: una seduta
ripristinata, spostata (`staffSet`, `movedFrom`) o fatta a mano non si tocca.

Una seduta annullata non conta da nessuna parte (statistiche, report, carico,
prossimo allenamento, calendario del telefono) e non riceve presenze finché
non si ripristina.

## Risultati ufficiali delle partite

All'apertura dell'app, chi gestisce il calendario completa da solo i
risultati mancanti delle partite giocate (campionato e coppa) con quelli dei
comunicati (`src/lib/results.js`: stessa competizione, stesso avversario,
data entro tre giorni; fonte e registro annotati). Un risultato diverso da
quello ufficiale non si sovrascrive: compare in Andamento › Campionato,
«Risultati da controllare», e si corregge con un tocco.

## Risultati provvisori della domenica (Tuttocampo)

Il workflow `.github/workflows/tuttocampo.yml` gira la domenica dalle 20 (ora
italiana, con giri di recupero alle 21:30 e il lunedì mattina) e lancia
`scripts/tc_girone.py`. Lo script legge i widget ufficiali di Tuttocampo
(classifica e risultati della giornata in corso e di quella prima, codice in
`TC_WIDGET_ID`, lo stesso di Impostazioni) e aggiorna `public/data/girone.json`:

- i risultati delle partite non ancora nei comunicati entrano con
  `"provisional": true` e la fonte «Tuttocampo (provvisorio)»;
- la classifica va in `standingProvisional` se è più avanti dell'ufficiale;
  l'app la mostra al posto di quella ufficiale, con la scritta «provvisoria»;
- se anche una sola squadra non si abbina ai nomi dei comunicati non scrive nulla.

Quando escono i comunicati, `crl_girone.py` tiene i risultati ufficiali, toglie
i provvisori e annota in `corrections` quelli diversi (Andamento › Campionato,
«Corretti dal comunicato»). In app un risultato inserito da un provvisorio si
aggiorna da solo con quello ufficiale; uno scritto a mano resta da confermare.

## Disciplina dello staff

Allenatori, dirigenti, preparatori, massaggiatori, medici e assistente
arbitro di parte hanno ammonizioni, diffide e squalifiche come i giocatori,
con le stesse soglie e con campionato e coppa separati.

- **Cartellini in gara**: nella scheda gara, «🟨 Staff» (persona di
  Impostazioni › Staff o un'altra), oppure dal referto, che ora legge anche
  la sezione «Provvedimenti» per tecnici e dirigenti. Servono perché in
  campionato il comunicato pubblica le ammonizioni dello staff solo dalla
  diffida (4ª) in poi. Contano le schede chiuse; non toccano i totali dei
  giocatori.
- **Comunicati**: la GitHub Action «Cache comunicati CRL» legge le decisioni
  del Giudice Sportivo di Prima Categoria e Coppa Lombardia Prima Categoria e
  scrive in `public/data/disciplina.json` ogni voce del Settimo (sezione,
  persona, ammonizione con il numero dell'infrazione, squalifica a gare o
  «fino al», inibizione; script `scripts/crl_disciplina.py`). Il file è
  cumulativo e riparte a ogni stagione.
- **Calcolo** (`src/lib/staffDiscipline.js`): le ammonizioni del comunicato
  fanno da base a quelle delle schede; una squalifica a gare si sconta con le
  gare della stessa competizione giocate dopo il comunicato (scheda chiusa o
  risultato registrato), una «fino al» vale per ogni gara fino a quella data.
  Una squalifica automatica della scheda (espulsione o soglia raggiunta) lascia
  il posto alla decisione del comunicato sulla stessa gara.
- **Dove si vede**: Statistiche (scheda «Staff»), Home (etichette in
  «Attenzione»; nella versione classica, avvisi) e Convocazioni («Da tenere
  d'occhio»: chi non può andare in panchina per quella gara e chi è in diffida).

I nomi si riconoscono indipendentemente dall'ordine («PUGLIESE LUCA» = «Luca
Pugliese»): in Impostazioni › Staff vanno scritti come sul tesserino.

## Aggiornamento automatico dell'avversario

`public/data/avversario.json` contiene classifica, ultimi risultati e
squalificati del prossimo avversario, presi dai comunicati CRL. Lo prepara
un'attività programmata giornaliera che lavora solo **due giorni dopo ogni
partita** del Settimo (campionato o coppa) e lo rinfresca se esce un nuovo
comunicato prima della gara. Il campo `availableFrom` fa comparire
l'aggiornamento in Dashboard e nella scheda Avversari da quel giorno fino
alla partita; i dati si sommano a quelli inseriti a mano e con «Salva nella
scheda» diventano parte della scheda in Firestore. Nel campo `suspended` ogni
voce dice se il giocatore manca: chi è «diffidato», ha già «scontato» o la frase
«Nessuna squalifica…» non contano fra gli assenti (`splitAbsent` in
`src/lib/scouting.js`).

## Statistiche dell'avversario da Tuttocampo

Avversari → «📋 Incolla da Tuttocampo» riconosce la pagina **«Stats»** della
squadra (`src/lib/tuttocampoStats.js`). Sul telefono si tiene premuto sulla
pagina, «Seleziona tutto», «Copia», e si incolla; va bene anche il testo
copiato dal computer o «a celle». L'app non scarica nulla dal sito: Tuttocampo
rifiuta le richieste automatiche, e si lavora sul testo copiato.

- **Dal testo**:
  - «In evidenza» e «La squadra in numeri»: classifica, media gol, serie più
    lunghe, imbattibilità, rigori, età media, giocatori schierati;
  - le partite elencate (vittorie più larghe, sconfitte più pesanti, partite
    con più gol) entrano tra i risultati;
  - le classifiche dei giocatori (marcatori, assist, minuti, presenze, MVP)
    si uniscono alla rosa. Tuttocampo ne mostra i primi 5: per averli tutti si
    tocca «Mostra tutti» prima di copiare.

  Se la pagina è di un'altra squadra non entra nella scheda.
- **Dai grafici** (sono immagini, nel testo non ci sono): si carica una
  schermata nello stesso foglio. Claude legge «Casa e trasferta», «Gol per
  tempo», «Gol per minuto» (sei fasce, fatti e subiti) e «Ripartizione dei
  gol» (`worker/tuttocampo.js`).
- **Nella pagina Avversari**:
  - la scheda «📊 Numeri da Tuttocampo» con le date di testo e grafici;
  - in «In sintesi» e nei «💡 Suggerimenti» i momenti della partita: in
    quale fascia di minuti segnano e subiscono di più (almeno 4 gol e un
    quarto del totale), il rifinitore (almeno 4 assist) e chi gioca sempre
    da titolare.

  Testo e schermate si possono caricare in momenti diversi: i dati si sommano,
  e sui numeri in comune vale il testo.

---

## Idee per seduta

`/lavagna` (permesso `training.plan`, lo staff senza il preparatore atletico) compone le sedute in quattro blocchi secondo gli appunti del corso UEFA C: attivazione, principi, scenari, partita, con il 12% di pause e almeno tre blocchi con avversari. Indirizzo, file e documenti conservano il primo nome, «lavagna».

- **Dati:** legge sedute e gare da `events`, la rosa da `players`, le presenze da `events.attendanceSummary`, i minuti dell'ultima gara da `matchStats`. I piani stanno in `matchFiles`, che le regole riservano già allo staff. Non scrive mai presenze, non manda notifiche e non serve ripubblicare `firestore.rules`.
- **Presenti:** se il mister ha segnato le presenze valgono quelle; prima, la rosa attiva senza infortunati e senza chi è stato tolto con «Chi manca».
- **Quanti siete:** giocatori di movimento e portieri si scelgono per tutta la settimana o per un giorno (`num` nel piano: `n`, `gk`, `reg` se scelti dopo le presenze). Con un numero diverso dalla rosa prevista le squadre restano a numero, senza nomi. «Adatta» cambia solo gli esercizi che con quei numeri non si possono fare o lascerebbero fuori troppi.
- **Spiegazioni:** `src/lib/spiegazioni.js`, una per esercizio, in un file a parte caricato all'apertura della pagina: a cosa serve, passi, regole, errori con il rimedio, frasi, versione più facile, dove stare. Composizione delle squadre, materiale e tempi si calcolano da disegno, numeri e minuti (`righeNumeri`, `materiale`, `riprese`).
- **Parte fisica:** apre la seduta (voce `fi`, si spegne con la spunta). Entro 2,8 giorni da una gara si divide in due: recupero per chi ha giocato almeno 60 minuti, compensativo (`alt`) per gli altri. I lavori di resistenza non escono mai da soli. Soglie e scelte sono valori di lavoro, da concordare con il preparatore.
- **Scuole straniere:** le schede con fonte `DE1`, `NO2`, `ES1`… vengono da documenti in tedesco, norvegese, danese, olandese, spagnolo, francese e portoghese. Testo e disegno sono riscritti da noi, non tradotti parola per parola; `scuola(d)` ricava il paese dalla fonte e alimenta il filtro «Scuola». Per aggiungerne una: nuova voce in `FONTI`, due lettere del paese più una cifra.
- **Spazi e stimoli:** `metriATesta` divide il campo per chi gioca; `stimoli` dà da 0 a 3 ritmo, corsa veloce, sprint, frenate attesi. I valori vengono da studi su professionisti e giovani di alto livello (`STUDI` in `esercizi.js`), non da misure nostre.
- **GPS:** file `.csv` o `.xlsx` del programma delle pettorine, qualunque marca: `src/lib/gps.js` riconosce le colonne dal titolo (correggibili a mano), converte km, m/s e numeri all'italiana, abbina i nomi e ricorda gli abbinamenti. Si salva in `trainingLoad/{eventId}.gps`, accanto all'RPE: leggono amministratore, mister e preparatore, scrivono amministratore e preparatore, solo con le presenze registrate. Il preparatore lo trova in `/carico`. Il modulo dell'RPE e l'importazione dello storico scrivono solo i propri campi, per non cancellarlo. Le gare non ci sono: le regole accettano `trainingLoad` solo con le presenze.
- **Fonti:** ogni scheda cita la sua. Testi e disegni sono nostri; quelle arrivate dal Generatore seduta dello staff dicono che l'originale va riletto.
- **Codice:** `src/lib/esercizi.js` (libreria), `src/lib/spiegazioni.js`, `src/lib/lavagna.js` (composizione, controlli, squadre: funzioni pure), `src/lib/gps.js`, `src/components/CampoEsercizio.jsx` (disegno), `src/components/Gps.jsx`, `src/pages/Lavagna.jsx`.
- **Squadre:** numeri nelle proporzioni del disegno, ruoli veri dove servono. Il seme `sd` di ogni voce le rende uguali su tutti i telefoni; dopo uno scambio a mano si salvano in `sq`.
