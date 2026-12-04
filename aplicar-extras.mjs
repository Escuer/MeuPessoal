// Uso: node aplicar-extras.mjs src/App.tsx
import fs from 'node:fs';

const alvo = process.argv[2] || 'src/App.tsx';
const bruto = fs.readFileSync(alvo, 'utf8');
const crlf = bruto.includes('\r\n');
let src = bruto.replace(/\r\n/g, '\n');

if (src.includes("from './Extras'")) {
  console.log('O App.tsx já tem as integrações. Nada a fazer.');
  process.exit(0);
}

const erros = [];
function trocar(nome, de, para) {
  const n = src.split(de).length - 1;
  if (n !== 1) {
    erros.push(`- ${nome}: esperava 1 ocorrência, encontrei ${n}`);
    return;
  }
  src = src.replace(de, () => para);
}

// 1. Import
trocar(
  'import',
  "import { auth, db, googleProvider, isFirebaseConfigured } from './firebase';\n",
  `import { auth, db, googleProvider, isFirebaseConfigured } from './firebase';
import {
  Agenda,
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
`
);

// 2. Tipo Aba
trocar(
  'tipo Aba',
  "  | 'snippets'\n  | 'projetos';",
  "  | 'snippets'\n  | 'projetos'\n  | 'agenda'\n  | 'rotina'\n  | 'biblioteca';"
);

// 3. Hooks
trocar(
  'hooks',
  'const inputImportJsonRef = useRef<HTMLInputElement | null>(null);\n',
  `const inputImportJsonRef = useRef<HTMLInputElement | null>(null);

  // Módulos extras (agenda, rotina, biblioteca...) e widgets do dashboard
  const [focos, setFocos] = useColecao<Foco>('focos', usuario);
  const [widgetVisivel, alternarWidget] = useWidgets();
`
);

// 4. Registrar ciclo de foco no Pomodoro
trocar(
  'pomodoro',
  "      if (modoPomodoro === 'foco') {\n        setModoPomodoro('pausa');",
  `      if (modoPomodoro === 'foco') {
        setFocos([...focos, { id: Date.now(), data: hojeLocal() }]);
        setModoPomodoro('pausa');`
);

// 5. Menu lateral
const btn = (aba, rotulo) => `          <button
            onClick={() => selecionarAba('${aba}')}
            className={\`flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all font-medium text-sm \${
              abaAtual === '${aba}'
                ? 'bg-violet-600/15 text-violet-400'
                : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
            }\`}
          >
            ${rotulo}
          </button>
`;
const ancoraMenu = `          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 mt-4">
            Desenvolvimento
          </span>
`;
trocar(
  'menu lateral',
  ancoraMenu,
  `          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 mt-4">
            Organização
          </span>
${btn('agenda', '📅 Agenda Semanal')}${btn('rotina', '✅ Rotina e Hábitos')}${btn('biblioteca', '📖 Biblioteca')}
${ancoraMenu}`
);

// 6. Dashboard: painel de widgets
trocar(
  'dashboard header',
  `                Resumo da sua rotina acadêmica, financeira e de projetos.
              </p>
            </header>
`,
  `                Resumo da sua rotina acadêmica, financeira e de projetos.
              </p>
            </header>

            <PainelWidgets visivel={widgetVisivel} alternar={alternarWidget} />
`
);

const cards = [
  ['saldo', 'emerald'],
  ['metas', 'blue'],
  ['faltas', 'rose'],
  ['horas', 'cyan'],
  ['projetos', 'amber'],
];
for (const [id, cor] of cards) {
  const resto = `>
                <div className="flex items-center gap-3.5 mb-4">
                  <div className="w-11 h-11 rounded-full bg-${cor}-500/20`;
  trocar(
    `card ${id}`,
    `<div className="bg-slate-800 border border-slate-700 rounded-2xl p-5 shadow-sm"${resto}`,
    `<div className={\`bg-slate-800 border border-slate-700 rounded-2xl p-5 shadow-sm \${widgetVisivel('${id}') ? '' : 'hidden'}\`}${resto}`
  );
}
trocar(
  'card dica',
  '<div className="bg-violet-600/10 border border-violet-500/30 rounded-2xl p-6">',
  "<div className={`bg-violet-600/10 border border-violet-500/30 rounded-2xl p-6 ${widgetVisivel('dica') ? '' : 'hidden'}`}>"
);

