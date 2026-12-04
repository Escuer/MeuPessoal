import { useMemo, useState } from 'react';

/* =====================================================================
   TIPOS
   ===================================================================== */
export type CorMod = 'violet' | 'emerald' | 'blue' | 'rose' | 'amber' | 'cyan';
type Preset = 'carga' | 'esporte' | 'cardio' | 'habito' | 'livre';
type ValorCampo = number | string | boolean;

export interface CampoConfig {
  id: string;
  rotulo: string;
  tipo: 'numero' | 'escala' | 'texto' | 'check';
  unidade?: string;
  max?: number;
  oculto?: boolean; // "removido": some dos formulários mas o histórico continua legível
}

export interface Modalidade {
  id: number;
  nome: string;
  icone: string;
  cor: CorMod;
  preset: Preset;
  campos: CampoConfig[];
  metaSemanal?: number;
  metaDiaria?: { campoId: string; valor: number; passo?: number };
  arquivada: boolean;
  ordem: number;
}

export interface Sessao {
  id: number;
  modalidadeId: number;
  data: string; // YYYY-MM-DD
  valores: Record<string, ValorCampo>;
  nota: string;
}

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
const DIAS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const novoIdCampo = () => `c_${Math.random().toString(36).slice(2, 7)}`;
// Firestore não aceita "undefined": o JSON remove esses campos
const limpar = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const esc = (t: string) =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const COR: Record<CorMod, { suave: string; texto: string; solido: string; borda: string }> = {
  violet: { suave: 'bg-violet-500/15', texto: 'text-violet-300', solido: 'bg-violet-500', borda: 'border-violet-500' },
  emerald: { suave: 'bg-emerald-500/15', texto: 'text-emerald-300', solido: 'bg-emerald-500', borda: 'border-emerald-500' },
  blue: { suave: 'bg-blue-500/15', texto: 'text-blue-300', solido: 'bg-blue-500', borda: 'border-blue-500' },
  rose: { suave: 'bg-rose-500/15', texto: 'text-rose-300', solido: 'bg-rose-500', borda: 'border-rose-500' },
  amber: { suave: 'bg-amber-500/15', texto: 'text-amber-300', solido: 'bg-amber-500', borda: 'border-amber-500' },
  cyan: { suave: 'bg-cyan-500/15', texto: 'text-cyan-300', solido: 'bg-cyan-500', borda: 'border-cyan-500' },
};
const CORES = Object.keys(COR) as CorMod[];
const EMOJIS = ['🏋️', '🏐', '🏃', '🧘', '💧', '😴', '🚴', '🏊', '⚽', '🥊', '🧗', '🚶', '🍎', '❤️'];

const PRESETS: { id: Preset; nome: string; desc: string }[] = [
  { id: 'carga', nome: 'Treino com carga', desc: 'duração, carga, séries × reps' },
  { id: 'esporte', nome: 'Esporte / Jogo', desc: 'duração, intensidade, local' },
  { id: 'cardio', nome: 'Cardio / Tempo', desc: 'duração, distância, esforço' },
  { id: 'habito', nome: 'Hábito simples', desc: 'meta diária e check-in' },
  { id: 'livre', nome: 'Livre', desc: 'você monta os campos' },
];

function criarCampos(p: Preset): CampoConfig[] {
  const c = (rotulo: string, tipo: CampoConfig['tipo'], extra: Partial<CampoConfig> = {}): CampoConfig => ({
    id: novoIdCampo(),
    rotulo,
    tipo,
    ...extra,
  });
  switch (p) {
    case 'carga':
      return [c('Duração', 'numero', { unidade: 'min' }), c('Carga', 'numero', { unidade: 'kg' }), c('Séries × reps', 'texto')];
    case 'esporte':
      return [c('Duração', 'numero', { unidade: 'min' }), c('Intensidade', 'escala', { max: 5 }), c('Local / quadra', 'texto')];
    case 'cardio':
      return [c('Duração', 'numero', { unidade: 'min' }), c('Distância', 'numero', { unidade: 'km' }), c('Esforço', 'escala', { max: 5 })];
    case 'habito':
      return [c('Quantidade', 'numero', { unidade: 'ml' })];
    default:
      return [];
  }
}

const visiveis = (m: Modalidade) => m.campos.filter((c) => !c.oculto);

function fmtValor(c: CampoConfig, v: ValorCampo): string {
  if (c.tipo === 'check') return v ? '✓' : '—';
  if (c.tipo === 'escala') return `${v}/${c.max ?? 5}`;
  if (c.tipo === 'numero') return `${v}${c.unidade ? ' ' + c.unidade : ''}`;
  return String(v);
}

/** Um dia "conta" quando: hábito → meta cumprida; demais → teve sessão */
function diaCumprido(m: Modalidade, doDia: Sessao[]): boolean {
  if (doDia.length === 0) return false;
  if (m.preset !== 'habito') return true;
  const campo = visiveis(m)[0];
  if (!campo) return true;
  if (campo.tipo === 'check') return doDia.some((s) => s.valores[campo.id] === true);
  if (m.metaDiaria && campo.tipo === 'numero') {
    const total = doDia.reduce((a, s) => a + (Number(s.valores[campo.id]) || 0), 0);
    return total >= m.metaDiaria.valor;
  }
  return true;
}

