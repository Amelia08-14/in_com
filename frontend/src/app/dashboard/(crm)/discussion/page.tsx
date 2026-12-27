'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Discussion interne de l'équipe communication : un fil commun, et des discussions à deux.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { ROLE_LABELS } from '@/lib/labels';

const at = (s: string) => new Date(s.replace(' ', 'T'));
const hour = (s: string) => at(s).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const dayOf = (s: string) => {
  const d = at(s); const now = new Date(); const y = new Date(); y.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return 'Aujourd’hui';
  if (d.toDateString() === y.toDateString()) return 'Hier';
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
};
const initials = (n: string) => n.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
// Les adresses web deviennent des liens
const linked = (t: string) => t.split(/(https?:\/\/[^\s<>"]+)/g).map((p, i) => (i % 2 ? <a key={i} href={p} target="_blank" rel="noreferrer">{p}</a> : p));

export default function Discussion() {
  const toast = useToast();
  const [convs, setConvs] = useState<any[] | null>(null);
  const [cur, setCur] = useState('');
  const [msgs, setMsgs] = useState<any[] | null>(null);
  const [more, setMore] = useState(false);
  const [text, setText] = useState('');
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true); // reste en bas tant que la personne ne remonte pas dans le fil
  const read = useRef(0);
  const open = useRef('');

  const loadConvs = useCallback(() => api<any[]>('/chat').then(setConvs).catch(() => {}), []);
  const load = useCallback(async (conv: string) => {
    if (!conv || document.hidden) return;
    try {
      const r = await api(`/chat/${conv}`);
      if (open.current !== conv) return; // une autre discussion a été ouverte entre-temps
      setMsgs((old) => {
        const first = r.messages[0]?.id;
        const before = (old || []).filter((m) => first && m.id < first);
        if (!before.length) setMore(r.more);
        return [...before, ...r.messages];
      });
      const last = r.messages.at(-1)?.id || 0;
      if (last > read.current) {
        read.current = last;
        await api(`/chat/${conv}/read`, { body: { last_id: last } });
        window.dispatchEvent(new Event('incom-chat'));
        loadConvs();
      }
    } catch { /* réseau coupé : nouvel essai au prochain passage */ }
  }, [loadConvs]);

  const choose = useCallback((conv: string) => {
    open.current = conv; read.current = 0; stick.current = true;
    setCur(conv); setMsgs(null); setText(''); setMore(false);
    if (conv) load(conv);
  }, [load]);

  useEffect(() => {
    loadConvs();
    // Sur ordinateur le fil commun s'ouvre tout seul ; sur téléphone on choisit d'abord la discussion
    if (window.matchMedia('(min-width: 861px)').matches) choose('equipe');
    const a = setInterval(() => load(open.current), 4000);
    const b = setInterval(() => { if (!document.hidden) loadConvs(); }, 12000);
    const back = () => { load(open.current); if (!document.hidden) loadConvs(); };
    document.addEventListener('visibilitychange', back);
    return () => { clearInterval(a); clearInterval(b); document.removeEventListener('visibilitychange', back); };
  }, [choose, load, loadConvs]);

  useLayoutEffect(() => { if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight; }, [msgs]);

  const older = async () => {
    const el = box.current; const h = el?.scrollHeight || 0; const conv = cur;
    try {
      const r = await api(`/chat/${conv}?before=${msgs![0].id}`);
      if (open.current !== conv) return;
      stick.current = false; setMore(r.more); setMsgs((old) => [...r.messages, ...(old || [])]);
      requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - h; });
    } catch (e: any) { toast(e.message, true); }
  };
  const send = async () => {
    const body = text.trim(); const conv = cur;
    if (!body || busy) return;
    setBusy(true);
    try { await api(`/chat/${conv}`, { body: { body } }); if (open.current === conv) setText(''); stick.current = true; await load(conv); loadConvs(); } catch (e: any) { toast(e.message, true); }
    setBusy(false);
  };
  const remove = async (id: number) => {
    if (!window.confirm('Supprimer ce message pour tout le monde ?')) return;
    try { await api(`/chat/message/${id}`, { method: 'DELETE' }); setMsgs((old) => (old || []).map((m) => (m.id === id ? { ...m, body: null } : m))); loadConvs(); } catch (e: any) { toast(e.message, true); }
  };

  const c = convs?.find((x) => x.conv === cur);
  const shown = convs?.filter((x) => `${x.name} ${ROLE_LABELS[x.role] || ''}`.toLowerCase().includes(find.trim().toLowerCase()));
  return (
    <>
      <h1 className="chat-title">Discussion</h1>
      <div className={`chat ${cur ? 'has-conv' : ''}`}>
        <aside className="chat-list" aria-label="Discussions">
          <input className="input" type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Chercher une personne" aria-label="Chercher une personne" />
          <div>
            {shown?.map((x) => (
              <button type="button" key={x.conv} className={x.conv === cur ? 'on' : ''} aria-current={x.conv === cur} onClick={() => choose(x.conv)}>
                <span className={`chat-av ${x.role ? '' : 'all'}`} aria-hidden="true">{x.role ? initials(x.name) : 'IC'}</span>
                <span className="chat-who"><b>{x.name}</b><small>{x.last ? `${x.role && x.last.by !== 'Vous' ? '' : `${x.last.by} : `}${x.last.text}` : x.role ? ROLE_LABELS[x.role] : 'Le fil commun de l’équipe'}</small></span>
                {x.unread > 0 && <span className="chat-n" aria-label={`${x.unread} non lus`}>{x.unread}</span>}
              </button>
            ))}
            {shown?.length === 0 && <p className="chat-hint">Personne à ce nom.</p>}
          </div>
        </aside>
        <section className="chat-main" aria-label={c ? `Discussion : ${c.name}` : 'Discussion'}>
          {!cur ? <p className="chat-hint">Choisissez une discussion.</p> : <>
            <header>
              <button type="button" className="chat-back" onClick={() => choose('')} aria-label="Revenir aux discussions">←</button>
              <div><b>{c?.name || ' '}</b><small>{c?.role ? `${ROLE_LABELS[c.role]} · visible par vous deux seulement` : 'Visible par toute l’équipe communication et la Direction'}</small></div>
            </header>
            <div className="chat-msgs" ref={box} role="log" aria-live="polite" onScroll={(e) => { const t = e.currentTarget; stick.current = t.scrollHeight - t.scrollTop - t.clientHeight < 80; }}>
              {more && <button type="button" className="btn btn-ghost btn-xs" onClick={older}>Messages précédents</button>}
              {msgs?.length === 0 && <p className="chat-hint">Aucun message pour l’instant. Écrivez le premier.</p>}
              {msgs?.map((m, i) => {
                const prev = msgs[i - 1];
                const newDay = !prev || dayOf(prev.created_at) !== dayOf(m.created_at);
                return (
                  <div key={m.id} className="chat-row">
                    {newDay && <p className="chat-day">{dayOf(m.created_at)}</p>}
                    <div className={`chat-msg ${m.mine ? 'mine' : ''}`}>
                      {!m.mine && !c?.role && (newDay || prev.name !== m.name || prev.mine) && <b>{m.name}{m.role && <span> · {ROLE_LABELS[m.role]}</span>}</b>}
                      <p className={m.body == null ? 'gone' : ''}>{m.body == null ? 'Message supprimé' : linked(m.body)}</p>
                      <small>{hour(m.created_at)}{m.mine && m.body != null && <button type="button" onClick={() => remove(m.id)}>Supprimer</button>}</small>
                    </div>
                  </div>
                );
              })}
            </div>
            {c && !c.open ? <p className="chat-hint">Cette personne n’est plus dans l’équipe : la discussion reste en lecture seule.</p> : (
              <form onSubmit={(e) => { e.preventDefault(); send(); }}>
                <textarea className="textarea" rows={1} maxLength={3000} value={text} placeholder="Votre message" aria-label="Votre message" onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); send(); } }} />
                <button className="btn btn-primary" disabled={busy || !text.trim()}>Envoyer</button>
              </form>
            )}
          </>}
        </section>
      </div>
    </>
  );
}
