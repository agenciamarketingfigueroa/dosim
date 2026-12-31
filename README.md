# DoSim Confeitaria - Site Estático (GitHub Pages)

Projeto completo em **HTML, CSS e JavaScript puro** para a DoSim Confeitaria, com foco em:

- Catálogo com preços via `data/precos.json`
- Orçamento via WhatsApp com mensagens prontas
- Visual de confeitaria afetiva: creme, rosa goiabada, verde suave, xadrez e detalhes florais
- Estrutura mobile-first, responsiva e acessível

## Estrutura de arquivos

```text
.
|-- assets/
|   |-- icons/
|   |   `-- favicon.svg
|   `-- img/
|       |-- dosim-banner1920x1080.svg
|       |-- logo-dosim.svg
|       |-- og-1200x630.svg
|       `-- [imagens dos produtos].svg
|-- css/
|   `-- styles.css
|-- data/
|   `-- precos.json
|-- js/
|   |-- contato.js
|   |-- main.js
|   |-- portfolio.js
|   `-- produtos.js
|-- contato.html
|-- corporativo.html
|-- encomendar.html
|-- gramatura.html
|-- index.html
|-- portfolio.html
|-- produtos.html
|-- sazonais.html
|-- 404.html
|-- robots.txt
|-- sitemap.xml
`-- README.md
```

## Identidade visual e coleções

A home e a navegação usam o tema de papel em `css/papel.css`. As vitrines e as páginas de atendimento usam também `css/caderno.css`. A logo é o vetor original em `assets/img/logo-escura-confeitaria.svg`; o desenho da Giaza, o coração no i e o subtítulo permanecem no arquivo original. Nenhuma foto de `assets/img` foi alterada.

O catálogo fica em `/colecoes/`, com seis categorias e 31 temas. As páginas temáticas combinam fotos do acervo da DoSim ou referências de campanha com sugestões de desenhos e links de orçamento com o nome do tema no WhatsApp. A seleção das fotos fica em `scripts/fotos-colecoes.cjs`. Os preços e os prazos são alinhados no atendimento. Páscoa e Dia dos Namorados foram mantidos junto das novas ocasiões.

Para atualizar textos, formas e frases, edite `data/colecoes.json` e execute:

```bash
node scripts/build-collections.cjs
node scripts/check-site.cjs
node --test tests/quiz.test.cjs tests/collections.test.cjs
```

O gerador produz o índice, as categorias, as páginas de tema e suas ilustrações. `colecoes/index.html` é a entrada canônica; `colecoes.html` é uma cópia compatível. Não edite as páginas geradas diretamente. Ao adicionar ou remover temas, atualize também o sitemap. A busca funciona com acentos, múltiplas palavras e frases; sem JavaScript, todas as coleções continuam acessíveis. O site conserva a hospedagem estática existente no GitHub Pages.

## Rodar localmente

Na raiz do projeto, inicie a prévia com Python 3.9 ou superior.

```bash
python3 scripts/previa.py
```

Abra [a prévia local](http://127.0.0.1:5500/). O servidor resolve as URLs sem extensão e serve apenas as páginas, os arquivos de apresentação e os dados públicos usados pelo site. Encerre com Ctrl+C.

As decisões de design, as fotos a substituir, as divergências comerciais e as capturas estão em `docs/_interno/`.

## Publicar no GitHub Pages

1. Faça commit e push dos arquivos para o GitHub.
2. No repositório, abra **Settings > Pages**.
3. Em **Source**, selecione:
   - Branch: `main` (ou sua branch principal)
   - Folder: `/ (root)`
4. Salve e aguarde o GitHub publicar.
5. O domínio de produção é `https://dosim.com.br/`.

## URLs públicas

As URLs como `/corporativo`, `/produtos` e `/contato` têm um `index.html` na pasta correspondente. Um servidor estático pode acrescentar a barra final. As páginas também abrem pelo endereço com extensão, como `/corporativo.html`.

