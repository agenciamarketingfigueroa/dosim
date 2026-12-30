# Receitas recheadas, compras e sessões do forno

## Instalação no Supabase

No projeto já utilizado pela equipe, execute `supabase/atualizacao-recheados.sql` pelo SQL Editor. O arquivo reúne, numa transação, as versões atuais de `receitas.sql`, `padroes-producao.sql`, `custos-producao.sql`, `sessoes-forno.sql` e `producao.sql`. Exige o `painel.sql` existente. As fotos continuam no armazenamento privado configurado por `fotos-producao.sql`.

O arquivo pode ser reaplicado. Não converte contagens antigas de discos em recheados, não reclassifica os lotes anteriores e não regrava os orçamentos. Acrescenta o padrão de Ninho com Nutella e o insumo Nutella caso ainda não exista. Preço pago, marca e peso líquido continuam pendentes até serem informados pela equipe. Mudanças de compra guardam o cadastro anterior em `dosim_private.insumos_historico`, protegido por RLS.

Para atualizar o arquivo após editar os esquemas de origem, execute `node scripts/build-production-migration.cjs`.

## Uso pela equipe

1. Em Custos, complete a compra da Nutella com preço pago e peso líquido em g ou kg. Anexe a foto real e preencha a marca no mesmo cadastro. A miniatura abre a foto ampliada e oferece acesso à edição. Os insumos sem preço continuam na lista.
2. Abra a receita de Ninho com Nutella pela galeria. A finalização parte da referência editável de 7 g por vendável, identificada como estimativa. As partes por unidade e o insumo podem ser configurados para outras receitas recheadas. A massa crua e seus ingredientes ficam separados do recheio.
3. No Diário, informe discos aproveitáveis, finalizados incluindo perdas e a contagem final vendável. Informe também o recheio real consumido no lote, incluindo desperdícios. Os campos antigos de corte e perdas registram os discos antes da montagem. Deixe os vendáveis vazios enquanto a montagem estiver pendente.
4. Para o gás real, cadastre uma sessão do forno e vincule todos os lotes atendidos. Informe as fornadas equivalentes e o tempo por fornada de cada lote. Use a mesma sessão para fornadas consecutivas; registre os novos ciclos quando o forno for desligado e preaquecido novamente. Com durações diferentes, informe a média real dos minutos por ciclo. O total é a média multiplicada pela quantidade de ciclos.
5. Se o preaquecimento não foi medido, marque a opção de estimativa. A sessão guarda uma cópia do parâmetro de Custos; um parâmetro vazio continua pendente. Na simulação sem sessões, informe quantas receitas equivalentes são atendidas por ciclo para ratear o preaquecimento.

O custo real de cada sessão é rateado proporcionalmente aos minutos de forno dos lotes, inclusive de sabores diferentes. A falta de tempo ou quantidade de fornadas em algum lote da sessão deixa o rateio pendente. As durações de preaquecimento não entram no indicador de minutos por fornada.

O rendimento usa vendáveis por receita equivalente. Cem discos com duas partes permitem até cinquenta montagens; se quarenta e oito forem vendáveis, o rendimento de uma receita é quarenta e oito. Sem contagem final, permanece pendente. Os lotes antigos de Ninho sem montagem ou sem espessura comparável continuam no histórico, fora da nova média. Custos, orçamentos e planejamento compartilham essa regra.

O recheio usa consumo real total dividido pelos vendáveis da amostra comparável, incluindo o consumo dos lotes totalmente perdidos. Essa referência substitui os 7 g iniciais quando existe uma amostra real com vendáveis. O preço do pote é dividido pelo peso líquido, convertido para gramas. Ingredientes da massa, recheio, materiais, gás e embalagem são somados uma única vez. O consumo da finalização nunca entra no peso da massa crua.

## Verificação

`node --test tests/*.test.cjs` cobre rendimentos, custos e planejamento, incluindo 100 discos/48 vendáveis, partes configuráveis, referência provisória, consumo real, perdas totais, rateio entre sabores, novos ciclos e parâmetros pendentes.

`node scripts/check-site.cjs` confere as rotas e referências locais. A galeria foi conferida no navegador em desktop e largura móvel de 464 px, com duas colunas, fotos do acervo e o cartão sem foto. A ficha e a edição dos insumos também foram conferidas com dados locais de demonstração.

Para verificar instalação, gravações, permissões, histórico de compras e reaplicação em PostgreSQL temporário, use uma instalação externa de PGlite: `node scripts/check-production-sql.cjs /caminho/do/pglite`. Essa dependência de teste não é publicada com o site.
