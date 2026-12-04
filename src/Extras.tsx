import { useEffect, useMemo, useState } from 'react';
import { type User } from 'firebase/auth';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db, isFirebaseConfigured } from './firebase';

/* =====================================================================
   HOOK GENÉRICO DE PERSISTÊNCIA (localStorage + Firestore)
   Cada coleção nova se salva sozinha, sem mexer no salvarColecao do App.
   ===================================================================== */
export const CHAVES_EXTRAS = [
  'eventos',
  'lembretes',
  'ideias',
  'habitos',
  'focos',
  'leituras',
  'linksRef',
  'metasFin',
  'contasFixas',
  'modalidades',
  'sessoes',
] as const;
export type ChaveExtra = (typeof CHAVES_EXTRAS)[number];

function lerLocal<T>(chave: string): T[] {
  try {
    const bruto = localStorage.getItem(`appFaculdade_${chave}`);
    const parsed: unknown = bruto ? JSON.parse(bruto) : [];
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function useColecao<T>(chave: ChaveExtra, usuario: User | null): [T[], (novos: T[]) => void] {
  const [itens, setItens] = useState<T[]>(() => lerLocal<T>(chave));

  const persistir = (novos: T[]) => {
    try {
      localStorage.setItem(`appFaculdade_${chave}`, JSON.stringify(novos));
    } catch {
      /* quota */
    }
    if (usuario && isFirebaseConfigured && db) {
      setDoc(doc(db, 'users', usuario.uid, 'dados', chave), {
        itens: novos,
        atualizadoEm: new Date().toISOString(),
      }).catch((e) => console.error(`Erro ao sincronizar ${chave}:`, e));
    }
  };

  const salvar = (novos: T[]) => {
    setItens(novos);
    persistir(novos);
  };

  // Escuta a nuvem
  useEffect(() => {
    if (!usuario || !isFirebaseConfigured || !db) return;
    return onSnapshot(doc(db, 'users', usuario.uid, 'dados', chave), (snap) => {
      if (!snap.exists()) return;
      const lista = snap.data().itens;
      if (Array.isArray(lista)) {
        setItens(lista as T[]);
        try {
          localStorage.setItem(`appFaculdade_${chave}`, JSON.stringify(lista));
        } catch {
          /* quota */
        }
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuario, chave]);

  // Restauração de backup JSON
  useEffect(() => {
    const aoRestaurar = (ev: Event) => {
      const { chave: c, itens: novos } = (ev as CustomEvent).detail;
      if (c === chave && Array.isArray(novos)) salvar(novos as T[]);
    };
    window.addEventListener('extras:set', aoRestaurar);
    return () => window.removeEventListener('extras:set', aoRestaurar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, usuario]);

  return [itens, salvar];
}

/** Para o backup JSON */
export function coletarExtras(): Record<string, unknown[]> {
  const out: Record<string, unknown[]> = {};
  CHAVES_EXTRAS.forEach((c) => (out[c] = lerLocal(c)));
  return out;
}

/** Para a restauração do backup JSON */
export function restaurarExtras(dados: Record<string, unknown>) {
  CHAVES_EXTRAS.forEach((c) => {
    if (Array.isArray(dados[c])) {
      window.dispatchEvent(new CustomEvent('extras:set', { detail: { chave: c, itens: dados[c] } }));
    }
  });
}

/* =====================================================================
   TIPOS E AUXILIARES
   ===================================================================== */
export interface Foco {
  id: number;
  data: string; // YYYY-MM-DD
}
interface Evento {
  id: number;
  titulo: string;
  tipo: 'prova' | 'entrega' | 'aula' | 'outro';
  data: string;
  hora: string;
  semanal: boolean;
}
interface Lembrete {
  id: number;
  texto: string;
  feito: boolean;
}
interface Ideia {
  id: number;
  texto: string;
  data: string;
}
interface Habito {
  id: number;
  nome: string;
  dias: string[];
}
interface Leitura {
  id: number;
  titulo: string;
  url: string;
  tipo: string;
  prioridade: 'alta' | 'media' | 'baixa';
  status: 'quero' | 'vendo' | 'concluido';
}
interface LinkRef {
  id: number;
  titulo: string;
  url: string;
  categoria: string;
}
interface MetaFin {
  id: number;
  nome: string;
  alvo: number;
  guardado: number;
}
interface ContaFixa {
  id: number;
  nome: string;
  valor: number;
  dia: number;
  pagoMeses: string[];
}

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
const moeda = (v: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);
const urlOk = (u: string) => {
  const l = u.trim();
  return !l ? '' : /^https?:\/\//i.test(l) ? l : `https://${l}`;
};
const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const inputCls =
  'bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-violet-500';
const cardCls = 'bg-slate-800 border border-slate-700 rounded-2xl p-5';
const btnPrim =
  'bg-violet-600 hover:bg-violet-700 text-white px-4 py-2.5 rounded-xl text-sm font-semibold shrink-0';

/* =====================================================================
   1. AGENDA SEMANAL
   ===================================================================== */
const COR_TIPO: Record<Evento['tipo'], string> = {
  prova: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  entrega: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  aula: 'bg-blue-500/20 text-blue-300 border-blue-500/40',
  outro: 'bg-slate-700 text-slate-300 border-slate-600',
};

export function Agenda({ usuario }: { usuario: User | null }) {
  const [eventos, salvar] = useColecao<Evento>('eventos', usuario);
  const [offset, setOffset] = useState(0);
  const [titulo, setTitulo] = useState('');
  const [tipo, setTipo] = useState<Evento['tipo']>('aula');
  const [data, setData] = useState(hojeIso());
  const [hora, setHora] = useState('');
  const [semanal, setSemanal] = useState(false);

  const dias = useMemo(() => {
    const base = new Date();
    const diff = (base.getDay() + 6) % 7; // segunda = 0
    const segunda = somarDias(isoDe(base), -diff + offset * 7);
    return Array.from({ length: 7 }, (_, i) => somarDias(segunda, i));
  }, [offset]);

  const eventosDoDia = (iso: string) =>
    eventos
      .filter(
        (e) =>
          e.data === iso ||
          (e.semanal && iso >= e.data && dataDeIso(iso).getDay() === dataDeIso(e.data).getDay())
      )
      .sort((a, b) => (a.hora || '99').localeCompare(b.hora || '99'));

  const adicionar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!titulo.trim() || !data) return;
    salvar([{ id: Date.now(), titulo: titulo.trim(), tipo, data, hora, semanal }, ...eventos]);
    setTitulo('');
    setHora('');
    setSemanal(false);
  };

  const proximas = eventos
    .filter((e) => !e.semanal && e.data >= hojeIso() && (e.tipo === 'prova' || e.tipo === 'entrega'))
    .sort((a, b) => a.data.localeCompare(b.data))
    .slice(0, 4);

  return (
    <div>
      <header className="mb-6">
        <h2 className="text-2xl font-bold text-white mb-1">Agenda Semanal</h2>
        <p className="text-sm text-slate-400">Provas, entregas e horários fixos de aula ou trabalho.</p>
      </header>

      <form onSubmit={adicionar} className={`${cardCls} flex flex-wrap gap-3 items-center mb-6`}>
        <input className={`${inputCls} flex-1 min-w-[180px]`} placeholder="Título (ex: Prova de Redes)" value={titulo} onChange={(e) => setTitulo(e.target.value)} required />
        <select className={inputCls} value={tipo} onChange={(e) => setTipo(e.target.value as Evento['tipo'])}>
          <option value="aula">Aula / horário fixo</option>
          <option value="prova">Prova</option>
          <option value="entrega">Entrega</option>
          <option value="outro">Outro</option>
        </select>
        <input type="date" className={inputCls} value={data} onChange={(e) => setData(e.target.value)} required />
        <input type="time" className={inputCls} value={hora} onChange={(e) => setHora(e.target.value)} />
        <label className="flex items-center gap-2 text-sm text-slate-300">
          <input type="checkbox" checked={semanal} onChange={(e) => setSemanal(e.target.checked)} />
          Repete toda semana
        </label>
        <button className={btnPrim}>+ Adicionar</button>
      </form>

      {proximas.length > 0 && (
        <div className="mb-6 flex flex-wrap gap-2">
          {proximas.map((p) => (
            <span key={p.id} className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${COR_TIPO[p.tipo]}`}>
              {p.titulo} — {p.data.split('-').reverse().slice(0, 2).join('/')}
            </span>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2 mb-4">
        <button onClick={() => setOffset((o) => o - 1)} className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700">←</button>
        <button onClick={() => setOffset(0)} className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700 text-sm">Esta semana</button>
        <button onClick={() => setOffset((o) => o + 1)} className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700">→</button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
        {dias.map((iso) => {
          const ehHoje = iso === hojeIso();
          return (
            <div key={iso} className={`rounded-2xl border p-3 min-h-[140px] ${ehHoje ? 'border-violet-500 bg-violet-500/5' : 'border-slate-700 bg-slate-800'}`}>
              <p className={`text-xs font-bold mb-2 ${ehHoje ? 'text-violet-300' : 'text-slate-400'}`}>
                {DIAS_SEMANA[dataDeIso(iso).getDay()]} {iso.slice(8)}/{iso.slice(5, 7)}
              </p>
              <div className="flex flex-col gap-1.5">
                {eventosDoDia(iso).map((ev) => (
                  <div key={ev.id} className={`group relative text-xs rounded-lg border px-2 py-1.5 ${COR_TIPO[ev.tipo]}`}>
                    <p className="font-semibold pr-4">{ev.titulo}</p>
                    <p className="opacity-70">{ev.hora || 'dia todo'}{ev.semanal ? ' · semanal' : ''}</p>
                    <button
                      onClick={() => window.confirm('Apagar este evento?') && salvar(eventos.filter((x) => x.id !== ev.id))}
                      className="absolute top-1 right-1.5 opacity-60 hover:opacity-100"
                      title="Apagar"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* =====================================================================
   2. ROTINA: lembretes, hábitos, brain dump e resumo do Pomodoro
   ===================================================================== */
export function Rotina({ usuario, focos }: { usuario: User | null; focos: Foco[] }) {
  const [lembretes, salvarLemb] = useColecao<Lembrete>('lembretes', usuario);
  const [ideias, salvarIdeias] = useColecao<Ideia>('ideias', usuario);
  const [habitos, salvarHab] = useColecao<Habito>('habitos', usuario);
  const [novoLemb, setNovoLemb] = useState('');
  const [novaIdeia, setNovaIdeia] = useState('');
  const [novoHab, setNovoHab] = useState('');

  const ultimos7 = Array.from({ length: 7 }, (_, i) => somarDias(hojeIso(), i - 6));

  const sequencia = (h: Habito) => {
    let n = 0;
    let dia = h.dias.includes(hojeIso()) ? hojeIso() : somarDias(hojeIso(), -1);
    while (h.dias.includes(dia)) {
      n++;
      dia = somarDias(dia, -1);
    }
    return n;
  };

  const alternarHabito = (h: Habito, iso: string) =>
    salvarHab(
      habitos.map((x) =>
        x.id === h.id ? { ...x, dias: x.dias.includes(iso) ? x.dias.filter((d) => d !== iso) : [...x.dias, iso] } : x
      )
    );

  const focoPorDia = ultimos7.map((iso) => ({ iso, n: focos.filter((f) => f.data === iso).length }));
  const maxFoco = Math.max(1, ...focoPorDia.map((f) => f.n));
  const totalSemana = focoPorDia.reduce((a, f) => a + f.n, 0);

  const pendentes = lembretes.filter((l) => !l.feito);
  const feitos = lembretes.filter((l) => l.feito);

  return (
    <div>
      <header className="mb-6">
        <h2 className="text-2xl font-bold text-white mb-1">Rotina</h2>
        <p className="text-sm text-slate-400">Pendências soltas, hábitos, ideias rápidas e seu foco da semana.</p>
      </header>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Lembretes */}
        <section className={cardCls}>
          <h3 className="text-lg font-bold text-white mb-3">📌 Lembretes rápidos</h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!novoLemb.trim()) return;
              salvarLemb([{ id: Date.now(), texto: novoLemb.trim(), feito: false }, ...lembretes]);
              setNovoLemb('');
            }}
            className="flex gap-2 mb-3"
          >
            <input className={`${inputCls} flex-1`} placeholder="Ex: comprar cabo USB-C" value={novoLemb} onChange={(e) => setNovoLemb(e.target.value)} />
            <button className={btnPrim}>Adicionar</button>
          </form>
          <ul className="flex flex-col gap-1.5">
            {[...pendentes, ...feitos].map((l) => (
              <li key={l.id} className="flex items-center gap-3 group">
                <input type="checkbox" checked={l.feito} onChange={() => salvarLemb(lembretes.map((x) => (x.id === l.id ? { ...x, feito: !x.feito } : x)))} />
                <span className={`flex-1 text-sm ${l.feito ? 'line-through text-slate-600' : 'text-slate-200'}`}>{l.texto}</span>
                <button onClick={() => salvarLemb(lembretes.filter((x) => x.id !== l.id))} className="text-slate-600 hover:text-rose-500 text-xs">✕</button>
              </li>
            ))}
            {lembretes.length === 0 && <li className="text-sm text-slate-500">Nada pendente.</li>}
          </ul>
          {feitos.length > 0 && (
            <button onClick={() => salvarLemb(pendentes)} className="mt-3 text-xs text-slate-500 hover:text-slate-300 underline">
              Limpar concluídos
            </button>
          )}
        </section>

        {/* Resumo Pomodoro */}
        <section className={cardCls}>
          <div className="flex justify-between items-baseline mb-4">
            <h3 className="text-lg font-bold text-white">🧠 Foco da semana</h3>
            <span className="text-sm text-slate-400">
              {totalSemana} ciclos · {((totalSemana * 25) / 60).toFixed(1)}h
            </span>
          </div>
          <div className="flex items-end gap-2 h-32">
            {focoPorDia.map((f) => (
              <div key={f.iso} className="flex-1 flex flex-col items-center justify-end h-full gap-1">
                <span className="text-xs text-slate-400">{f.n || ''}</span>
                <div
                  className={`w-full rounded-t-md ${f.iso === hojeIso() ? 'bg-violet-500' : 'bg-violet-500/50'}`}
                  style={{ height: `${(f.n / maxFoco) * 100}%`, minHeight: f.n ? 6 : 2 }}
                />
                <span className="text-[10px] text-slate-500">{DIAS_SEMANA[dataDeIso(f.iso).getDay()]}</span>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-500 mt-3">Cada ciclo de foco de 25 min concluído no Pomodoro é contado aqui.</p>
        </section>

        {/* Hábitos */}
        <section className={cardCls}>
          <h3 className="text-lg font-bold text-white mb-3">✅ Hábitos</h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!novoHab.trim()) return;
              salvarHab([...habitos, { id: Date.now(), nome: novoHab.trim(), dias: [] }]);
              setNovoHab('');
            }}
            className="flex gap-2 mb-4"
          >
            <input className={`${inputCls} flex-1`} placeholder="Ex: treinar, ler 20 min" value={novoHab} onChange={(e) => setNovoHab(e.target.value)} />
            <button className={btnPrim}>Criar</button>
          </form>
          <div className="flex flex-col gap-3">
            {habitos.map((h) => (
              <div key={h.id}>
                <div className="flex justify-between items-center mb-1.5">
                  <span className="text-sm font-semibold text-white">{h.nome}</span>
                  <span className="flex items-center gap-3 text-xs text-slate-400">
                    🔥 {sequencia(h)} dia(s)
                    <button onClick={() => window.confirm('Apagar hábito?') && salvarHab(habitos.filter((x) => x.id !== h.id))} className="text-slate-600 hover:text-rose-500">✕</button>
                  </span>
                </div>
                <div className="flex gap-1.5">
                  {ultimos7.map((iso) => (
                    <button
                      key={iso}
                      onClick={() => alternarHabito(h, iso)}
                      title={iso}
                      className={`flex-1 py-1.5 rounded-lg text-[10px] font-bold border ${
                        h.dias.includes(iso)
                          ? 'bg-emerald-500 border-emerald-500 text-white'
                          : 'bg-slate-900 border-slate-700 text-slate-500 hover:border-slate-500'
                      }`}
                    >
                      {DIAS_SEMANA[dataDeIso(iso).getDay()]}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {habitos.length === 0 && <p className="text-sm text-slate-500">Crie um hábito leve para começar.</p>}
          </div>
        </section>

        {/* Brain dump */}
        <section className={cardCls}>
          <h3 className="text-lg font-bold text-white mb-3">💡 Caixa de ideias</h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!novaIdeia.trim()) return;
              salvarIdeias([{ id: Date.now(), texto: novaIdeia.trim(), data: new Date().toLocaleDateString('pt-BR') }, ...ideias]);
              setNovaIdeia('');
            }}
            className="flex gap-2 mb-3"
          >
            <input className={`${inputCls} flex-1`} placeholder="Joga a ideia aqui e segue o dia" value={novaIdeia} onChange={(e) => setNovaIdeia(e.target.value)} />
            <button className={btnPrim}>Guardar</button>
          </form>
          <ul className="flex flex-col gap-2 max-h-72 overflow-y-auto">
            {ideias.map((i) => (
              <li key={i.id} className="flex items-start gap-3 bg-slate-900/60 border border-slate-700/60 rounded-xl px-3 py-2">
                <div className="flex-1">
                  <p className="text-sm text-slate-200">{i.texto}</p>
                  <p className="text-[10px] text-slate-500">{i.data}</p>
                </div>
                <button onClick={() => salvarIdeias(ideias.filter((x) => x.id !== i.id))} className="text-slate-600 hover:text-rose-500 text-xs">✕</button>
              </li>
            ))}
            {ideias.length === 0 && <li className="text-sm text-slate-500">Nenhuma ideia guardada.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}

/* =====================================================================
   3. BIBLIOTECA: fila de leitura + links e referências
   ===================================================================== */
const PRIORIDADE_COR: Record<Leitura['prioridade'], string> = {
  alta: 'bg-rose-500/15 text-rose-300',
  media: 'bg-amber-500/15 text-amber-300',
  baixa: 'bg-slate-700 text-slate-300',
};
const STATUS_NOME: Record<Leitura['status'], string> = {
  quero: 'Quero ver',
  vendo: 'Vendo',
  concluido: 'Concluído',
};

export function Biblioteca({ usuario }: { usuario: User | null }) {
  const [leituras, salvarLeit] = useColecao<Leitura>('leituras', usuario);
  const [links, salvarLinks] = useColecao<LinkRef>('linksRef', usuario);
  const [filtro, setFiltro] = useState<'todos' | Leitura['status']>('todos');

  const [lTitulo, setLTitulo] = useState('');
  const [lUrl, setLUrl] = useState('');
  const [lTipo, setLTipo] = useState('Artigo');
  const [lPrio, setLPrio] = useState<Leitura['prioridade']>('media');

  const [rTitulo, setRTitulo] = useState('');
  const [rUrl, setRUrl] = useState('');
  const [rCat, setRCat] = useState('Documentação');

  const proximoStatus: Record<Leitura['status'], Leitura['status']> = {
    quero: 'vendo',
    vendo: 'concluido',
    concluido: 'quero',
  };
  const peso = { alta: 0, media: 1, baixa: 2 };
  const lista = leituras
    .filter((l) => filtro === 'todos' || l.status === filtro)
    .sort((a, b) => peso[a.prioridade] - peso[b.prioridade]);

  return (
    <div>
      <header className="mb-6">
        <h2 className="text-2xl font-bold text-white mb-1">Biblioteca</h2>
        <p className="text-sm text-slate-400">Fila de leitura e consumo, mais documentações e referências que você sempre procura.</p>
      </header>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <section className={cardCls}>
          <h3 className="text-lg font-bold text-white mb-3">📖 Fila de leitura</h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!lTitulo.trim()) return;
              salvarLeit([{ id: Date.now(), titulo: lTitulo.trim(), url: urlOk(lUrl), tipo: lTipo, prioridade: lPrio, status: 'quero' }, ...leituras]);
              setLTitulo('');
              setLUrl('');
            }}
            className="flex flex-wrap gap-2 mb-4"
          >
            <input className={`${inputCls} flex-1 min-w-[160px]`} placeholder="Título" value={lTitulo} onChange={(e) => setLTitulo(e.target.value)} />
            <input className={`${inputCls} flex-1 min-w-[160px]`} placeholder="Link (opcional)" value={lUrl} onChange={(e) => setLUrl(e.target.value)} />
            <select className={inputCls} value={lTipo} onChange={(e) => setLTipo(e.target.value)}>
              {['Artigo', 'Vídeo', 'Livro', 'Curso', 'Repositório'].map((t) => (<option key={t}>{t}</option>))}
            </select>
            <select className={inputCls} value={lPrio} onChange={(e) => setLPrio(e.target.value as Leitura['prioridade'])}>
              <option value="alta">Prioridade alta</option>
              <option value="media">Média</option>
              <option value="baixa">Baixa</option>
            </select>
            <button className={btnPrim}>Adicionar</button>
          </form>

          <div className="flex gap-2 mb-3 flex-wrap">
            {(['todos', 'quero', 'vendo', 'concluido'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFiltro(f)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold ${filtro === f ? 'bg-violet-600 text-white' : 'bg-slate-900 text-slate-400 hover:text-slate-200'}`}
              >
                {f === 'todos' ? 'Todos' : STATUS_NOME[f]}
              </button>
            ))}
          </div>

          <ul className="flex flex-col gap-2">
            {lista.map((l) => (
              <li key={l.id} className="flex items-center gap-3 bg-slate-900/60 border border-slate-700/60 rounded-xl px-3 py-2.5">
                <div className="flex-1 overflow-hidden">
                  <p className={`text-sm font-semibold truncate ${l.status === 'concluido' ? 'text-slate-500 line-through' : 'text-white'}`}>
                    {l.url ? (
                      <a href={l.url} target="_blank" rel="noopener noreferrer" className="hover:text-violet-300">{l.titulo}</a>
                    ) : (
                      l.titulo
                    )}
                  </p>
                  <p className="text-[10px] text-slate-500">{l.tipo}</p>
                </div>
                <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${PRIORIDADE_COR[l.prioridade]}`}>{l.prioridade}</span>
                <button
                  onClick={() => salvarLeit(leituras.map((x) => (x.id === l.id ? { ...x, status: proximoStatus[x.status] } : x)))}
                  className="px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs text-white whitespace-nowrap"
                  title="Mudar status"
                >
                  {STATUS_NOME[l.status]}
                </button>
                <button onClick={() => salvarLeit(leituras.filter((x) => x.id !== l.id))} className="text-slate-600 hover:text-rose-500 text-xs">✕</button>
              </li>
            ))}
            {lista.length === 0 && <li className="text-sm text-slate-500">Nada por aqui.</li>}
          </ul>
        </section>

        <section className={cardCls}>
          <h3 className="text-lg font-bold text-white mb-3">🔖 Links e referências</h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const u = urlOk(rUrl);
              if (!rTitulo.trim() || !u) return;
              salvarLinks([{ id: Date.now(), titulo: rTitulo.trim(), url: u, categoria: rCat }, ...links]);
              setRTitulo('');
              setRUrl('');
            }}
            className="flex flex-wrap gap-2 mb-4"
          >
            <input className={`${inputCls} flex-1 min-w-[140px]`} placeholder="Nome" value={rTitulo} onChange={(e) => setRTitulo(e.target.value)} />
            <input className={`${inputCls} flex-1 min-w-[160px]`} placeholder="URL" value={rUrl} onChange={(e) => setRUrl(e.target.value)} />
            <select className={inputCls} value={rCat} onChange={(e) => setRCat(e.target.value)}>
              {['Documentação', 'Artigo', 'Vídeo-aula', 'Ferramenta', 'Outro'].map((t) => (<option key={t}>{t}</option>))}
            </select>
            <button className={btnPrim}>Salvar</button>
          </form>
          <ul className="flex flex-col gap-2">
            {links.map((l) => (
              <li key={l.id} className="flex items-center gap-3 bg-slate-900/60 border border-slate-700/60 rounded-xl px-3 py-2.5">
                <div className="flex-1 overflow-hidden">
                  <a href={l.url} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-white hover:text-violet-300 block truncate">{l.titulo}</a>
                  <p className="text-[10px] text-slate-500 truncate">{l.categoria} · {l.url}</p>
                </div>
                <button onClick={() => salvarLinks(links.filter((x) => x.id !== l.id))} className="text-slate-600 hover:text-rose-500 text-xs">✕</button>
              </li>
            ))}
            {links.length === 0 && <li className="text-sm text-slate-500">Nenhum link salvo.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}

/* =====================================================================
   4. FINANCEIRO EXTRA: contas fixas + metas (renderizar abaixo de <Financeiro />)
   ===================================================================== */
export function FinanceiroExtras({ usuario }: { usuario: User | null }) {
  const [contas, salvarContas] = useColecao<ContaFixa>('contasFixas', usuario);
  const [metas, salvarMetas] = useColecao<MetaFin>('metasFin', usuario);
  const mesAtual = hojeIso().slice(0, 7);

  const [cNome, setCNome] = useState('');
  const [cValor, setCValor] = useState('');
  const [cDia, setCDia] = useState('5');
  const [mNome, setMNome] = useState('');
  const [mAlvo, setMAlvo] = useState('');
  const [aportes, setAportes] = useState<Record<number, string>>({});

  const totalFixas = contas.reduce((a, c) => a + c.valor, 0);
  const aPagar = contas.filter((c) => !c.pagoMeses.includes(mesAtual)).reduce((a, c) => a + c.valor, 0);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 mt-6">
      <section className={cardCls}>
        <div className="flex justify-between items-baseline mb-3">
          <h3 className="text-lg font-bold text-white">🔁 Contas fixas</h3>
          <span className="text-xs text-slate-400">Total {moeda(totalFixas)} · falta pagar {moeda(aPagar)}</span>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const v = parseFloat(cValor.replace(',', '.'));
            const dia = Math.min(31, Math.max(1, parseInt(cDia, 10) || 1));
            if (!cNome.trim() || Number.isNaN(v) || v <= 0) return;
            salvarContas([...contas, { id: Date.now(), nome: cNome.trim(), valor: v, dia, pagoMeses: [] }]);
            setCNome('');
            setCValor('');
          }}
          className="flex flex-wrap gap-2 mb-4"
        >
          <input className={`${inputCls} flex-1 min-w-[130px]`} placeholder="Ex: Internet" value={cNome} onChange={(e) => setCNome(e.target.value)} />
          <input className={`${inputCls} w-28`} type="number" step="0.01" min="0.01" placeholder="Valor" value={cValor} onChange={(e) => setCValor(e.target.value)} />
          <input className={`${inputCls} w-20`} type="number" min="1" max="31" title="Dia do vencimento" value={cDia} onChange={(e) => setCDia(e.target.value)} />
          <button className={btnPrim}>Adicionar</button>
        </form>
        <ul className="flex flex-col gap-2">
          {[...contas].sort((a, b) => a.dia - b.dia).map((c) => {
            const pago = c.pagoMeses.includes(mesAtual);
            return (
              <li key={c.id} className="flex items-center gap-3 bg-slate-900/60 border border-slate-700/60 rounded-xl px-3 py-2.5">
                <input
                  type="checkbox"
                  checked={pago}
                  title="Pago neste mês"
                  onChange={() =>
                    salvarContas(
                      contas.map((x) =>
                        x.id === c.id
                          ? { ...x, pagoMeses: pago ? x.pagoMeses.filter((m) => m !== mesAtual) : [...x.pagoMeses, mesAtual] }
                          : x
                      )
                    )
                  }
                />
                <div className="flex-1">
                  <p className={`text-sm font-semibold ${pago ? 'text-slate-500 line-through' : 'text-white'}`}>{c.nome}</p>
                  <p className="text-[10px] text-slate-500">vence dia {c.dia}</p>
                </div>
                <span className="text-sm font-bold text-rose-300">{moeda(c.valor)}</span>
                <button onClick={() => salvarContas(contas.filter((x) => x.id !== c.id))} className="text-slate-600 hover:text-rose-500 text-xs">✕</button>
              </li>
            );
          })}
          {contas.length === 0 && <li className="text-sm text-slate-500">Cadastre mensalidade, internet, assinaturas...</li>}
        </ul>
        <p className="text-[10px] text-slate-500 mt-3">A marcação de “pago” é reiniciada automaticamente a cada mês.</p>
      </section>

      <section className={cardCls}>
        <h3 className="text-lg font-bold text-white mb-3">🏁 Metas financeiras</h3>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const alvo = parseFloat(mAlvo.replace(',', '.'));
            if (!mNome.trim() || Number.isNaN(alvo) || alvo <= 0) return;
            salvarMetas([...metas, { id: Date.now(), nome: mNome.trim(), alvo, guardado: 0 }]);
            setMNome('');
            setMAlvo('');
          }}
          className="flex flex-wrap gap-2 mb-4"
        >
          <input className={`${inputCls} flex-1 min-w-[140px]`} placeholder="Ex: Notebook novo" value={mNome} onChange={(e) => setMNome(e.target.value)} />
          <input className={`${inputCls} w-32`} type="number" step="0.01" min="0.01" placeholder="Valor alvo" value={mAlvo} onChange={(e) => setMAlvo(e.target.value)} />
          <button className={btnPrim}>Criar</button>
        </form>
        <div className="flex flex-col gap-3">
          {metas.map((m) => {
            const pct = Math.min(100, (m.guardado / m.alvo) * 100);
            return (
              <div key={m.id} className="bg-slate-900/60 border border-slate-700/60 rounded-xl p-3">
                <div className="flex justify-between items-center mb-2">
                  <span className="text-sm font-semibold text-white">{m.nome}</span>
                  <span className="flex items-center gap-3 text-xs text-slate-400">
                    {moeda(m.guardado)} / {moeda(m.alvo)}
                    <button onClick={() => window.confirm('Apagar meta?') && salvarMetas(metas.filter((x) => x.id !== m.id))} className="text-slate-600 hover:text-rose-500">✕</button>
                  </span>
                </div>
                <div className="h-2 bg-slate-700 rounded-full overflow-hidden mb-2">
                  <div className={`h-full rounded-full ${pct >= 100 ? 'bg-emerald-500' : 'bg-blue-500'}`} style={{ width: `${pct}%` }} />
                </div>
                <div className="flex gap-2">
                  <input
                    className={`${inputCls} flex-1 py-1.5`}
                    type="number"
                    step="0.01"
                    placeholder="Valor a guardar (use negativo para retirar)"
                    value={aportes[m.id] ?? ''}
                    onChange={(e) => setAportes((p) => ({ ...p, [m.id]: e.target.value }))}
                  />
                  <button
                    className="px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                    onClick={() => {
                      const v = parseFloat((aportes[m.id] ?? '').replace(',', '.'));
                      if (Number.isNaN(v) || v === 0) return;
                      salvarMetas(metas.map((x) => (x.id === m.id ? { ...x, guardado: Math.max(0, x.guardado + v) } : x)));
                      setAportes((p) => ({ ...p, [m.id]: '' }));
                    }}
                  >
                    Aplicar
                  </button>
                </div>
              </div>
            );
          })}
          {metas.length === 0 && <p className="text-sm text-slate-500">Defina um objetivo: hardware, viagem, reserva...</p>}
        </div>
      </section>
    </div>
  );
}

/* =====================================================================
   5. SIMULADOR DE MÉDIA (renderizar na aba Disciplinas)
   ===================================================================== */
interface MateriaSim {
  id: number;
  nome: string;
  n1: number | '';
  n2: number | '';
  n3: number | '';
}

export function SimuladorMedia({ materias }: { materias: MateriaSim[] }) {
  const [id, setId] = useState<number | ''>('');
  const [alvo, setAlvo] = useState('6');
  const [mediaExame, setMediaExame] = useState('5');

  const m = materias.find((x) => x.id === id);
  const alvoNum = parseFloat(alvo.replace(',', '.')) || 0;
  const exameNum = parseFloat(mediaExame.replace(',', '.')) || 0;

  let resultado: React.ReactNode = null;
  if (m) {
    const notas = [m.n1, m.n2, m.n3];
    const preenchidas = notas.filter((n): n is number => typeof n === 'number');
    const faltam = notas.length - preenchidas.length;
    const soma = preenchidas.reduce((a, n) => a + n, 0);

    if (faltam > 0) {
      const necessaria = (alvoNum * notas.length - soma) / faltam;
      resultado =
        necessaria > 10 ? (
          <p className="text-rose-400 font-semibold">
            Mesmo tirando 10 nas {faltam} avaliação(ões) restante(s), a média {alvoNum.toFixed(1)} não é alcançada. Vai depender do exame.
          </p>
        ) : necessaria <= 0 ? (
          <p className="text-emerald-400 font-semibold">Você já garantiu a média {alvoNum.toFixed(1)}, independente das próximas provas.</p>
        ) : (
          <p className="text-slate-200">
            Você precisa de <strong className="text-violet-300 text-lg">{necessaria.toFixed(1)}</strong> em cada uma das {faltam} avaliação(ões) restante(s) para fechar com média {alvoNum.toFixed(1)}.
          </p>
        );
    } else {
      const media = soma / notas.length;
      if (media >= alvoNum) {
        resultado = <p className="text-emerald-400 font-semibold">Aprovado: média {media.toFixed(1)} (alvo {alvoNum.toFixed(1)}).</p>;
      } else {
        const exame = 2 * exameNum - media;
        resultado = (
          <p className="text-slate-200">
            Média atual <strong>{media.toFixed(1)}</strong>, abaixo de {alvoNum.toFixed(1)}. Se houver exame com regra “(média + exame) ÷ 2 ≥ {exameNum.toFixed(1)}”, você precisa de{' '}
            <strong className="text-violet-300 text-lg">{exame > 10 ? 'mais de 10 (inviável)' : exame.toFixed(1)}</strong> no exame.
          </p>
        );
      }
    }
  }

  return (
    <section className={`${cardCls} mt-8`}>
      <h3 className="text-lg font-bold text-white mb-1">🧮 Simulador de média</h3>
      <p className="text-xs text-slate-500 mb-4">Descubra quanto falta para passar. A regra do exame é ajustável conforme a sua faculdade.</p>
      <div className="flex flex-wrap gap-3 items-center mb-4">
        <select className={`${inputCls} min-w-[200px]`} value={id} onChange={(e) => setId(e.target.value === '' ? '' : Number(e.target.value))}>
          <option value="">Escolha a disciplina</option>
          {materias.map((x) => (<option key={x.id} value={x.id}>{x.nome}</option>))}
        </select>
        <label className="text-xs text-slate-400 flex items-center gap-2">
          Média para passar
          <input className={`${inputCls} w-20 py-1.5`} type="number" step="0.1" value={alvo} onChange={(e) => setAlvo(e.target.value)} />
        </label>
        <label className="text-xs text-slate-400 flex items-center gap-2">
          Média final com exame
          <input className={`${inputCls} w-20 py-1.5`} type="number" step="0.1" value={mediaExame} onChange={(e) => setMediaExame(e.target.value)} />
        </label>
      </div>
      <div className="text-sm min-h-[28px]">{resultado ?? <span className="text-slate-500">Selecione uma disciplina para simular.</span>}</div>
    </section>
  );
}

/* =====================================================================
   6. BUSCA RÁPIDA (Ctrl+K ou /)
   ===================================================================== */
export interface ItemBusca {
  tipo: string;
  titulo: string;
  aba: string;
}

export function BuscaRapida({ itens, onIr }: { itens: ItemBusca[]; onIr: (aba: string) => void }) {
  const [aberta, setAberta] = useState(false);
  const [q, setQ] = useState('');

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement;
      const digitando = ['INPUT', 'TEXTAREA', 'SELECT'].includes(alvo.tagName) || alvo.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setAberta((a) => !a);
        setQ('');
      } else if (e.key === '/' && !digitando) {
        e.preventDefault();
        setAberta(true);
        setQ('');
      } else if (e.key === 'Escape') {
        setAberta(false);
      }
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, []);

  const resultados = useMemo(() => {
    const termo = q.trim().toLowerCase();
    const base = termo ? itens.filter((i) => i.titulo.toLowerCase().includes(termo) || i.tipo.toLowerCase().includes(termo)) : itens.filter((i) => i.tipo === 'Ir para');
    return base.slice(0, 10);
  }, [q, itens]);

  const ir = (aba: string) => {
    onIr(aba);
    setAberta(false);
  };

  if (!aberta) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/60 backdrop-blur-sm pt-[15vh] p-4" onClick={() => setAberta(false)}>
      <div className="w-full max-w-xl bg-slate-800 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && resultados[0] && ir(resultados[0].aba)}
          placeholder="Buscar notas, códigos, metas ou ir para uma aba..."
          className="w-full bg-transparent px-5 py-4 text-white outline-none border-b border-slate-700"
        />
        <ul className="max-h-80 overflow-y-auto">
          {resultados.map((r, i) => (
            <li key={`${r.tipo}-${r.titulo}-${i}`}>
              <button onClick={() => ir(r.aba)} className="w-full flex justify-between items-center px-5 py-3 text-left hover:bg-slate-700/50">
                <span className="text-sm text-white truncate">{r.titulo}</span>
                <span className="text-[10px] text-slate-400 ml-3 shrink-0">{r.tipo}</span>
              </button>
            </li>
          ))}
          {resultados.length === 0 && <li className="px-5 py-4 text-sm text-slate-500">Nada encontrado.</li>}
        </ul>
        <p className="px-5 py-2 text-[10px] text-slate-500 border-t border-slate-700">Enter abre o primeiro resultado · Esc fecha</p>
      </div>
    </div>
  );
}

/* =====================================================================
   7. WIDGETS CONFIGURÁVEIS DO DASHBOARD
   ===================================================================== */
export const WIDGETS = [
  { id: 'saldo', nome: 'Saldo atual' },
  { id: 'metas', nome: 'Metas pendentes' },
  { id: 'faltas', nome: 'Faltas críticas' },
  { id: 'horas', nome: 'Horas entregues' },
  { id: 'projetos', nome: 'Projetos ativos' },
  { id: 'treino', nome: 'Treinos na semana' },
  { id: 'dica', nome: 'Dica acadêmica' },
] as const;

export function useWidgets(): [(id: string) => boolean, (id: string) => void] {
  const [ocultos, setOcultos] = useState<string[]>(() => {
    try {
      const v: unknown = JSON.parse(localStorage.getItem('appFaculdade_widgetsOcultos') || '[]');
      return Array.isArray(v) ? (v as string[]) : [];
    } catch {
      return [];
    }
  });
  const alternar = (id: string) =>
    setOcultos((prev) => {
      const novo = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem('appFaculdade_widgetsOcultos', JSON.stringify(novo));
      } catch {
        /* quota */
      }
      return novo;
    });
  return [(id) => !ocultos.includes(id), alternar];
}

export function PainelWidgets({ visivel, alternar }: { visivel: (id: string) => boolean; alternar: (id: string) => void }) {
  const [aberto, setAberto] = useState(false);
  return (
    <div className="mb-6">
      <button onClick={() => setAberto((a) => !a)} className="text-xs font-semibold text-slate-400 hover:text-slate-200 underline underline-offset-4">
        {aberto ? 'Fechar personalização' : '⚙️ Personalizar dashboard'}
      </button>
      {aberto && (
        <div className="flex flex-wrap gap-2 mt-3">
          {WIDGETS.map((w) => (
            <button
              key={w.id}
              onClick={() => alternar(w.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${visivel(w.id) ? 'bg-violet-600/20 border-violet-500/50 text-violet-300' : 'bg-slate-900 border-slate-700 text-slate-500'}`}
            >
              {visivel(w.id) ? '✓ ' : ''}{w.nome}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}