Edite as páginas HTML da raiz e execute `node scripts/build-routes.cjs` para atualizar as entradas das pastas. Para as coleções, use `node scripts/build-collections.cjs`, que já inclui essa etapa. Execute `node scripts/check-site.cjs` para conferir os arquivos e os links nos dois endereços.

## Como trocar as imagens

Substitua imagens mantendo os mesmos nomes de arquivo ou atualize os caminhos no HTML.

Tamanhos recomendados:

- `assets/img/dosim-banner1920x1080.svg` -> **1920x1080**
- `assets/img/og-1200x630.svg` -> **1200x630**
- imagens do portfólio -> preferencialmente **1200x1200**

Formatos recomendados para produção: `.jpg` ou `.webp` (foto) e `.svg` (arte vetorial/logo).

## Como atualizar os preços do catálogo

1. Abra `data/precos.json`.
2. Edite os campos dos itens:
   - `nome`
   - `unidades`
   - `precoVenda`
   - `descricao`
   - `destaque` (`true` ou `false`)
3. Salve o arquivo.
4. Recarregue a página `/produtos` para ver tabela e cards atualizados.

## Triagem de encomendas

A página `/atendimento` apresenta uma pergunta por tela, nesta ordem: categoria; molde (somente logo); sabores com seleção múltipla; quantidade conhecida ou a definir; apresentação; data; nome e observações. Quando a quantidade é conhecida, uma tela adicional pede o número de biscoitos, caixinhas ou o peso total em gramas. O botão **Quero pedir agora** da home e a página `/encomendar` levam ao quiz.

- Interface em `atendimento.html`, `css/quiz.css` e `js/quiz.js`; regras, validação e resumo em `js/quiz-model.js`.
- Categorias: negócios, aniversários, temáticos, presenteáveis e gramatura. Campos de outros caminhos não entram no resumo.
- Não há pergunta de tamanho nem de finalidade de uso. A opção de ajuda nos sabores é exclusiva; os demais sabores permitem múltipla seleção.
- O fluxo não calcula preços, não confirma estoque ou data e não coleta arquivos da logo. Esses detalhes são alinhados no atendimento.
- O cliente pode voltar, revisar, deixar data/quantidade a definir e abrir o resumo no WhatsApp `5531996154698`. O envio da mensagem é confirmado pelo próprio cliente no WhatsApp.
- As respostas ficam apenas na memória da página; não há banco, armazenamento local nem envio automático.
- Verificação das regras: `node --test tests/quiz.test.cjs`.

## Frete calculado no carrinho

Ao escolher **Entrega**, o carrinho calcula uma estimativa pela rota e exige a confirmação do cálculo antes de abrir o pedido no WhatsApp. A regra fica no início de `js/main.js`, em `SHIPPING_RULES`.

- `origin`: coordenada pública de referência para a rota; o endereço interno da DoSim não deve ser incluído no site;
- `priceBands`: faixas provisórias de distância e preço, calibradas com cotações fora do horário de pico;
- `maximumRouteKm`: limite máximo da rota.

Faixas provisórias vigentes:

| Distância da rota | Frete |
| ---: | ---: |
| Até 2 km | R$ 7,00 |
| Até 5 km | R$ 8,00 |
| Até 8 km | R$ 11,00 |
| Até 12 km | R$ 14,00 |
| Até 16 km | R$ 21,50 |
| Até 20 km | R$ 27,00 |

Esses valores devem ser recalibrados depois da coleta em horário de pico. Para usar a origem exata sem expô-la no código público, o cálculo da rota deve ser movido para um serviço privado de backend.

O cálculo é uma estimativa exibida ao cliente e é incluído na mensagem de pedido do WhatsApp.

## Orçamentos

Em `/orcamentos/`, o piso por biscoito é R$ 1,50 para embalagem coletiva, R$ 3,00 para 1 a 29 embalados individualmente e R$ 2,50 a partir de 30 individuais. Os preços de catálogo maiores e os preços manuais acima do piso continuam válidos. A comparação com 30 unidades fica no painel interno. O custo da embalagem vem do insumo selecionado e fica pendente quando faltam dados.

