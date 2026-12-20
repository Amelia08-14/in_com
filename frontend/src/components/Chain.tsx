'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Chaîne de validation (direction) : ce qui attend une décision, étape par étape, avec quoi faire et qui s'en occupe
import Link from 'next/link';
import { useData } from '@/components/ui';
import { fmtDA } from '@/lib/api';

export default function Chain() {
  const { data } = useData<any>('/pilotage/chaine');
  if (!data) return null;
  return (
    <section className="panel chain" aria-label="Ce qui attend une décision">
      <div className="panel-head"><div><h2>Ce qui attend une décision</h2>
        <p>{data.total ? `${data.total} point${data.total > 1 ? 's' : ''} à valider ou à débloquer, dans l’ordre de la chaîne : de la vente au suivi de l’équipe.` : 'Rien n’attend de décision : toute la chaîne avance.'}</p></div></div>
      <ol className="chain-steps">
        {data.steps.map((s: any, i: number) => (
          <li key={s.key} className={s.total ? 'todo' : 'ok'}>
            <div className="chain-head"><span className="chain-num">{i + 1}</span><b>{s.title}</b><span className={`badge ${s.total ? 'warn' : 'ok'}`}>{s.total ? `${s.total} à traiter` : 'À jour'}</span></div>
            {s.items.filter((it: any) => it.n > 0).map((it: any) => (
              <Link key={it.label} href={it.link} className="chain-item">
                <span className="chain-n">{it.n}</span>
                <span><b>{it.label}{it.amount ? ` · ${fmtDA(it.amount)}` : ''}</b>
                  <small>{it.todo}</small>
                  <small className="chain-who">D’habitude : {it.who}{it.names?.length ? ` · ${it.names.join(', ')}` : ''}</small></span>
              </Link>
            ))}
          </li>
        ))}
      </ol>
    </section>
  );
}
