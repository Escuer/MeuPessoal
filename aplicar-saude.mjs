// Uso: node aplicar-saude.mjs src/App.tsx   (rode DEPOIS do aplicar-extras.mjs)
import fs from 'node:fs';

const alvo = process.argv[2] || 'src/App.tsx';
const bruto = fs.readFileSync(alvo, 'utf8');
const crlf = bruto.includes('\r\n');
let src = bruto.replace(/\r\n/g, '\n');

if (!src.includes("from './Extras'")) {
  console.error('Rode primeiro o aplicar-extras.mjs (o App.tsx ainda não tem as integrações dos Extras).');
  process.exit(1);
}
if (src.includes("from './Saude'")) {
  console.log('O módulo Saúde já está integrado. Nada a fazer.');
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
  "  type ItemBusca,\n} from './Extras';\n",
  `  type ItemBusca,
} from './Extras';
import {
  Saude,
  htmlSaude,
  sessoesNaSemana,
  type Modalidade,
  type Sessao,
} from './Saude';
`
);

// 2. Tipo Aba
trocar('tipo Aba', "  | 'biblioteca';", "  | 'biblioteca'\n  | 'saude';");

// 3. Hooks
trocar(
  'hooks',
  'const [widgetVisivel, alternarWidget] = useWidgets();\n',
  `const [widgetVisivel, alternarWidget] = useWidgets();
  const [modalidades, salvarModalidades] = useColecao<Modalidade>('modalidades', usuario);
  const [sessoes, salvarSessoes] = useColecao<Sessao>('sessoes', usuario);
`
);

// 4. Menu lateral
trocar(
  'menu',
  '            📖 Biblioteca\n          </button>\n',
  `            📖 Biblioteca
          </button>
          <button
            onClick={() => selecionarAba('saude')}
            className={\`flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all font-medium text-sm \${
              abaAtual === 'saude'
                ? 'bg-violet-600/15 text-violet-400'
                : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
            }\`}
          >
            💪 Saúde e Treino
          </button>
`
);

// 5. Tela
trocar(
  'tela',
  "{abaAtual === 'biblioteca' && <Biblioteca usuario={usuario} />}",
  `{abaAtual === 'biblioteca' && <Biblioteca usuario={usuario} />}
        {abaAtual === 'saude' && (
          <Saude
            modalidades={modalidades}
            salvarModalidades={salvarModalidades}
            sessoes={sessoes}
            salvarSessoes={salvarSessoes}
          />
        )}`
);

// 6. Busca rápida
trocar(
  'busca (aba)',
  "['biblioteca', 'Biblioteca'],\n",
  "['biblioteca', 'Biblioteca'],\n              ['saude', 'Saúde e Treino'],\n"
);
trocar(
  'busca (modalidades)',
  "...listaMaterias.map((m): ItemBusca => ({ tipo: 'Disciplina', titulo: m.nome, aba: 'materias' })),",
  `...listaMaterias.map((m): ItemBusca => ({ tipo: 'Disciplina', titulo: m.nome, aba: 'materias' })),
          ...modalidades
            .filter((m) => !m.arquivada)
            .map((m): ItemBusca => ({ tipo: 'Treino', titulo: m.nome, aba: 'saude' })),`
);

// 7. Exportação Word
trocar(
  'word',
  'html += `<h2 style="color: #6d28d9;">🚀 Projetos Kanban</h2><ul>`;',
  'html += htmlSaude(modalidades, sessoes);\n\n    html += `<h2 style="color: #6d28d9;">🚀 Projetos Kanban</h2><ul>`;'
);

// 8. Card no dashboard
trocar(
  'dashboard',
  "<div className={`bg-violet-600/10 border border-violet-500/30 rounded-2xl p-6 ${widgetVisivel('dica') ? '' : 'hidden'}`}>",
  `<div
              className={\`bg-slate-800 border border-slate-700 rounded-2xl p-5 mb-8 flex items-center justify-between gap-4 \${
                widgetVisivel('treino') ? '' : 'hidden'
              }\`}
            >
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-full bg-violet-500/20 flex items-center justify-center text-violet-300 text-xl shrink-0">
                  💪
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-400">Saúde e Treino · esta semana</p>
                  <h3 className="text-2xl font-bold text-white">
                    {sessoesNaSemana(sessoes)} <span className="text-sm text-slate-500">registros</span>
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

            <div className={\`bg-violet-600/10 border border-violet-500/30 rounded-2xl p-6 \${widgetVisivel('dica') ? '' : 'hidden'}\`}>`
);

if (erros.length) {
  console.error('Nada foi alterado. Alguns trechos não bateram:\n' + erros.join('\n'));
  console.error('\nVocê rodou o aplicar-extras.mjs antes? Se editou o App.tsx depois, me mande a versão atual.');
  process.exit(1);
}

fs.writeFileSync(alvo + '.bak2', bruto);
fs.writeFileSync(alvo, crlf ? src.replace(/\n/g, '\r\n') : src);
console.log(`Pronto! ${alvo} atualizado. Backup em ${alvo}.bak2`);