## Controle de pedidos

A página `/pedidos` permite cadastrar manualmente nome do cliente, data e horário opcional de entrega, sabores, quantidades e embalagem. Em cada dia, os pedidos com horário informado aparecem primeiro, em ordem de entrega, no controle e no Modo TV. As opções são Individual, 3x Sim, Sem Embalagem e Outro formato, que exige uma descrição. Pedidos antigos exibem “A definir” para embalagem até a próxima edição. Os pedidos recebem numeração sequencial automática e podem ser editados, concluídos, reabertos ou excluídos.

A equipe entra em `/area-interna` com a conta compartilhada da DoSim. **Manter conectado neste aparelho** permite reabrir o navegador sem digitar a senha. **Sair** encerra a sessão deste aparelho.

Cada pedido com **Valor cobrado** aparece no histórico do caixa. Enquanto estiver a receber, a data de referência é a entrega. No caixa, use **Confirmar pagamento** e informe a data e a forma de pagamento. **Desfazer recebimento** devolve o valor para A receber. O mesmo lançamento passa a contar nas vendas e no saldo pela data do recebimento. Os itens, a embalagem e a data de entrega acompanham o lançamento. **Ver no caixa** e **Abrir pedido** ligam as duas telas. Alterações e exclusões do pedido atualizam o lançamento na mesma transação. Pedidos anteriores ganham esse vínculo ao receberem um valor.

Ao confirmar, a data inicial é a de hoje em Brasília e pode ser editada. Depois de confirmado, **Corrigir data de recebimento** move o lançamento para a data efetiva nos relatórios, preservando valor, forma de pagamento e vínculo. O banco guarda a data anterior, a nova data e o horário da correção em um histórico privado. Para instalar a atualização, reaplique `supabase/pedidos-caixa.sql` no projeto do Supabase antes de publicar o Caixa.

### Modo TV

Em **Controle de pedidos**, abra **Modo TV** para acompanhar as entregas e as massas por sabor. A agenda começa com sete dias, incluindo hoje e os pedidos atrasados em aberto. A tela atualiza os dados a cada minuto enquanto estiver visível. Use **Tela cheia** em navegadores compatíveis.

A previsão usa o sabor informado no pedido. O Controle de pedidos mostra quantas receitas são necessárias para cada sabor do pedido. O Modo TV soma a demanda por sabor no período. Ambas as telas usam o rendimento vendável dos lotes concluídos e comparáveis no Diário. Sabores sem medições ficam pendentes.

### Lembretes no iPhone

No iOS 16.4 ou superior, abra a DoSim pelo ícone da Tela de Início, entre em Pedidos e toque em **Ativar lembretes neste aparelho**. A autorização é individual por instalação. Às 9h de Brasília, os aparelhos inscritos recebem um aviso se houver pedidos em aberto para amanhã. O toque abre a agenda. A entrega depende da conexão e dos ajustes de notificações do iPhone.

O agendamento está em `supabase/lembretes.sql` e o envio em `supabase/functions/lembretes-pedidos/index.ts`. Em uma nova instalação, publique a função com a configuração de `supabase/config.toml`, confira a URL do projeto em `disparar_lembretes` e execute o SQL após `painel.sql`. O envio usa chamadas descartáveis do cron, e a chave privada de assinatura fica no banco. O cron tenta novamente a cada cinco minutos durante a hora das 9. Registra o aceite do serviço de push e remove inscrições expiradas.

## Receitas, Diário de produção, Custos e Precificação

Cada ferramenta tem uma entrada própria na área interna. Em `/receitas/`, registre ingredientes, marcas, quantidades, modo de preparo, pré-aquecimento e temperatura. Em `/diario-de-producao/`, registre o sabor e as medições do lote. O vínculo com o caderninho é opcional e pode ser acrescentado em **Ações → Vincular receita**. O forno começa em 32 minutos por fornada nos novos lotes e o valor pode ser editado ou apagado.

