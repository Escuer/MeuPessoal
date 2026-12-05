import { useMemo, useState } from 'react';
import { type User } from 'firebase/auth';
import { useColecao } from './Extras';

/* =====================================================================
   TIPOS
   ===================================================================== */
interface ExercicioPlano {
  id: string;
  nome: string;
  series?: number; // quantidade padrão de séries
}
export interface Treino {
  id: number;
  nome: string; // livre: "Segunda – Costas"
  dia?: number; // 0=Dom ... 6=Sáb (opcional)
  exercicios: ExercicioPlano[];
  arquivado: boolean;
  ordem: number;
}
interface Serie {
  carga?: number;
  reps?: number;
}
interface ExercicioLog {
  nome: string;
  series: Serie[];
}
export interface SessaoTreino {
  id: number;
  treinoId: number | null;
  titulo: string;
  data: string; // YYYY-MM-DD
  duracao?: number;
  exercicios: ExercicioLog[];
  nota: string;
}
export interface Atividade {
  id: number;
  nome: string; // livre: "Vôlei", "Corrida"...
  data: string;
  duracao?: number;
  intensidade?: number; // 1 a 5
  nota: string;
}

export function useSaude(usuario: User | null) {
  const [treinos, salvarTreinos] = useColecao<Treino>('treinos', usuario);
  const [logs, salvarLogs] = useColecao<SessaoTreino>('treinosLog', usuario);
  const [atividades, salvarAtividades] = useColecao<Atividade>('atividades', usuario);
  return { treinos, salvarTreinos, logs, salvarLogs, atividades, salvarAtividades };
}
export type DadosSaude = ReturnType<typeof useSaude>;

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
const segundaDaSemana = (iso: string) => somarDias(iso, -((dataDeIso(iso).getDay() + 6) % 7));
const fmtData = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}`;
const DIAS_CURTO = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const ORDEM_SEMANA = [1, 2, 3, 4, 5, 6, 0];
const norm = (s: string) => s.trim().toLowerCase();
const novoIdEx = () => `e_${Math.random().toString(36).slice(2, 8)}`;
// Firestore não aceita "undefined": o JSON remove esses campos
const limpar = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const esc = (t: string) =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (s: string): number | undefined => {
  const n = parseFloat(s.replace(',', '.'));
  return Number.isNaN(n) ? undefined : n;
};

function fmtSerie(s: Serie): string {
  if (s.carga !== undefined && s.reps !== undefined) return `${s.carga}×${s.reps}`;
  if (s.reps !== undefined) return `${s.reps} reps`;
  if (s.carga !== undefined) return `${s.carga} kg`;
  return '—';
}
const resumoSeries = (series: Serie[]) => series.map(fmtSerie).join(' · ');
const volumeDe = (l: SessaoTreino) =>
  l.exercicios.reduce(
    (a, e) => a + e.series.reduce((b, s) => b + (s.carga !== undefined && s.reps !== undefined ? s.carga * s.reps : 0), 0),
    0
  );
const diasDesde = (iso: string) =>
  Math.round((dataDeIso(hojeIso()).getTime() - dataDeIso(iso).getTime()) / 86400000);
const textoDias = (n: number) => (n === 0 ? 'hoje' : n === 1 ? 'ontem' : `há ${n} dias`);

export function resumoSemana(d: DadosSaude): number {
  const seg = segundaDaSemana(hojeIso());
  const fim = somarDias(seg, 6);
  return (
    d.logs.filter((l) => l.data >= seg && l.data <= fim).length +
    d.atividades.filter((a) => a.data >= seg && a.data <= fim).length
  );
}

export function htmlSaude(d: DadosSaude): string {
  let h = '<h2 style="color: #6d28d9;">💪 Saúde e Treino</h2>';
  const planos = [...d.treinos].sort((a, b) => a.ordem - b.ordem);
  if (planos.length) {
    h += '<h3>Meus treinos</h3><ul>';
    planos.forEach((t) => {
      h += `<li><strong>${esc(t.nome)}</strong>${t.dia !== undefined ? ` (${DIAS_CURTO[t.dia]})` : ''}${
        t.arquivado ? ' — arquivado' : ''
      }: ${t.exercicios.map((e) => esc(e.nome)).join(', ') || '—'}</li>`;
    });
    h += '</ul>';
  }
  const sessoes = [...d.logs].sort((a, b) => b.data.localeCompare(a.data) || b.id - a.id).slice(0, 20);
  if (sessoes.length) {
    h += '<h3>Últimos treinos realizados</h3><ul>';
    sessoes.forEach((l) => {
      h += `<li><strong>${fmtData(l.data)}/${l.data.slice(0, 4)} — ${esc(l.titulo)}</strong>${
        l.duracao ? ` (${l.duracao} min)` : ''
      }<ul>${l.exercicios.map((e) => `<li>${esc(e.nome)}: ${esc(resumoSeries(e.series))}</li>`).join('')}</ul>${
        l.nota ? `<em>${esc(l.nota)}</em>` : ''
      }</li>`;
    });
    h += '</ul>';
  }
  const ativs = [...d.atividades].sort((a, b) => b.data.localeCompare(a.data) || b.id - a.id).slice(0, 20);
  if (ativs.length) {
    h += '<h3>Outras atividades</h3><ul>';
    ativs.forEach((a) => {
      h += `<li>${fmtData(a.data)}/${a.data.slice(0, 4)} — <strong>${esc(a.nome)}</strong>${
        a.duracao ? `, ${a.duracao} min` : ''
      }${a.intensidade ? `, intensidade ${a.intensidade}/5` : ''}${a.nota ? ` — <em>${esc(a.nota)}</em>` : ''}</li>`;
    });
    h += '</ul>';
  }
  return h + '<hr>';
}

/* =====================================================================
   RASCUNHOS DOS FORMULÁRIOS
   ===================================================================== */
interface PlanoDraft {
  editId: number | null;
  nome: string;
  dia: number | null;
  exercicios: { id: string; nome: string; series: string }[];
  novo: string;
}
interface SerieDraft {
  carga: string;
  reps: string;
}
interface SessaoDraft {
  editId: number | null;
  treinoId: number | null;
  titulo: string;
  data: string;
  duracao: string;
  exercicios: { nome: string; series: SerieDraft[] }[];
  novoEx: string;
  nota: string;
}
interface AtivDraft {
  editId: number | null;
  nome: string;
  data: string;
  duracao: string;
  intensidade: number | null;
  nota: string;
}

const inputCls =
  'bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500';
const cardCls = 'bg-slate-800 border border-slate-700 rounded-2xl p-5';
const btnPrim = 'bg-violet-600 hover:bg-violet-700 text-white px-4 py-2.5 rounded-xl text-sm font-semibold shrink-0';
const btnSec = 'px-5 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-700 rounded-xl';
const overlay = 'fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4';

/* =====================================================================
   COMPONENTE PRINCIPAL
   ===================================================================== */
export function Saude({ dados }: { dados: DadosSaude }) {
  const { treinos, salvarTreinos, logs, salvarLogs, atividades, salvarAtividades } = dados;
  const [aba, setAba] = useState<'treinar' | 'treinos' | 'historico'>('treinar');
  const [filtroHist, setFiltroHist] = useState<'tudo' | 'treinos' | 'atividades'>('tudo');
  const [aberto, setAberto] = useState<number | null>(null);
  const [buscaEx, setBuscaEx] = useState('');

  const [plano, setPlano] = useState<PlanoDraft | null>(null);
  const [sessao, setSessao] = useState<SessaoDraft | null>(null);
  const [ativ, setAtiv] = useState<AtivDraft | null>(null);

  const hoje = hojeIso();
  const seg = segundaDaSemana(hoje);
  const dowHoje = dataDeIso(hoje).getDay();

  const ativos = useMemo(() => treinos.filter((t) => !t.arquivado).sort((a, b) => a.ordem - b.ordem), [treinos]);
  const arquivados = useMemo(() => treinos.filter((t) => t.arquivado), [treinos]);

  const registrosPorDia = useMemo(() => {
    const m = new Map<string, number>();
    logs.forEach((l) => m.set(l.data, (m.get(l.data) ?? 0) + 1));
    atividades.forEach((a) => m.set(a.data, (m.get(a.data) ?? 0) + 1));
    return m;
  }, [logs, atividades]);

  const nomesExercicios = useMemo(() => {
    const set = new Map<string, string>();
    treinos.forEach((t) => t.exercicios.forEach((e) => set.set(norm(e.nome), e.nome)));
    logs.forEach((l) => l.exercicios.forEach((e) => set.set(norm(e.nome), e.nome)));
    return [...set.values()].sort((a, b) => a.localeCompare(b));
  }, [treinos, logs]);

  const nomesAtividades = useMemo(() => {
    const cont = new Map<string, number>();
    atividades.forEach((a) => cont.set(a.nome, (cont.get(a.nome) ?? 0) + 1));
    return [...cont.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
  }, [atividades]);

  const historicoEx = (nome: string, ignorarId?: number | null) =>
    logs
      .filter((l) => l.id !== ignorarId)
      .flatMap((l) =>
        l.exercicios
          .filter((e) => norm(e.nome) === norm(nome) && e.series.length > 0)
          .map((e) => ({ data: l.data, id: l.id, series: e.series }))
      )
      .sort((a, b) => b.data.localeCompare(a.data) || b.id - a.id);

  /* ---------- Planos (treinos criados por você) ---------- */
  const abrirPlano = (t?: Treino) =>
    setPlano({
      editId: t ? t.id : null,
      nome: t?.nome ?? '',
      dia: t?.dia ?? null,
      exercicios: t ? t.exercicios.map((e) => ({ id: e.id, nome: e.nome, series: e.series ? String(e.series) : '' })) : [],
      novo: '',
    });

  const addExPlano = () =>
    setPlano((p) =>
      p && p.novo.trim()
        ? { ...p, exercicios: [...p.exercicios, { id: novoIdEx(), nome: p.novo.trim(), series: '' }], novo: '' }
        : p
    );

  const moverExPlano = (i: number, dir: -1 | 1) =>
    setPlano((p) => {
      if (!p || i + dir < 0 || i + dir >= p.exercicios.length) return p;
      const ex = [...p.exercicios];
      [ex[i], ex[i + dir]] = [ex[i + dir], ex[i]];
      return { ...p, exercicios: ex };
    });

  const salvarPlano = () => {
    if (!plano || !plano.nome.trim()) return;
    const exercicios = [...plano.exercicios, ...(plano.novo.trim() ? [{ id: novoIdEx(), nome: plano.novo.trim(), series: '' }] : [])]
      .filter((e) => e.nome.trim())
      .map((e) => ({ id: e.id, nome: e.nome.trim(), series: num(e.series) }));
    const base = { nome: plano.nome.trim(), dia: plano.dia ?? undefined, exercicios };
    if (plano.editId) {
      salvarTreinos(limpar(treinos.map((t) => (t.id === plano.editId ? { ...t, ...base, dia: base.dia } : t))));
    } else {
      const novo: Treino = {
        id: Date.now(),
        ...base,
        arquivado: false,
        ordem: Math.max(-1, ...treinos.map((t) => t.ordem)) + 1,
      };
      salvarTreinos(limpar([...treinos, novo]));
    }
    setPlano(null);
  };

  const moverPlano = (id: number, dir: -1 | 1) => {
    const lista = [...ativos];
    const i = lista.findIndex((t) => t.id === id);
    const j = i + dir;
    if (j < 0 || j >= lista.length) return;
    [lista[i], lista[j]] = [lista[j], lista[i]];
    const ordens = new Map(lista.map((t, k) => [t.id, k]));
    salvarTreinos(treinos.map((t) => (ordens.has(t.id) ? { ...t, ordem: ordens.get(t.id) as number } : t)));
  };

  const arquivarPlano = (id: number, valor: boolean) =>
    salvarTreinos(
      treinos.map((t) =>
        t.id === id ? { ...t, arquivado: valor, ordem: valor ? t.ordem : Math.max(-1, ...treinos.map((x) => x.ordem)) + 1 } : t
      )
    );

  const excluirPlano = (t: Treino) => {
    if (!window.confirm(`Excluir o treino "${t.nome}"? Os treinos já registrados no histórico são mantidos.`)) return;
    salvarTreinos(treinos.filter((x) => x.id !== t.id));
  };

  /* ---------- Sessão de treino ---------- */
  const iniciarSessao = (t?: Treino) => {
    const exercicios = (t?.exercicios ?? []).map((e) => {
      const ult = historicoEx(e.nome)[0];
      const series: SerieDraft[] = ult
        ? ult.series.map((s) => ({ carga: s.carga !== undefined ? String(s.carga) : '', reps: s.reps !== undefined ? String(s.reps) : '' }))
        : Array.from({ length: e.series ?? 3 }, () => ({ carga: '', reps: '' }));
      return { nome: e.nome, series };
    });
    setSessao({ editId: null, treinoId: t?.id ?? null, titulo: t?.nome ?? 'Treino livre', data: hoje, duracao: '', exercicios, novoEx: '', nota: '' });
  };

  const editarSessao = (l: SessaoTreino) =>
    setSessao({
      editId: l.id,
      treinoId: l.treinoId,
      titulo: l.titulo,
      data: l.data,
      duracao: l.duracao ? String(l.duracao) : '',
      exercicios: l.exercicios.map((e) => ({
        nome: e.nome,
        series: e.series.map((s) => ({ carga: s.carga !== undefined ? String(s.carga) : '', reps: s.reps !== undefined ? String(s.reps) : '' })),
      })),
      novoEx: '',
      nota: l.nota,
    });

  const mutSessao = (fn: (s: SessaoDraft) => SessaoDraft) => setSessao((s) => (s ? fn(s) : s));

  const addExSessao = () =>
    mutSessao((s) => {
      const nome = s.novoEx.trim();
      if (!nome) return s;
      const ult = historicoEx(nome, s.editId)[0];
      const series: SerieDraft[] = ult
        ? ult.series.map((x) => ({ carga: x.carga !== undefined ? String(x.carga) : '', reps: x.reps !== undefined ? String(x.reps) : '' }))
        : [{ carga: '', reps: '' }];
      return { ...s, exercicios: [...s.exercicios, { nome, series }], novoEx: '' };
    });

  const salvarSessao = () => {
    if (!sessao) return;
    const exercicios: ExercicioLog[] = sessao.exercicios
      .map((e) => ({
        nome: e.nome,
        series: e.series
          .map((s) => ({ carga: num(s.carga), reps: num(s.reps) }))
          .filter((s) => s.carga !== undefined || s.reps !== undefined),
      }))
      .filter((e) => e.series.length > 0);
    const item: SessaoTreino = limpar({
      id: sessao.editId ?? Date.now(),
      treinoId: sessao.treinoId,
      titulo: sessao.titulo.trim() || 'Treino',
      data: sessao.data || hoje,
      duracao: num(sessao.duracao),
      exercicios,
      nota: sessao.nota.trim(),
    });
    salvarLogs(sessao.editId ? logs.map((l) => (l.id === item.id ? item : l)) : [item, ...logs]);
    setSessao(null);
    setAba('historico');
  };

  /* ---------- Atividades ---------- */
  const abrirAtiv = (nome = '', a?: Atividade) =>
    setAtiv({
      editId: a ? a.id : null,
      nome: a?.nome ?? nome,
      data: a?.data ?? hoje,
      duracao: a?.duracao ? String(a.duracao) : '',
      intensidade: a?.intensidade ?? null,
      nota: a?.nota ?? '',
    });

  const salvarAtiv = () => {
    if (!ativ || !ativ.nome.trim()) return;
    const item: Atividade = limpar({
      id: ativ.editId ?? Date.now(),
      nome: ativ.nome.trim(),
      data: ativ.data || hoje,
      duracao: num(ativ.duracao),
      intensidade: ativ.intensidade ?? undefined,
      nota: ativ.nota.trim(),
    });
    salvarAtividades(ativ.editId ? atividades.map((a) => (a.id === item.id ? item : a)) : [item, ...atividades]);
    setAtiv(null);
  };

  /* ---------- Renderizações ---------- */
  const treinosSemana = logs.filter((l) => l.data >= seg && l.data <= somarDias(seg, 6)).length;
  const ativSemana = atividades.filter((a) => a.data >= seg && a.data <= somarDias(seg, 6)).length;
  const registrosMes = [...logs, ...atividades].filter((x) => x.data.startsWith(hoje.slice(0, 7))).length;

  const renderTreinar = () => {
    const ordenados = [...ativos].sort((a, b) => Number(b.dia === dowHoje) - Number(a.dia === dowHoje));
    return (
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            ['Treinos na semana', treinosSemana],
            ['Outras atividades na semana', ativSemana],
            ['Registros no mês', registrosMes],
          ].map(([r, v]) => (
            <div key={String(r)} className={cardCls}>
              <p className="text-xs text-slate-400 mb-1">{r}</p>
              <p className="text-3xl font-black text-white">{v}</p>
            </div>
          ))}
        </div>

        <section className={cardCls}>
          <h3 className="text-lg font-bold text-white mb-4">Esta semana</h3>
          <div className="flex gap-2 sm:gap-3">
            {ORDEM_SEMANA.map((dow, i) => {
              const iso = somarDias(seg, i);
              const n = registrosPorDia.get(iso) ?? 0;
              return (
                <div key={dow} className="flex-1 flex flex-col items-center gap-1.5">
                  <div
                    className={`w-full max-w-[52px] aspect-square rounded-xl flex items-center justify-center text-sm font-bold border ${
                      n > 0 ? 'bg-violet-600 border-violet-500 text-white' : iso === hoje ? 'border-violet-500/60 text-slate-400' : 'bg-slate-900/60 border-slate-700 text-slate-600'
                    }`}
                  >
                    {n > 0 ? '✓' : iso.slice(8)}
                  </div>
                  <span className={`text-[10px] ${iso === hoje ? 'text-violet-300 font-bold' : 'text-slate-500'}`}>{DIAS_CURTO[dow]}</span>
                </div>
              );
            })}
          </div>
        </section>

        <section>
          <h3 className="text-lg font-bold text-white mb-3">Começar um treino</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {ordenados.map((t) => {
              const ult = logs.filter((l) => l.treinoId === t.id).sort((a, b) => b.data.localeCompare(a.data))[0];
              const ehHoje = t.dia === dowHoje;
              return (
                <div key={t.id} className={`${cardCls} flex flex-col gap-3 ${ehHoje ? 'border-violet-500/70' : ''}`}>
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="font-bold text-white text-lg leading-tight">{t.nome}</h4>
                    {t.dia !== undefined && (
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${ehHoje ? 'bg-violet-500 text-white' : 'bg-slate-700 text-slate-300'}`}>
                        {ehHoje ? 'HOJE' : DIAS_CURTO[t.dia].toUpperCase()}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 line-clamp-2">
                    {t.exercicios.length ? t.exercicios.map((e) => e.nome).join(' · ') : 'Sem exercícios ainda'}
                  </p>
                  <p className="text-[11px] text-slate-500">{ult ? `Último: ${fmtData(ult.data)} (${textoDias(diasDesde(ult.data))})` : 'Ainda não realizado'}</p>
                  <button onClick={() => iniciarSessao(t)} className={`${btnPrim} w-full mt-auto`}>▶ Começar</button>
                </div>
              );
            })}
            <button onClick={() => iniciarSessao()} className="rounded-2xl border-2 border-dashed border-slate-700 hover:border-violet-500/60 p-5 text-left flex flex-col gap-1 min-h-[140px] justify-center">
              <span className="text-2xl">⚡</span>
              <span className="font-bold text-white">Treino livre</span>
              <span className="text-xs text-slate-500">Monte na hora, sem treino salvo</span>
            </button>
          </div>
          {ativos.length === 0 && (
            <div className="mt-4 text-sm text-slate-400">
              Quer algo pronto para repetir? Crie em{' '}
              <button onClick={() => { setAba('treinos'); abrirPlano(); }} className="text-violet-400 underline underline-offset-4">Meus treinos</button>{' '}
              (ex.: “Segunda – Costas” com seus exercícios).
            </div>
          )}
        </section>

        <section className={cardCls}>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-lg font-bold text-white">Outras atividades</h3>
            <button onClick={() => abrirAtiv()} className={btnPrim}>+ Registrar atividade</button>
          </div>
          <p className="text-xs text-slate-500 mb-3">Vôlei, corrida, alongamento, caminhada... escreva o nome que quiser.</p>
          {nomesAtividades.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {nomesAtividades.slice(0, 8).map((n) => (
                <button key={n} onClick={() => abrirAtiv(n)} className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-violet-500 text-sm text-slate-200">
                  + {n}
                </button>
              ))}
            </div>
          )}
        </section>

        <section className={cardCls}>
          <h3 className="text-lg font-bold text-white mb-1">Constância (8 semanas)</h3>
          <p className="text-xs text-slate-500 mb-3">Cada quadrado é um dia. Mais forte = mais registros.</p>
          <div className="flex gap-1.5">
            <div className="flex flex-col gap-1.5 pr-1">
              {ORDEM_SEMANA.map((d) => (
                <span key={d} className="h-5 text-[9px] text-slate-500 leading-5">{DIAS_CURTO[d]}</span>
              ))}
            </div>
            {Array.from({ length: 8 }, (_, w) => (
              <div key={w} className="flex flex-col gap-1.5">
                {Array.from({ length: 7 }, (_, d) => {
                  const iso = somarDias(seg, (w - 7) * 7 + d);
                  const n = iso > hoje ? -1 : registrosPorDia.get(iso) ?? 0;
                  const cls = n < 0 ? 'bg-transparent' : n === 0 ? 'bg-slate-700/40' : n === 1 ? 'bg-violet-500/50' : n === 2 ? 'bg-violet-500/80' : 'bg-violet-400';
                  return <div key={d} title={`${fmtData(iso)}: ${Math.max(n, 0)}`} className={`w-5 h-5 rounded ${cls}`} />;
                })}
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  };

  const renderTreinos = () => (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-sm text-slate-400">Crie seus treinos com o nome que quiser e liste os exercícios de cada um.</p>
        <button onClick={() => abrirPlano()} className={btnPrim}>+ Novo treino</button>
      </div>
      {ativos.length === 0 && (
        <div className="flex flex-col items-center justify-center p-14 border-2 border-dashed border-slate-700 rounded-3xl bg-slate-800/30 text-center">
          <span className="text-4xl mb-3 opacity-60">🏋️</span>
          <h3 className="text-lg font-medium text-slate-300">Nenhum treino criado</h3>
          <p className="text-sm text-slate-500 mt-1 mb-5 max-w-md">Ex.: “Segunda – Costas” com Puxada, Remada, Rosca. Na hora de treinar você só preenche as séries.</p>
          <button onClick={() => abrirPlano()} className={btnPrim}>+ Criar meu primeiro treino</button>
        </div>
      )}
      {ativos.map((t, i) => (
        <section key={t.id} className={cardCls}>
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <h3 className="text-lg font-bold text-white">{t.nome}</h3>
              {t.dia !== undefined && <p className="text-xs text-violet-300">Sugerido para {DIAS_CURTO[t.dia]}</p>}
            </div>
            <div className="flex items-center gap-1">
              <button disabled={i === 0} onClick={() => moverPlano(t.id, -1)} className="px-2 text-slate-400 hover:text-white disabled:opacity-30" title="Subir">▲</button>
              <button disabled={i === ativos.length - 1} onClick={() => moverPlano(t.id, 1)} className="px-2 text-slate-400 hover:text-white disabled:opacity-30" title="Descer">▼</button>
              <button onClick={() => abrirPlano(t)} className="px-2 text-slate-400 hover:text-violet-400" title="Editar">✏️</button>
              <button onClick={() => arquivarPlano(t.id, true)} className="px-2 text-slate-400 hover:text-amber-400" title="Arquivar">📦</button>
              <button onClick={() => excluirPlano(t)} className="px-2 text-slate-400 hover:text-rose-500" title="Excluir">❌</button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 mt-3">
            {t.exercicios.length === 0 && <span className="text-xs text-slate-500">Sem exercícios. Clique em ✏️ para adicionar.</span>}
            {t.exercicios.map((e) => (
              <span key={e.id} className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200">
                {e.nome}{e.series ? ` · ${e.series}×` : ''}
              </span>
            ))}
          </div>
        </section>
      ))}
      {arquivados.length > 0 && (
        <section className={cardCls}>
          <h3 className="text-sm font-bold text-slate-400 mb-3">Arquivados</h3>
          <ul className="flex flex-col gap-2">
            {arquivados.map((t) => (
              <li key={t.id} className="flex items-center gap-3 text-sm">
                <span className="flex-1 text-slate-300">{t.nome}</span>
                <button onClick={() => arquivarPlano(t.id, false)} className="px-3 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs text-white">Restaurar</button>
                <button onClick={() => excluirPlano(t)} className="text-slate-500 hover:text-rose-500">❌</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );

  const renderHistorico = () => {
    const itens = [
      ...(filtroHist !== 'atividades' ? logs.map((l) => ({ tipo: 'treino' as const, data: l.data, id: l.id })) : []),
      ...(filtroHist !== 'treinos' ? atividades.map((a) => ({ tipo: 'atividade' as const, data: a.data, id: a.id })) : []),
    ].sort((a, b) => b.data.localeCompare(a.data) || b.id - a.id);

    const recordes = nomesExercicios
      .filter((n) => norm(n).includes(norm(buscaEx)))
      .map((nome) => {
        const h = historicoEx(nome);
        const todas = h.flatMap((x) => x.series);
        const melhor = todas.filter((s) => s.carga !== undefined).sort((a, b) => (b.carga ?? 0) - (a.carga ?? 0) || (b.reps ?? 0) - (a.reps ?? 0))[0];
        return { nome, h, melhor };
      })
      .filter((r) => r.h.length > 0)
      .slice(0, 12);

    return (
      <div className="flex flex-col gap-5">
        <div className="flex gap-2 flex-wrap">
          {(['tudo', 'treinos', 'atividades'] as const).map((f) => (
            <button key={f} onClick={() => setFiltroHist(f)} className={`px-4 py-2 rounded-xl text-sm font-semibold ${filtroHist === f ? 'bg-violet-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>
              {f === 'tudo' ? 'Tudo' : f === 'treinos' ? 'Treinos' : 'Atividades'}
            </button>
          ))}
        </div>

        <section className={cardCls}>
          {itens.length === 0 && <p className="text-sm text-slate-500">Nada registrado ainda.</p>}
          <ul className="flex flex-col gap-2">
            {itens.map((it) => {
              if (it.tipo === 'treino') {
                const l = logs.find((x) => x.id === it.id);
                if (!l) return null;
                const vol = volumeDe(l);
                const abertoAqui = aberto === l.id;
                return (
                  <li key={`t${l.id}`} className="bg-slate-900/60 border border-slate-700/60 rounded-xl">
                    <div className="flex items-center gap-3 px-4 py-3 cursor-pointer" onClick={() => setAberto(abertoAqui ? null : l.id)}>
                      <span className="text-sm font-bold text-slate-300 w-12 shrink-0">{fmtData(l.data)}</span>
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-white truncate">🏋️ {l.titulo}</p>
                        <p className="text-[11px] text-slate-500">
                          {l.exercicios.length} exercício(s) · {l.exercicios.reduce((a, e) => a + e.series.length, 0)} séries
                          {vol > 0 ? ` · ${Math.round(vol)} kg de volume` : ''}{l.duracao ? ` · ${l.duracao} min` : ''}
                        </p>
                      </div>
                      <button onClick={(e) => { e.stopPropagation(); editarSessao(l); }} className="text-slate-500 hover:text-violet-400 text-sm" title="Editar">✏️</button>
                      <button onClick={(e) => { e.stopPropagation(); if (window.confirm('Apagar este treino do histórico?')) salvarLogs(logs.filter((x) => x.id !== l.id)); }} className="text-slate-500 hover:text-rose-500 text-sm" title="Apagar">❌</button>
                    </div>
                    {abertoAqui && (
                      <div className="px-4 pb-3 border-t border-slate-700/50 pt-3 flex flex-col gap-1.5">
                        {l.exercicios.map((e, i) => (
                          <p key={i} className="text-sm"><span className="text-white font-medium">{e.nome}</span> <span className="text-slate-400">{resumoSeries(e.series)}</span></p>
                        ))}
                        {l.nota && <p className="text-sm text-violet-200 mt-1">“{l.nota}”</p>}
                      </div>
                    )}
                  </li>
                );
              }
              const a = atividades.find((x) => x.id === it.id);
              if (!a) return null;
              return (
                <li key={`a${a.id}`} className="flex items-center gap-3 bg-slate-900/60 border border-slate-700/60 rounded-xl px-4 py-3">
                  <span className="text-sm font-bold text-slate-300 w-12 shrink-0">{fmtData(a.data)}</span>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-white truncate">🏃 {a.nome}</p>
                    <p className="text-[11px] text-slate-500">
                      {[a.duracao ? `${a.duracao} min` : '', a.intensidade ? `intensidade ${a.intensidade}/5` : '', a.nota].filter(Boolean).join(' · ') || 'sem detalhes'}
                    </p>
                  </div>
                  <button onClick={() => abrirAtiv('', a)} className="text-slate-500 hover:text-violet-400 text-sm" title="Editar">✏️</button>
                  <button onClick={() => window.confirm('Apagar esta atividade?') && salvarAtividades(atividades.filter((x) => x.id !== a.id))} className="text-slate-500 hover:text-rose-500 text-sm" title="Apagar">❌</button>
                </li>
              );
            })}
          </ul>
        </section>

        {nomesExercicios.length > 0 && (
          <section className={cardCls}>
            <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
              <h3 className="text-lg font-bold text-white">🏆 Evolução por exercício</h3>
              <input className={`${inputCls} w-52 py-2`} placeholder="Buscar exercício" value={buscaEx} onChange={(e) => setBuscaEx(e.target.value)} />
            </div>
            <ul className="flex flex-col gap-2">
              {recordes.map((r) => (
                <li key={r.nome} className="flex items-center gap-3 bg-slate-900/60 border border-slate-700/60 rounded-xl px-4 py-2.5 text-sm">
                  <span className="flex-1 font-medium text-white truncate">{r.nome}</span>
                  <span className="text-slate-400 text-xs hidden sm:block">último: {resumoSeries(r.h[0].series.slice(0, 3))}</span>
                  {r.melhor && <span className="px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-300 text-xs font-bold">PR {fmtSerie(r.melhor)}</span>}
                </li>
              ))}
              {recordes.length === 0 && <li className="text-sm text-slate-500">Nenhum exercício encontrado.</li>}
            </ul>
          </section>
        )}
      </div>
    );
  };

  /* ---------- Modais ---------- */
  const modalPlano = plano && (
    <div className={overlay}>
      <div className="bg-slate-800 border border-slate-700 w-full max-w-xl rounded-2xl p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
        <h3 className="text-xl font-bold text-white mb-5">{plano.editId ? 'Editar treino' : 'Novo treino'}</h3>
        <div className="flex flex-col gap-5">
          <input
            autoFocus
            className={inputCls}
            placeholder="Nome do treino (ex: Segunda – Costas)"
            value={plano.nome}
            onChange={(e) => setPlano({ ...plano, nome: e.target.value })}
          />
          <div>
            <p className="text-xs text-slate-400 mb-2">Dia da semana (opcional, destaca “HOJE” no dia certo)</p>
            <div className="flex gap-1.5 flex-wrap">
              {ORDEM_SEMANA.map((d) => (
                <button key={d} type="button" onClick={() => setPlano({ ...plano, dia: plano.dia === d ? null : d })} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${plano.dia === d ? 'bg-violet-600 border-violet-600 text-white' : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-500'}`}>
                  {DIAS_CURTO[d]}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-xs text-slate-400 mb-2">Exercícios</p>
            <div className="flex flex-col gap-2">
              {plano.exercicios.map((e, i) => (
                <div key={e.id} className="flex items-center gap-2 bg-slate-900/60 border border-slate-700/60 rounded-xl p-2">
                  <span className="w-5 text-center text-xs text-slate-500">{i + 1}</span>
                  <input className={`${inputCls} flex-1 py-2`} value={e.nome} onChange={(ev) => setPlano({ ...plano, exercicios: plano.exercicios.map((x, k) => (k === i ? { ...x, nome: ev.target.value } : x)) })} />
                  <input className={`${inputCls} w-16 py-2 text-center`} inputMode="numeric" placeholder="séries" title="Quantidade de séries (opcional)" value={e.series} onChange={(ev) => setPlano({ ...plano, exercicios: plano.exercicios.map((x, k) => (k === i ? { ...x, series: ev.target.value } : x)) })} />
                  <button type="button" onClick={() => moverExPlano(i, -1)} className="px-1 text-slate-400 hover:text-white">▲</button>
                  <button type="button" onClick={() => moverExPlano(i, 1)} className="px-1 text-slate-400 hover:text-white">▼</button>
                  <button type="button" onClick={() => setPlano({ ...plano, exercicios: plano.exercicios.filter((_, k) => k !== i) })} className="px-1 text-slate-400 hover:text-rose-500">✕</button>
                </div>
              ))}
              <div className="flex gap-2">
                <input
                  className={`${inputCls} flex-1`}
                  placeholder="Digite um exercício e aperte Enter"
                  list="lista-exercicios"
                  value={plano.novo}
                  onChange={(e) => setPlano({ ...plano, novo: e.target.value })}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addExPlano(); } }}
                />
                <button type="button" onClick={addExPlano} className="px-4 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-sm font-semibold">+ Add</button>
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setPlano(null)} className={btnSec}>Cancelar</button>
            <button type="button" onClick={salvarPlano} disabled={!plano.nome.trim()} className="px-5 py-2.5 text-sm font-medium bg-violet-600 hover:bg-violet-700 disabled:opacity-40 text-white rounded-xl">Salvar treino</button>
          </div>
        </div>
      </div>
    </div>
  );

  const modalSessao = sessao && (
    <div className={overlay}>
      <div className="bg-slate-800 border border-slate-700 w-full max-w-3xl rounded-2xl p-6 shadow-2xl max-h-[94vh] overflow-y-auto">
        <div className="flex flex-wrap items-center gap-3 mb-5">
          <input className={`${inputCls} flex-1 min-w-[180px] text-base font-bold`} value={sessao.titulo} onChange={(e) => mutSessao((s) => ({ ...s, titulo: e.target.value }))} placeholder="Nome do treino" />
          <input type="date" className={inputCls} value={sessao.data} onChange={(e) => mutSessao((s) => ({ ...s, data: e.target.value }))} />
          <input className={`${inputCls} w-24`} inputMode="numeric" placeholder="min" title="Duração (minutos)" value={sessao.duracao} onChange={(e) => mutSessao((s) => ({ ...s, duracao: e.target.value }))} />
        </div>

        <div className="flex flex-col gap-4">
          {sessao.exercicios.length === 0 && <p className="text-sm text-slate-500">Adicione os exercícios abaixo.</p>}
          {sessao.exercicios.map((ex, i) => {
            const ult = historicoEx(ex.nome, sessao.editId)[0];
            return (
              <div key={i} className="bg-slate-900/60 border border-slate-700/60 rounded-2xl p-4">
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div className="min-w-0">
                    <p className="font-bold text-white">{ex.nome}</p>
                    {ult && <p className="text-[11px] text-slate-500 truncate">Última vez ({fmtData(ult.data)}): {resumoSeries(ult.series)}</p>}
                  </div>
                  <button onClick={() => mutSessao((s) => ({ ...s, exercicios: s.exercicios.filter((_, k) => k !== i) }))} className="text-slate-500 hover:text-rose-500 text-sm" title="Remover exercício">✕</button>
                </div>
                <div className="flex flex-col gap-2">
                  <div className="grid grid-cols-[28px_1fr_1fr_28px] gap-2 text-[10px] text-slate-500 uppercase px-1">
                    <span>#</span><span>Carga (kg)</span><span>Repetições</span><span />
                  </div>
                  {ex.series.map((s, k) => (
                    <div key={k} className="grid grid-cols-[28px_1fr_1fr_28px] gap-2 items-center">
                      <span className="text-sm font-bold text-slate-400 text-center">{k + 1}</span>
                      <input className={`${inputCls} py-2 text-center`} inputMode="decimal" placeholder="kg" value={s.carga} onChange={(e) => mutSessao((d) => ({ ...d, exercicios: d.exercicios.map((x, a) => (a === i ? { ...x, series: x.series.map((y, b) => (b === k ? { ...y, carga: e.target.value } : y)) } : x)) }))} />
                      <input className={`${inputCls} py-2 text-center`} inputMode="numeric" placeholder="reps" value={s.reps} onChange={(e) => mutSessao((d) => ({ ...d, exercicios: d.exercicios.map((x, a) => (a === i ? { ...x, series: x.series.map((y, b) => (b === k ? { ...y, reps: e.target.value } : y)) } : x)) }))} />
                      <button onClick={() => mutSessao((d) => ({ ...d, exercicios: d.exercicios.map((x, a) => (a === i ? { ...x, series: x.series.filter((_, b) => b !== k) } : x)) }))} className="text-slate-600 hover:text-rose-500 text-xs">✕</button>
                    </div>
                  ))}
                </div>
                <button
                  onClick={() => mutSessao((d) => ({ ...d, exercicios: d.exercicios.map((x, a) => (a === i ? { ...x, series: [...x.series, x.series.length ? { ...x.series[x.series.length - 1] } : { carga: '', reps: '' }] } : x)) }))}
                  className="mt-3 text-sm font-semibold text-violet-400 hover:text-violet-300"
                >
                  + Série
                </button>
              </div>
            );
          })}

          <div className="flex gap-2">
            <input
              className={`${inputCls} flex-1`}
              placeholder="+ Adicionar exercício (digite e aperte Enter)"
              list="lista-exercicios"
              value={sessao.novoEx}
              onChange={(e) => mutSessao((s) => ({ ...s, novoEx: e.target.value }))}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addExSessao(); } }}
            />
            <button onClick={addExSessao} className="px-4 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-sm font-semibold">Add</button>
          </div>

          <input className={inputCls} placeholder="Nota rápida (ex: aumentei a carga no supino)" value={sessao.nota} onChange={(e) => mutSessao((s) => ({ ...s, nota: e.target.value }))} />
        </div>

        <div className="flex justify-end gap-3 mt-5">
          <button onClick={() => setSessao(null)} className={btnSec}>Cancelar</button>
          <button onClick={salvarSessao} className="px-6 py-2.5 text-sm font-semibold bg-violet-600 hover:bg-violet-700 text-white rounded-xl">✓ Finalizar treino</button>
        </div>
      </div>
    </div>
  );

  const modalAtiv = ativ && (
    <div className={overlay}>
      <div className="bg-slate-800 border border-slate-700 w-full max-w-md rounded-2xl p-6 shadow-2xl">
        <h3 className="text-xl font-bold text-white mb-5">{ativ.editId ? 'Editar atividade' : 'Registrar atividade'}</h3>
        <div className="flex flex-col gap-4">
          <input autoFocus className={inputCls} list="lista-atividades" placeholder="O que você fez? (ex: Vôlei, Corrida)" value={ativ.nome} onChange={(e) => setAtiv({ ...ativ, nome: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <input type="date" className={inputCls} value={ativ.data} onChange={(e) => setAtiv({ ...ativ, data: e.target.value })} />
            <input className={inputCls} inputMode="numeric" placeholder="Duração (min)" value={ativ.duracao} onChange={(e) => setAtiv({ ...ativ, duracao: e.target.value })} />
          </div>
          <div>
            <p className="text-xs text-slate-400 mb-2">Intensidade (opcional)</p>
            <div className="flex gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" onClick={() => setAtiv({ ...ativ, intensidade: ativ.intensidade === n ? null : n })} className={`flex-1 py-2 rounded-lg text-sm font-bold border ${ativ.intensidade === n ? 'bg-violet-600 border-violet-600 text-white' : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-500'}`}>{n}</button>
              ))}
            </div>
          </div>
          <input className={inputCls} placeholder="Nota rápida (ex: foco em passe e bloqueio)" value={ativ.nota} onChange={(e) => setAtiv({ ...ativ, nota: e.target.value })} />
          <div className="flex justify-end gap-3">
            <button onClick={() => setAtiv(null)} className={btnSec}>Cancelar</button>
            <button onClick={salvarAtiv} disabled={!ativ.nome.trim()} className="px-5 py-2.5 text-sm font-medium bg-violet-600 hover:bg-violet-700 disabled:opacity-40 text-white rounded-xl">Salvar</button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div>
      <header className="mb-6">
        <h2 className="text-2xl font-bold text-white mb-1">Saúde e Treino</h2>
        <p className="text-sm text-slate-400">Seus treinos, séries e atividades, tudo com os nomes que você escolher.</p>
      </header>

      <div className="flex gap-6 border-b border-slate-800 mb-6">
        {([['treinar', 'Treinar'], ['treinos', 'Meus treinos'], ['historico', 'Histórico']] as const).map(([id, nome]) => (
          <button key={id} onClick={() => setAba(id)} className={`pb-3 text-sm font-semibold border-b-2 transition-colors ${aba === id ? 'border-violet-500 text-violet-400' : 'border-transparent text-slate-400 hover:text-slate-200'}`}>
            {nome}
          </button>
        ))}
      </div>

      {aba === 'treinar' && renderTreinar()}
      {aba === 'treinos' && renderTreinos()}
      {aba === 'historico' && renderHistorico()}

      <datalist id="lista-exercicios">{nomesExercicios.map((n) => (<option key={n} value={n} />))}</datalist>
      <datalist id="lista-atividades">{nomesAtividades.map((n) => (<option key={n} value={n} />))}</datalist>

      {modalPlano}
      {modalSessao}
      {modalAtiv}
    </div>
  );
}