import { useMemo, useState } from 'react';
import { type User } from 'firebase/auth';
import { useColecao } from './Extras';

/* =====================================================================
   TIPOS
   ===================================================================== */
type CorEv = 'violet' | 'blue' | 'rose' | 'amber' | 'emerald' | 'cyan';

interface Evento {
  id: number;
  titulo: string;
  tipo: string; // etiqueta livre (eventos antigos: prova / entrega / aula / outro)
  cor?: CorEv;
  data: string; // YYYY-MM-DD (para semanais, é o primeiro dia)
  hora: string;
  horaFim?: string;
  semanal: boolean;
  excecoes?: string[]; // dias em que um evento semanal foi cancelado
  nota?: string;
}

interface Rascunho {
  editId: number | null;
  ocorrencia: string | null; // dia de onde o evento foi aberto
  titulo: string;
  etiqueta: string;
  cor: CorEv;
  data: string;
  hora: string;
  horaFim: string;
  semanal: boolean;
  nota: string;
}

const COR: Record<CorEv, { chip: string; ponto: string }> = {
  violet: { chip: 'bg-violet-500/20 border-violet-500/40 text-violet-100', ponto: 'bg-violet-500' },
  blue: { chip: 'bg-blue-500/20 border-blue-500/40 text-blue-100', ponto: 'bg-blue-500' },
  rose: { chip: 'bg-rose-500/20 border-rose-500/40 text-rose-100', ponto: 'bg-rose-500' },
  amber: { chip: 'bg-amber-500/20 border-amber-500/40 text-amber-100', ponto: 'bg-amber-500' },
  emerald: { chip: 'bg-emerald-500/20 border-emerald-500/40 text-emerald-100', ponto: 'bg-emerald-500' },
  cyan: { chip: 'bg-cyan-500/20 border-cyan-500/40 text-cyan-100', ponto: 'bg-cyan-500' },
};
const CORES = Object.keys(COR) as CorEv[];
const SUGESTOES: { nome: string; cor: CorEv }[] = [
  { nome: 'Aula', cor: 'blue' },
  { nome: 'Prova', cor: 'rose' },
  { nome: 'Entrega', cor: 'amber' },
  { nome: 'Trabalho', cor: 'cyan' },
  { nome: 'Treino', cor: 'emerald' },
  { nome: 'Pessoal', cor: 'violet' },
];

/* =====================================================================
   AUXILIARES
   ===================================================================== */
const d2 = (n: number) => String(n).padStart(2, '0');
const isoDe = (d: Date) => `${d.getFullYear()}-${d2(d.getMonth() + 1)}-${d2(d.getDate())}`;
const hojeIso = () => isoDe(new Date());
const dataDeIso = (iso: string) => {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, m - 1, d);
};
const somarDias = (iso: string, n: number) => {
  const d = dataDeIso(iso);
  d.setDate(d.getDate() + n);
  return isoDe(d);
};
const limpar = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const fmtCurto = (iso: string) => `${Number(iso.slice(8))} ${MESES[Number(iso.slice(5, 7)) - 1]}`;

const ETIQUETA_ANTIGA: Record<string, CorEv> = { prova: 'rose', entrega: 'amber', aula: 'blue' };
const corDe = (e: Evento): CorEv => e.cor ?? ETIQUETA_ANTIGA[e.tipo] ?? 'violet';
const etiquetaDe = (e: Evento) => (e.tipo && e.tipo !== 'outro' ? e.tipo.charAt(0).toUpperCase() + e.tipo.slice(1) : '');
const horarioDe = (e: Evento) => (e.hora ? `${e.hora}${e.horaFim ? '–' + e.horaFim : ''}` : 'Dia todo');

const ocorre = (e: Evento, iso: string) =>
  !(e.excecoes ?? []).includes(iso) &&
  (e.data === iso || (e.semanal && iso > e.data && dataDeIso(iso).getDay() === dataDeIso(e.data).getDay()));

const inputCls =
  'bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500';

/* =====================================================================
   COMPONENTE
   ===================================================================== */