Use **Copiar ingredientes** em uma receita para iniciar uma nova ficha e ajustar as quantidades. Se a ficha nova já estiver aberta, use **Usar ingredientes de outra receita** para acrescentar os itens faltantes e conservar o que já foi preenchido.

O trabalho ativo médio usa a soma dos tempos de preparo, corte e embalagem dos lotes concluídos que têm as três etapas informadas. As médias usam as massas equivalentes ou os biscoitos vendáveis dessa amostra. Use 0 para embalagem quando ela não se aplicar. O forno aparece à parte. Os campos vazios ficam sem informação.

O Diário usa **Salgado** com 3 mm, **Ninho com Nutella** com dois discos de 3 mm por unidade e os demais sabores com 6 mm. Ninho usa a contagem final de recheados vendáveis; sem essa medição, o rendimento fica pendente. As médias usam os vendáveis divididos pelas receitas equivalentes concluídas do mesmo sabor. Lotes históricos com medidas incompatíveis ficam fora da média atual. Os registros antigos de Queijo sem indicação de espessura permanecem no histórico por falta de evidência de 3 mm.

Em `/custos-de-producao/`, **Preços de compra** reúne ingredientes, embalagens e materiais. Registre uma vez o preço e a quantidade comprada de cada insumo. Os parâmetros do gás ficam na mesma ferramenta.

Em `/fornecedores/`, cadastre lojas, contatos e endereços e vincule os insumos existentes. Abra **Ver ficha** em **Custos de produção** para comparar cotações, consultar o histórico e registrar compras. Informe o preço por embalagem e o frete total das embalagens registradas. Na cotação, o frete corresponde à quantidade mínima indicada. A comparação agrupa marca, variante e medida. Cotações vencidas e cotações com frete a confirmar ficam consultáveis no histórico.

Ao registrar uma compra, marque **Atualizar o custo do insumo com esta compra** para aplicar o valor efetivo, incluindo o frete rateado. Uma cotação pode ter foto própria, que fica no armazenamento privado.

Em `/precificacao/`, escolha **Biscoitos**, um sabor cadastrado e a embalagem para consultar os custos por receita, biscoito e pacote. Os ingredientes e o tempo por fornada vêm da ficha técnica. Os preços dos insumos e os parâmetros do gás vêm de Custos de Produção. O Diário fornece o rendimento vendável, o número de fornadas medido e o rateio do pré-aquecimento por sessão. Biscoitos de 6 mm sem lote concluído próprio usam a média ponderada de vendáveis dos demais sabores comparáveis de 6 mm como referência para o custo por unidade. Na ausência de fornadas medidas ou cadastradas, uma fornada por receita é exibida como referência estimada. A consulta identifica os dados pendentes e os custos parciais. As simulações de preço, embalagem e margem ficam na tela.

Os parâmetros do forno partem de 32 minutos e R$ 132 pelo botijão. O custo de gás exige capacidade do botijão em kg e consumo do forno em g/h. O Salgado usa seu próprio tempo medido por fornada.

Guarde cadastros internos no projeto autenticado do Supabase. Use armazenamento privado para fotos internas e mantenha os dados de custo fora do material enviado a clientes.

Depois de salvar a receita, use **Fotos dos ingredientes** para selecionar um ingrediente e anexar sua foto. Em **Unidade**, o caderninho também aceita tampa e scoops de 3 g, 5 g e 15 g. O custo dos scoops usa o peso indicado. A medida em tampas precisa de equivalência conhecida para ser convertida.

Em uma instalação nova, aplique `supabase/painel.sql`, `supabase/atualizacao-recheados.sql`, `supabase/fotos-producao.sql` e `supabase/fornecedores.sql`, nessa ordem. Em uma instalação com o catálogo já existente, aplique `supabase/fornecedores.sql` após a estrutura de Custos de produção para habilitar as compras e cotações. O passo a passo da atualização de recheados está em [Atualização de produção](docs/_interno/atualizacao-producao.md).

