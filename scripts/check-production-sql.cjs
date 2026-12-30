// Run with an external PGlite installation: node scripts/check-production-sql.cjs /path/to/pglite
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const files = ['receitas.sql', 'padroes-producao.sql', 'custos-producao.sql', 'sessoes-forno.sql', 'producao.sql'];

async function check(PGlite) {
  const db = new PGlite();
  try {
    await db.exec(`create schema dosim_private; create schema auth; create role anon; create role authenticated;
      create table dosim_private.equipe(usuario uuid);
      create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
      insert into dosim_private.equipe values(auth.uid());`);
    await db.exec(fs.readFileSync(path.join(root, 'supabase', 'atualizacao-recheados.sql'), 'utf8'));
    const id = '00000000-0000-4000-8000-000000000002';
    const op = '00000000-0000-4000-8000-000000000003';
    const op2 = '00000000-0000-4000-8000-000000000004';
    const lot = '00000000-0000-4000-8000-000000000005';
    const session = '00000000-0000-4000-8000-000000000006';
    const finishing = {partes_por_unidade:2,insumo:'Nutella',gramas_por_unidade:7,estimativa:true};
    const rpc = async (sql, params=[]) => (await db.query(sql, params)).rows[0].dados;
    const recipes = await rpc(`select public.dosim_receitas(receita=>$1,operacao=>$2,nome=>'Ninho com Nutella',finalizacao=>$3::jsonb) dados`, [id,op,JSON.stringify(finishing)]);
    assert.deepEqual(recipes[0].finalizacao, finishing);
    assert.equal(recipes[0].ingredientes.length,0);
    const sessions = await rpc(`select public.dosim_sessoes_forno(sessao=>$1,operacao=>$2,nome=>'Teste',ciclos=>2,preheat_minutes=>15) dados`, [session,op]);
    assert.equal(sessions[0].ciclos,2);
    const assembly = {partes_por_unidade:2,discos:100,finalizados:50,vendaveis:48,recheio_gramas:360};
    const query = `select public.dosim_producao(lote=>$1,operacao=>$2,anterior=>$3,massas=>1,gramas=>500,sabor=>'Ninho com Nutella',
      classificacao_por_sabor=>true,montagem_informada=>true,montagem=>$4::jsonb,gas_informado=>true,gas=>$5::jsonb) dados`;
    const gas = {sessao_id:session,fornadas:1};
    const args = [lot,op,null,JSON.stringify(assembly),JSON.stringify(gas)];
    let lots = await rpc(query,args);
    assert.equal(lots[0].montagem.vendaveis,48);
    assert.equal(lots[0].espessura_mm,3);
    assert.equal(lots[0].gas.sessao_id,session);
    const oldId = '00000000-0000-4000-8000-000000000007';
    await db.query(`insert into dosim_private.producao(id,numero,massas,gramas,biscoitos,perdas,sabor,espessura_mm,versao,data_producao)
      values($1,99,1,500,100,0,'Ninho com Nutella',6,$2,'2026-12-20')`,[oldId,op]);
    const antigos = await rpc(query,[oldId,op2,op,JSON.stringify(assembly),JSON.stringify(gas)]);
    assert.equal(antigos.find(p=>p.id===oldId).espessura_mm,6);
    assert.equal((await rpc(query,args))[0].numero,lots[0].numero);
    await assert.rejects(rpc(query,[lot,op2,op,JSON.stringify({...assembly,finalizados:51}),JSON.stringify(gas)]));
    lots = await rpc(query,[lot,op2,op,JSON.stringify({...assembly,finalizados:null,vendaveis:null}),JSON.stringify(gas)]);
    assert.equal(lots[0].montagem.vendaveis,null);
    lots = await rpc(`select public.dosim_producao(lote=>$1,operacao=>$2,anterior=>$3,fora_das_medias=>true) dados`,[lot,op,op2]);
    assert.equal(lots[0].montagem.discos,100);
    assert.equal(lots[0].gas.sessao_id,session);
    const insumos = await rpc(`select public.dosim_insumos() dados`);
    const nutella = insumos.find(i=>i.nome==='Nutella');
    assert.equal(nutella.preco,null);
    assert.equal(nutella.quantidade,null);
    await rpc(`select public.dosim_insumos(insumo=>$1,anterior=>$2,operacao=>$3,nome=>'Nutella',unidade=>'g',categoria=>'ingrediente',marca=>'Ferrero',quantidade=>650,preco=>40) dados`,[nutella.id,nutella.versao,op]);
    assert.equal((await db.query('select count(*)::int n from dosim_private.insumos_historico')).rows[0].n,1);
    const saved = (await db.query('select to_jsonb(p) dados from dosim_private.producao p')).rows;
    // Reapplying preserves existing rows, versions and prices.
    for (const file of files) await db.exec(fs.readFileSync(path.join(root, 'supabase', file), 'utf8'));
    assert.deepEqual((await db.query('select to_jsonb(p) dados from dosim_private.producao p')).rows,saved);
    assert.equal((await rpc(`select public.dosim_insumos() dados`)).find(i=>i.nome==='Nutella').preco,40);
    await db.exec("set request.jwt.claim.sub = ''");
    await assert.rejects(rpc('select public.dosim_producao() dados'));
    await assert.rejects(rpc('select public.dosim_sessoes_forno() dados'));
    return 'PostgreSQL: installation, replay, validation, pending yield, purchase history, permissions and reapplication passed.';
  } finally { await db.close(); }
}
module.exports = {check};
if (require.main === module) check(require(path.resolve(process.argv[2])).PGlite).then(console.log).catch(error=>{ console.error(error); process.exitCode=1; });