export function Agenda({ usuario }: { usuario: User | null }) {
  const [eventos, salvar] = useColecao<Evento>('eventos', usuario);
  const [offset, setOffset] = useState(0);
  const [form, setForm] = useState<Rascunho | null>(null);

  const hoje = hojeIso();
  const dias = useMemo(() => {
    const diff = (dataDeIso(hoje).getDay() + 6) % 7;
    const segunda = somarDias(hoje, -diff + offset * 7);
    return Array.from({ length: 7 }, (_, i) => somarDias(segunda, i));
  }, [offset, hoje]);

  const doDia = (iso: string) =>
    eventos
      .filter((e) => ocorre(e, iso))
      .sort((a, b) => (a.hora || '').localeCompare(b.hora || '') || a.id - b.id);

  const tituloSemana = `${fmtCurto(dias[0])} – ${fmtCurto(dias[6])} ${dias[6].slice(0, 4)}`;

  // Próximos compromissos (14 dias)
  const proximos = useMemo(() => {
    const agora = new Date();
    const hhmm = `${d2(agora.getHours())}:${d2(agora.getMinutes())}`;
    const lista: { ev: Evento; iso: string }[] = [];
    for (let i = 0; i < 14; i++) {
      const iso = somarDias(hoje, i);
      eventos
        .filter((e) => ocorre(e, iso) && (i > 0 || !e.hora || e.hora >= hhmm))
        .sort((a, b) => (a.hora || '').localeCompare(b.hora || ''))
        .forEach((ev) => lista.push({ ev, iso }));
    }
    return lista.slice(0, 5);
  }, [eventos, hoje]);

  const rotuloDia = (iso: string) => {
    const n = Math.round((dataDeIso(iso).getTime() - dataDeIso(hoje).getTime()) / 86400000);
    return n === 0 ? 'Hoje' : n === 1 ? 'Amanhã' : `${DIAS[dataDeIso(iso).getDay()]} ${fmtCurto(iso)}`;
  };

  const abrirNovo = (iso: string) =>
    setForm({ editId: null, ocorrencia: null, titulo: '', etiqueta: '', cor: 'violet', data: iso, hora: '', horaFim: '', semanal: false, nota: '' });

  const abrirEdicao = (e: Evento, iso: string) =>
    setForm({
      editId: e.id,
      ocorrencia: iso,
      titulo: e.titulo,
      etiqueta: e.tipo === 'outro' ? '' : e.tipo,
      cor: corDe(e),
      data: e.data,
      hora: e.hora,
      horaFim: e.horaFim ?? '',
      semanal: e.semanal,
      nota: e.nota ?? '',
    });

  const salvarForm = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!form || !form.titulo.trim() || !form.data) return;
    const antigo = form.editId ? eventos.find((x) => x.id === form.editId) : undefined;
    const item: Evento = limpar({
      id: form.editId ?? Date.now(),
      titulo: form.titulo.trim(),
      tipo: form.etiqueta.trim(),
      cor: form.cor,
      data: form.data,
      hora: form.hora,
      horaFim: form.horaFim || undefined,
      semanal: form.semanal,
      excecoes: antigo?.excecoes,
      nota: form.nota.trim() || undefined,
    });
    salvar(form.editId ? eventos.map((x) => (x.id === item.id ? item : x)) : [...eventos, item]);
    setForm(null);
  };

  const excluirTudo = () => {
    if (!form?.editId) return;
    if (!window.confirm(form.semanal ? 'Excluir este evento e todas as repetições semanais?' : 'Excluir este evento?')) return;
    salvar(eventos.filter((x) => x.id !== form.editId));
    setForm(null);
  };

  const excluirSoEste = () => {
    if (!form?.editId || !form.ocorrencia) return;
    salvar(eventos.map((x) => (x.id === form.editId ? { ...x, excecoes: [...(x.excecoes ?? []), form.ocorrencia as string] } : x)));
    setForm(null);
  };

  const mut = (patch: Partial<Rascunho>) => setForm((f) => (f ? { ...f, ...patch } : f));

  return (
    <div>
      <header className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h2 className="text-2xl font-bold text-white mb-1">Agenda</h2>
          <p className="text-sm text-slate-400">{tituloSemana}</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setOffset((o) => o - 1)} className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700" title="Semana anterior">←</button>
          <button onClick={() => setOffset(0)} className="px-4 h-10 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700 text-sm font-medium">Hoje</button>
          <button onClick={() => setOffset((o) => o + 1)} className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700" title="Próxima semana">→</button>
          <button onClick={() => abrirNovo(hoje)} className="ml-2 px-5 h-10 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold">+ Novo evento</button>
        </div>
      </header>

      {proximos.length > 0 && (
        <section className="bg-slate-800 border border-slate-700 rounded-2xl p-4 mb-6">
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Próximos compromissos</p>
          <div className="flex gap-3 overflow-x-auto pb-1">
            {proximos.map(({ ev, iso }) => (
              <button key={`${ev.id}-${iso}`} onClick={() => abrirEdicao(ev, iso)} className={`shrink-0 text-left rounded-xl border px-3.5 py-2.5 min-w-[160px] ${COR[corDe(ev)].chip}`}>
                <span className="block text-[10px] font-bold uppercase opacity-70">{rotuloDia(iso)} · {horarioDe(ev)}</span>
                <span className="block text-sm font-semibold truncate">{ev.titulo}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
        {dias.map((iso) => {
          const ehHoje = iso === hoje;
          const lista = doDia(iso);
          return (
            <div key={iso} className={`rounded-2xl border p-3 min-h-[220px] flex flex-col ${ehHoje ? 'border-violet-500 bg-violet-500/5' : 'border-slate-700 bg-slate-800'}`}>
              <div className="flex items-baseline justify-between mb-3">
                <span className={`text-xs font-bold uppercase ${ehHoje ? 'text-violet-300' : 'text-slate-400'}`}>{DIAS[dataDeIso(iso).getDay()]}</span>
                <span className={`text-lg font-black ${ehHoje ? 'text-white' : 'text-slate-300'}`}>{Number(iso.slice(8))}</span>
              </div>
              <div className="flex flex-col gap-1.5 flex-1">
                {lista.map((e) => (
                  <button key={e.id} onClick={() => abrirEdicao(e, iso)} className={`text-left rounded-lg border px-2.5 py-1.5 hover:brightness-125 transition ${COR[corDe(e)].chip}`}>
                    <span className="block text-[10px] opacity-70">{horarioDe(e)}{e.semanal ? ' · ↻' : ''}</span>
                    <span className="block text-xs font-semibold leading-snug break-words">{e.titulo}</span>
                    {etiquetaDe(e) && <span className="block text-[10px] opacity-60 mt-0.5">{etiquetaDe(e)}</span>}
                  </button>
                ))}
              </div>
              <button onClick={() => abrirNovo(iso)} className="mt-3 w-full py-1.5 rounded-lg text-xs font-semibold text-slate-500 hover:text-violet-300 hover:bg-slate-700/40 border border-dashed border-slate-700">
                + Adicionar
              </button>
            </div>
          );
        })}
      </div>

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <form onSubmit={salvarForm} className="bg-slate-800 border border-slate-700 w-full max-w-lg rounded-2xl p-6 shadow-2xl max-h-[92vh] overflow-y-auto flex flex-col gap-4">
            <h3 className="text-xl font-bold text-white">{form.editId ? 'Editar evento' : 'Novo evento'}</h3>

            <input autoFocus required className={`${inputCls} text-base`} placeholder="O que vai acontecer? (ex: Prova de Redes, Dentista, Vôlei)" value={form.titulo} onChange={(e) => mut({ titulo: e.target.value })} />

            <div>
              <p className="text-xs text-slate-400 mb-2">Etiqueta e cor (opcional, escreva o que quiser)</p>
              <div className="flex flex-wrap gap-2 mb-3">
                {SUGESTOES.map((s) => (
                  <button key={s.nome} type="button" onClick={() => mut({ etiqueta: s.nome, cor: s.cor })} className={`px-3 py-1 rounded-lg text-xs font-semibold border ${form.etiqueta === s.nome ? COR[s.cor].chip : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-500'}`}>
                    {s.nome}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-3">
                <input className={`${inputCls} flex-1`} placeholder="Etiqueta própria (ex: Reunião, Aniversário)" value={form.etiqueta} onChange={(e) => mut({ etiqueta: e.target.value })} />
                <div className="flex gap-1.5">
                  {CORES.map((c) => (
                    <button key={c} type="button" onClick={() => mut({ cor: c })} className={`w-6 h-6 rounded-full ${COR[c].ponto} ${form.cor === c ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-800' : ''}`} title={c} />
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="flex flex-col gap-1">
                <label className="text-[11px] text-slate-400">Data</label>
                <input type="date" required className={inputCls} value={form.data} onChange={(e) => mut({ data: e.target.value })} />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[11px] text-slate-400">Início</label>
                <input type="time" className={inputCls} value={form.hora} onChange={(e) => mut({ hora: e.target.value })} />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[11px] text-slate-400">Fim</label>
                <input type="time" className={inputCls} value={form.horaFim} onChange={(e) => mut({ horaFim: e.target.value })} />
              </div>
            </div>

            <label className="flex items-center gap-3 text-sm text-slate-300 cursor-pointer">
              <input type="checkbox" checked={form.semanal} onChange={(e) => mut({ semanal: e.target.checked })} />
              Repetir toda semana (aulas, trabalho, treino fixo...)
            </label>

            <input className={inputCls} placeholder="Observação (opcional)" value={form.nota} onChange={(e) => mut({ nota: e.target.value })} />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex gap-2">
                {form.editId && form.semanal && form.ocorrencia && (
                  <button type="button" onClick={excluirSoEste} className="px-3 py-2 rounded-xl text-xs font-semibold text-amber-300 hover:bg-amber-500/10">Excluir só este dia</button>
                )}
                {form.editId && (
                  <button type="button" onClick={excluirTudo} className="px-3 py-2 rounded-xl text-xs font-semibold text-rose-400 hover:bg-rose-500/10">{form.semanal ? 'Excluir série' : 'Excluir'}</button>
                )}
              </div>
              <div className="flex gap-3 ml-auto">
                <button type="button" onClick={() => setForm(null)} className="px-5 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-700 rounded-xl">Cancelar</button>
                <button type="submit" className="px-5 py-2.5 text-sm font-medium bg-violet-600 hover:bg-violet-700 text-white rounded-xl">Salvar</button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}