function diasAtivos(m: Modalidade, sessoes: Sessao[]): Set<string> {
  const porDia = new Map<string, Sessao[]>();
  sessoes
    .filter((s) => s.modalidadeId === m.id)
    .forEach((s) => porDia.set(s.data, [...(porDia.get(s.data) ?? []), s]));
  const out = new Set<string>();
  porDia.forEach((lista, dia) => {
    if (diaCumprido(m, lista)) out.add(dia);
  });
  return out;
}

/** Quantidade para meta semanal: sessões (treinos) ou dias cumpridos (hábitos) */
function contagemSemana(m: Modalidade, sessoes: Sessao[], seg: string): number {
  const fim = somarDias(seg, 6);
  if (m.preset === 'habito') {
    return [...diasAtivos(m, sessoes)].filter((d) => d >= seg && d <= fim).length;
  }
  return sessoes.filter((s) => s.modalidadeId === m.id && s.data >= seg && s.data <= fim).length;
}

export function sessoesNaSemana(sessoes: Sessao[]): number {
  const seg = segundaDaSemana(hojeIso());
  const fim = somarDias(seg, 6);
  return sessoes.filter((s) => s.data >= seg && s.data <= fim).length;
}

export function htmlSaude(modalidades: Modalidade[], sessoes: Sessao[]): string {
  let h = '<h2 style="color: #6d28d9;">💪 Saúde e Treino</h2>';
  [...modalidades]
    .sort((a, b) => a.ordem - b.ordem)
    .forEach((m) => {
      const ss = sessoes
        .filter((s) => s.modalidadeId === m.id)
        .sort((a, b) => b.data.localeCompare(a.data) || b.id - a.id);
      h += `<h3>${esc(m.icone)} ${esc(m.nome)}${m.arquivada ? ' (arquivada)' : ''} — ${ss.length} registro(s)</h3><ul>`;
      ss.slice(0, 10).forEach((s) => {
        const partes = m.campos
          .filter((c) => s.valores[c.id] !== undefined && s.valores[c.id] !== '')
          .map((c) => `${esc(c.rotulo)}: ${esc(fmtValor(c, s.valores[c.id]))}`);
        h += `<li>${fmtData(s.data)}/${s.data.slice(0, 4)}${partes.length ? ' — ' + partes.join(' | ') : ''}${
          s.nota ? ` — <em>${esc(s.nota)}</em>` : ''
        }</li>`;
      });
      h += '</ul>';
    });
  return h + '<hr>';
}

/* =====================================================================
   COMPONENTE PRINCIPAL
   ===================================================================== */
interface Props {
  modalidades: Modalidade[];
  salvarModalidades: (novos: Modalidade[]) => void;
  sessoes: Sessao[];
  salvarSessoes: (novos: Sessao[]) => void;
}

const inputCls =
  'bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500';
const cardCls = 'bg-slate-800 border border-slate-700 rounded-2xl p-5';
const btnPrim = 'bg-violet-600 hover:bg-violet-700 text-white px-4 py-2.5 rounded-xl text-sm font-semibold shrink-0';