// 7. Financeiro + extras
trocar(
  'financeiro (abertura)',
  "{abaAtual === 'financeiro' && (\n          <Financeiro\n",
  "{abaAtual === 'financeiro' && (\n          <>\n          <Financeiro\n"
);
trocar(
  'financeiro (fechamento)',
  "            onSalvarOrcamentos={(n) => salvarColecao('orcamentos', setListaOrcamentos, n)}\n          />\n        )}",
  "            onSalvarOrcamentos={(n) => salvarColecao('orcamentos', setListaOrcamentos, n)}\n          />\n          <FinanceiroExtras usuario={usuario} />\n          </>\n        )}"
);

// 8. Novas telas
trocar(
  'novas telas',
  '        {/* TELA: REDES SOCIAIS */}',
  `        {/* TELAS EXTRAS */}
        {abaAtual === 'agenda' && <Agenda usuario={usuario} />}
        {abaAtual === 'rotina' && <Rotina usuario={usuario} focos={focos} />}
        {abaAtual === 'biblioteca' && <Biblioteca usuario={usuario} />}

        {/* TELA: REDES SOCIAIS */}`
);

// 9. Simulador de média
trocar(
  'simulador',
  "            )}\n          </div>\n        )}\n\n        {/* TELA: HORAS COMPLEMENTARES */}",
  "            )}\n\n            <SimuladorMedia materias={listaMaterias} />\n          </div>\n        )}\n\n        {/* TELA: HORAS COMPLEMENTARES */}"
);

// 10. Busca rápida
trocar(
  'busca rápida',
  '      {/* --- MODAIS --- */}',
  `      <BuscaRapida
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
            ] as const
          ).map(([aba, titulo]): ItemBusca => ({ tipo: 'Ir para', titulo, aba })),
          ...listaAnotacoes.map((a): ItemBusca => ({ tipo: 'Anotação', titulo: a.titulo, aba: 'anotacoes' })),
          ...listaSnippets.map((s): ItemBusca => ({ tipo: 'Código', titulo: s.titulo, aba: 'snippets' })),
          ...listaEstudos.map((e): ItemBusca => ({ tipo: 'Meta', titulo: e.assunto, aba: 'estudos' })),
          ...listaProjetos.map((p): ItemBusca => ({ tipo: 'Projeto', titulo: p.titulo, aba: 'projetos' })),
          ...listaMaterias.map((m): ItemBusca => ({ tipo: 'Disciplina', titulo: m.nome, aba: 'materias' })),
        ]}
      />

      {/* --- MODAIS --- */}`
);

// 11. Backup JSON
trocar(
  'backup (exportar)',
  "      orcamentos: listaOrcamentos,\n    };\n    const blob = new Blob([JSON.stringify(pacote, null, 2)], {",
  "      orcamentos: listaOrcamentos,\n      extras: coletarExtras(),\n    };\n    const blob = new Blob([JSON.stringify(pacote, null, 2)], {"
);
trocar(
  'backup (restaurar)',
  "        alert('Backup restaurado com sucesso!');",
  "        if (dados.extras) restaurarExtras(dados.extras);\n        alert('Backup restaurado com sucesso!');"
);

if (erros.length) {
  console.error('Nada foi alterado. Alguns trechos não bateram com o seu App.tsx:\n' + erros.join('\n'));
  console.error('\nSe você editou o App.tsx depois de me enviar, me mande a versão atual.');
  process.exit(1);
}

fs.writeFileSync(alvo + '.bak', bruto);
fs.writeFileSync(alvo, crlf ? src.replace(/\n/g, '\r\n') : src);
console.log(`Pronto! ${alvo} atualizado. Backup em ${alvo}.bak`);