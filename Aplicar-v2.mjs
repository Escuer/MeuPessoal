// Uso: node aplicar-v2.mjs src/App.tsx
import fs from 'node:fs';

const alvo = process.argv[2] || 'src/App.tsx';
const bruto = fs.readFileSync(alvo, 'utf8');
const crlf = bruto.includes('\r\n');
let src = bruto.replace(/\r\n/g, '\n');

if (src.includes("from './Agenda'")) {
  console.log('A atualização v2 já foi aplicada. Nada a fazer.');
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

// ---------- Imports ----------
trocar(
  'css do quill escuro',
  "import 'react-quill-new/dist/quill.snow.css';\n",
  "import 'react-quill-new/dist/quill.snow.css';\nimport './quill-dark.css';\n"
);
trocar('import Agenda (Extras)', '  Agenda,\n  Rotina,\n', '  Rotina,\n');
trocar(
  'import Saude',
  `import {
  Saude,
  htmlSaude,
  sessoesNaSemana,
  type Modalidade,
  type Sessao,
} from './Saude';
`,
  `import { Agenda } from './Agenda';
import { Saude, htmlSaude, useSaude, resumoSemana } from './Saude';
`
);

// ---------- Constantes: editor, ícones e atalhos de links ----------
trocar(
  'constantes',
  "type CampoNota = 'n1' | 'n2' | 'n3';\n",
  `type CampoNota = 'n1' | 'n2' | 'n3';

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
`
);

// ---------- Hooks ----------
trocar(
  'hooks de saúde',
  `  const [modalidades, salvarModalidades] = useColecao<Modalidade>('modalidades', usuario);
  const [sessoes, salvarSessoes] = useColecao<Sessao>('sessoes', usuario);
`,
  `  const saude = useSaude(usuario);
`
);

// ---------- Word, dashboard, tela e busca ----------
trocar('word', 'html += htmlSaude(modalidades, sessoes);', 'html += htmlSaude(saude);');
trocar('dashboard (contador)', '{sessoesNaSemana(sessoes)}', '{resumoSemana(saude)}');
trocar(
  'tela saúde',
  `        {abaAtual === 'saude' && (
          <Saude
            modalidades={modalidades}
            salvarModalidades={salvarModalidades}
            sessoes={sessoes}
            salvarSessoes={salvarSessoes}
          />
        )}`,
  `        {abaAtual === 'saude' && <Saude dados={saude} />}`
);
trocar(
  'busca (treinos)',
  `          ...modalidades
            .filter((m) => !m.arquivada)
            .map((m): ItemBusca => ({ tipo: 'Treino', titulo: m.nome, aba: 'saude' })),`,
  `          ...saude.treinos
            .filter((t) => !t.arquivado)
            .map((t): ItemBusca => ({ tipo: 'Treino', titulo: t.nome, aba: 'saude' })),`
);

// ---------- Links: atalhos + nome livre ----------
trocar(
  'modal de links',
  `              <select
                value={inputPlataforma}
                onChange={(e) => setInputPlataforma(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded-xl p-3 text-white outline-none focus:border-violet-500"
              >
                <option value="GitHub">GitHub</option>
                <option value="LinkedIn">LinkedIn</option>
                <option value="Portfólio">Portfólio Web</option>
                <option value="Outro">Outro Link</option>
              </select>`,
  `              <div className="flex flex-wrap gap-2">
                {ATALHOS_REDE.map((a) => (
                  <button
                    key={a.nome}
                    type="button"
                    onClick={() => setInputPlataforma(a.nome)}
                    className={\`px-3 py-1.5 rounded-lg text-xs font-semibold border \${
                      inputPlataforma === a.nome
                        ? 'bg-violet-600 border-violet-600 text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                    }\`}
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
              />`
);
trocar(
  'ícone dos links',
  `                        {rede.plataforma === 'GitHub'
                          ? '🐙'
                          : rede.plataforma === 'LinkedIn'
                          ? '💼'
                          : rede.plataforma === 'Portfólio'
                          ? '🌐'
                          : '🔗'}`,
  '                        {iconeRede(rede.plataforma)}'
);

// ---------- Editores de texto escuros ----------
trocar(
  'editor das anotações',
  `              <div className="flex-1 bg-white rounded-xl overflow-y-auto border border-slate-700 text-slate-900 flex flex-col mt-1">
                <ReactQuill
                  theme="snow"
                  value={inputTextoAnotacao}
                  onChange={setInputTextoAnotacao}
                  className="flex-1 flex flex-col"`,
  `              <div className="flex-1 bg-slate-900 rounded-xl overflow-y-auto border border-slate-700 flex flex-col mt-1">
                <ReactQuill
                  theme="snow"
                  formats={FORMATOS_QUILL}
                  value={inputTextoAnotacao}
                  onChange={setInputTextoAnotacao}
                  className="quill-dark flex-1 flex flex-col"`
);
trocar(
  'editor das metas',
  `              <div className="flex-1 bg-white rounded-xl overflow-y-auto border border-slate-700 text-slate-900 flex flex-col mt-1">
                <ReactQuill
                  theme="snow"
                  value={inputConteudoEstudo}
                  onChange={setInputConteudoEstudo}
                  className="flex-1 flex flex-col"`,
  `              <div className="flex-1 bg-slate-900 rounded-xl overflow-y-auto border border-slate-700 flex flex-col mt-1">
                <ReactQuill
                  theme="snow"
                  formats={FORMATOS_QUILL}
                  value={inputConteudoEstudo}
                  onChange={setInputConteudoEstudo}
                  className="quill-dark flex-1 flex flex-col"`
);

if (erros.length) {
  console.error('Nada foi alterado. Alguns trechos não bateram com o seu App.tsx:\n' + erros.join('\n'));
  console.error('\nSe você editou o App.tsx depois de me enviar, me mande a versão atual.');
  process.exit(1);
}

fs.writeFileSync(alvo + '.bak3', bruto);
fs.writeFileSync(alvo, crlf ? src.replace(/\n/g, '\r\n') : src);
console.log(`Pronto! ${alvo} atualizado. Backup em ${alvo}.bak3`);