export function Saude({ modalidades, salvarModalidades, sessoes, salvarSessoes }: Props) {
  const [vista, setVista] = useState<'geral' | 'gerenciar' | number>('geral');

  // modal de modalidade
  const [modalMod, setModalMod] = useState<{ id: number | null } | null>(null);
  const [mNome, setMNome] = useState('');
  const [mIcone, setMIcone] = useState('🏋️');
  const [mCor, setMCor] = useState<CorMod>('violet');
  const [mPreset, setMPreset] = useState<Preset>('livre');
  const [mCampos, setMCampos] = useState<CampoConfig[]>([]);
  const [mMeta, setMMeta] = useState('');
  const [mMetaDia, setMMetaDia] = useState('');
  const [mPasso, setMPasso] = useState('');

  // modal de sessão
  const [modalSessao, setModalSessao] = useState<{ modId: number; editId: number | null } | null>(null);
  const [sData, setSData] = useState(hojeIso());
  const [sValores, setSValores] = useState<Record<string, ValorCampo>>({});
  const [sNota, setSNota] = useState('');

  const ativas = useMemo(
    () => modalidades.filter((m) => !m.arquivada).sort((a, b) => a.ordem - b.ordem),
    [modalidades]
  );
  const arquivadas = useMemo(() => modalidades.filter((m) => m.arquivada), [modalidades]);
  const modSel = typeof vista === 'number' ? ativas.find((m) => m.id === vista) : undefined;
  const hoje = hojeIso();
  const seg = segundaDaSemana(hoje);

  const mapaAtivos = useMemo(() => {
    const out: Record<number, Set<string>> = {};
    ativas.forEach((m) => (out[m.id] = diasAtivos(m, sessoes)));
    return out;
  }, [ativas, sessoes]);

  /* ---------- Modalidades ---------- */
  const abrirModalMod = (m?: Modalidade) => {
    setModalMod({ id: m ? m.id : null });
    setMNome(m?.nome ?? '');
    setMIcone(m?.icone ?? '🏋️');
    setMCor(m?.cor ?? 'violet');
    setMPreset(m?.preset ?? 'livre');
    setMCampos(m ? m.campos.map((c) => ({ ...c })) : []);
    setMMeta(m?.metaSemanal ? String(m.metaSemanal) : '');
    setMMetaDia(m?.metaDiaria ? String(m.metaDiaria.valor) : '');
    setMPasso(m?.metaDiaria?.passo ? String(m.metaDiaria.passo) : '');
  };

  const aplicarPreset = (p: Preset) => {
    const base = modalMod?.id ? mCampos.map((c) => ({ ...c, oculto: true })) : [];
    if (modalMod?.id && visiveis({ campos: mCampos } as Modalidade).length > 0) {
      if (!window.confirm('Aplicar o template substitui os campos atuais (o histórico antigo continua salvo). Continuar?')) return;
    }
    setMPreset(p);
    setMCampos([...base, ...criarCampos(p)]);
    if (p === 'habito') {
      setMMetaDia('2000');
      setMPasso('250');
      if (!mNome.trim()) setMNome('Água');
      if (mIcone === '🏋️') setMIcone('💧');
    }
    if (p === 'carga' && !mMeta) setMMeta('3');
  };

  const atualizarCampo = (id: string, patch: Partial<CampoConfig>) =>
    setMCampos((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  const moverCampo = (id: string, dir: -1 | 1) =>
    setMCampos((prev) => {
      const idxVis = prev.map((c, i) => (c.oculto ? -1 : i)).filter((i) => i >= 0);
      const pos = idxVis.findIndex((i) => prev[i].id === id);
      const alvo = pos + dir;
      if (pos < 0 || alvo < 0 || alvo >= idxVis.length) return prev;
      const novo = [...prev];
      [novo[idxVis[pos]], novo[idxVis[alvo]]] = [novo[idxVis[alvo]], novo[idxVis[pos]]];
      return novo;
    });

  const salvarMod = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mNome.trim() || !modalMod) return;
    const campos = mCampos.filter((c) => c.rotulo.trim()).map((c) => ({ ...c, rotulo: c.rotulo.trim() }));
    const primeiro = campos.find((c) => !c.oculto);
    const meta = parseInt(mMeta, 10);
    const valorDia = parseFloat(mMetaDia.replace(',', '.'));
    const passo = parseFloat(mPasso.replace(',', '.'));
    const base = {
      nome: mNome.trim(),
      icone: mIcone || '🏋️',
      cor: mCor,
      preset: mPreset,
      campos,
      metaSemanal: meta > 0 ? meta : undefined,
      metaDiaria:
        mPreset === 'habito' && primeiro?.tipo === 'numero' && valorDia > 0
          ? { campoId: primeiro.id, valor: valorDia, passo: passo > 0 ? passo : undefined }
          : undefined,
    };
    if (modalMod.id) {
      salvarModalidades(
        limpar(modalidades.map((m) => (m.id === modalMod.id ? { ...m, ...base, metaSemanal: base.metaSemanal, metaDiaria: base.metaDiaria } : m)))
      );
    } else {
      const novo: Modalidade = {
        id: Date.now(),
        ...base,
        arquivada: false,
        ordem: Math.max(-1, ...modalidades.map((m) => m.ordem)) + 1,
      };
      salvarModalidades(limpar([...modalidades, novo]));
      setVista(novo.id);
    }
    setModalMod(null);
  };

  const mover = (id: number, dir: -1 | 1) => {
    const lista = [...ativas];
    const i = lista.findIndex((m) => m.id === id);
    const j = i + dir;
    if (j < 0 || j >= lista.length) return;
    [lista[i], lista[j]] = [lista[j], lista[i]];
    const ordens = new Map(lista.map((m, k) => [m.id, k]));
    salvarModalidades(modalidades.map((m) => (ordens.has(m.id) ? { ...m, ordem: ordens.get(m.id) as number } : m)));
  };

  const arquivar = (id: number, valor: boolean) =>
    salvarModalidades(
      modalidades.map((m) =>
        m.id === id
          ? { ...m, arquivada: valor, ordem: valor ? m.ordem : Math.max(-1, ...modalidades.map((x) => x.ordem)) + 1 }
          : m
      )
    );

  const excluirMod = (m: Modalidade) => {
    const qtd = sessoes.filter((s) => s.modalidadeId === m.id).length;
    const aviso =
      qtd > 0
        ? `"${m.nome}" tem ${qtd} registro(s). Excluir apaga a modalidade E todo o histórico dela. Para guardar o histórico, use Arquivar. Excluir mesmo assim?`
        : `Excluir "${m.nome}"?`;
    if (!window.confirm(aviso)) return;
    salvarModalidades(modalidades.filter((x) => x.id !== m.id));
    if (qtd > 0) salvarSessoes(sessoes.filter((s) => s.modalidadeId !== m.id));
    setVista('gerenciar');
  };

  /* ---------- Sessões ---------- */
  const ultimaSessao = (modId: number) =>
    sessoes
      .filter((s) => s.modalidadeId === modId)
      .sort((a, b) => b.data.localeCompare(a.data) || b.id - a.id)[0];

  const abrirSessao = (m: Modalidade, editar?: Sessao) => {
    setModalSessao({ modId: m.id, editId: editar ? editar.id : null });
    setSData(editar?.data ?? hoje);
    setSValores(editar ? { ...editar.valores } : {});
    setSNota(editar?.nota ?? '');
  };

  const repetirUltima = (m: Modalidade) => {
    const u = ultimaSessao(m.id);
    if (u) setSValores({ ...u.valores });
  };

  const salvarSessao = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalSessao || !sData) return;
    const item: Sessao = limpar({
      id: modalSessao.editId ?? Date.now(),
      modalidadeId: modalSessao.modId,
      data: sData,
      valores: sValores,
      nota: sNota.trim(),
    });
    salvarSessoes(
      modalSessao.editId ? sessoes.map((s) => (s.id === item.id ? item : s)) : [item, ...sessoes]
    );
    setModalSessao(null);
  };

  const excluirSessao = (id: number) => {
    if (window.confirm('Apagar este registro?')) salvarSessoes(sessoes.filter((s) => s.id !== id));
  };

  const checkinRapido = (m: Modalidade) => {
    const campo = visiveis(m)[0];
    if (!campo) return;
    const valor: ValorCampo = campo.tipo === 'check' ? true : m.metaDiaria?.passo ?? 1;
    salvarSessoes(
      limpar([{ id: Date.now(), modalidadeId: m.id, data: hoje, valores: { [campo.id]: valor }, nota: '' }, ...sessoes])
    );
  };

  const modSessao = modalSessao ? modalidades.find((m) => m.id === modalSessao.modId) : undefined;

  /* ---------- Renderizações ---------- */
  const bolinhasSemana = (m: Modalidade) => (
    <div className="flex gap-1.5">
      {DIAS.map((nome, i) => {
        const iso = somarDias(seg, i);
        const ok = mapaAtivos[m.id]?.has(iso);
        return (
          <div key={nome} className="flex flex-col items-center gap-1" title={iso}>
            <div
              className={`w-6 h-6 rounded-full border ${
                ok ? `${COR[m.cor].solido} ${COR[m.cor].borda}` : iso === hoje ? 'border-slate-500' : 'border-slate-700'
              }`}
            />
            <span className="text-[9px] text-slate-500">{nome}</span>
          </div>
        );
      })}
    </div>
  );

  const progressoTexto = (m: Modalidade) => {
    const n = contagemSemana(m, sessoes, seg);
    return m.metaSemanal ? `${n} / ${m.metaSemanal}` : `${n}`;
  };

  const renderGeral = () => {
    const totalSemana = sessoesNaSemana(sessoes.filter((s) => ativas.some((m) => m.id === s.modalidadeId)));
    const mesAtual = hoje.slice(0, 7);
    const totalMes = sessoes.filter((s) => s.data.startsWith(mesAtual) && ativas.some((m) => m.id === s.modalidadeId)).length;
    const diasSemana = new Set<string>();
    ativas.forEach((m) => mapaAtivos[m.id]?.forEach((d) => d >= seg && d <= somarDias(seg, 6) && diasSemana.add(d)));

    return (
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            ['Registros na semana', totalSemana],
            ['Registros no mês', totalMes],
            ['Dias ativos na semana', `${diasSemana.size} / 7`],
          ].map(([rotulo, valor]) => (
            <div key={String(rotulo)} className={cardCls}>
              <p className="text-xs text-slate-400 mb-1">{rotulo}</p>
              <p className="text-3xl font-black text-white">{valor}</p>
            </div>
          ))}
        </div>

        <section className={`${cardCls} flex flex-col gap-4`}>
          <h3 className="text-lg font-bold text-white">Esta semana</h3>
          {ativas.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/60 border border-slate-700/60 rounded-xl px-4 py-3">
              <button onClick={() => setVista(m.id)} className="flex items-center gap-3 text-left min-w-[150px]">
                <span className={`w-10 h-10 rounded-xl flex items-center justify-center text-xl ${COR[m.cor].suave}`}>{m.icone}</span>
                <span>
                  <span className="block font-bold text-white">{m.nome}</span>
                  <span className={`block text-xs ${COR[m.cor].texto}`}>{progressoTexto(m)} {m.preset === 'habito' ? 'dias' : 'sessões'}</span>
                </span>
              </button>
              {bolinhasSemana(m)}
              <button
                onClick={() => (m.preset === 'habito' && m.metaDiaria ? checkinRapido(m) : abrirSessao(m))}
                className="px-3 py-2 rounded-xl bg-violet-600/20 hover:bg-violet-600/30 text-violet-300 text-xs font-semibold"
              >
                {m.preset === 'habito' && m.metaDiaria ? `+ ${m.metaDiaria.passo ?? 1} ${visiveis(m)[0]?.unidade ?? ''}` : '+ Registrar'}
              </button>
            </div>
          ))}
        </section>

        <section className={cardCls}>
          <h3 className="text-lg font-bold text-white mb-1">Constância (últimas 8 semanas)</h3>
          <p className="text-xs text-slate-500 mb-3">Quanto mais forte a cor, mais modalidades você cumpriu no dia.</p>
          <div className="flex gap-1.5">
            <div className="flex flex-col gap-1.5 pr-1">
              {DIAS.map((d) => (
                <span key={d} className="h-5 text-[9px] text-slate-500 leading-5">{d}</span>
              ))}
            </div>
            {Array.from({ length: 8 }, (_, w) => (
              <div key={w} className="flex flex-col gap-1.5">
                {Array.from({ length: 7 }, (_, d) => {
                  const iso = somarDias(seg, (w - 7) * 7 + d);
                  const n = iso > hoje ? -1 : ativas.filter((m) => mapaAtivos[m.id]?.has(iso)).length;
                  const cls =
                    n < 0 ? 'bg-transparent' : n === 0 ? 'bg-slate-800' : n === 1 ? 'bg-violet-500/30' : n === 2 ? 'bg-violet-500/60' : 'bg-violet-500';
                  return <div key={d} title={`${fmtData(iso)}: ${Math.max(n, 0)}`} className={`w-5 h-5 rounded ${cls}`} />;
                })}
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  };

  const renderDetalhe = (m: Modalidade) => {
    const minhas = sessoes
      .filter((s) => s.modalidadeId === m.id)
      .sort((a, b) => b.data.localeCompare(a.data) || b.id - a.id);
    const mes = minhas.filter((s) => s.data.startsWith(hoje.slice(0, 7))).length;
    const ult = minhas[0];
    const dias = ult ? Math.round((dataDeIso(hoje).getTime() - dataDeIso(ult.data).getTime()) / 86400000) : null;
    const semana = contagemSemana(m, sessoes, seg);
    const pct = m.metaSemanal ? Math.min(100, (semana / m.metaSemanal) * 100) : 0;
    const campoHab = visiveis(m)[0];
    const totalHoje =
      m.preset === 'habito' && campoHab?.tipo === 'numero'
        ? minhas.filter((s) => s.data === hoje).reduce((a, s) => a + (Number(s.valores[campoHab.id]) || 0), 0)
        : null;
    const recordes = visiveis(m)
      .filter((c) => c.tipo === 'numero')
      .map((c) => ({ c, max: Math.max(0, ...minhas.map((s) => Number(s.valores[c.id]) || 0)) }))
      .filter((r) => r.max > 0 && m.preset !== 'habito');

    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className={`w-12 h-12 rounded-2xl flex items-center justify-center text-2xl ${COR[m.cor].suave}`}>{m.icone}</span>
            <h3 className="text-2xl font-bold text-white">{m.nome}</h3>
          </div>
          <div className="flex gap-2">
            {m.preset === 'habito' && campoHab && (
              <button onClick={() => checkinRapido(m)} className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold">
                {campoHab.tipo === 'check' ? '✓ Marcar hoje' : `+ ${m.metaDiaria?.passo ?? 1} ${campoHab.unidade ?? ''}`}
              </button>
            )}
            <button onClick={() => abrirSessao(m)} className={btnPrim}>+ Registrar sessão</button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className={cardCls}>
            <p className="text-xs text-slate-400 mb-1">Semana</p>
            <p className="text-3xl font-black text-white">{progressoTexto(m)}</p>
            {m.metaSemanal ? (
              <div className="h-2 bg-slate-700 rounded-full overflow-hidden mt-3">
                <div className={`h-full rounded-full ${COR[m.cor].solido}`} style={{ width: `${pct}%` }} />
              </div>
            ) : (
              <p className="text-[10px] text-slate-500 mt-2">Defina uma meta semanal ao editar.</p>
            )}
          </div>
          <div className={cardCls}>
            <p className="text-xs text-slate-400 mb-1">Mês</p>
            <p className="text-3xl font-black text-white">{mes}</p>
          </div>
          <div className={cardCls}>
            <p className="text-xs text-slate-400 mb-1">Última atividade</p>
            <p className="text-xl font-bold text-white">
              {dias === null ? 'nenhuma ainda' : dias === 0 ? 'hoje' : dias === 1 ? 'ontem' : `há ${dias} dias`}
            </p>
            {ult && <p className="text-[10px] text-slate-500 mt-1">{fmtData(ult.data)}</p>}
          </div>
        </div>

        {totalHoje !== null && m.metaDiaria && campoHab && (
          <div className={cardCls}>
            <div className="flex justify-between text-sm mb-2">
              <span className="text-slate-300">Hoje</span>
              <span className="text-white font-bold">{totalHoje} / {m.metaDiaria.valor} {campoHab.unidade}</span>
            </div>
            <div className="h-3 bg-slate-700 rounded-full overflow-hidden">
              <div className={`h-full rounded-full ${totalHoje >= m.metaDiaria.valor ? 'bg-emerald-500' : COR[m.cor].solido}`} style={{ width: `${Math.min(100, (totalHoje / m.metaDiaria.valor) * 100)}%` }} />
            </div>
          </div>
        )}

        {recordes.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {recordes.map(({ c, max }) => (
              <span key={c.id} className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${COR[m.cor].suave} ${COR[m.cor].texto}`}>
                🏆 Maior {c.rotulo.toLowerCase()}: {max}{c.unidade ? ' ' + c.unidade : ''}
              </span>
            ))}
          </div>
        )}

        <section className={cardCls}>
          <h4 className="text-lg font-bold text-white mb-3">Histórico</h4>
          {minhas.length === 0 ? (
            <p className="text-sm text-slate-500">Nenhum registro ainda. Use “+ Registrar sessão”.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {minhas.map((s) => (
                <li key={s.id} className="flex items-start gap-3 bg-slate-900/60 border border-slate-700/60 rounded-xl px-4 py-3">
                  <span className="text-sm font-bold text-slate-300 w-12 shrink-0">{fmtData(s.data)}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap gap-1.5">
                      {m.campos
                        .filter((c) => s.valores[c.id] !== undefined && s.valores[c.id] !== '')
                        .map((c) => (
                          <span
                            key={c.id}
                            className={`px-2 py-0.5 rounded-md text-xs ${c.oculto ? 'bg-slate-800 text-slate-500' : `${COR[m.cor].suave} ${COR[m.cor].texto}`}`}
                            title={c.oculto ? 'Campo removido da modalidade' : ''}
                          >
                            {c.rotulo}: {fmtValor(c, s.valores[c.id])}
                          </span>
                        ))}
                    </div>
                    {s.nota && <p className="text-sm text-slate-300 mt-1.5">{s.nota}</p>}
                  </div>
                  <button onClick={() => abrirSessao(m, s)} className="text-slate-500 hover:text-violet-400 text-sm" title="Editar">✏️</button>
                  <button onClick={() => excluirSessao(s.id)} className="text-slate-500 hover:text-rose-500 text-sm" title="Apagar">❌</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  };

  const renderGerenciar = () => (
    <div className="flex flex-col gap-5">
      <section className={cardCls}>
        <h3 className="text-lg font-bold text-white mb-3">Modalidades ativas</h3>
        {ativas.length === 0 && <p className="text-sm text-slate-500">Nenhuma modalidade ainda.</p>}
        <ul className="flex flex-col gap-2">
          {ativas.map((m, i) => (
            <li key={m.id} className="flex items-center gap-3 bg-slate-900/60 border border-slate-700/60 rounded-xl px-4 py-3">
              <span className={`w-9 h-9 rounded-xl flex items-center justify-center text-lg ${COR[m.cor].suave}`}>{m.icone}</span>
              <span className="flex-1 font-semibold text-white">{m.nome}</span>
              <button disabled={i === 0} onClick={() => mover(m.id, -1)} className="px-2 text-slate-400 hover:text-white disabled:opacity-30" title="Subir">▲</button>
              <button disabled={i === ativas.length - 1} onClick={() => mover(m.id, 1)} className="px-2 text-slate-400 hover:text-white disabled:opacity-30" title="Descer">▼</button>
              <button onClick={() => abrirModalMod(m)} className="px-2 text-slate-400 hover:text-violet-400" title="Editar">✏️</button>
              <button onClick={() => arquivar(m.id, true)} className="px-2 text-slate-400 hover:text-amber-400" title="Arquivar (mantém o histórico)">📦</button>
              <button onClick={() => excluirMod(m)} className="px-2 text-slate-400 hover:text-rose-500" title="Excluir">❌</button>
            </li>
          ))}
        </ul>
      </section>
      {arquivadas.length > 0 && (
        <section className={cardCls}>
          <h3 className="text-lg font-bold text-white mb-3">Arquivadas</h3>
          <ul className="flex flex-col gap-2">
            {arquivadas.map((m) => (
              <li key={m.id} className="flex items-center gap-3 bg-slate-900/60 border border-slate-700/60 rounded-xl px-4 py-3 opacity-80">
                <span className="text-lg">{m.icone}</span>
                <span className="flex-1 text-slate-300">{m.nome}</span>
                <button onClick={() => arquivar(m.id, false)} className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs text-white">Restaurar</button>
                <button onClick={() => excluirMod(m)} className="px-2 text-slate-400 hover:text-rose-500" title="Excluir">❌</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );

  /* ---------- Modais ---------- */
  const campoSessao = (c: CampoConfig) => {
    const v = sValores[c.id];
    const definir = (x: ValorCampo | undefined) =>
      setSValores((prev) => {
        const novo = { ...prev };
        if (x === undefined || x === '') delete novo[c.id];
        else novo[c.id] = x;
        return novo;
      });
    const ultima = modSessao ? ultimaSessao(modSessao.id)?.valores[c.id] : undefined;
    return (
      <div key={c.id} className="flex flex-col gap-1.5">
        <label className="text-xs text-slate-400">
          {c.rotulo}
          {c.unidade ? ` (${c.unidade})` : ''}
          {ultima !== undefined && c.tipo === 'numero' && <span className="text-slate-600"> · última: {String(ultima)}</span>}
        </label>
        {c.tipo === 'numero' && (
          <input type="number" step="any" className={inputCls} value={typeof v === 'number' ? v : ''} onChange={(e) => definir(e.target.value === '' ? undefined : parseFloat(e.target.value))} />
        )}
        {c.tipo === 'texto' && <input className={inputCls} value={typeof v === 'string' ? v : ''} onChange={(e) => definir(e.target.value)} />}
        {c.tipo === 'escala' && (
          <div className="flex gap-2">
            {Array.from({ length: c.max ?? 5 }, (_, i) => i + 1).map((n) => (
              <button key={n} type="button" onClick={() => definir(v === n ? undefined : n)} className={`flex-1 py-2 rounded-lg text-sm font-bold border ${v === n ? 'bg-violet-600 border-violet-600 text-white' : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-500'}`}>
                {n}
              </button>
            ))}
          </div>
        )}
        {c.tipo === 'check' && (
          <button type="button" onClick={() => definir(v === true ? undefined : true)} className={`py-2 rounded-lg text-sm font-bold border ${v === true ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-slate-900 border-slate-700 text-slate-400'}`}>
            {v === true ? '✓ Feito' : 'Marcar'}
          </button>
        )}
      </div>
    );
  };

  const overlay = 'fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4';

  return (
    <div>
      <header className="mb-6">
        <h2 className="text-2xl font-bold text-white mb-1">Saúde e Treino</h2>
        <p className="text-sm text-slate-400">Crie suas modalidades, registre sessões e acompanhe a constância.</p>
      </header>

      <div className="flex flex-wrap items-center gap-2 mb-6">
        <button onClick={() => setVista('geral')} className={`px-4 py-2 rounded-xl text-sm font-semibold ${vista === 'geral' ? 'bg-violet-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>
          Visão geral
        </button>
        {ativas.map((m) => (
          <button key={m.id} onClick={() => setVista(m.id)} className={`px-4 py-2 rounded-xl text-sm font-semibold ${vista === m.id ? 'bg-violet-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>
            {m.icone} {m.nome}
          </button>
        ))}
        <button onClick={() => setVista('gerenciar')} className={`px-4 py-2 rounded-xl text-sm font-semibold ${vista === 'gerenciar' ? 'bg-violet-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>
          ⚙ Gerenciar
        </button>
        <button onClick={() => abrirModalMod()} className={`${btnPrim} ml-auto`}>+ Nova modalidade</button>
      </div>

      {ativas.length === 0 && vista !== 'gerenciar' ? (
        <div className="flex flex-col items-center justify-center p-16 border-2 border-dashed border-slate-700 rounded-3xl bg-slate-800/30">
          <span className="text-4xl mb-4 opacity-50">💪</span>
          <h3 className="text-lg font-medium text-slate-300">Nenhuma modalidade criada</h3>
          <p className="text-sm text-slate-500 mt-1 mb-6 text-center max-w-md">Comece com Academia, Vôlei, Corrida ou um hábito como Água.</p>
          <button onClick={() => abrirModalMod()} className={btnPrim}>+ Nova modalidade</button>
        </div>
      ) : vista === 'gerenciar' ? (
        renderGerenciar()
      ) : modSel ? (
        renderDetalhe(modSel)
      ) : (
        renderGeral()
      )}

      {/* MODAL MODALIDADE */}
      {modalMod && (
        <div className={overlay}>
          <div className="bg-slate-800 border border-slate-700 w-full max-w-2xl rounded-2xl p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <h3 className="text-xl font-bold text-white mb-5">{modalMod.id ? 'Editar modalidade' : 'Nova modalidade'}</h3>
            <form onSubmit={salvarMod} className="flex flex-col gap-5">
              <input className={inputCls} placeholder="Nome (ex: Academia, Vôlei)" required value={mNome} onChange={(e) => setMNome(e.target.value)} />

              <div>
                <p className="text-xs text-slate-400 mb-2">Ícone</p>
                <div className="flex flex-wrap gap-2 items-center">
                  {EMOJIS.map((e) => (
                    <button key={e} type="button" onClick={() => setMIcone(e)} className={`w-10 h-10 rounded-xl text-xl border ${mIcone === e ? 'border-violet-500 bg-violet-500/20' : 'border-slate-700 bg-slate-900'}`}>{e}</button>
                  ))}
                  <input className={`${inputCls} w-20 text-center`} maxLength={4} value={mIcone} onChange={(e) => setMIcone(e.target.value)} title="Ou digite outro emoji" />
                </div>
              </div>

              <div>
                <p className="text-xs text-slate-400 mb-2">Cor de destaque</p>
                <div className="flex gap-2">
                  {CORES.map((c) => (
                    <button key={c} type="button" onClick={() => setMCor(c)} className={`w-8 h-8 rounded-full ${COR[c].solido} ${mCor === c ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-800' : ''}`} title={c} />
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs text-slate-400 mb-2">Template rápido (opcional)</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {PRESETS.map((p) => (
                    <button key={p.id} type="button" onClick={() => aplicarPreset(p.id)} className={`text-left px-3 py-2.5 rounded-xl border ${mPreset === p.id ? 'border-violet-500 bg-violet-500/10' : 'border-slate-700 bg-slate-900 hover:border-slate-500'}`}>
                      <span className="block text-sm font-semibold text-white">{p.nome}</span>
                      <span className="block text-[11px] text-slate-500">{p.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center mb-2">
                  <p className="text-xs text-slate-400">Campos que você quer acompanhar</p>
                  <button type="button" onClick={() => setMCampos((p) => [...p, { id: novoIdCampo(), rotulo: '', tipo: 'numero' }])} className="text-xs text-violet-400 hover:text-violet-300 font-semibold">+ Campo</button>
                </div>
                <div className="flex flex-col gap-2">
                  {mCampos.filter((c) => !c.oculto).map((c) => (
                    <div key={c.id} className="flex flex-wrap items-center gap-2 bg-slate-900/60 border border-slate-700/60 rounded-xl p-2">
                      <input className={`${inputCls} flex-1 min-w-[120px] py-2`} placeholder="Nome do campo" value={c.rotulo} onChange={(e) => atualizarCampo(c.id, { rotulo: e.target.value })} />
                      <select className={`${inputCls} py-2`} value={c.tipo} onChange={(e) => atualizarCampo(c.id, { tipo: e.target.value as CampoConfig['tipo'] })}>
                        <option value="numero">Número</option>
                        <option value="escala">Escala 1–5</option>
                        <option value="texto">Texto</option>
                        <option value="check">Check</option>
                      </select>
                      {c.tipo === 'numero' && <input className={`${inputCls} w-20 py-2`} placeholder="unid." value={c.unidade ?? ''} onChange={(e) => atualizarCampo(c.id, { unidade: e.target.value })} />}
                      <button type="button" onClick={() => moverCampo(c.id, -1)} className="px-1.5 text-slate-400 hover:text-white">▲</button>
                      <button type="button" onClick={() => moverCampo(c.id, 1)} className="px-1.5 text-slate-400 hover:text-white">▼</button>
                      <button type="button" onClick={() => atualizarCampo(c.id, { oculto: true })} className="px-1.5 text-slate-400 hover:text-rose-500" title="Remover dos formulários (o histórico é mantido)">✕</button>
                    </div>
                  ))}
                  {mCampos.filter((c) => !c.oculto).length === 0 && <p className="text-xs text-slate-500">Sem campos: só data e nota rápida.</p>}
                </div>
                {mCampos.some((c) => c.oculto && c.rotulo) && (
                  <div className="mt-3 flex flex-wrap gap-2 items-center">
                    <span className="text-[11px] text-slate-500">Removidos:</span>
                    {mCampos.filter((c) => c.oculto && c.rotulo).map((c) => (
                      <button key={c.id} type="button" onClick={() => atualizarCampo(c.id, { oculto: false })} className="px-2 py-1 rounded-md bg-slate-900 border border-slate-700 text-[11px] text-slate-400 hover:text-white" title="Restaurar campo">↺ {c.rotulo}</button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs text-slate-400 block mb-1.5">{mPreset === 'habito' ? 'Meta: dias por semana' : 'Meta: sessões por semana'}</label>
                  <input type="number" min="1" max="14" className={`${inputCls} w-full`} value={mMeta} onChange={(e) => setMMeta(e.target.value)} placeholder="opcional" />
                </div>
                {mPreset === 'habito' && mCampos.find((c) => !c.oculto)?.tipo === 'numero' && (
                  <>
                    <div>
                      <label className="text-xs text-slate-400 block mb-1.5">Meta diária</label>
                      <input type="number" className={`${inputCls} w-full`} value={mMetaDia} onChange={(e) => setMMetaDia(e.target.value)} />
                    </div>
                    <div>
                      <label className="text-xs text-slate-400 block mb-1.5">Check-in rápido (+)</label>
                      <input type="number" className={`${inputCls} w-full`} value={mPasso} onChange={(e) => setMPasso(e.target.value)} />
                    </div>
                  </>
                )}
              </div>

              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setModalMod(null)} className="px-5 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-700 rounded-xl">Cancelar</button>
                <button type="submit" className="px-5 py-2.5 text-sm font-medium bg-violet-600 hover:bg-violet-700 text-white rounded-xl">Salvar</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL SESSÃO */}
      {modalSessao && modSessao && (
        <div className={overlay}>
          <div className="bg-slate-800 border border-slate-700 w-full max-w-md rounded-2xl p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-5">
              <h3 className="text-xl font-bold text-white">{modSessao.icone} {modalSessao.editId ? 'Editar registro' : 'Registrar sessão'}</h3>
              {!modalSessao.editId && ultimaSessao(modSessao.id) && (
                <button type="button" onClick={() => repetirUltima(modSessao)} className="text-xs text-violet-400 hover:text-violet-300 font-semibold">↺ Repetir última</button>
              )}
            </div>
            <form onSubmit={salvarSessao} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs text-slate-400">Data</label>
                <input type="date" required className={inputCls} value={sData} onChange={(e) => setSData(e.target.value)} />
              </div>
              {visiveis(modSessao).map(campoSessao)}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs text-slate-400">Nota rápida</label>
                <input className={inputCls} placeholder="Ex: aumentei a carga no supino" value={sNota} onChange={(e) => setSNota(e.target.value)} />
              </div>
              <div className="flex justify-end gap-3 mt-1">
                <button type="button" onClick={() => setModalSessao(null)} className="px-5 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-700 rounded-xl">Cancelar</button>
                <button type="submit" className="px-5 py-2.5 text-sm font-medium bg-violet-600 hover:bg-violet-700 text-white rounded-xl">Salvar</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}