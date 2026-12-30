// Bundle the idempotent production schemas into one Supabase SQL Editor update.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const sources = ['receitas.sql', 'padroes-producao.sql', 'custos-producao.sql', 'sessoes-forno.sql', 'producao.sql'];
function build() {
  const sections = sources.map(file => `-- Fonte: ${file}\n` + fs.readFileSync(path.join(root, 'supabase', file), 'utf8')
    .replace(/\r\n/g, '\n').replace(/^(?:begin;|commit;|notify pgrst, 'reload schema';)\n?/gm, '').trim());
  const sql = `-- Gerado por scripts/build-production-migration.cjs. Não editar diretamente.\n-- Atualiza um projeto com painel.sql já instalado, preservando os cadastros e lotes.\nbegin;\n\n${sections.join('\n\n')}\n\nnotify pgrst, 'reload schema';\ncommit;\n`;
  fs.writeFileSync(path.join(root, 'supabase', 'atualizacao-recheados.sql'), sql);
}
module.exports = {build};
if (require.main === module) build();