Receitas abre como uma galeria com duas colunas no celular, fotos existentes e cartões por sabor. A ficha inclui a finalização separada da massa. A Nutella parte de 7 g por vendável como estimativa editável; medições reais comparáveis do Diário substituem essa referência. O preço pago e o peso do pote são preenchidos pela equipe em Custos. A lista compacta de compras mostra marca, embalagem, último preço, custo por medida e pendências, com foto ampliável. O gás inclui o preaquecimento por sessão e as fornadas; o rateio entre lotes usa o tempo de forno de cada um, sem alterar o indicador de duração por fornada.

## Caixa e controle de vendas

A página `/caixa`, acessível pela área interna, registra vendas e saídas com data, categoria, forma de pagamento e valor. Nas vendas de presenteáveis, informe o produto, o sabor e a quantidade. Nas vendas por gramatura, informe o sabor, o peso da embalagem e a quantidade de pacotes. A aba **Dashboard** mostra vendas, despesas, resultado, ticket médio, produtos e sabores mais vendidos por quantidade, evolução do faturamento e distribuição por forma de pagamento para o mês selecionado ou para todo o período. A tela também permite busca, filtros, edição e exclusão dos lançamentos.

Os dois painéis gravam no PostgreSQL do Supabase. Ao abrir a tela em outro aparelho, ela consulta os dados da mesma conta. **Trazer histórico deste aparelho** incorpora os registros antigos de cada navegador e conserva a cópia local. A importação de JSON também incorpora registros. Identificadores repetidos preservam a versão do banco, e pedidos distintos que tinham o mesmo número recebem números disponíveis. Confira as quantidades e os totais após a migração.

O esquema está em `supabase/painel.sql`. Para reinstalar em outro projeto, execute o SQL pelo editor do Supabase e depois aplique `supabase/pedidos-caixa.sql` para vincular os pedidos ao caixa. Em seguida, crie o usuário da equipe em Authentication e cadastre seu UUID em `dosim_private.equipe(usuario)` como administrador. Preencha `js/painel-config.js` com a URL HTTPS e a chave **publishable** do projeto. A função de acesso exige o UUID autorizado em todas as operações. A senha do usuário e as chaves administrativas ficam fora do site.

## WhatsApp e contatos oficiais no projeto

- WhatsApp: `https://wa.me/5531996154698`
- Instagram: `https://www.instagram.com/dosimconfeitaria/`
- Local exibido: **Contagem - MG**

## Checklist final de publicação

- [ ] Conferir textos e links das páginas
- [ ] Trocar placeholders pelas imagens finais
- [ ] Validar `data/precos.json` com os preços atuais
- [ ] Testar no mobile e desktop
- [ ] Testar formulários de WhatsApp (`encomendar` e `contato`)
- [ ] Verificar metadados SEO (title/description/OG)
- [ ] Publicar no GitHub Pages
- [ ] Testar a URL pública final

### Clientes e moldes

Em **Clientes**, a lista mostra o total de pedidos vinculados (abertos e concluídos), os sabores mais pedidos por quantidade e a data de registro do último pedido. **Abrir cadastro** reúne o histórico e os campos de nome, telefone, data de nascimento, endereço e moldes. Cada pedido do histórico abre sua ficha em Pedidos. No pedido, selecione o cliente cadastrado ou informe um novo. Marque **Pedido personalizado** para escolher uma forminha existente ou escrever outra. A opção **Já temos este molde** guarda a nova forminha na ficha.

Cada pedido concluído conta uma vez para o cliente vinculado. Ao atingir dez pela primeira vez, os aparelhos da equipe inscritos recebem um aviso que abre a ficha. Pedidos antigos podem ser vinculados ao editar. A partir das 9h de Brasília no dia do aniversário, os aparelhos com lembretes ativados recebem um aviso com o nome do cliente e um atalho para o cadastro. Para nascimentos em 29 de fevereiro, o aviso ocorre em 28 de fevereiro nos anos sem dia 29. Para atualizar, publique a função `lembretes-pedidos` e o service worker `pedidos-sw.js`, aplique `supabase/lembretes.sql` e em seguida `supabase/clientes.sql`. Publique a página de clientes com o esquema atualizado.
