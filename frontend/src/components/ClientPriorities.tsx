'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Priorité des clients pour chaque personne : elle classe ses clients, ses tâches et son rapport du jour.
import { useState } from 'react';
import { Empty, Modal, useAction, useData } from './ui';
import { api } from '@/lib/api';
import { ROLE_LABELS } from '@/lib/labels';

const LEVELS: [number, string][] = [[1, 'Haute'], [2, 'Normale'], [3, 'Basse']];

export default function ClientPriorities({ onClose }: { onClose: () => void }) {
  const run = useAction();
  const { data, reload } = useData<any[]>('/tasks/priorities');
  const [who, setWho] = useState('');
  const people = [...new Map((data || []).map((r) => [String(r.user_id), r])).values()];
  const current = who || String(people[0]?.user_id || '');
  const rows = (data || []).filter((r) => String(r.user_id) === current);
  return (
    <Modal title="Priorités par personne" onClose={onClose} footer={<button className="btn btn-ghost" onClick={onClose}>Fermer</button>}>
      {!data ? null : !people.length ? <Empty>Aucun client n’est encore affecté.</Empty> : (
        <>
          <label className="field"><span>Personne</span>
            <select className="select" value={current} onChange={(e) => setWho(e.target.value)}>{people.map((p) => <option key={p.user_id} value={p.user_id}>{p.name} · {ROLE_LABELS[p.role] || p.role}</option>)}</select></label>
          <p className="progress-line" style={{ margin: 0 }}>Ses clients sont classés dans cet ordre, dans ses clients, ses tâches et son rapport du jour.</p>
          <div>
            {rows.map((r) => (
              <div key={r.prospect_id} className="prio-line"><b>{r.client_name}</b>
                <div className="seg" role="group" aria-label={`Priorité de ${r.client_name}`}>
                  {LEVELS.map(([v, l]) => <button key={v} type="button" className={Number(r.priority) === v ? 'on' : ''} aria-pressed={Number(r.priority) === v}
                    onClick={() => Number(r.priority) !== v && run(() => api('/tasks/priorities', { method: 'PUT', body: { user_id: r.user_id, prospect_id: r.prospect_id, priority: v } }), `${r.client_name} : priorité ${l.toLowerCase()}`, reload)}>{l}</button>)}
                </div></div>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}
