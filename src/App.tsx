import React, { useState, useEffect, useRef, useMemo } from 'react';
import ReactQuill from 'react-quill-new';
import 'react-quill-new/dist/quill.snow.css';
import './quill-dark.css';
import {
  type User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { collection, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { auth, db, googleProvider, isFirebaseConfigured } from './firebase';
import {
  Rotina,
  Biblioteca,
  FinanceiroExtras,
  SimuladorMedia,
  BuscaRapida,
  PainelWidgets,
  useWidgets,
  useColecao,
  coletarExtras,
  restaurarExtras,
  type Foco,
  type ItemBusca,
} from './Extras';
import { Agenda } from './Agenda';
import { Saude, htmlSaude, useSaude, resumoSemana } from './Saude';

// --- 1. INTERFACES ---
interface Materia {
  id: number;
  nome: string;
  professor: string;
  faltas: number;
  limiteFaltas: number;
  n1: number | '';
  n2: number | '';
  n3: number | '';
}

interface Snippet {
  id: number;
  titulo: string;
  linguagem: string;
  codigo: string;
  materiaId: number | '';
}

interface Anotacao {
  id: number;
  titulo: string;
  texto: string;
  data: string;
  materiaId: number | '';
}

interface Estudo {
  id: number;
  assunto: string;
  conteudo: string;
  concluido: boolean;
  materiaId: number | '';
}

interface Hora {
  id: number;
  titulo: string;
  horas: number;
  data: string;
}

interface Projeto {
  id: number;
  titulo: string;
  descricao: string;
  status: 'todo' | 'doing' | 'done';
}

interface Rede {
  id: number;
  plataforma: string;
  url: string;
}

// Formato antigo do financeiro (mantido só para migrar os dados antigos)
interface Transacao {
  id: number;
  descricao: string;
  valor: number;
  tipo: 'receita' | 'despesa';
  categoria: string;
  data: string; // YYYY-MM-DD
  pago: boolean;
}

// Novo financeiro
interface Renda {
  id: number;
  mesAno: string; // YYYY-MM
  valor: number;
  fonte: string;
  observacao: string;
}

interface Investimento {
  id: number;
  mesAno: string; // YYYY-MM
  conta: string;
  categoria: string;
  valor: number;
}

interface Gasto {
  id: number;
  descricao: string;
  categoria: string;
  valor: number;
  data: string; // YYYY-MM-DD
}

interface Orcamento {
  id: number;
  categoria: string;
  limite: number;
}

type Aba =
  | 'dashboard'
  | 'redes'
  | 'financeiro'
  | 'materias'
  | 'estudos'
  | 'anotacoes'
  | 'horas'
  | 'snippets'
  | 'projetos'
  | 'agenda'
  | 'rotina'
  | 'biblioteca'
  | 'saude';

type ChaveColecao =
  | 'materias'
  | 'snippets'
  | 'anotacoes'
  | 'estudos'
  | 'horas'
  | 'projetos'
  | 'redes'
  | 'financeiro'
  | 'rendas'
  | 'gastos'
  | 'investimentos'
  | 'orcamentos';

type CampoNota = 'n1' | 'n2' | 'n3';

// Formatos aceitos no editor de notas (ignora cores coladas, que ficariam ilegíveis no tema escuro)
const FORMATOS_QUILL = ['header', 'bold', 'italic', 'underline', 'link', 'list'];

const ATALHOS_REDE = [
  { nome: 'GitHub', icone: '🐙' },
  { nome: 'LinkedIn', icone: '💼' },
  { nome: 'Portfólio', icone: '🌐' },
  { nome: 'Instagram', icone: '📸' },
  { nome: 'YouTube', icone: '▶️' },
  { nome: 'Drive', icone: '📁' },
];

function iconeRede(nome: string): string {
  const n = nome.toLowerCase();
  const achado = ATALHOS_REDE.find((a) => n.includes(a.nome.toLowerCase()));
  return achado ? achado.icone : '🔗';
}

const CATEGORIAS_INVESTIMENTO = [
  'Renda Fixa',
  'Ações / FIIs',
  'Reserva de Emergência',
  'Cripto',
  'Outros',
];

const ORCAMENTOS_PADRAO: Orcamento[] = [
  { id: 1, categoria: 'Faculdade', limite: 350 },
  { id: 2, categoria: 'Cabelo', limite: 100 },
  { id: 3, categoria: 'Investimentos', limite: 1000 },
  { id: 4, categoria: 'Celular', limite: 350 },
  { id: 5, categoria: 'Lazer e compras', limite: 550 },
];

const NOMES_MESES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

// --- 2. FUNÇÕES AUXILIARES ---
function carregarLocal<T>(chave: ChaveColecao): T[] {
  try {
    const salvo = localStorage.getItem(`appFaculdade_${chave}`);
    if (!salvo) return [];
    const parsed: unknown = JSON.parse(salvo);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizarUrl(url: string): string {
  const limpa = url.trim();
  if (!limpa) return '';
  return /^https?:\/\//i.test(limpa) ? limpa : `https://${limpa}`;
}

function formatarMoeda(valor: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(valor);
}

function formatarDataIso(dataIso: string): string {
  if (!dataIso || !dataIso.includes('-')) return dataIso;
  const [ano, mes, dia] = dataIso.split('-');
  return `${dia}/${mes}/${ano}`;
}

function formatarMesAno(mesAno: string): string {
  const [ano, mes] = mesAno.split('-');
  return ano && mes ? `${mes}/${ano}` : mesAno;
}

function doisDigitos(n: number): string {
  return String(n).padStart(2, '0');
}

function hojeLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;
}

function somar(lista: { valor: number }[]): number {
  return lista.reduce((acc, x) => acc + x.valor, 0);
}

function calcularMedia(materia: Materia): number | null {
  const notasPreenchidas = [materia.n1, materia.n2, materia.n3].filter(
    (n): n is number => typeof n === 'number' && !Number.isNaN(n)
  );
  if (notasPreenchidas.length === 0) return null;
  const soma = notasPreenchidas.reduce((acc, nota) => acc + nota, 0);
  return soma / notasPreenchidas.length;
}

function calcularPorcentagemFaltas(faltas: number, limite: number): number {
  if (limite <= 0) return 0;
  return (faltas / limite) * 100;
}

// Converte lançamentos antigos (receita/despesa) para o novo formato
function migrarFinanceiroLegado(transacoes: Transacao[]): {
  rendas: Renda[];
  gastos: Gasto[];
} {
  const rendas: Renda[] = [];
  const gastos: Gasto[] = [];
  transacoes.forEach((t, i) => {
    if (t.tipo === 'receita') {
      rendas.push({
        id: Date.now() + i,
        mesAno: t.data.slice(0, 7),
        valor: t.valor,
        fonte: t.categoria,
        observacao: t.descricao,
      });
    } else {
      gastos.push({
        id: Date.now() + 100000 + i,
        descricao: t.descricao,
        categoria: t.categoria,
        valor: t.valor,
        data: t.data,
      });
    }
  });
  return { rendas, gastos };
}

// --- NOVO MÓDULO FINANCEIRO ---
type TipoModalFin = 'renda' | 'investimento' | 'gasto';

interface FinanceiroProps {
  rendas: Renda[];
  gastos: Gasto[];
  investimentos: Investimento[];
  orcamentos: Orcamento[];
  onSalvarRendas: (novos: Renda[]) => void;
  onSalvarGastos: (novos: Gasto[]) => void;
  onSalvarInvestimentos: (novos: Investimento[]) => void;
  onSalvarOrcamentos: (novos: Orcamento[]) => void;
}

const inputFinCls =
  'bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-violet-500';

function Financeiro({
  rendas,
  gastos,
  investimentos,
  orcamentos,
  onSalvarRendas,
  onSalvarGastos,
  onSalvarInvestimentos,
  onSalvarOrcamentos,
}: FinanceiroProps) {
  const [aba, setAba] = useState<'painel' | 'historico'>('painel');
  const [mes, setMes] = useState(hojeLocal().slice(0, 7));
  const [ano, setAno] = useState(Number(hojeLocal().slice(0, 4)));

  const [modal, setModal] = useState<TipoModalFin | null>(null);
  const [editId, setEditId] = useState<number | null>(null);
  const [fMesAno, setFMesAno] = useState(mes);
  const [fValor, setFValor] = useState('');
  const [fFonte, setFFonte] = useState('');
  const [fObs, setFObs] = useState('');
  const [fConta, setFConta] = useState('');
  const [fCategoria, setFCategoria] = useState('');
  const [fDescricao, setFDescricao] = useState('');
  const [fData, setFData] = useState(hojeLocal());

  const [novaCategoria, setNovaCategoria] = useState('');
  const [novoLimite, setNovoLimite] = useState('');

  // ----- Dados do mês selecionado -----
  const rendasMes = useMemo(
    () => rendas.filter((r) => r.mesAno === mes).sort((a, b) => b.id - a.id),
    [rendas, mes]
  );
  const investMes = useMemo(
    () => investimentos.filter((i) => i.mesAno === mes).sort((a, b) => b.id - a.id),
    [investimentos, mes]
  );
  const gastosMes = useMemo(
    () =>
      gastos
        .filter((g) => g.data.startsWith(mes))
        .sort((a, b) => b.data.localeCompare(a.data)),
    [gastos, mes]
  );

  const totalRenda = somar(rendasMes);
  const totalGastos = somar(gastosMes);
  const totalInvestidoMes = somar(investMes);
  const saldoLivre = totalRenda - totalGastos - totalInvestidoMes;
  const patrimonio = somar(investimentos);

  const categoriasGasto = useMemo(() => {
    const base = orcamentos
      .map((o) => o.categoria)
      .filter((c) => c.toLowerCase() !== 'investimentos');
    return Array.from(new Set([...base, 'Outros', ...(fCategoria ? [fCategoria] : [])]));
  }, [orcamentos, fCategoria]);

  const gastoDaCategoria = (categoria: string) => {
    const dosGastos = somar(gastosMes.filter((g) => g.categoria === categoria));
    return categoria.toLowerCase() === 'investimentos' ? dosGastos + totalInvestidoMes : dosGastos;
  };

  // ----- Histórico anual -----
  const linhasAno = useMemo(() => {
    return Array.from({ length: 12 }, (_, idx) => {
      const chave = `${ano}-${doisDigitos(idx + 1)}`;
      const r = somar(rendas.filter((x) => x.mesAno === chave));
      const g = somar(gastos.filter((x) => x.data.startsWith(chave)));
      const inv = somar(investimentos.filter((x) => x.mesAno === chave));
      const acumulado = somar(investimentos.filter((x) => x.mesAno <= chave));
      return { chave, nome: NOMES_MESES[idx], r, g, inv, saldo: r - g - inv, acumulado };
    });
  }, [rendas, gastos, investimentos, ano]);

  const totaisAno = {
    r: linhasAno.reduce((a, l) => a + l.r, 0),
    g: linhasAno.reduce((a, l) => a + l.g, 0),
    inv: linhasAno.reduce((a, l) => a + l.inv, 0),
    saldo: linhasAno.reduce((a, l) => a + l.saldo, 0),
  };

  // ----- Modais -----
  const abrirModal = (tipo: TipoModalFin, item?: Renda | Investimento | Gasto) => {
    setModal(tipo);
    setEditId(item ? item.id : null);
    setFValor(item ? String(item.valor) : '');
    setFMesAno(mes);
    setFFonte('');
    setFObs('');
    setFConta('');
    setFCategoria('');
    setFDescricao('');
    setFData(mes === hojeLocal().slice(0, 7) ? hojeLocal() : `${mes}-01`);

    if (tipo === 'renda') {
      const r = item as Renda | undefined;
      if (r) {
        setFMesAno(r.mesAno);
        setFFonte(r.fonte);
        setFObs(r.observacao);
      }
    } else if (tipo === 'investimento') {
      const i = item as Investimento | undefined;
      setFCategoria(i ? i.categoria : CATEGORIAS_INVESTIMENTO[0]);
      if (i) {
        setFMesAno(i.mesAno);
        setFConta(i.conta);
      }
    } else {
      const g = item as Gasto | undefined;
      const primeira = categoriasGasto[0] ?? 'Outros';
      setFCategoria(g ? g.categoria : primeira);
      if (g) {
        setFDescricao(g.descricao);
        setFData(g.data);
      }
    }
  };

  const fecharModal = () => {
    setModal(null);
    setEditId(null);
  };

  const salvarModal = (e: React.FormEvent) => {
    e.preventDefault();
    const valor = parseFloat(fValor.replace(',', '.'));
    if (Number.isNaN(valor) || valor <= 0) return;

    if (modal === 'renda') {
      if (!fFonte.trim() || !fMesAno) return;
      const item: Renda = {
        id: editId ?? Date.now(),
        mesAno: fMesAno,
        valor,
        fonte: fFonte.trim(),
        observacao: fObs.trim(),
      };
      onSalvarRendas(editId ? rendas.map((r) => (r.id === editId ? item : r)) : [item, ...rendas]);
    }

    if (modal === 'investimento') {
      if (!fConta.trim() || !fMesAno) return;
      const item: Investimento = {
        id: editId ?? Date.now(),
        mesAno: fMesAno,
        conta: fConta.trim(),
        categoria: fCategoria,
        valor,
      };
      onSalvarInvestimentos(
        editId ? investimentos.map((i) => (i.id === editId ? item : i)) : [item, ...investimentos]
      );
    }

    if (modal === 'gasto') {
      if (!fDescricao.trim() || !fData) return;
      const item: Gasto = {
        id: editId ?? Date.now(),
        descricao: fDescricao.trim(),
        categoria: fCategoria || 'Outros',
        valor,
        data: fData,
      };
      onSalvarGastos(editId ? gastos.map((g) => (g.id === editId ? item : g)) : [item, ...gastos]);
    }

    fecharModal();
  };

  // ----- Exclusões -----
  const excluirRenda = (id: number) => {
    if (window.confirm('Apagar esta renda?')) onSalvarRendas(rendas.filter((r) => r.id !== id));
  };
  const excluirInvestimento = (id: number) => {
    if (window.confirm('Apagar este investimento?'))
      onSalvarInvestimentos(investimentos.filter((i) => i.id !== id));
  };
  const excluirGasto = (id: number) => {
    if (window.confirm('Apagar este gasto?')) onSalvarGastos(gastos.filter((g) => g.id !== id));
  };

  const zerarMes = () => {
    if (
      !window.confirm(
        `Apagar TODAS as rendas, investimentos e gastos de ${formatarMesAno(mes)}? Isso não pode ser desfeito.`
      )
    ) {
      return;
    }
    onSalvarRendas(rendas.filter((r) => r.mesAno !== mes));
    onSalvarInvestimentos(investimentos.filter((i) => i.mesAno !== mes));
    onSalvarGastos(gastos.filter((g) => !g.data.startsWith(mes)));
  };

  // ----- Orçamentos -----
  const criarOrcamento = () => {
    const limite = parseFloat(novoLimite.replace(',', '.'));
    const nome = novaCategoria.trim();
    if (!nome || Number.isNaN(limite) || limite <= 0) return;
    if (orcamentos.some((o) => o.categoria.toLowerCase() === nome.toLowerCase())) {
      window.alert('Essa categoria já existe.');
      return;
    }
    onSalvarOrcamentos([...orcamentos, { id: Date.now(), categoria: nome, limite }]);
    setNovaCategoria('');
    setNovoLimite('');
  };

  const editarLimite = (o: Orcamento) => {
    const resp = window.prompt(`Novo limite para "${o.categoria}" (R$):`, String(o.limite));
    if (resp === null) return;
    const limite = parseFloat(resp.replace(',', '.'));
    if (Number.isNaN(limite) || limite <= 0) return;
    onSalvarOrcamentos(orcamentos.map((x) => (x.id === o.id ? { ...x, limite } : x)));
  };

  const excluirOrcamento = (id: number) => {
    if (window.confirm('Remover esta categoria de orçamento?'))
      onSalvarOrcamentos(orcamentos.filter((o) => o.id !== id));
  };

  // ---------- RENDER ----------
  const botoesAcao = (onEditar: () => void, onExcluir: () => void) => (
    <td className="py-3.5 px-4 text-right whitespace-nowrap">
      <button onClick={onEditar} className="text-slate-400 hover:text-violet-400 p-1.5" title="Editar">
        ✏️
      </button>
      <button onClick={onExcluir} className="text-slate-400 hover:text-rose-500 p-1.5" title="Excluir">
        ❌
      </button>
    </td>
  );

  const vazio = (texto: string) => (
    <tr>
      <td colSpan={5} className="py-10 text-center text-sm text-slate-500">
        {texto}
      </td>
    </tr>
  );

  const cabecalho = (colunas: string[]) => (
    <thead>
      <tr className="border-b border-slate-700 bg-slate-900/50 text-sm text-slate-300">
        {colunas.map((c, i) => (
          <th key={c} className={`py-3 px-4 font-semibold ${i === colunas.length - 1 ? 'text-right' : ''}`}>
            {c}
          </th>
        ))}
      </tr>
    </thead>
  );

  const tituloModal =
    modal === 'renda'
      ? editId
        ? 'Editar Renda'
        : 'Nova Renda'
      : modal === 'investimento'
      ? editId
        ? 'Editar Investimento'
        : 'Novo Investimento'
      : editId
      ? 'Editar Gasto'
      : 'Novo Gasto';

  return (
    <div>
      <header className="mb-6">
        <h2 className="text-2xl font-bold text-white mb-1">Controle Financeiro</h2>
        <p className="text-sm text-slate-400">
          Rendas, investimentos e gastos separados. Investir desconta do saldo livre.
        </p>
      </header>

      {/* Abas */}
      <div className="flex gap-6 border-b border-slate-800 mb-6">
        {(
          [
            ['painel', 'Painel Principal'],
            ['historico', 'Histórico Anual'],
          ] as const
        ).map(([id, nome]) => (
          <button
            key={id}
            onClick={() => setAba(id)}
            className={`pb-3 text-sm font-semibold border-b-2 transition-colors ${
              aba === id
                ? 'border-violet-500 text-violet-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {nome}
          </button>
        ))}
      </div>

      {aba === 'painel' && (
        <>
          {/* Filtro */}
          <div className="flex items-center gap-3 flex-wrap mb-6">
            <label className="flex items-center gap-2 bg-slate-800 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-slate-400">
              Filtrar mês:
              <input
                type="month"
                value={mes}
                onChange={(e) => e.target.value && setMes(e.target.value)}
                className="bg-transparent text-violet-300 font-semibold outline-none"
              />
            </label>
            <button
              onClick={zerarMes}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-sm font-semibold"
            >
              🗑️ Zerar mês atual
            </button>
          </div>

          {/* Cards de resumo */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-6">
            <div className="rounded-2xl p-6 bg-emerald-500 text-white shadow-lg">
              <p className="font-semibold mb-6">Salário do mês</p>
              <h3 className="text-3xl font-black">{formatarMoeda(totalRenda)}</h3>
            </div>
            <div className="rounded-2xl p-6 bg-blue-500 text-white shadow-lg">
              <p className="font-semibold mb-6">Patrimônio total guardado</p>
              <h3 className="text-3xl font-black">{formatarMoeda(patrimonio)}</h3>
            </div>
            <div className="rounded-2xl p-6 bg-rose-500 text-white shadow-lg">
              <p className="font-semibold mb-6">Gastos do mês</p>
              <h3 className="text-3xl font-black">{formatarMoeda(totalGastos)}</h3>
            </div>
            <div className="rounded-2xl p-6 bg-violet-500 text-white shadow-lg">
              <p className="font-semibold mb-6">
                Saldo livre{' '}
                <span className="text-xs font-normal opacity-80">(após gastos e investimentos)</span>
              </p>
              <h3 className="text-3xl font-black">{formatarMoeda(saldoLivre)}</h3>
            </div>
          </div>

          {/* Orçamentos */}
          <section className="bg-slate-800 border border-slate-700 rounded-2xl p-6 mb-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
              <h3 className="text-lg font-bold text-white">
                Orçamentos e limites ({formatarMesAno(mes)})
              </h3>
              <div className="flex gap-2 flex-wrap">
                <input
                  type="text"
                  placeholder="Nova categoria"
                  value={novaCategoria}
                  onChange={(e) => setNovaCategoria(e.target.value)}
                  className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-violet-500"
                />
                <input
                  type="number"
                  min="1"
                  placeholder="Limite (R$)"
                  value={novoLimite}
                  onChange={(e) => setNovoLimite(e.target.value)}
                  className="w-32 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-violet-500"
                />
                <button
                  onClick={criarOrcamento}
                  className="bg-violet-600 hover:bg-violet-700 text-white px-4 py-2 rounded-lg text-sm font-semibold"
                >
                  + Criar
                </button>
              </div>
            </div>

            {orcamentos.length === 0 ? (
              <p className="text-sm text-slate-500">
                Crie categorias com limite mensal para acompanhar seus gastos.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {orcamentos.map((o) => {
                  const gasto = gastoDaCategoria(o.categoria);
                  const pct = (gasto / o.limite) * 100;
                  const cor = pct >= 100 ? 'bg-rose-500' : pct >= 75 ? 'bg-amber-500' : 'bg-emerald-500';
                  return (
                    <div key={o.id} className="bg-slate-900/60 border border-slate-700 rounded-xl p-4">
                      <div className="flex justify-between items-start gap-2 mb-2">
                        <h4 className="font-bold text-white truncate">{o.categoria}</h4>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-sm text-slate-400">
                            <span className={pct >= 100 ? 'text-rose-400 font-bold' : ''}>
                              {formatarMoeda(gasto)}
                            </span>{' '}
                            / {formatarMoeda(o.limite)}
                          </span>
                          <button
                            onClick={() => editarLimite(o)}
                            className="text-xs p-1 text-slate-500 hover:text-violet-400"
                            title="Editar limite"
                          >
                            ✏️
                          </button>
                          <button
                            onClick={() => excluirOrcamento(o.id)}
                            className="text-xs p-1 text-slate-500 hover:text-rose-500"
                            title="Remover"
                          >
                            ❌
                          </button>
                        </div>
                      </div>
                      <div className="h-2 w-full bg-slate-700 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${cor}`}
                          style={{ width: `${Math.min(pct, 100)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Salário / Renda */}
          <section className="bg-slate-800 border border-slate-700 rounded-2xl overflow-hidden mb-6">
            <div className="flex items-center justify-between p-5">
              <h3 className="text-lg font-bold text-white">💼 Salário / Renda</h3>
              <button
                onClick={() => abrirModal('renda')}
                className="bg-emerald-600 hover:bg-emerald-500 text-white px-5 py-2 rounded-full text-sm font-semibold"
              >
                + Adicionar
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                {cabecalho(['Mês/Ano', 'Valor', 'Fonte', 'Observação', 'Ações'])}
                <tbody className="divide-y divide-slate-700/60">
                  {rendasMes.length === 0
                    ? vazio('Nenhum salário cadastrado neste mês')
                    : rendasMes.map((r) => (
                        <tr key={r.id} className="hover:bg-slate-700/30">
                          <td className="py-3.5 px-4 text-slate-300">{formatarMesAno(r.mesAno)}</td>
                          <td className="py-3.5 px-4 font-bold text-emerald-400">
                            {formatarMoeda(r.valor)}
                          </td>
                          <td className="py-3.5 px-4 text-white">{r.fonte}</td>
                          <td className="py-3.5 px-4 text-slate-400">{r.observacao || '-'}</td>
                          {botoesAcao(() => abrirModal('renda', r), () => excluirRenda(r.id))}
                        </tr>
                      ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Investimentos */}
          <section className="bg-slate-800 border border-slate-700 rounded-2xl overflow-hidden mb-6">
            <div className="flex items-center justify-between p-5 gap-4">
              <div>
                <h3 className="text-lg font-bold text-white">📈 Investimentos deste mês</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  O valor aportado é descontado do saldo livre e somado ao patrimônio.
                </p>
              </div>
              <button
                onClick={() => abrirModal('investimento')}
                className="bg-blue-600 hover:bg-blue-500 text-white px-5 py-2 rounded-full text-sm font-semibold shrink-0"
              >
                + Adicionar
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                {cabecalho(['Mês/Ano', 'Nome da conta', 'Categoria', 'Valor aportado', 'Ações'])}
                <tbody className="divide-y divide-slate-700/60">
                  {investMes.length === 0
                    ? vazio('Nenhum valor guardado neste mês')
                    : investMes.map((i) => (
                        <tr key={i.id} className="hover:bg-slate-700/30">
                          <td className="py-3.5 px-4 text-slate-300">{formatarMesAno(i.mesAno)}</td>
                          <td className="py-3.5 px-4 text-white">{i.conta}</td>
                          <td className="py-3.5 px-4 text-slate-400">{i.categoria}</td>
                          <td className="py-3.5 px-4 font-bold text-blue-400">
                            {formatarMoeda(i.valor)}
                          </td>
                          {botoesAcao(
                            () => abrirModal('investimento', i),
                            () => excluirInvestimento(i.id)
                          )}
                        </tr>
                      ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Gastos */}
          <section className="bg-slate-800 border border-slate-700 rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between p-5">
              <h3 className="text-lg font-bold text-white">📉 Gastos</h3>
              <button
                onClick={() => abrirModal('gasto')}
                className="bg-rose-600 hover:bg-rose-500 text-white px-5 py-2 rounded-full text-sm font-semibold"
              >
                + Adicionar
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                {cabecalho(['Descrição', 'Categoria', 'Valor', 'Data', 'Ações'])}
                <tbody className="divide-y divide-slate-700/60">
                  {gastosMes.length === 0
                    ? vazio('Nenhum gasto registrado neste mês')
                    : gastosMes.map((g) => (
                        <tr key={g.id} className="hover:bg-slate-700/30">
                          <td className="py-3.5 px-4 text-white font-medium">{g.descricao}</td>
                          <td className="py-3.5 px-4">
                            <span className="px-2.5 py-1 rounded-md text-xs bg-slate-900 text-slate-300 border border-slate-700">
                              {g.categoria}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 font-bold text-rose-400">
                            {formatarMoeda(g.valor)}
                          </td>
                          <td className="py-3.5 px-4 text-slate-400">{formatarDataIso(g.data)}</td>
                          {botoesAcao(() => abrirModal('gasto', g), () => excluirGasto(g.id))}
                        </tr>
                      ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {aba === 'historico' && (
        <section className="bg-slate-800 border border-slate-700 rounded-2xl overflow-hidden">
          <div className="flex items-center justify-between p-5 gap-4 flex-wrap">
            <h3 className="text-lg font-bold text-white">Histórico anual</h3>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setAno((a) => a - 1)}
                className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-700"
              >
                ←
              </button>
              <span className="text-white font-bold w-16 text-center">{ano}</span>
              <button
                onClick={() => setAno((a) => a + 1)}
                className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-700"
              >
                →
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-700 bg-slate-900/50 text-slate-300">
                  <th className="py-3 px-4 font-semibold">Mês</th>
                  <th className="py-3 px-4 font-semibold text-right">Renda</th>
                  <th className="py-3 px-4 font-semibold text-right">Gastos</th>
                  <th className="py-3 px-4 font-semibold text-right">Investido</th>
                  <th className="py-3 px-4 font-semibold text-right">Saldo livre</th>
                  <th className="py-3 px-4 font-semibold text-right">Patrimônio acumulado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700/60">
                {linhasAno.map((l) => (
                  <tr
                    key={l.chave}
                    onClick={() => {
                      setMes(l.chave);
                      setAba('painel');
                    }}
                    className="hover:bg-slate-700/30 cursor-pointer"
                    title="Abrir este mês no painel"
                  >
                    <td className="py-3 px-4 text-white font-medium">{l.nome}</td>
                    <td className="py-3 px-4 text-right text-emerald-400">{formatarMoeda(l.r)}</td>
                    <td className="py-3 px-4 text-right text-rose-400">{formatarMoeda(l.g)}</td>
                    <td className="py-3 px-4 text-right text-blue-400">{formatarMoeda(l.inv)}</td>
                    <td
                      className={`py-3 px-4 text-right font-bold ${
                        l.saldo >= 0 ? 'text-violet-300' : 'text-rose-400'
                      }`}
                    >
                      {formatarMoeda(l.saldo)}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-300">
                      {formatarMoeda(l.acumulado)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-600 bg-slate-900/50 font-bold">
                  <td className="py-3.5 px-4 text-white">Total {ano}</td>
                  <td className="py-3.5 px-4 text-right text-emerald-400">
                    {formatarMoeda(totaisAno.r)}
                  </td>
                  <td className="py-3.5 px-4 text-right text-rose-400">
                    {formatarMoeda(totaisAno.g)}
                  </td>
                  <td className="py-3.5 px-4 text-right text-blue-400">
                    {formatarMoeda(totaisAno.inv)}
                  </td>
                  <td
                    className={`py-3.5 px-4 text-right ${
                      totaisAno.saldo >= 0 ? 'text-violet-300' : 'text-rose-400'
                    }`}
                  >
                    {formatarMoeda(totaisAno.saldo)}
                  </td>
                  <td className="py-3.5 px-4" />
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}

      {/* Modal único (renda / investimento / gasto) */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-800 border border-slate-700 w-full max-w-md rounded-2xl p-6 shadow-2xl">
            <h3 className="text-xl font-bold text-white mb-5">{tituloModal}</h3>
            <form onSubmit={salvarModal} className="flex flex-col gap-4">
              {modal === 'renda' && (
                <>
                  <input
                    type="month"
                    required
                    value={fMesAno}
                    onChange={(e) => setFMesAno(e.target.value)}
                    className={inputFinCls}
                  />
                  <input
                    type="text"
                    required
                    placeholder="Fonte (ex: Estágio, Freelance)"
                    value={fFonte}
                    onChange={(e) => setFFonte(e.target.value)}
                    className={inputFinCls}
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    placeholder="Valor (R$)"
                    value={fValor}
                    onChange={(e) => setFValor(e.target.value)}
                    className={inputFinCls}
                  />
                  <input
                    type="text"
                    placeholder="Observação (opcional)"
                    value={fObs}
                    onChange={(e) => setFObs(e.target.value)}
                    className={inputFinCls}
                  />
                </>
              )}

              {modal === 'investimento' && (
                <>
                  <input
                    type="month"
                    required
                    value={fMesAno}
                    onChange={(e) => setFMesAno(e.target.value)}
                    className={inputFinCls}
                  />
                  <input
                    type="text"
                    required
                    placeholder="Nome da conta (ex: Nubank, CDB Inter)"
                    value={fConta}
                    onChange={(e) => setFConta(e.target.value)}
                    className={inputFinCls}
                  />
                  <select
                    value={fCategoria}
                    onChange={(e) => setFCategoria(e.target.value)}
                    className={inputFinCls}
                  >
                    {Array.from(
                      new Set([...CATEGORIAS_INVESTIMENTO, fCategoria].filter(Boolean))
                    ).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    placeholder="Valor aportado (R$)"
                    value={fValor}
                    onChange={(e) => setFValor(e.target.value)}
                    className={inputFinCls}
                  />
                </>
              )}

              {modal === 'gasto' && (
                <>
                  <input
                    type="text"
                    required
                    placeholder="Descrição (ex: Mensalidade, Lanche)"
                    value={fDescricao}
                    onChange={(e) => setFDescricao(e.target.value)}
                    className={inputFinCls}
                  />
                  <select
                    value={fCategoria}
                    onChange={(e) => setFCategoria(e.target.value)}
                    className={inputFinCls}
                  >
                    {categoriasGasto.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      placeholder="Valor (R$)"
                      value={fValor}
                      onChange={(e) => setFValor(e.target.value)}
                      className={inputFinCls}
                    />
                    <input
                      type="date"
                      required
                      value={fData}
                      onChange={(e) => setFData(e.target.value)}
                      className={inputFinCls}
                    />
                  </div>
                </>
              )}

              <div className="flex justify-end gap-3 mt-2">
                <button
                  type="button"
                  onClick={fecharModal}
                  className="px-5 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-700 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 text-sm font-medium bg-violet-600 hover:bg-violet-700 text-white rounded-xl"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  // --- 3. ESTADOS GERAIS E FIREBASE ---
  const [abaAtual, setAbaAtual] = useState<Aba>('dashboard');
  const [menuMobileAberto, setMenuMobileAberto] = useState(false);

  const [usuario, setUsuario] = useState<User | null>(null);
  const [carregandoAuth, setCarregandoAuth] = useState(isFirebaseConfigured);
  const [sincronizando, setSincronizando] = useState(false);
  const [erroFirebase, setErroFirebase] = useState<string | null>(null);

  const inputImportJsonRef = useRef<HTMLInputElement | null>(null);

  // Módulos extras (agenda, rotina, biblioteca...) e widgets do dashboard
  const [focos, setFocos] = useColecao<Foco>('focos', usuario);
  const [widgetVisivel, alternarWidget] = useWidgets();
  const saude = useSaude(usuario);

  const [listaMaterias, setListaMaterias] = useState<Materia[]>(() =>
    carregarLocal<Partial<Materia>>('materias').map((m) => ({
      id: m.id ?? Date.now(),
      nome: m.nome ?? '',
      professor: m.professor ?? 'Não informado',
      faltas: Number(m.faltas) || 0,
      limiteFaltas: Math.max(1, Number(m.limiteFaltas) || 1),
      n1: m.n1 !== undefined && m.n1 !== '' ? Number(m.n1) : '',
      n2: m.n2 !== undefined && m.n2 !== '' ? Number(m.n2) : '',
      n3: m.n3 !== undefined && m.n3 !== '' ? Number(m.n3) : '',
    }))
  );
  const [listaSnippets, setListaSnippets] = useState<Snippet[]>(() =>
    carregarLocal<Snippet>('snippets')
  );
  const [listaAnotacoes, setListaAnotacoes] = useState<Anotacao[]>(() =>
    carregarLocal<Anotacao>('anotacoes')
  );
  const [listaEstudos, setListaEstudos] = useState<Estudo[]>(() =>
    carregarLocal<Estudo>('estudos')
  );
  const [listaHoras, setListaHoras] = useState<Hora[]>(() =>
    carregarLocal<Hora>('horas')
  );
  const [listaProjetos, setListaProjetos] = useState<Projeto[]>(() =>
    carregarLocal<Projeto>('projetos')
  );
  const [listaRedes, setListaRedes] = useState<Rede[]>(() =>
    carregarLocal<Rede>('redes')
  );
  // Lista antiga do financeiro (só usada para migrar para o novo formato)
  const [listaTransacoes, setListaTransacoes] = useState<Transacao[]>(() =>
    carregarLocal<Transacao>('financeiro')
  );
  const [listaRendas, setListaRendas] = useState<Renda[]>(() =>
    carregarLocal<Renda>('rendas')
  );
  const [listaGastos, setListaGastos] = useState<Gasto[]>(() =>
    carregarLocal<Gasto>('gastos')
  );
  const [listaInvestimentos, setListaInvestimentos] = useState<Investimento[]>(() =>
    carregarLocal<Investimento>('investimentos')
  );
  const [listaOrcamentos, setListaOrcamentos] = useState<Orcamento[]>(() =>
    localStorage.getItem('appFaculdade_orcamentos') === null
      ? ORCAMENTOS_PADRAO
      : carregarLocal<Orcamento>('orcamentos')
  );

  // Estados de UI
  const [snippetsExpandidos, setSnippetsExpandidos] = useState<number[]>([]);
  const [copiadoId, setCopiadoId] = useState<number | null>(null);

  // Estados Pomodoro
  const [tempoPomodoro, setTempoPomodoro] = useState(25 * 60);
  const [pomodoroAtivo, setPomodoroAtivo] = useState(false);
  const [modoPomodoro, setModoPomodoro] = useState<'foco' | 'pausa'>('foco');

  // Estados Modais
  const [modalMateria, setModalMateria] = useState(false);
  const [idEditandoMateria, setIdEditandoMateria] = useState<number | null>(null);
  const [inputNomeMateria, setInputNomeMateria] = useState('');
  const [inputProfessor, setInputProfessor] = useState('');
  const [inputLimiteFaltas, setInputLimiteFaltas] = useState('');

  const [modalSnippet, setModalSnippet] = useState(false);
  const [idEditandoSnippet, setIdEditandoSnippet] = useState<number | null>(null);
  const [inputTituloSnippet, setInputTituloSnippet] = useState('');
  const [inputLingSnippet, setInputLingSnippet] = useState('TypeScript');
  const [inputCodigoSnippet, setInputCodigoSnippet] = useState('');
  const [inputMateriaVinculada, setInputMateriaVinculada] = useState<number | ''>('');

  const [modalAnotacao, setModalAnotacao] = useState(false);
  const [idEditandoAnotacao, setIdEditandoAnotacao] = useState<number | null>(null);
  const [inputTituloAnotacao, setInputTituloAnotacao] = useState('');
  const [inputTextoAnotacao, setInputTextoAnotacao] = useState('');
  const [inputMateriaAnotacao, setInputMateriaAnotacao] = useState<number | ''>('');

  const [modalEstudo, setModalEstudo] = useState(false);
  const [idEditandoEstudo, setIdEditandoEstudo] = useState<number | null>(null);
  const [inputAssuntoEstudo, setInputAssuntoEstudo] = useState('');
  const [inputConteudoEstudo, setInputConteudoEstudo] = useState('');
  const [inputMateriaEstudo, setInputMateriaEstudo] = useState<number | ''>('');

  const [modalHora, setModalHora] = useState(false);
  const [inputTituloHora, setInputTituloHora] = useState('');
  const [inputQtdHora, setInputQtdHora] = useState('');

  const [modalProjeto, setModalProjeto] = useState(false);
  const [idEditandoProjeto, setIdEditandoProjeto] = useState<number | null>(null);
  const [inputTituloProjeto, setInputTituloProjeto] = useState('');
  const [inputDescProjeto, setInputDescProjeto] = useState('');
  const [inputStatusProjeto, setInputStatusProjeto] = useState<'todo' | 'doing' | 'done'>('todo');

  const [modalRede, setModalRede] = useState(false);
  const [inputPlataforma, setInputPlataforma] = useState('GitHub');
  const [inputUrl, setInputUrl] = useState('');

  // --- 4. PERSISTÊNCIA (LOCAL + FIRESTORE) ---
  const salvarColecao = <T,>(
    chave: ChaveColecao,
    setter: React.Dispatch<React.SetStateAction<T[]>>,
    novosDados: T[]
  ) => {
    setter(novosDados);
    try {
      localStorage.setItem(`appFaculdade_${chave}`, JSON.stringify(novosDados));
    } catch (erro) {
      console.error(`Erro ao salvar ${chave} no localStorage:`, erro);
    }

    if (usuario && isFirebaseConfigured && db) {
      setSincronizando(true);
      setDoc(doc(db, 'users', usuario.uid, 'dados', chave), {
        itens: novosDados,
        atualizadoEm: new Date().toISOString(),
      })
        .then(() => setErroFirebase(null))
        .catch((erro) => {
          console.error(`Erro ao sincronizar ${chave}:`, erro);
          setErroFirebase('Erro ao salvar na nuvem. Verifique sua conexão e regras do Firestore.');
        })
        .finally(() => setSincronizando(false));
    }
  };

  // Observador de Autenticação Firebase
  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setCarregandoAuth(false);
      return;
    }
    const unsub = onAuthStateChanged(auth, (user) => {
      setUsuario(user);
      setCarregandoAuth(false);
    });
    return () => unsub();
  }, []);

  // Sincronização em tempo real com Firestore ao fazer login
  useEffect(() => {
    if (!usuario || !isFirebaseConfigured || !db) return;

    setSincronizando(true);
    const colRef = collection(db, 'users', usuario.uid, 'dados');

    const unsub = onSnapshot(
      colRef,
      (snapshot) => {
        snapshot.forEach((documento) => {
          const dados = documento.data();
          const itens = Array.isArray(dados.itens) ? dados.itens : [];
          const chave = documento.id as ChaveColecao;

          try {
            localStorage.setItem(`appFaculdade_${chave}`, JSON.stringify(itens));
          } catch {
            // Ignora erro de quota local
          }

          switch (chave) {
            case 'materias':
              setListaMaterias(itens as Materia[]);
              break;
            case 'snippets':
              setListaSnippets(itens as Snippet[]);
              break;
            case 'anotacoes':
              setListaAnotacoes(itens as Anotacao[]);
              break;
            case 'estudos':
              setListaEstudos(itens as Estudo[]);
              break;
            case 'horas':
              setListaHoras(itens as Hora[]);
              break;
            case 'projetos':
              setListaProjetos(itens as Projeto[]);
              break;
            case 'redes':
              setListaRedes(itens as Rede[]);
              break;
            case 'financeiro':
              setListaTransacoes(itens as Transacao[]);
              break;
            case 'rendas':
              setListaRendas(itens as Renda[]);
              break;
            case 'gastos':
              setListaGastos(itens as Gasto[]);
              break;
            case 'investimentos':
              setListaInvestimentos(itens as Investimento[]);
              break;
            case 'orcamentos':
              setListaOrcamentos(itens as Orcamento[]);
              break;
          }
        });
        setErroFirebase(null);
        setSincronizando(false);
      },
      (erro) => {
        console.error('Erro ao ouvir Firestore:', erro);
        setErroFirebase('Não foi possível sincronizar com o Firestore. Verifique as regras de segurança.');
        setSincronizando(false);
      }
    );

    return () => unsub();
  }, [usuario]);

  const fazerLoginGoogle = async () => {
    if (!isFirebaseConfigured || !auth) {
      setErroFirebase('Configure suas chaves do Firebase em src/firebase.ts para ativar a nuvem.');
      return;
    }
    try {
      setErroFirebase(null);
      await signInWithPopup(auth, googleProvider);
    } catch (erro) {
      console.error('Erro no login Google:', erro);
      setErroFirebase('Falha ao entrar com Google. Verifique se o provedor Google está ativo no Firebase.');
    }
  };

  const fazerLogout = async () => {
    if (!auth) return;
    await signOut(auth);
  };

  const enviarDadosLocaisParaNuvem = async () => {
    if (!usuario || !db) return;
    if (
      !window.confirm(
        'Isso enviará os dados atuais da tela para a sua conta no Firebase (substituindo o que estiver salvo na nuvem). Continuar?'
      )
    ) {
      return;
    }
    setSincronizando(true);
    try {
      const mapa: Record<ChaveColecao, unknown[]> = {
        materias: listaMaterias,
        snippets: listaSnippets,
        anotacoes: listaAnotacoes,
        estudos: listaEstudos,
        horas: listaHoras,
        projetos: listaProjetos,
        redes: listaRedes,
        financeiro: listaTransacoes,
        rendas: listaRendas,
        gastos: listaGastos,
        investimentos: listaInvestimentos,
        orcamentos: listaOrcamentos,
      };
      await Promise.all(
        (Object.keys(mapa) as ChaveColecao[]).map((chave) =>
          setDoc(doc(db!, 'users', usuario.uid, 'dados', chave), {
            itens: mapa[chave],
            atualizadoEm: new Date().toISOString(),
          })
        )
      );
      setErroFirebase(null);
      alert('Dados enviados para a nuvem com sucesso!');
    } catch (erro) {
      console.error(erro);
      setErroFirebase('Erro ao enviar dados para a nuvem.');
    } finally {
      setSincronizando(false);
    }
  };

  // --- 5. POMODORO (CORRIGIDO) ---
  useEffect(() => {
    if (!pomodoroAtivo) return;
    const intervalo = window.setInterval(() => {
      setTempoPomodoro((t) => (t > 0 ? t - 1 : 0));
    }, 1000);
    return () => window.clearInterval(intervalo);
  }, [pomodoroAtivo]);

  useEffect(() => {
    if (pomodoroAtivo && tempoPomodoro === 0) {
      const audio = new Audio(
        'https://actions.google.com/sounds/v1/alarms/beep_short.ogg'
      );
      audio.play().catch(() => {});

      if (modoPomodoro === 'foco') {
        setFocos([...focos, { id: Date.now(), data: hojeLocal() }]);
        setModoPomodoro('pausa');
        setTempoPomodoro(5 * 60);
      } else {
        setModoPomodoro('foco');
        setTempoPomodoro(25 * 60);
        setPomodoroAtivo(false);
      }
    }
  }, [pomodoroAtivo, tempoPomodoro, modoPomodoro]);

  const togglePomodoro = () => setPomodoroAtivo((ativo) => !ativo);
  const resetPomodoro = () => {
    setPomodoroAtivo(false);
    setTempoPomodoro(modoPomodoro === 'foco' ? 25 * 60 : 5 * 60);
  };
  const formatarTempo = (segundos: number) =>
    `${String(Math.floor(segundos / 60)).padStart(2, '0')}:${String(
      segundos % 60
    ).padStart(2, '0')}`;

  // Migração única: lançamentos antigos -> rendas e gastos
  useEffect(() => {
    if (localStorage.getItem('appFaculdade_financeiroMigrado') === '1') return;
    if (listaTransacoes.length === 0) return;
    if (listaRendas.length > 0 || listaGastos.length > 0) {
      localStorage.setItem('appFaculdade_financeiroMigrado', '1');
      return;
    }
    const { rendas, gastos } = migrarFinanceiroLegado(listaTransacoes);
    salvarColecao('rendas', setListaRendas, rendas);
    salvarColecao('gastos', setListaGastos, gastos);
    localStorage.setItem('appFaculdade_financeiroMigrado', '1');
  }, [listaTransacoes]);

  // --- 6. FUNÇÕES DOS MÓDULOS ---

  // Matérias
  const abrirModalNovaMateria = () => {
    setIdEditandoMateria(null);
    setInputNomeMateria('');
    setInputProfessor('');
    setInputLimiteFaltas('');
    setModalMateria(true);
  };

  const abrirEdicaoMateria = (m: Materia) => {
    setIdEditandoMateria(m.id);
    setInputNomeMateria(m.nome);
    setInputProfessor(m.professor === 'Não informado' ? '' : m.professor);
    setInputLimiteFaltas(String(m.limiteFaltas));
    setModalMateria(true);
  };

  const salvarMateria = (e: React.FormEvent) => {
    e.preventDefault();
    const limite = parseInt(inputLimiteFaltas, 10);
    if (!inputNomeMateria.trim() || Number.isNaN(limite) || limite < 1) return;

    const novaLista = idEditandoMateria
      ? listaMaterias.map((m) =>
          m.id === idEditandoMateria
            ? {
                ...m,
                nome: inputNomeMateria.trim(),
                professor: inputProfessor.trim() || 'Não informado',
                limiteFaltas: limite,
              }
            : m
        )
      : [
          ...listaMaterias,
          {
            id: Date.now(),
            nome: inputNomeMateria.trim(),
            professor: inputProfessor.trim() || 'Não informado',
            faltas: 0,
            limiteFaltas: limite,
            n1: '' as const,
            n2: '' as const,
            n3: '' as const,
          },
        ];

    salvarColecao('materias', setListaMaterias, novaLista);
    setModalMateria(false);
  };

  const deletarMateria = (id: number) => {
    if (window.confirm('Excluir disciplina?')) {
      salvarColecao(
        'materias',
        setListaMaterias,
        listaMaterias.filter((m) => m.id !== id)
      );
    }
  };

  const alterarFalta = (id: number, operacao: 'remover' | 'add1' | 'add2') => {
    const novaLista = listaMaterias.map((m) => {
      if (m.id !== id) return m;
      let nf = m.faltas;
      if (operacao === 'add1') nf += 1;
      if (operacao === 'add2') nf += 2;
      if (operacao === 'remover' && nf > 0) nf -= 1;
      return { ...m, faltas: nf };
    });
    salvarColecao('materias', setListaMaterias, novaLista);
  };

  const atualizarNota = (id: number, campo: CampoNota, valor: string) => {
    if (valor === '') {
      salvarColecao(
        'materias',
        setListaMaterias,
        listaMaterias.map((m) => (m.id === id ? { ...m, [campo]: '' } : m))
      );
      return;
    }
    const numero = parseFloat(valor);
    if (Number.isNaN(numero)) return;
    const notaValidada = Math.min(10, Math.max(0, numero));
    salvarColecao(
      'materias',
      setListaMaterias,
      listaMaterias.map((m) => (m.id === id ? { ...m, [campo]: notaValidada } : m))
    );
  };

  // Snippets
  const abrirModalNovoSnippet = () => {
    setIdEditandoSnippet(null);
    setInputTituloSnippet('');
    setInputLingSnippet('TypeScript');
    setInputCodigoSnippet('');
    setInputMateriaVinculada('');
    setModalSnippet(true);
  };

  const abrirEdicaoSnippet = (s: Snippet, e: React.MouseEvent) => {
    e.stopPropagation();
    setIdEditandoSnippet(s.id);
    setInputTituloSnippet(s.titulo);
    setInputLingSnippet(s.linguagem);
    setInputCodigoSnippet(s.codigo);
    setInputMateriaVinculada(s.materiaId);
    setModalSnippet(true);
  };

  const salvarSnippet = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputTituloSnippet.trim() || !inputCodigoSnippet.trim()) return;

    if (idEditandoSnippet) {
      const novaLista = listaSnippets.map((s) =>
        s.id === idEditandoSnippet
          ? {
              ...s,
              titulo: inputTituloSnippet.trim(),
              linguagem: inputLingSnippet,
              codigo: inputCodigoSnippet,
              materiaId: inputMateriaVinculada,
            }
          : s
      );
      salvarColecao('snippets', setListaSnippets, novaLista);
    } else {
      const novoId = Date.now();
      const novaLista: Snippet[] = [
        {
          id: novoId,
          titulo: inputTituloSnippet.trim(),
          linguagem: inputLingSnippet,
          codigo: inputCodigoSnippet,
          materiaId: inputMateriaVinculada,
        },
        ...listaSnippets,
      ];
      salvarColecao('snippets', setListaSnippets, novaLista);
      setSnippetsExpandidos((prev) => [...prev, novoId]);
    }
    setModalSnippet(false);
  };

  const deletarSnippet = (id: number) => {
    if (window.confirm('Apagar código?')) {
      salvarColecao(
        'snippets',
        setListaSnippets,
        listaSnippets.filter((s) => s.id !== id)
      );
    }
  };

  const copiarCodigo = (codigo: string, id: number) => {
    navigator.clipboard.writeText(codigo);
    setCopiadoId(id);
    setTimeout(() => setCopiadoId(null), 2000);
  };

  const toggleSnippet = (id: number) => {
    setSnippetsExpandidos((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Anotações
  const abrirNovaAnotacao = () => {
    setIdEditandoAnotacao(null);
    setInputTituloAnotacao('');
    setInputTextoAnotacao('');
    setInputMateriaAnotacao('');
    setModalAnotacao(true);
  };

  const abrirEdicaoAnotacao = (a: Anotacao) => {
    setIdEditandoAnotacao(a.id);
    setInputTituloAnotacao(a.titulo);
    setInputTextoAnotacao(a.texto);
    setInputMateriaAnotacao(a.materiaId);
    setModalAnotacao(true);
  };

  const salvarAnotacao = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputTituloAnotacao.trim()) return;
    const df = new Date().toLocaleDateString('pt-BR');

    const novaLista = idEditandoAnotacao
      ? listaAnotacoes.map((i) =>
          i.id === idEditandoAnotacao
            ? {
                ...i,
                titulo: inputTituloAnotacao.trim(),
                texto: inputTextoAnotacao,
                materiaId: inputMateriaAnotacao,
              }
            : i
        )
      : [
          {
            id: Date.now(),
            titulo: inputTituloAnotacao.trim(),
            texto: inputTextoAnotacao,
            materiaId: inputMateriaAnotacao,
            data: df,
          },
          ...listaAnotacoes,
        ];

    salvarColecao('anotacoes', setListaAnotacoes, novaLista);
    setModalAnotacao(false);
  };

  const deletarAnotacao = (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (window.confirm('Apagar esta anotação?')) {
      salvarColecao(
        'anotacoes',
        setListaAnotacoes,
        listaAnotacoes.filter((a) => a.id !== id)
      );
    }
  };

  // Metas de Estudo
  const abrirNovoEstudo = () => {
    setIdEditandoEstudo(null);
    setInputAssuntoEstudo('');
    setInputConteudoEstudo('');
    setInputMateriaEstudo('');
    setModalEstudo(true);
  };

  const abrirEdicaoEstudo = (e: Estudo) => {
    setIdEditandoEstudo(e.id);
    setInputAssuntoEstudo(e.assunto);
    setInputConteudoEstudo(e.conteudo || '');
    setInputMateriaEstudo(e.materiaId);
    setModalEstudo(true);
  };

  const salvarEstudo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputAssuntoEstudo.trim()) return;

    const novaLista = idEditandoEstudo
      ? listaEstudos.map((i) =>
          i.id === idEditandoEstudo
            ? {
                ...i,
                assunto: inputAssuntoEstudo.trim(),
                conteudo: inputConteudoEstudo,
                materiaId: inputMateriaEstudo,
              }
            : i
        )
      : [
          {
            id: Date.now(),
            assunto: inputAssuntoEstudo.trim(),
            conteudo: inputConteudoEstudo,
            materiaId: inputMateriaEstudo,
            concluido: false,
          },
          ...listaEstudos,
        ];

    salvarColecao('estudos', setListaEstudos, novaLista);
    setModalEstudo(false);
  };

  const deletarEstudo = (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (window.confirm('Apagar esta meta de estudo?')) {
      salvarColecao(
        'estudos',
        setListaEstudos,
        listaEstudos.filter((item) => item.id !== id)
      );
    }
  };

  const toggleConcluido = (id: number) => {
    salvarColecao(
      'estudos',
      setListaEstudos,
      listaEstudos.map((e) => (e.id === id ? { ...e, concluido: !e.concluido } : e))
    );
  };

  // Horas Complementares
  const totalHoras = listaHoras.reduce((acc, curr) => acc + curr.horas, 0);
  const metaHoras = 200;

  const abrirModalHora = () => {
    setInputTituloHora('');
    setInputQtdHora('');
    setModalHora(true);
  };

  const salvarHora = (e: React.FormEvent) => {
    e.preventDefault();
    const qtd = parseInt(inputQtdHora, 10);
    if (!inputTituloHora.trim() || Number.isNaN(qtd) || qtd < 1) return;

    salvarColecao('horas', setListaHoras, [
      {
        id: Date.now(),
        titulo: inputTituloHora.trim(),
        horas: qtd,
        data: new Date().toLocaleDateString('pt-BR'),
      },
      ...listaHoras,
    ]);
    setModalHora(false);
  };

  const deletarHora = (id: number) => {
    if (window.confirm('Apagar registro de horas?')) {
      salvarColecao(
        'horas',
        setListaHoras,
        listaHoras.filter((h) => h.id !== id)
      );
    }
  };

  // Projetos Kanban
  const abrirNovoProjeto = () => {
    setIdEditandoProjeto(null);
    setInputTituloProjeto('');
    setInputDescProjeto('');
    setInputStatusProjeto('todo');
    setModalProjeto(true);
  };

  const abrirEdicaoProjeto = (p: Projeto) => {
    setIdEditandoProjeto(p.id);
    setInputTituloProjeto(p.titulo);
    setInputDescProjeto(p.descricao);
    setInputStatusProjeto(p.status);
    setModalProjeto(true);
  };

  const salvarProjeto = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputTituloProjeto.trim()) return;

    const novaLista = idEditandoProjeto
      ? listaProjetos.map((p) =>
          p.id === idEditandoProjeto
            ? {
                ...p,
                titulo: inputTituloProjeto.trim(),
                descricao: inputDescProjeto.trim(),
                status: inputStatusProjeto,
              }
            : p
        )
      : [
          {
            id: Date.now(),
            titulo: inputTituloProjeto.trim(),
            descricao: inputDescProjeto.trim(),
            status: inputStatusProjeto,
          },
          ...listaProjetos,
        ];

    salvarColecao('projetos', setListaProjetos, novaLista);
    setModalProjeto(false);
  };

  const deletarProjeto = (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (window.confirm('Apagar este projeto?')) {
      salvarColecao(
        'projetos',
        setListaProjetos,
        listaProjetos.filter((p) => p.id !== id)
      );
    }
  };

  const mudarStatusProjeto = (
    id: number,
    novoStatus: 'todo' | 'doing' | 'done',
    e: React.MouseEvent
  ) => {
    e.stopPropagation();
    salvarColecao(
      'projetos',
      setListaProjetos,
      listaProjetos.map((p) => (p.id === id ? { ...p, status: novoStatus } : p))
    );
  };

  // Redes Sociais
  const abrirModalRede = () => {
    setInputPlataforma('GitHub');
    setInputUrl('');
    setModalRede(true);
  };

  const salvarRede = (e: React.FormEvent) => {
    e.preventDefault();
    const urlNormalizada = normalizarUrl(inputUrl);
    if (!urlNormalizada) return;

    salvarColecao('redes', setListaRedes, [
      { id: Date.now(), plataforma: inputPlataforma, url: urlNormalizada },
      ...listaRedes,
    ]);
    setModalRede(false);
  };

  const deletarRede = (id: number) => {
    if (window.confirm('Remover este link?')) {
      salvarColecao(
        'redes',
        setListaRedes,
        listaRedes.filter((r) => r.id !== id)
      );
    }
  };

  // --- FINANCEIRO (saldo geral usado no Dashboard) ---
  const saldoGeralRealizado =
    listaRendas.reduce((a, r) => a + r.valor, 0) -
    listaGastos.reduce((a, g) => a + g.valor, 0) -
    listaInvestimentos.reduce((a, i) => a + i.valor, 0);

  // --- 7. BACKUPS (WORD CORRIGIDO + JSON) ---
  const exportarParaWord = () => {
    let html = `<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>`;
    html += `<head><meta charset='utf-8'><title>Backup Acadêmico</title></head><body style="font-family: Calibri, sans-serif;">`;
    html += `<h1 style="text-align: center; color: #4c1d95;">Backup Acadêmico - Meu Curso</h1>`;
    html += `<p style="text-align: center; color: gray;">${escaparHtml(
      usuario?.displayName || 'Eduardo Padilha Escuer'
    )} | Gerado em: ${new Date().toLocaleDateString('pt-BR')}</p><hr>`;

    html += `<h2 style="color: #6d28d9;">💰 Resumo Financeiro</h2>`;
    html += `<p><strong>Saldo Realizado Geral:</strong> ${formatarMoeda(saldoGeralRealizado)}</p><ul>`;
    listaRendas.forEach((r) => {
      html += `<li>[${formatarMesAno(r.mesAno)}] <strong>${escaparHtml(r.fonte)}</strong> — + ${formatarMoeda(r.valor)}</li>`;
    });
    listaInvestimentos.forEach((i) => {
      html += `<li>[${formatarMesAno(i.mesAno)}] <strong>${escaparHtml(i.conta)}</strong> (${escaparHtml(
        i.categoria
      )}) — investido ${formatarMoeda(i.valor)}</li>`;
    });
    listaGastos.forEach((g) => {
      html += `<li>[${formatarDataIso(g.data)}] <strong>${escaparHtml(g.descricao)}</strong> (${escaparHtml(
        g.categoria
      )}) — - ${formatarMoeda(g.valor)}</li>`;
    });
    html += `</ul><hr>`;

    html += `<h2 style="color: #6d28d9;">🔗 Meus Links e Redes</h2><ul>`;
    listaRedes.forEach((r) => {
      html += `<li><strong>${escaparHtml(r.plataforma)}</strong>: <a href="${escaparHtml(
        r.url
      )}">${escaparHtml(r.url)}</a></li>`;
    });
    html += `</ul><hr>`;

    html += `<h2 style="color: #6d28d9;">📚 Disciplinas e Notas</h2><ul>`;
    listaMaterias.forEach((m) => {
      const media = calcularMedia(m);
      html += `<li><strong>${escaparHtml(m.nome)}</strong> (Prof: ${escaparHtml(
        m.professor
      )}) - Faltas: ${m.faltas}/${m.limiteFaltas} | N1(${m.n1 === '' ? '-' : m.n1}), N2(${
        m.n2 === '' ? '-' : m.n2
      }), N3(${m.n3 === '' ? '-' : m.n3}) | Média: ${
        media === null ? '-' : media.toFixed(1)
      }</li>`;
    });
    html += `</ul><hr>`;

    html += `<h2 style="color: #6d28d9;">🎯 Metas de Estudo</h2><ul>`;
    listaEstudos.forEach((e) => {
      const mat = listaMaterias.find((m) => m.id === e.materiaId);
      const status = e.concluido ? '✅ CONCLUÍDO' : '⏳ PENDENTE';
      html += `<li><strong>${status} - ${escaparHtml(e.assunto)}</strong> <em>(${escaparHtml(
        mat ? mat.nome : 'Geral'
      )})</em>`;
      if (e.conteudo) html += `<div>${e.conteudo}</div>`;
      html += `</li>`;
    });
    html += `</ul><hr>`;

    html += `<h2 style="color: #6d28d9;">📝 Caderno de Aulas</h2>`;
    listaAnotacoes.forEach((a) => {
      const mat = listaMaterias.find((m) => m.id === a.materiaId);
      html += `<div style="margin-bottom: 25px; padding: 10px; border-left: 3px solid #6d28d9;"><h3 style="margin: 0;">${escaparHtml(
        a.titulo
      )}</h3><p style="margin: 0 0 10px 0; font-size: 12px; color: gray;">Data: ${escaparHtml(
        a.data
      )} | Disciplina: ${escaparHtml(mat ? mat.nome : 'Geral')}</p><div>${a.texto}</div></div>`;
    });
    html += `<hr>`;

    html += `<h2 style="color: #6d28d9;">💻 Cofre de Códigos</h2>`;
    listaSnippets.forEach((s) => {
      html += `<h3>[${escaparHtml(s.linguagem)}] ${escaparHtml(
        s.titulo
      )}</h3><pre style="background-color: #00000; padding: 10px; border-radius: 5px; font-family: Consolas, monospace; white-space: pre-wrap;">${escaparHtml(
        s.codigo
      )}</pre>`;
    });
    html += `<hr>`;

    html += `<h2 style="color: #6d28d9;">⏱️ Horas Complementares (Total: ${totalHoras}h)</h2><ul>`;
    listaHoras.forEach((h) => {
      html += `<li><strong>${escaparHtml(h.titulo)}</strong>: ${h.horas} horas (Data: ${escaparHtml(
        h.data
      )})</li>`;
    });
    html += `</ul><hr>`;

    html += htmlSaude(saude);

    html += `<h2 style="color: #6d28d9;">🚀 Projetos Kanban</h2><ul>`;
    listaProjetos.forEach((p) => {
      const status =
        p.status === 'done'
          ? '✅ CONCLUÍDO'
          : p.status === 'doing'
          ? '🏃 EM ANDAMENTO'
          : '📅 A FAZER';
      html += `<li><strong>[${status}] ${escaparHtml(p.titulo)}</strong><p>${escaparHtml(
        p.descricao
      )}</p></li>`;
    });
    html += `</ul></body></html>`;

    const blob = new Blob(['\ufeff', html], { type: 'application/msword' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Backup_Faculdade_${new Date()
      .toLocaleDateString('pt-BR')
      .replace(/\//g, '-')}.doc`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const exportarBackupJson = () => {
    const pacote = {
      exportadoEm: new Date().toISOString(),
      materias: listaMaterias,
      snippets: listaSnippets,
      anotacoes: listaAnotacoes,
      estudos: listaEstudos,
      horas: listaHoras,
      projetos: listaProjetos,
      redes: listaRedes,
      financeiro: listaTransacoes,
      rendas: listaRendas,
      gastos: listaGastos,
      investimentos: listaInvestimentos,
      orcamentos: listaOrcamentos,
      extras: coletarExtras(),
    };
    const blob = new Blob([JSON.stringify(pacote, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Backup_MeuCurso_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const importarBackupJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const arquivo = e.target.files?.[0];
    if (!arquivo) return;

    const leitor = new FileReader();
    leitor.onload = (evento) => {
      try {
        const dados = JSON.parse(String(evento.target?.result || '{}'));
        if (Array.isArray(dados.materias)) salvarColecao('materias', setListaMaterias, dados.materias);
        if (Array.isArray(dados.snippets)) salvarColecao('snippets', setListaSnippets, dados.snippets);
        if (Array.isArray(dados.anotacoes)) salvarColecao('anotacoes', setListaAnotacoes, dados.anotacoes);
        if (Array.isArray(dados.estudos)) salvarColecao('estudos', setListaEstudos, dados.estudos);
        if (Array.isArray(dados.horas)) salvarColecao('horas', setListaHoras, dados.horas);
        if (Array.isArray(dados.projetos)) salvarColecao('projetos', setListaProjetos, dados.projetos);
        if (Array.isArray(dados.redes)) salvarColecao('redes', setListaRedes, dados.redes);
        if (Array.isArray(dados.rendas)) salvarColecao('rendas', setListaRendas, dados.rendas);
        if (Array.isArray(dados.gastos)) salvarColecao('gastos', setListaGastos, dados.gastos);
        if (Array.isArray(dados.investimentos)) salvarColecao('investimentos', setListaInvestimentos, dados.investimentos);
        if (Array.isArray(dados.orcamentos)) salvarColecao('orcamentos', setListaOrcamentos, dados.orcamentos);
        if (Array.isArray(dados.financeiro) && !Array.isArray(dados.rendas)) {
          const { rendas, gastos } = migrarFinanceiroLegado(dados.financeiro);
          salvarColecao('rendas', setListaRendas, rendas);
          salvarColecao('gastos', setListaGastos, gastos);
        }
        if (dados.extras) restaurarExtras(dados.extras);
        alert('Backup restaurado com sucesso!');
      } catch {
        alert('Arquivo JSON inválido.');
      } finally {
        e.target.value = '';
      }
    };
    leitor.readAsText(arquivo);
  };

  const selecionarAba = (aba: Aba) => {
    setAbaAtual(aba);
    setMenuMobileAberto(false);
  };

  const primeiroNome = usuario?.displayName?.split(' ')[0] || 'Eduardo';

  // --- 8. RENDERIZAÇÃO ---
  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 font-sans flex flex-col lg:flex-row">
      {/* BARRA SUPERIOR MOBILE */}
      <div className="lg:hidden flex items-center justify-between px-4 py-3 bg-slate-950 border-b border-slate-800 sticky top-0 z-30">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-600 text-white font-bold">
            🎓
          </div>
          <span className="font-bold text-white">Meu Curso</span>
        </div>
        <button
          onClick={() => setMenuMobileAberto((v) => !v)}
          className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-sm font-medium"
        >
          {menuMobileAberto ? '✕ Fechar' : '☰ Menu'}
        </button>
      </div>

      {/* OVERLAY MOBILE */}
      {menuMobileAberto && (
        <div
          onClick={() => setMenuMobileAberto(false)}
          className="fixed inset-0 bg-black/60 z-30 lg:hidden"
        />
      )}

      {/* MENU LATERAL */}
      <aside
        className={`fixed lg:sticky top-0 left-0 h-screen w-64 bg-slate-950 border-r border-slate-800 flex flex-col z-40 shrink-0 transition-transform duration-200 ${
          menuMobileAberto ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="p-5 flex items-center gap-3 border-b border-slate-800">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-600 text-white shadow-lg">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
              <path d="M6 12v5c3 3 9 3 12 0v-5" />
            </svg>
          </div>
          <div>
            <h1 className="font-bold text-white tracking-wide">Meu Curso</h1>
            <p className="text-xs text-slate-500">
              {usuario
                ? sincronizando
                  ? '☁️ Sincronizando...'
                  : '☁️ Nuvem ativa'
                : '💾 Modo Local'}
            </p>
          </div>
        </div>

        {/* BLOCO DE CONTA FIREBASE */}
        <div className="px-4 py-3 border-b border-slate-800 bg-slate-900/40">
          {carregandoAuth ? (
            <p className="text-xs text-slate-400">Verificando conta...</p>
          ) : usuario ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2.5 overflow-hidden">
                {usuario.photoURL && (
                  <img
                    src={usuario.photoURL}
                    alt="Avatar"
                    className="w-7 h-7 rounded-full border border-slate-700 shrink-0"
                  />
                )}
                <div className="overflow-hidden">
                  <p className="text-xs font-semibold text-white truncate">
                    {usuario.displayName || 'Usuário'}
                  </p>
                  <p className="text-[10px] text-slate-400 truncate">{usuario.email}</p>
                </div>
              </div>
              <div className="flex gap-1.5">
                <button
                  onClick={enviarDadosLocaisParaNuvem}
                  className="flex-1 py-1 px-2 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 text-violet-300 text-[11px] font-semibold"
                  title="Enviar dados atuais para o Firestore"
                >
                  ↑ Subir Nuvem
                </button>
                <button
                  onClick={fazerLogout}
                  className="py-1 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold"
                >
                  Sair
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={fazerLoginGoogle}
              className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white flex items-center justify-center gap-2 transition-colors"
            >
              <span>☁️</span>
              <span>{isFirebaseConfigured ? 'Entrar com Google' : 'Configurar Firebase'}</span>
            </button>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto p-4 flex flex-col gap-1 scrollbar-thin">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 mt-1">
            Principal
          </span>
          <button
            onClick={() => selecionarAba('dashboard')}
            className={`flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all font-medium text-sm ${
              abaAtual === 'dashboard'
                ? 'bg-violet-600/15 text-violet-400'
                : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
            }`}
          >
            🏠 Dashboard
          </button>
          <button
            onClick={() => selecionarAba('financeiro')}
            className={`flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all font-medium text-sm ${
              abaAtual === 'financeiro'
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
            }`}
          >
            💰 Financeiro
          </button>
          <button
            onClick={() => selecionarAba('redes')}
            className={`flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all font-medium text-sm ${
              abaAtual === 'redes'
                ? 'bg-violet-600/15 text-violet-400'
                : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
            }`}
          >
            🔗 Minhas Redes
          </button>

          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 mt-4">
            Acadêmico
          </span>
          <button
            onClick={() => selecionarAba('materias')}
            className={`flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all font-medium text-sm ${
              abaAtual === 'materias'
                ? 'bg-violet-600/15 text-violet-400'
                : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
            }`}
          >
            📚 Disciplinas e Notas
          </button>
          <button
            onClick={() => selecionarAba('estudos')}
            className={`flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all font-medium text-sm ${
              abaAtual === 'estudos'
                ? 'bg-violet-600/15 text-violet-400'
                : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
            }`}
          >
            🎯 Metas de Estudo
          </button>
          <button
            onClick={() => selecionarAba('anotacoes')}
            className={`flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all font-medium text-sm ${
              abaAtual === 'anotacoes'
                ? 'bg-violet-600/15 text-violet-400'
                : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
            }`}
          >
            📝 Caderno de Aulas
          </button>
          <button
            onClick={() => selecionarAba('horas')}
            className={`flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all font-medium text-sm ${
              abaAtual === 'horas'
                ? 'bg-violet-600/15 text-violet-400'
                : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
            }`}
          >
            ⏱️ Horas Extracurriculares
          </button>

          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 mt-4">
            Organização
          </span>
          <button
            onClick={() => selecionarAba('agenda')}
            className={`flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all font-medium text-sm ${
              abaAtual === 'agenda'
                ? 'bg-violet-600/15 text-violet-400'
                : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
            }`}
          >
            📅 Agenda Semanal
          </button>
          <button
            onClick={() => selecionarAba('rotina')}
            className={`flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all font-medium text-sm ${
              abaAtual === 'rotina'
                ? 'bg-violet-600/15 text-violet-400'
                : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
            }`}
          >
            ✅ Rotina e Hábitos
          </button>
          <button
            onClick={() => selecionarAba('biblioteca')}
            className={`flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all font-medium text-sm ${
              abaAtual === 'biblioteca'
                ? 'bg-violet-600/15 text-violet-400'
                : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
            }`}
          >
            📖 Biblioteca
          </button>
          <button
            onClick={() => selecionarAba('saude')}
            className={`flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all font-medium text-sm ${
              abaAtual === 'saude'
                ? 'bg-violet-600/15 text-violet-400'
                : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
            }`}
          >
            💪 Saúde e Treino
          </button>

          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 mt-4">
            Desenvolvimento
          </span>
          <button
            onClick={() => selecionarAba('snippets')}
            className={`flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all font-medium text-sm ${
              abaAtual === 'snippets'
                ? 'bg-violet-600/15 text-violet-400'
                : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
            }`}
          >
            💻 Cofre de Códigos
          </button>
          <button
            onClick={() => selecionarAba('projetos')}
            className={`flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all font-medium text-sm ${
              abaAtual === 'projetos'
                ? 'bg-violet-600/15 text-violet-400'
                : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
            }`}
          >
            🚀 Projetos Pessoais
          </button>

          <div className="h-px bg-slate-800 my-3" />

          <button
            onClick={exportarParaWord}
            className="flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all font-medium text-xs text-emerald-400 hover:bg-emerald-500/10 border border-emerald-500/20"
          >
            💾 Exportar p/ Word (.doc)
          </button>
          <div className="flex gap-1.5 mt-1.5">
            <button
              onClick={exportarBackupJson}
              className="flex-1 py-2 px-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300"
            >
              ⬇ JSON
            </button>
            <button
              onClick={() => inputImportJsonRef.current?.click()}
              className="flex-1 py-2 px-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300"
            >
              ⬆ Restaurar
            </button>
            <input
              ref={inputImportJsonRef}
              type="file"
              accept=".json"
              onChange={importarBackupJson}
              className="hidden"
            />
          </div>
        </nav>

        {/* WIDGET POMODORO */}
        <div className="p-4 border-t border-slate-800 bg-slate-900/50">
          <div className="flex justify-between items-center mb-2.5">
            <span
              className={`text-xs font-black tracking-wider uppercase ${
                modoPomodoro === 'foco' ? 'text-violet-400' : 'text-emerald-400'
              }`}
            >
              {modoPomodoro === 'foco' ? '🧠 Foco' : '☕ Pausa'}
            </span>
            <span className="text-2xl font-mono font-bold text-white">
              {formatarTempo(tempoPomodoro)}
            </span>
          </div>
          <div className="flex gap-2">
            <button
              onClick={togglePomodoro}
              className={`flex-1 py-2 rounded-lg text-sm font-bold transition-colors ${
                pomodoroAtivo
                  ? 'bg-amber-500/20 text-amber-500 hover:bg-amber-500/30'
                  : 'bg-violet-600 text-white hover:bg-violet-700'
              }`}
            >
              {pomodoroAtivo ? 'Pausar' : 'Iniciar'}
            </button>
            <button
              onClick={resetPomodoro}
              className="px-3 py-2 rounded-lg bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-white transition-colors"
              title="Zerar Temporizador"
            >
              ↻
            </button>
          </div>
        </div>
      </aside>

      {/* ÁREA PRINCIPAL */}
      <main className="flex-1 p-5 lg:p-8 overflow-y-auto">
        {erroFirebase && (
          <div className="mb-6 bg-amber-500/10 border border-amber-500/30 text-amber-300 px-4 py-3 rounded-xl text-sm flex items-center justify-between gap-4">
            <span>⚠️ {erroFirebase}</span>
            <button
              onClick={() => setErroFirebase(null)}
              className="text-amber-400 hover:text-white font-bold"
            >
              ✕
            </button>
          </div>
        )}

        {/* TELA: DASHBOARD */}
        {abaAtual === 'dashboard' && (
          <div>
            <header className="mb-8">
              <h2 className="text-3xl font-bold text-white mb-2">Olá, {primeiroNome}! 👋</h2>
              <p className="text-slate-400">
                Resumo da sua rotina acadêmica, financeira e de projetos.
              </p>
            </header>

            <PainelWidgets visivel={widgetVisivel} alternar={alternarWidget} />

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-5 mb-8">
              <div className={`bg-slate-800 border border-slate-700 rounded-2xl p-5 shadow-sm ${widgetVisivel('saldo') ? '' : 'hidden'}`}>
                <div className="flex items-center gap-3.5 mb-4">
                  <div className="w-11 h-11 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-400 text-xl shrink-0">
                    💰
                  </div>
                  <div className="overflow-hidden">
                    <p className="text-xs font-medium text-slate-400">Saldo Atual</p>
                    <h3
                      className={`text-xl font-bold truncate ${
                        saldoGeralRealizado >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {formatarMoeda(saldoGeralRealizado)}
                    </h3>
                  </div>
                </div>
                <button
                  onClick={() => selecionarAba('financeiro')}
                  className="text-xs font-bold text-emerald-400 hover:text-emerald-300 uppercase tracking-wider"
                >
                  Ver financeiro →
                </button>
              </div>

              <div className={`bg-slate-800 border border-slate-700 rounded-2xl p-5 shadow-sm ${widgetVisivel('metas') ? '' : 'hidden'}`}>
                <div className="flex items-center gap-3.5 mb-4">
                  <div className="w-11 h-11 rounded-full bg-blue-500/20 flex items-center justify-center text-blue-400 text-xl shrink-0">
                    🎯
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-400">Metas Pendentes</p>
                    <h3 className="text-2xl font-bold text-white">
                      {listaEstudos.filter((e) => !e.concluido).length}
                    </h3>
                  </div>
                </div>
                <button
                  onClick={() => selecionarAba('estudos')}
                  className="text-xs font-bold text-blue-400 hover:text-blue-300 uppercase tracking-wider"
                >
                  Ver metas →
                </button>
              </div>

              <div className={`bg-slate-800 border border-slate-700 rounded-2xl p-5 shadow-sm ${widgetVisivel('faltas') ? '' : 'hidden'}`}>
                <div className="flex items-center gap-3.5 mb-4">
                  <div className="w-11 h-11 rounded-full bg-rose-500/20 flex items-center justify-center text-rose-400 text-xl shrink-0">
                    ⚠️
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-400">Faltas Críticas (≥75%)</p>
                    <h3 className="text-2xl font-bold text-white">
                      {
                        listaMaterias.filter(
                          (m) => calcularPorcentagemFaltas(m.faltas, m.limiteFaltas) >= 75
                        ).length
                      }
                    </h3>
                  </div>
                </div>
                <button
                  onClick={() => selecionarAba('materias')}
                  className="text-xs font-bold text-rose-400 hover:text-rose-300 uppercase tracking-wider"
                >
                  Ver faltas →
                </button>
              </div>

              <div className={`bg-slate-800 border border-slate-700 rounded-2xl p-5 shadow-sm ${widgetVisivel('horas') ? '' : 'hidden'}`}>
                <div className="flex items-center gap-3.5 mb-4">
                  <div className="w-11 h-11 rounded-full bg-cyan-500/20 flex items-center justify-center text-cyan-400 text-xl shrink-0">
                    ⏱️
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-400">Horas Entregues</p>
                    <h3 className="text-2xl font-bold text-white">
                      {totalHoras} <span className="text-sm text-slate-500">/ {metaHoras}</span>
                    </h3>
                  </div>
                </div>
                <button
                  onClick={() => selecionarAba('horas')}
                  className="text-xs font-bold text-cyan-400 hover:text-cyan-300 uppercase tracking-wider"
                >
                  Lançar horas →
                </button>
              </div>

              <div className={`bg-slate-800 border border-slate-700 rounded-2xl p-5 shadow-sm ${widgetVisivel('projetos') ? '' : 'hidden'}`}>
                <div className="flex items-center gap-3.5 mb-4">
                  <div className="w-11 h-11 rounded-full bg-amber-500/20 flex items-center justify-center text-amber-400 text-xl shrink-0">
                    🚀
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-400">Projetos Ativos</p>
                    <h3 className="text-2xl font-bold text-white">
                      {listaProjetos.filter((p) => p.status === 'doing').length}
                    </h3>
                  </div>
                </div>
                <button
                  onClick={() => selecionarAba('projetos')}
                  className="text-xs font-bold text-amber-400 hover:text-amber-300 uppercase tracking-wider"
                >
                  Ver Kanban →
                </button>
              </div>
            </div>

            <div
              className={`bg-slate-800 border border-slate-700 rounded-2xl p-5 mb-8 flex items-center justify-between gap-4 ${
                widgetVisivel('treino') ? '' : 'hidden'
              }`}
            >
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-full bg-violet-500/20 flex items-center justify-center text-violet-300 text-xl shrink-0">
                  💪
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-400">Saúde e Treino · esta semana</p>
                  <h3 className="text-2xl font-bold text-white">
                    {resumoSemana(saude)} <span className="text-sm text-slate-500">registros</span>
                  </h3>
                </div>
              </div>
              <button
                onClick={() => selecionarAba('saude')}
                className="text-xs font-bold text-violet-400 hover:text-violet-300 uppercase tracking-wider"
              >
                Ver treinos →
              </button>
            </div>

            <div className={`bg-violet-600/10 border border-violet-500/30 rounded-2xl p-6 ${widgetVisivel('dica') ? '' : 'hidden'}`}>
              <h3 className="text-lg font-bold text-violet-400 mb-2">Dica Acadêmica</h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Mantenha suas mensalidades e receitas em dia na aba Financeiro, atualize seus
                projetos no Kanban e use o temporizador Pomodoro no menu lateral para revisar suas
                disciplinas com foco total.
              </p>
            </div>
          </div>
        )}

        {/* TELA: FINANCEIRO */}
        {abaAtual === 'financeiro' && (
          <>
          <Financeiro
            rendas={listaRendas}
            gastos={listaGastos}
            investimentos={listaInvestimentos}
            orcamentos={listaOrcamentos}
            onSalvarRendas={(n) => salvarColecao('rendas', setListaRendas, n)}
            onSalvarGastos={(n) => salvarColecao('gastos', setListaGastos, n)}
            onSalvarInvestimentos={(n) => salvarColecao('investimentos', setListaInvestimentos, n)}
            onSalvarOrcamentos={(n) => salvarColecao('orcamentos', setListaOrcamentos, n)}
          />
          <FinanceiroExtras usuario={usuario} />
          </>
        )}

        {/* TELAS EXTRAS */}
        {abaAtual === 'agenda' && <Agenda usuario={usuario} />}
        {abaAtual === 'rotina' && <Rotina usuario={usuario} focos={focos} />}
        {abaAtual === 'biblioteca' && <Biblioteca usuario={usuario} />}
        {abaAtual === 'saude' && <Saude dados={saude} />}

        {/* TELA: REDES SOCIAIS */}
        {abaAtual === 'redes' && (
          <div>
            <header className="flex items-center justify-between mb-8 gap-4">
              <div>
                <h2 className="text-2xl font-bold text-white mb-1">Minhas Redes e Links</h2>
                <p className="text-sm text-slate-400">
                  Guarde seus links profissionais, portfólios e contatos importantes.
                </p>
              </div>
              <button
                onClick={abrirModalRede}
                className="bg-violet-600 hover:bg-violet-700 text-white px-5 py-2.5 rounded-xl font-semibold shadow-md shrink-0"
              >
                + Adicionar Link
              </button>
            </header>

            {listaRedes.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-16 border-2 border-dashed border-slate-700 rounded-3xl bg-slate-800/30">
                <span className="text-4xl mb-4 opacity-50">🔗</span>
                <h3 className="text-lg font-medium text-slate-300">Nenhum link adicionado</h3>
                <p className="text-sm text-slate-500 mt-1 mb-6 text-center max-w-md">
                  Deixe seu LinkedIn e GitHub aqui para acessar rápido quando precisar mandar currículo.
                </p>
                <button
                  onClick={abrirModalRede}
                  className="text-violet-400 hover:text-violet-300 font-medium text-sm underline underline-offset-4"
                >
                  Adicionar primeiro link
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {listaRedes.map((rede) => (
                  <div
                    key={rede.id}
                    className="bg-slate-800 border border-slate-700 p-5 rounded-2xl flex items-center justify-between group hover:border-violet-500 transition-colors"
                  >
                    <div className="flex items-center gap-4 overflow-hidden">
                      <div className="w-10 h-10 rounded-full bg-slate-700 flex items-center justify-center text-xl shrink-0">
                        {iconeRede(rede.plataforma)}
                      </div>
                      <div className="overflow-hidden">
                        <h3 className="font-bold text-white">{rede.plataforma}</h3>
                        <a
                          href={normalizarUrl(rede.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-violet-400 hover:underline truncate block"
                        >
                          {rede.url}
                        </a>
                      </div>
                    </div>
                    <button
                      onClick={() => deletarRede(rede.id)}
                      className="text-slate-500 hover:text-rose-500 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 p-2 shrink-0"
                    >
                      ❌
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TELA: MATÉRIAS */}
        {abaAtual === 'materias' && (
          <div>
            <header className="flex items-center justify-between mb-8 gap-4">
              <div>
                <h2 className="text-2xl font-bold text-white mb-1">Grade Curricular</h2>
                <p className="text-sm text-slate-400">
                  Controle de disciplinas, avaliações e limite de faltas.
                </p>
              </div>
              <button
                onClick={abrirModalNovaMateria}
                className="bg-violet-600 hover:bg-violet-700 text-white px-5 py-2.5 rounded-xl font-semibold shadow-md shrink-0"
              >
                + Nova Matéria
              </button>
            </header>

            {listaMaterias.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-16 border-2 border-dashed border-slate-700 rounded-3xl bg-slate-800/30">
                <span className="text-4xl mb-4 opacity-50">📋</span>
                <h3 className="text-lg font-medium text-slate-300">Nenhuma matéria registrada</h3>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                {listaMaterias.map((materia) => {
                  const porcentagemFaltas = calcularPorcentagemFaltas(
                    materia.faltas,
                    materia.limiteFaltas
                  );
                  const estourouFalta = materia.faltas >= materia.limiteFaltas;
                  const alertaFalta = porcentagemFaltas >= 75 && !estourouFalta;
                  const media = calcularMedia(materia);
                  const camposNotas: CampoNota[] = ['n1', 'n2', 'n3'];

                  return (
                    <div
                      key={materia.id}
                      className="bg-slate-800 border border-slate-700 rounded-2xl p-6 relative group shadow-sm hover:shadow-md transition-shadow"
                    >
                      <div className="absolute top-4 right-4 flex gap-1 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={() => abrirEdicaoMateria(materia)}
                          className="text-slate-400 hover:text-violet-400 p-1"
                          title="Editar Disciplina"
                        >
                          ✏️
                        </button>
                        <button
                          onClick={() => deletarMateria(materia.id)}
                          className="text-slate-400 hover:text-rose-500 p-1"
                          title="Apagar Disciplina"
                        >
                          ❌
                        </button>
                      </div>

                      <h3 className="text-lg font-bold text-white mb-1 pr-14 truncate">
                        {materia.nome}
                      </h3>
                      <p className="text-sm text-slate-400 mb-5">{materia.professor}</p>

                      <div className="bg-slate-900/50 border border-slate-700/50 rounded-xl p-4 flex flex-col gap-4">
                        <div>
                          <div className="flex justify-between items-end mb-2">
                            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                              Faltas
                            </span>
                            <span
                              className={`text-xl font-bold ${
                                estourouFalta
                                  ? 'text-rose-500'
                                  : alertaFalta
                                  ? 'text-amber-500'
                                  : 'text-slate-200'
                              }`}
                            >
                              {materia.faltas}{' '}
                              <span className="text-sm text-slate-500">
                                / {materia.limiteFaltas}
                              </span>
                            </span>
                          </div>
                          <div className="h-2 w-full bg-slate-700 rounded-full overflow-hidden mb-3">
                            <div
                              style={{ width: `${Math.min(porcentagemFaltas, 100)}%` }}
                              className={`h-full rounded-full ${
                                estourouFalta
                                  ? 'bg-rose-500'
                                  : alertaFalta
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-500'
                              }`}
                            />
                          </div>
                          <div className="flex gap-1.5">
                            <button
                              onClick={() => alterarFalta(materia.id, 'remover')}
                              disabled={materia.faltas === 0}
                              className="flex-[0.5] bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-600 text-slate-300 py-1.5 rounded-lg text-sm font-bold"
                            >
                              -1
                            </button>
                            <button
                              onClick={() => alterarFalta(materia.id, 'add1')}
                              className="flex-1 bg-rose-600/10 hover:bg-rose-600/20 border border-rose-500/30 text-rose-400 py-1.5 rounded-lg text-xs font-medium"
                            >
                              +1 Aula
                            </button>
                            <button
                              onClick={() => alterarFalta(materia.id, 'add2')}
                              className="flex-1 bg-rose-600/10 hover:bg-rose-600/20 border border-rose-500/30 text-rose-400 py-1.5 rounded-lg text-xs font-medium"
                            >
                              +2
                            </button>
                          </div>
                        </div>

                        <div className="h-px w-full bg-slate-700/50" />

                        <div>
                          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2 block">
                            Avaliações (0 a 10)
                          </span>
                          <div className="flex gap-2">
                            {camposNotas.map((campo) => (
                              <div
                                key={campo}
                                className="flex-1 bg-slate-800 border border-slate-700 rounded-lg p-2 flex flex-col items-center"
                              >
                                <label className="text-[10px] text-slate-500 font-bold mb-1">
                                  {campo.toUpperCase()}
                                </label>
                                <input
                                  type="number"
                                  step="0.1"
                                  min="0"
                                  max="10"
                                  value={materia[campo]}
                                  onChange={(e) =>
                                    atualizarNota(materia.id, campo, e.target.value)
                                  }
                                  className="w-full bg-transparent text-center text-base font-bold text-white outline-none"
                                  placeholder="-"
                                />
                              </div>
                            ))}
                            <div className="flex-[1.2] flex flex-col items-center justify-center">
                              <span className="text-[10px] text-slate-500 font-bold mb-1">
                                MÉDIA
                              </span>
                              <div
                                className={`text-xl font-black ${
                                  media === null
                                    ? 'text-slate-600'
                                    : media >= 6
                                    ? 'text-emerald-500'
                                    : 'text-rose-500'
                                }`}
                              >
                                {media === null ? '-' : media.toFixed(1)}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <SimuladorMedia materias={listaMaterias} />
          </div>
        )}

        {/* TELA: HORAS COMPLEMENTARES */}
        {abaAtual === 'horas' && (
          <div>
            <header className="flex items-center justify-between mb-8 gap-4">
              <div>
                <h2 className="text-2xl font-bold text-white mb-1">Horas Extracurriculares</h2>
                <p className="text-sm text-slate-400">
                  Registre certificados de eventos, palestras e projetos.
                </p>
              </div>
              <button
                onClick={abrirModalHora}
                className="bg-violet-600 hover:bg-violet-700 text-white px-5 py-2.5 rounded-xl font-semibold shadow-md shrink-0"
              >
                + Lançar Horas
              </button>
            </header>

            <div className="bg-slate-800 border border-slate-700 rounded-2xl p-6 mb-8">
              <div className="flex justify-between items-end mb-3">
                <div>
                  <h3 className="text-lg font-bold text-white">Progresso Geral</h3>
                  <p className="text-sm text-slate-400">Meta base do curso: {metaHoras} horas</p>
                </div>
                <div className="text-3xl font-black text-emerald-400">
                  {totalHoras}
                  <span className="text-sm text-slate-500 ml-1">/ {metaHoras}h</span>
                </div>
              </div>
              <div className="h-4 w-full bg-slate-900 rounded-full overflow-hidden border border-slate-700">
                <div
                  style={{ width: `${Math.min((totalHoras / metaHoras) * 100, 100)}%` }}
                  className="h-full bg-gradient-to-r from-emerald-500 to-emerald-400 rounded-full transition-all duration-700"
                />
              </div>
            </div>

            {listaHoras.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-16 border-2 border-dashed border-slate-700 rounded-3xl bg-slate-800/30">
                <span className="text-4xl mb-4 opacity-50">🎓</span>
                <h3 className="text-lg font-medium text-slate-300">
                  Nenhum certificado registrado
                </h3>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {listaHoras.map((hora) => (
                  <div
                    key={hora.id}
                    className="bg-slate-800 border border-slate-700 rounded-2xl p-5 relative group"
                  >
                    <button
                      onClick={() => deletarHora(hora.id)}
                      className="absolute top-4 right-4 text-slate-500 hover:text-rose-500 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity"
                    >
                      ❌
                    </button>
                    <div className="text-2xl mb-2">📜</div>
                    <h3 className="text-base font-bold text-white mb-1 pr-6">{hora.titulo}</h3>
                    <p className="text-[10px] text-slate-500 mb-3">
                      Cadastrado em: {hora.data}
                    </p>
                    <span className="inline-block px-3 py-1 rounded-lg bg-emerald-500/10 text-emerald-400 font-bold text-sm">
                      +{hora.horas} horas
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TELA: PROJETOS KANBAN */}
        {abaAtual === 'projetos' && (
          <div className="h-full flex flex-col">
            <header className="flex items-center justify-between mb-8 gap-4">
              <div>
                <h2 className="text-2xl font-bold text-white mb-1">Projetos Pessoais</h2>
                <p className="text-sm text-slate-400">
                  Gerencie seus códigos, CRUDs e integrações.
                </p>
              </div>
              <button
                onClick={abrirNovoProjeto}
                className="bg-violet-600 hover:bg-violet-700 text-white px-5 py-2.5 rounded-xl font-semibold shadow-md shrink-0"
              >
                + Novo Projeto
              </button>
            </header>

            <div className="flex-1 grid grid-cols-1 md:grid-cols-3 gap-6 pb-4">
              {/* A Fazer */}
              <div className="bg-slate-900/50 border border-slate-800 rounded-2xl flex flex-col">
                <div className="p-4 border-b border-slate-800">
                  <h3 className="font-bold text-slate-300">
                    📅 A Fazer{' '}
                    <span className="ml-2 bg-slate-800 px-2 py-0.5 rounded text-xs">
                      {listaProjetos.filter((p) => p.status === 'todo').length}
                    </span>
                  </h3>
                </div>
                <div className="flex-1 p-4 flex flex-col gap-3">
                  {listaProjetos
                    .filter((p) => p.status === 'todo')
                    .map((p) => (
                      <div
                        key={p.id}
                        onClick={() => abrirEdicaoProjeto(p)}
                        className="bg-slate-800 border border-slate-700 p-4 rounded-xl cursor-pointer hover:border-violet-500 transition-all group"
                      >
                        <div className="flex justify-between items-start mb-2">
                          <h4 className="font-bold text-white text-sm">{p.titulo}</h4>
                          <button
                            onClick={(e) => deletarProjeto(p.id, e)}
                            className="text-slate-500 hover:text-rose-500 opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
                          >
                            ❌
                          </button>
                        </div>
                        <p className="text-xs text-slate-400 line-clamp-2 mb-3">{p.descricao}</p>
                        <button
                          onClick={(e) => mudarStatusProjeto(p.id, 'doing', e)}
                          className="w-full py-1.5 bg-slate-700 hover:bg-slate-600 rounded text-xs font-bold text-white"
                        >
                          Iniciar →
                        </button>
                      </div>
                    ))}
                </div>
              </div>

              {/* Em Andamento */}
              <div className="bg-slate-900/50 border border-slate-800 rounded-2xl flex flex-col">
                <div className="p-4 border-b border-slate-800 border-t-2 border-t-amber-500 rounded-t-2xl">
                  <h3 className="font-bold text-amber-400">
                    🏃 Em Andamento{' '}
                    <span className="ml-2 bg-slate-800 px-2 py-0.5 rounded text-xs">
                      {listaProjetos.filter((p) => p.status === 'doing').length}
                    </span>
                  </h3>
                </div>
                <div className="flex-1 p-4 flex flex-col gap-3">
                  {listaProjetos
                    .filter((p) => p.status === 'doing')
                    .map((p) => (
                      <div
                        key={p.id}
                        onClick={() => abrirEdicaoProjeto(p)}
                        className="bg-slate-800 border border-slate-700 p-4 rounded-xl cursor-pointer hover:border-amber-500 transition-all group"
                      >
                        <div className="flex justify-between items-start mb-2">
                          <h4 className="font-bold text-white text-sm">{p.titulo}</h4>
                          <button
                            onClick={(e) => deletarProjeto(p.id, e)}
                            className="text-slate-500 hover:text-rose-500 opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
                          >
                            ❌
                          </button>
                        </div>
                        <p className="text-xs text-slate-400 line-clamp-2 mb-3">{p.descricao}</p>
                        <div className="flex gap-2">
                          <button
                            onClick={(e) => mudarStatusProjeto(p.id, 'todo', e)}
                            className="flex-1 py-1.5 bg-slate-700 hover:bg-slate-600 rounded text-xs font-bold text-white"
                          >
                            ← Voltar
                          </button>
                          <button
                            onClick={(e) => mudarStatusProjeto(p.id, 'done', e)}
                            className="flex-1 py-1.5 bg-emerald-600 hover:bg-emerald-500 rounded text-xs font-bold text-white"
                          >
                            Concluir →
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              </div>

              {/* Concluído */}
              <div className="bg-slate-900/50 border border-slate-800 rounded-2xl flex flex-col">
                <div className="p-4 border-b border-slate-800 border-t-2 border-t-emerald-500 rounded-t-2xl">
                  <h3 className="font-bold text-emerald-400">
                    ✅ Concluído{' '}
                    <span className="ml-2 bg-slate-800 px-2 py-0.5 rounded text-xs">
                      {listaProjetos.filter((p) => p.status === 'done').length}
                    </span>
                  </h3>
                </div>
                <div className="flex-1 p-4 flex flex-col gap-3">
                  {listaProjetos
                    .filter((p) => p.status === 'done')
                    .map((p) => (
                      <div
                        key={p.id}
                        onClick={() => abrirEdicaoProjeto(p)}
                        className="bg-slate-800/50 border border-slate-800 p-4 rounded-xl cursor-pointer hover:border-emerald-500 transition-all group"
                      >
                        <div className="flex justify-between items-start mb-2">
                          <h4 className="font-bold text-slate-300 text-sm line-through">
                            {p.titulo}
                          </h4>
                          <button
                            onClick={(e) => deletarProjeto(p.id, e)}
                            className="text-slate-500 hover:text-rose-500 opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
                          >
                            ❌
                          </button>
                        </div>
                        <button
                          onClick={(e) => mudarStatusProjeto(p.id, 'doing', e)}
                          className="w-full py-1.5 bg-slate-800 hover:bg-slate-700 rounded text-xs font-bold text-slate-400"
                        >
                          ← Reabrir
                        </button>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TELA: METAS DE ESTUDO */}
        {abaAtual === 'estudos' && (
          <div>
            <header className="flex items-center justify-between mb-8 gap-4">
              <div>
                <h2 className="text-2xl font-bold text-white mb-1">Metas de Estudo</h2>
                <p className="text-sm text-slate-400">
                  Organize os assuntos que você precisa estudar.
                </p>
              </div>
              <button
                onClick={abrirNovoEstudo}
                className="bg-violet-600 hover:bg-violet-700 text-white px-5 py-2.5 rounded-xl font-semibold shadow-md shrink-0"
              >
                + Novo Assunto
              </button>
            </header>

            {listaEstudos.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-16 border-2 border-dashed border-slate-700 rounded-3xl bg-slate-800/30">
                <span className="text-4xl mb-4 opacity-50">🎯</span>
                <h3 className="text-lg font-medium text-slate-300">Nenhuma meta cadastrada</h3>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {listaEstudos.map((e) => {
                  const mat = listaMaterias.find((m) => m.id === e.materiaId);
                  return (
                    <div
                      key={e.id}
                      onClick={() => abrirEdicaoEstudo(e)}
                      className={`relative p-5 rounded-2xl border transition-all cursor-pointer group flex flex-col gap-3 ${
                        e.concluido
                          ? 'bg-slate-800/40 border-slate-800 opacity-60'
                          : 'bg-slate-800 border-slate-700 hover:border-violet-500/50'
                      }`}
                    >
                      <button
                        onClick={(ev) => deletarEstudo(e.id, ev)}
                        className="absolute top-4 right-4 text-slate-500 hover:text-rose-500 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 bg-slate-900 rounded-full p-1 z-10"
                      >
                        ❌
                      </button>
                      <div className="flex items-start gap-4">
                        <button
                          onClick={(ev) => {
                            ev.stopPropagation();
                            toggleConcluido(e.id);
                          }}
                          className={`mt-0.5 flex items-center justify-center min-w-[24px] min-h-[24px] rounded-md border-2 transition-colors hover:scale-105 ${
                            e.concluido
                              ? 'bg-emerald-500 border-emerald-500 text-white'
                              : 'border-slate-500 text-transparent'
                          }`}
                        >
                          {e.concluido ? '✓' : ''}
                        </button>
                        <h3
                          className={`text-base font-bold flex-1 pr-6 ${
                            e.concluido ? 'text-slate-500 line-through' : 'text-white'
                          }`}
                        >
                          {e.assunto}
                        </h3>
                      </div>
                      {e.conteudo && (
                        <div
                          className={`text-sm ml-10 line-clamp-2 ${
                            e.concluido ? 'text-slate-600' : 'text-slate-400'
                          }`}
                          dangerouslySetInnerHTML={{ __html: e.conteudo }}
                        />
                      )}
                      {mat && (
                        <div className="ml-10">
                          <span
                            className={`inline-block px-2.5 py-1 rounded-md text-[10px] font-bold ${
                              e.concluido
                                ? 'bg-slate-800 text-slate-600'
                                : 'bg-violet-500/10 text-violet-400'
                            }`}
                          >
                            {mat.nome}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TELA: COFRE DE CÓDIGOS */}
        {abaAtual === 'snippets' && (
          <div>
            <header className="flex items-center justify-between mb-8 gap-4">
              <div>
                <h2 className="text-2xl font-bold text-white mb-1">Cofre de Códigos</h2>
                <p className="text-sm text-slate-400">
                  Guarde lógicas, comandos e configurações importantes.
                </p>
              </div>
              <button
                onClick={abrirModalNovoSnippet}
                className="bg-violet-600 hover:bg-violet-700 text-white px-5 py-2.5 rounded-xl font-semibold shadow-md shrink-0"
              >
                + Salvar Código
              </button>
            </header>

            {listaSnippets.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-16 border-2 border-dashed border-slate-700 rounded-3xl bg-slate-800/30">
                <span className="text-4xl mb-4 opacity-50">💻</span>
                <h3 className="text-lg font-medium text-slate-300">Cofre vazio</h3>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {listaSnippets.map((s) => {
                  const isExp = snippetsExpandidos.includes(s.id);
                  const mat = listaMaterias.find((m) => m.id === s.materiaId);
                  return (
                    <div
                      key={s.id}
                      className="bg-slate-800 border border-slate-700 rounded-2xl overflow-hidden shadow-sm"
                    >
                      <div
                        onClick={() => toggleSnippet(s.id)}
                        className="bg-slate-800/80 p-4 flex justify-between items-center cursor-pointer hover:bg-slate-700/50 gap-3"
                      >
                        <div className="flex items-center gap-3 overflow-hidden">
                          <span className="text-slate-500 font-bold">{isExp ? '▼' : '▶'}</span>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-700 text-slate-300">
                              {s.linguagem}
                            </span>
                            {mat && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-violet-500/15 text-violet-400">
                                {mat.nome}
                              </span>
                            )}
                            <h3 className="font-bold text-white">{s.titulo}</h3>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              copiarCodigo(s.codigo, s.id);
                            }}
                            className="px-3 py-1.5 bg-slate-700 text-slate-300 hover:bg-slate-600 rounded-lg text-xs sm:text-sm"
                          >
                            {copiadoId === s.id ? '✓ Copiado' : '📋 Copiar'}
                          </button>
                          <button
                            onClick={(e) => abrirEdicaoSnippet(s, e)}
                            className="p-1.5 text-slate-400 hover:text-violet-400"
                            title="Editar código"
                          >
                            ✏️
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              deletarSnippet(s.id);
                            }}
                            className="p-1.5 text-slate-500 hover:text-rose-500"
                            title="Excluir código"
                          >
                            ❌
                          </button>
                        </div>
                      </div>
                      {isExp && (
                        <div className="bg-[#0d1117] p-5 overflow-x-auto border-t border-slate-800">
                          <pre className="font-mono text-sm text-slate-300">
                            <code>{s.codigo}</code>
                          </pre>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TELA: CADERNO DE AULAS */}
        {abaAtual === 'anotacoes' && (
          <div>
            <header className="flex items-center justify-between mb-8 gap-4">
              <div>
                <h2 className="text-2xl font-bold text-white mb-1">Caderno de Aulas</h2>
                <p className="text-sm text-slate-400">Escreva e organize os seus resumos.</p>
              </div>
              <button
                onClick={abrirNovaAnotacao}
                className="bg-violet-600 hover:bg-violet-700 text-white px-5 py-2.5 rounded-xl font-semibold shadow-md shrink-0"
              >
                + Nova Anotação
              </button>
            </header>

            {listaAnotacoes.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-16 border-2 border-dashed border-slate-700 rounded-3xl bg-slate-800/30">
                <span className="text-4xl mb-4 opacity-50">📝</span>
                <h3 className="text-lg font-medium text-slate-300">Nenhum resumo escrito</h3>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {listaAnotacoes.map((a) => {
                  const mat = listaMaterias.find((m) => m.id === a.materiaId);
                  return (
                    <div
                      key={a.id}
                      onClick={() => abrirEdicaoAnotacao(a)}
                      className="bg-slate-800 border border-slate-700 rounded-2xl p-5 cursor-pointer hover:border-violet-500/50 flex flex-col h-64 group relative"
                    >
                      <button
                        onClick={(e) => deletarAnotacao(a.id, e)}
                        className="absolute top-4 right-4 text-slate-500 hover:text-rose-500 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 z-10 bg-slate-800 p-1 rounded-full"
                      >
                        ❌
                      </button>
                      <h3 className="text-lg font-bold text-white mb-1 truncate pr-6">
                        {a.titulo}
                      </h3>
                      <p className="text-[10px] text-slate-500 mb-3">{a.data}</p>
                      <div className="flex-1 overflow-hidden relative">
                        <div
                          className="text-sm text-slate-300 line-clamp-6"
                          dangerouslySetInnerHTML={{ __html: a.texto }}
                        />
                        <div className="absolute bottom-0 left-0 right-0 h-10 bg-gradient-to-t from-slate-800 to-transparent" />
                      </div>
                      {mat && (
                        <div className="mt-4 pt-3 border-t border-slate-700/50">
                          <span className="px-2 py-1 bg-violet-500/10 text-violet-400 rounded-md text-[10px] font-bold">
                            {mat.nome}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      <BuscaRapida
        onIr={(a) => selecionarAba(a as Aba)}
        itens={[
          ...(
            [
              ['dashboard', 'Dashboard'],
              ['financeiro', 'Financeiro'],
              ['redes', 'Minhas Redes'],
              ['materias', 'Disciplinas e Notas'],
              ['estudos', 'Metas de Estudo'],
              ['anotacoes', 'Caderno de Aulas'],
              ['horas', 'Horas Extracurriculares'],
              ['snippets', 'Cofre de Códigos'],
              ['projetos', 'Projetos Pessoais'],
              ['agenda', 'Agenda Semanal'],
              ['rotina', 'Rotina e Hábitos'],
              ['biblioteca', 'Biblioteca'],
              ['saude', 'Saúde e Treino'],
            ] as const
          ).map(([aba, titulo]): ItemBusca => ({ tipo: 'Ir para', titulo, aba })),
          ...listaAnotacoes.map((a): ItemBusca => ({ tipo: 'Anotação', titulo: a.titulo, aba: 'anotacoes' })),
          ...listaSnippets.map((s): ItemBusca => ({ tipo: 'Código', titulo: s.titulo, aba: 'snippets' })),
          ...listaEstudos.map((e): ItemBusca => ({ tipo: 'Meta', titulo: e.assunto, aba: 'estudos' })),
          ...listaProjetos.map((p): ItemBusca => ({ tipo: 'Projeto', titulo: p.titulo, aba: 'projetos' })),
          ...listaMaterias.map((m): ItemBusca => ({ tipo: 'Disciplina', titulo: m.nome, aba: 'materias' })),
          ...saude.treinos
            .filter((t) => !t.arquivado)
            .map((t): ItemBusca => ({ tipo: 'Treino', titulo: t.nome, aba: 'saude' })),
        ]}
      />

      {/* --- MODAIS --- */}

      {/* Modal Redes */}
      {modalRede && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-800 border border-slate-700 w-full max-w-md rounded-2xl p-6 shadow-2xl">
            <h3 className="text-xl font-bold text-white mb-6">Adicionar Link</h3>
            <form onSubmit={salvarRede} className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-2">
                {ATALHOS_REDE.map((a) => (
                  <button
                    key={a.nome}
                    type="button"
                    onClick={() => setInputPlataforma(a.nome)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                      inputPlataforma === a.nome
                        ? 'bg-violet-600 border-violet-600 text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {a.icone} {a.nome}
                  </button>
                ))}
              </div>
              <input
                type="text"
                required
                placeholder="Nome do link (ex: Meu portfólio, Drive da faculdade)"
                value={inputPlataforma}
                onChange={(e) => setInputPlataforma(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-violet-500"
              />
              <input
                type="text"
                placeholder="https://github.com/seu-usuario"
                required
                value={inputUrl}
                onChange={(e) => setInputUrl(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-violet-500"
              />
              <div className="flex justify-end gap-3 mt-2">
                <button
                  type="button"
                  onClick={() => setModalRede(false)}
                  className="px-5 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-700 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 text-sm font-medium bg-violet-600 hover:bg-violet-700 text-white rounded-xl"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Horas */}
      {modalHora && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-800 border border-slate-700 w-full max-w-md rounded-2xl p-6 shadow-2xl">
            <h3 className="text-xl font-bold text-white mb-6">Lançar Certificado</h3>
            <form onSubmit={salvarHora} className="flex flex-col gap-4">
              <input
                type="text"
                placeholder="Nome do Evento / Curso"
                required
                value={inputTituloHora}
                onChange={(e) => setInputTituloHora(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-emerald-500"
              />
              <input
                type="number"
                min="1"
                placeholder="Carga Horária (em horas)"
                required
                value={inputQtdHora}
                onChange={(e) => setInputQtdHora(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-emerald-500"
              />
              <div className="flex justify-end gap-3 mt-2">
                <button
                  type="button"
                  onClick={() => setModalHora(false)}
                  className="px-5 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-700 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 text-sm font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Projetos */}
      {modalProjeto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-800 border border-slate-700 w-full max-w-md rounded-2xl p-6 shadow-2xl">
            <h3 className="text-xl font-bold text-white mb-6">
              {idEditandoProjeto ? 'Editar Projeto' : 'Novo Projeto'}
            </h3>
            <form onSubmit={salvarProjeto} className="flex flex-col gap-4">
              <input
                type="text"
                placeholder="Título do Projeto"
                required
                value={inputTituloProjeto}
                onChange={(e) => setInputTituloProjeto(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-amber-500"
              />
              <select
                value={inputStatusProjeto}
                onChange={(e) =>
                  setInputStatusProjeto(e.target.value as 'todo' | 'doing' | 'done')
                }
                className="bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-amber-500"
              >
                <option value="todo">📅 A Fazer</option>
                <option value="doing">🏃 Em Andamento</option>
                <option value="done">✅ Concluído</option>
              </select>
              <textarea
                placeholder="Descrição (ex: CRUD em TypeScript para...)"
                required
                value={inputDescProjeto}
                onChange={(e) => setInputDescProjeto(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-amber-500 resize-none h-32"
              />
              <div className="flex justify-end gap-3 mt-2">
                <button
                  type="button"
                  onClick={() => setModalProjeto(false)}
                  className="px-5 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-700 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 text-sm font-medium bg-amber-600 hover:bg-amber-500 text-white rounded-xl"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Matéria */}
      {modalMateria && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-800 border border-slate-700 w-full max-w-md rounded-2xl p-6 shadow-2xl">
            <h3 className="text-xl font-bold text-white mb-6">
              {idEditandoMateria ? 'Editar Disciplina' : 'Registrar Disciplina'}
            </h3>
            <form onSubmit={salvarMateria} className="flex flex-col gap-4">
              <input
                type="text"
                placeholder="Nome da Matéria *"
                required
                value={inputNomeMateria}
                onChange={(e) => setInputNomeMateria(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-violet-500"
              />
              <input
                type="text"
                placeholder="Professor"
                value={inputProfessor}
                onChange={(e) => setInputProfessor(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-violet-500"
              />
              <input
                type="number"
                min="1"
                placeholder="Limite de Faltas *"
                required
                value={inputLimiteFaltas}
                onChange={(e) => setInputLimiteFaltas(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-violet-500"
              />
              <div className="flex justify-end gap-3 mt-2">
                <button
                  type="button"
                  onClick={() => setModalMateria(false)}
                  className="px-5 py-2.5 rounded-xl text-sm font-medium text-slate-300 hover:bg-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl text-sm font-medium bg-violet-600 hover:bg-violet-700 text-white"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Snippet */}
      {modalSnippet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-800 border border-slate-700 w-full max-w-3xl rounded-2xl p-6 shadow-2xl flex flex-col max-h-[90vh]">
            <h3 className="text-xl font-bold text-white mb-6">
              {idEditandoSnippet ? 'Editar Código' : 'Salvar Código'}
            </h3>
            <form
              onSubmit={salvarSnippet}
              className="flex flex-col gap-4 flex-1 overflow-y-auto"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <input
                  type="text"
                  placeholder="O que faz este código? *"
                  required
                  value={inputTituloSnippet}
                  onChange={(e) => setInputTituloSnippet(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-violet-500"
                />
                <select
                  required
                  value={inputLingSnippet}
                  onChange={(e) => setInputLingSnippet(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-violet-500"
                >
                  <option>Java</option>
                  <option>C</option>
                  <option>C++ / Arduino</option>
                  <option>TypeScript</option>
                  <option>Python</option>
                  <option>SQL</option>
                  <option>HTML/CSS</option>
                  <option>Outros</option>
                </select>
              </div>
              <select
                value={inputMateriaVinculada}
                onChange={(e) =>
                  setInputMateriaVinculada(
                    e.target.value === '' ? '' : Number(e.target.value)
                  )
                }
                className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-violet-500"
              >
                <option value="">Geral</option>
                {listaMaterias.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nome}
                  </option>
                ))}
              </select>
              <textarea
                required
                value={inputCodigoSnippet}
                onChange={(e) => setInputCodigoSnippet(e.target.value)}
                spellCheck={false}
                className="flex-1 min-h-[200px] w-full bg-[#0d1117] border border-slate-700 rounded-xl p-4 text-slate-300 font-mono text-sm outline-none focus:border-violet-500"
                placeholder="// Cole o código aqui..."
              />
              <div className="flex justify-end gap-3 mt-2">
                <button
                  type="button"
                  onClick={() => setModalSnippet(false)}
                  className="px-5 py-2.5 rounded-xl text-sm font-medium text-slate-300 hover:bg-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl text-sm font-medium bg-violet-600 hover:bg-violet-700 text-white"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Anotação */}
      {modalAnotacao && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-800 border border-slate-700 w-full max-w-5xl rounded-2xl p-6 shadow-2xl flex flex-col h-[90vh]">
            <h3 className="text-xl font-bold text-white mb-6">
              {idEditandoAnotacao ? 'Editar Anotação' : 'Novo Resumo'}
            </h3>
            <form
              onSubmit={salvarAnotacao}
              className="flex flex-col gap-4 flex-1 overflow-hidden"
            >
              <div className="flex flex-col md:flex-row gap-4">
                <input
                  type="text"
                  placeholder="Título da anotação *"
                  required
                  value={inputTituloAnotacao}
                  onChange={(e) => setInputTituloAnotacao(e.target.value)}
                  className="flex-1 bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-violet-500"
                />
                <select
                  value={inputMateriaAnotacao}
                  onChange={(e) =>
                    setInputMateriaAnotacao(
                      e.target.value === '' ? '' : Number(e.target.value)
                    )
                  }
                  className="md:w-64 bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-violet-500"
                >
                  <option value="">Geral</option>
                  {listaMaterias.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nome}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex-1 bg-slate-900 rounded-xl overflow-y-auto border border-slate-700 flex flex-col mt-1">
                <ReactQuill
                  theme="snow"
                  formats={FORMATOS_QUILL}
                  value={inputTextoAnotacao}
                  onChange={setInputTextoAnotacao}
                  className="quill-dark flex-1 flex flex-col"
                  placeholder="Digite suas notas com formatação..."
                />
              </div>
              <div className="flex justify-end gap-3 mt-2">
                <button
                  type="button"
                  onClick={() => setModalAnotacao(false)}
                  className="px-5 py-2.5 rounded-xl text-sm font-medium text-slate-300 hover:bg-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl text-sm font-medium bg-violet-600 hover:bg-violet-700 text-white"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Estudo */}
      {modalEstudo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-800 border border-slate-700 w-full max-w-5xl rounded-2xl p-6 shadow-2xl flex flex-col h-[90vh]">
            <h3 className="text-xl font-bold text-white mb-6">
              {idEditandoEstudo ? 'Editar Meta' : 'Nova Meta'}
            </h3>
            <form
              onSubmit={salvarEstudo}
              className="flex flex-col gap-4 flex-1 overflow-hidden"
            >
              <div className="flex flex-col md:flex-row gap-4">
                <input
                  type="text"
                  placeholder="O que vai estudar? *"
                  required
                  value={inputAssuntoEstudo}
                  onChange={(e) => setInputAssuntoEstudo(e.target.value)}
                  className="flex-1 bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-violet-500"
                />
                <select
                  value={inputMateriaEstudo}
                  onChange={(e) =>
                    setInputMateriaEstudo(
                      e.target.value === '' ? '' : Number(e.target.value)
                    )
                  }
                  className="md:w-64 bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-violet-500"
                >
                  <option value="">Geral</option>
                  {listaMaterias.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nome}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex-1 bg-slate-900 rounded-xl overflow-y-auto border border-slate-700 flex flex-col mt-1">
                <ReactQuill
                  theme="snow"
                  formats={FORMATOS_QUILL}
                  value={inputConteudoEstudo}
                  onChange={setInputConteudoEstudo}
                  className="quill-dark flex-1 flex flex-col"
                  placeholder="Material de apoio, resumos, links..."
                />
              </div>
              <div className="flex justify-end gap-3 mt-2">
                <button
                  type="button"
                  onClick={() => setModalEstudo(false)}
                  className="px-5 py-2.5 rounded-xl text-sm font-medium text-slate-300 hover:bg-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl text-sm font-medium bg-violet-600 hover:bg-violet-700 text-white"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
