import { useMemo, useState } from 'react';
import { useCollection, where, audit } from '../lib/db';
import { SLOTS, uploadAttachment, saveAttachmentLink, removeAttachment, validateFile, uploadErrorText } from '../lib/attachments';
import { Badge, Button, ConfirmDialog, Field, Input, Sheet, useToast } from './ui';
import Icon from './Icon';
import { errorText } from '../pages/Rosa';

/** Referto e distinte di una gara: file caricati o collegamenti. */
export default function Allegati({ eventId, user, canWrite }) {
  const toast = useToast();
  const q = useMemo(() => [where('eventId', '==', eventId)], [eventId]);
  const { data: files } = useCollection('matchFiles', q);
  const [busy, setBusy] = useState('');
  const [linking, setLinking] = useState(null);
  const [removing, setRemoving] = useState(null);

  const bySlot = useMemo(() => Object.fromEntries(files.map((f) => [f.slot, f])), [files]);

  const upload = async (slot, file) => {
    const err = validateFile(file);
    if (err) return toast(err, 'error');
    setBusy(slot);
    try {
      await uploadAttachment({ eventId, slot, file, user });
      await audit(user, 'matchfile.upload', eventId, { slot, name: file.name });
      toast('File caricato');
    } catch (e) {
      toast(uploadErrorText(e), 'error');
    }
    setBusy('');
  };

  return (
    <>
      <h2 className="sez">Documenti della gara</h2>
      <div className="lista">
        {SLOTS.map((s) => {
          const f = bySlot[s.key];
          return (
            <div key={s.key} className="prow" style={{ flexWrap: 'wrap', cursor: 'default' }}>
              <Icon name="doc" />
              <span className="prow__body" style={{ flexBasis: '60%' }}>
                <span className="prow__name">{s.label}</span>
                <span className="prow__meta">
                  {f ? <span>{f.fileName} · caricato da {f.by}</span> : canWrite && <span>{s.hint}</span>}
                </span>
              </span>

              {f ? (
                <div className="btnrow" style={{ marginLeft: 'auto' }}>
                  <Button as="a" size="sm" variant="secondary" href={f.url} target="_blank" rel="noopener">Apri</Button>
                  {canWrite && <button className="iconbtn" aria-label="Rimuovi allegato" onClick={() => setRemoving(f)}><Icon name="trash" size={20} /></button>}
                </div>
              ) : canWrite ? (
                <div className="btnrow" style={{ marginLeft: 'auto' }}>
                  <label className="btn btn--secondary btn--sm" style={{ cursor: 'pointer' }}>
                    {busy === s.key ? 'Carico…' : 'Carica file'}
                    <input type="file" className="solo-lettori" accept="application/pdf,image/*"
                      onChange={(e) => upload(s.key, e.target.files?.[0])} />
                  </label>
                  <Button size="sm" variant="ghost" onClick={() => setLinking(s)}>Incolla link</Button>
                </div>
              ) : <Badge tone="grey">non caricato</Badge>}
            </div>
          );
        })}
      </div>
      {canWrite && <p><small>Li vede tutto lo staff. Massimo 10 MB per file: una foto fatta con il telefono va benissimo.</small></p>}

      {linking && (
        <LinkForm slot={linking} onClose={() => setLinking(null)}
          onSave={async (url) => {
            try {
              await saveAttachmentLink({ eventId, slot: linking.key, url, user });
              toast('Link salvato');
            } catch (e) { toast(errorText(e), 'error'); }
            setLinking(null);
          }} />
      )}

      {removing && (
        <ConfirmDialog title="Rimuovere il documento?" destructive confirmLabel="Rimuovi"
          message={`${removing.fileName} verrà eliminato dalla gara e dall'archivio.`}
          onConfirm={async () => {
            try {
              await removeAttachment(removing);
              await audit(user, 'matchfile.delete', eventId, { slot: removing.slot });
              toast('Documento rimosso');
            } catch (e) { toast(errorText(e), 'error'); }
          }}
          onClose={() => setRemoving(null)} />
      )}
    </>
  );
}

function LinkForm({ slot, onSave, onClose }) {
  const [url, setUrl] = useState('');
  const valid = /^https?:\/\/\S+$/.test(url.trim());
  return (
    <Sheet title={slot.label} onClose={onClose}>
      <Field label="Indirizzo del documento" hint="Un link di Google Drive, Dropbox o simili. Verifica che sia condiviso con chi deve leggerlo.">
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://drive.google.com/..." />
      </Field>
      <div className="btnrow">
        <Button disabled={!valid} onClick={() => onSave(url)}>Salva</Button>
        <Button variant="ghost" onClick={onClose}>Annulla</Button>
      </div>
    </Sheet>
  );
}
