# CLAUDIO — central do Claude Code

Aplicativo desktop para Windows que controla o **Claude Code instalado na máquina**, com o seu login e a sua assinatura. Ele organiza projetos, guarda a memória de cada um, escolhe o modelo mais econômico, mede o consumo real e agenda tarefas. Tudo roda localmente: sem hospedagem e sem API paga. Também abre no celular, pela sua rede do Tailscale.

## Requisitos

- Windows 10/11 x64
- [Claude Code](https://docs.claude.com/claude-code) instalado e logado (`claude` no terminal, uma vez)
- Para desenvolver: Node.js 22+ (o app usa o Node embutido no Electron)

## Instalar

Rode `dist\CLAUDIO-Setup-<versão>.exe`. Depois disso, as versões novas chegam por Configurações › Atualizações. O instalador cria atalhos na Área de Trabalho e no Menu Iniciar. Os dados ficam em `%APPDATA%\CLAUDIO` (banco `claudio.db` e pasta `backups`). Desinstalar não apaga esses dados.

## Como usar

1. **Primeira vez**: três passos na tela. Conectar o Claude, escolher a pasta do projeto e fazer o primeiro pedido.
2. **Perguntas**: se o pedido deixa algo importante em aberto, o Claude pergunta antes de construir (até 4 de uma vez, com a opção recomendada marcada). Clique ou use as teclas 1 a 9. Depois da última resposta ele continua sozinho.
3. **Conversa livre**: sempre a primeira da lista de projetos. Serve para falar de qualquer coisa sem escolher pasta: cuidar do PC (desempenho, vírus, o que abre com o Windows), tirar dúvidas, organizar arquivos. O Claude investiga sozinho, mas antes de remover ou mudar algo no sistema mostra o que achou e pergunta. Quando o assunto vira um projeto, aparece "Criar e continuar lá" (projeto novo, com a pasta sugerida ou outra que você escolher) ou "Continuar lá" (projeto existente). O clique leva o resumo da conversa e o Claude já começa no projeto. Pelo menu ⋯ da conversa dá para levar a qualquer projeto.
4. **Continuar**: em Início e em Projetos, cada conversa mostra título, data e situação (Quer sua resposta, Pausada, Parou com erro…). "Continuar esta conversa" retoma a mesma sessão. "Nova conversa" começa do zero, mas com a memória do projeto.
5. **Ilha**: barrinha sempre visível no topo da tela, mesmo com o CLAUDIO na bandeja. Mostra o projeto, o que está rodando e o limite da assinatura. Passe o mouse para abrir os atalhos: continuar, nova conversa, git, trocar projeto, pausar e modo econômico. Arraste para mudar de lugar; solte perto do centro e ela volta. Liga e desliga em Configurações › Ilha no topo.
6. **Robô**: clique nele para fazer carinho, dar café, brincar, marcar um foco de 25 minutos ou criar um lembrete. Mais detalhes abaixo.

| Atalho | Faz |
|---|---|
| Ctrl + K | Trocar de projeto ou abrir uma conversa |
| Ctrl + N | Nova conversa |
| Ctrl + L | Ir para o campo de mensagem |
| Esc | Pausar o Claude |
| 1 a 9 | Responder uma pergunta |
| Ctrl + Shift + F | Modo foco (só a conversa) |
| F1 | Todos os atalhos |

## No celular

O celular abre a mesma interface, com os mesmos projetos e conversas. Dá para responder perguntas, continuar conversas, pedir tarefas novas, autorizar, pausar e acompanhar ao vivo. Configure uma vez em Configurações › Celular:

1. **Tailscale** no PC e no celular, na mesma conta. O CLAUDIO conecta o do PC e deixa ligado mesmo na tela de senha.
2. **Endereço seguro**: um endereço HTTPS que só os aparelhos da sua conta do Tailscale alcançam. Na primeira vez, o Tailscale pede para liberar o HTTPS na conta.
3. **Código QR**: conecta um celular por vez. Abra o link no Chrome, ligue os avisos e coloque na tela inicial.

Os avisos vão para o celular quando você não está mexendo no PC (um minuto parado ou tela bloqueada).

**Ligar o PC de longe** (opcional). Se o PC não responde, o CLAUDIO do celular avisa e mostra o botão "Ligar o PC". O caminho é: botão → Voice Monkey → rotina da Alexa → habilidade SimpleWOL → o Echo manda o sinal pela rede de casa → o PC liga → o CLAUDIO sobe sem janela, ainda na tela de senha. Precisa de:

- PC no cabo de rede, com Wake-on-LAN ligado na BIOS e a opção "ErP" desligada;
- "Preparar o Windows" em Configurações › Celular: desliga a Inicialização Rápida e cria a tarefa "CLAUDIO na tela de senha". A senha da conta é digitada na janela do Windows e fica só no Agendador de Tarefas;
- a Alexa configurada pelo passo a passo da mesma tela.

Quando alguém entra no Windows e abre o CLAUDIO, a janela assume e as conversas em andamento continuam de onde estavam.

No passo da Alexa, basta colar o token do Voice Monkey ou qualquer link dele: o CLAUDIO monta o link de gatilho e acha o gatilho na conta. O celular guarda esse link quando abre o CLAUDIO com o PC ligado.

**Desligar o PC de longe**: no celular, Configurações › Celular › Desligar o PC. O Windows desliga em 15 segundos e fecha os programas abertos sem salvar. As tarefas do Claude param antes e podem ser continuadas quando o PC voltar. Funciona com o CLAUDIO aberto ou na tela de senha.

## O robô

Mora na barra lateral, tem uma página própria (Mais › Robô) e aparece na ilha. Tudo roda no PC, sem IA e sem gastar tokens.

- **Datas do Brasil**: 28 datas com roupa, varal de enfeites, cenário e falas (Natal desde 1º de dezembro, Ano Novo, Carnaval, Páscoa, festas juninas, Dia das Mães e dos Pais, os dez feriados nacionais, Dia do Saci, seu aniversário…). As datas móveis e as estações são calculadas pelo relógio do PC, então valem para qualquer ano. Em dias como Finados ele só informa, sem festa.
- **Acompanha o trabalho**: pose diferente para ler, pesquisar, editar e executar; comemora quando termina, avisa quando o Claude pergunta ou para com erro. A bateria no peito é o que resta do limite de 5 h.
- **Foco e lembretes**: continuam com o app na bandeja. Se o PC estava suspenso na hora, o lembrete chega atrasado, mas chega.
- **Cresce com o uso**: tarefas concluídas, focos e cuidados dão experiência, que libera roupas e cores. Carinho e jogos têm teto diário.
- **Na ilha**: usa a roupa do dia e, quando você está em outro programa, desce num balanço para dar recados. Dá para desligar em Configurações › Robô, junto com as datas, as falas e os sons (que vêm desligados).

## Desenvolver

```bash
npm install            # se o Electron não baixar: node node_modules/electron/install.js
npm start              # abre o app
npm test               # testes da lógica (sem Electron e sem chamar o Claude)
npm run e2e            # teste real com o Claude Code (Haiku, poucos tokens da assinatura)
npm run shots          # perfil isolado + capturas de todas as telas em .shots/capturas
npm run icon           # regenera build/icon.ico e o ícone da bandeja
npm run dist           # gera em %LOCALAPPDATA%\claudio-build e copia o instalador para dist/
                       # (fora da Área de Trabalho para a sincronização/antivírus não travar o build)
```

## Como funciona a integração

Cada pedido abre o Claude Code em modo não interativo (`claude -p --output-format stream-json`), na pasta do projeto ativo. O CLAUDIO lê o stream e mostra as fases: pensando, lendo, editando, executando, perguntando, aguardando autorização e finalizando. Continuar uma conversa usa `--resume` com a mesma sessão.

- **Perguntas**: o Claude escreve `<claudio-pergunta titulo="…">` com uma opção por linha e encerra a execução. O parser do stream esconde a tag, tolera desvios de formato e vira botões. As respostas voltam pela mesma sessão e no mesmo modelo, com a instrução de construir sem perguntar de novo.
- **Pausar e retomar**: a sessão fica guardada ao pausar, em erro ou se o app cair no meio; "Continuar" retoma dela. Se o Claude Code já tiver apagado a sessão, o CLAUDIO recomeça com um resumo local, sem perder o pedido.

- **Autônomo** (padrão): o Claude faz tudo sem perguntar. Só o que não tem volta (force push, `git reset --hard`, `git clean -f`, `rm -rf` na raiz) é negado por regra e cai na autorização abaixo.
- **Autorização**: no modo "Pedir autorização", o que o Claude tentou fazer sem permissão volta em `permission_denials`. O chat mostra cada item. "Permitir e continuar" retoma a mesma sessão com a regra liberada só para aquela tarefa. "Permitir sempre" grava a regra no projeto.
- **Sem cobrança escondida**: `ANTHROPIC_API_KEY` e variáveis de provedores pagos são removidas do ambiente do Claude Code. Se a sessão informar cobrança por chave (`apiKeySource` ≠ `none`), a execução é interrompida.
- **Modelos**: só os apelidos oficiais (`haiku`, `sonnet`, `opus`). A versão real vem do próprio Claude Code. Modelos que a conta recusar são marcados e evitados.

## Onde o CLAUDIO economiza

| Mecanismo | O que faz |
|---|---|
| Modo autônomo | Cada pedido de autorização encerrava a execução e abria outra para continuar (medido: um "suba no GitHub" virou 11 execuções, ~US$ 14 equiv.). No autônomo a tarefa vai do início ao fim numa execução só. |
| Respostas enxutas | O Claude age sem pedir confirmação, não narra cada passo e fecha em até 3 linhas, depois de verificar o que fez (medido na mesma tarefa: Sonnet −19% de saída e resposta de 1 linha; Haiku −25% de saída, −25% de tempo). |
| Perguntas de alinhamento | Só para algo novo com rumo em aberto: até 4 perguntas de uma vez, com a recomendada marcada, respondidas com um clique. Evita construir o errado e as idas e voltas de uma pergunta por vez. |
| Seletor de modelo | Regras locais (sem IA) mandam pedidos simples ao Haiku, alterações ao Sonnet e arquitetura ao Opus, e mostram o motivo da escolha. |
| Seletor ciente do cache | Numa conversa com cache quente, mantém ferramentas e skills, e mantém o modelo só quando trocar sairia mais caro (regravar o contexto no novo modelo contra as chamadas típicas do pedido). Nunca segura uma troca para um modelo mais forte. A escolha manual de modelo vale para a mensagem enviada; depois o automático assume. |
| Conectores MCP desligados | `--strict-mcp-config` por padrão. Os conectores do claude.ai conectam no meio de cada processo `-p` e mudam a lista de ferramentas, o que fazia a 1ª e a 2ª chamada de cada resposta regravarem a conversa inteira (medido: ~49% do consumo de um dia de uso). |
| System prompt igual em todas as conversas | O contexto do projeto vai na primeira mensagem, como o Claude Code faz com o CLAUDE.md, e `--exclude-dynamic-system-prompt-sections` tira os dados da máquina do system prompt. Conversas novas releem do cache o início gravado por outras, até de outros projetos (medido: 1ª resposta do teste real de US$ 0,023 para 0,009). |
| Conversa fria vira sessão nova | Depois de 1 h parada o cache expira. Acima de 40 mil tokens, em vez de regravar tudo, o Claude começa uma sessão nova com resumo local dos pedidos, da última resposta e dos arquivos tocados. |
| Memória automática desligada | O Claude Code não carrega o índice de memórias da pasta (3 a 6 mil tokens por chamada, medido); a memória do projeto vem pelo cérebro. |
| Cérebro por orçamento | Envia só as notas relacionadas ao pedido (busca FTS5), dentro de um limite de tokens. Notas já enviadas na conversa não se repetem. |
| Contexto congelado | Ao continuar, o system prompt e a sessão são os mesmos, para não invalidar o cache. |
| Estrutura local | A árvore do projeto é lida sem IA e entregue ao Claude, que não precisa sair procurando arquivo. |
| Skills sob demanda | Modo "Nenhuma" remove a lista de skills da sessão (medido: ~32 mil → ~16 mil tokens de contexto inicial). Modo "Selecionadas" bloqueia as demais por regra de permissão. |
| Ferramentas por perfil | "Só conversa", "Somente leitura", "Ler e editar", "Desenvolvimento" (padrão: leitura, edição, Bash e web) e "Todas". Cada ferramenta pesa em toda chamada (medido: Bash +3,1 mil tokens, PowerShell +2,6 mil, TodoWrite +2,4 mil). Bash e PowerShell fazem o mesmo trabalho; fica só o Bash, onde o RTK encurta as saídas. A pergunta interativa fica bloqueada: sem terminal ela só travava a tarefa. |
| Atalhos sem IA | Abrir pasta, VS Code, git status, git log, estrutura e "quanto tenho de limite?" saem com 0 tokens (medido: essa pergunta enviada ao Haiku custou US$ 0,15 equiv. e errou). |
| Detector de desperdício | Aponta cache perdido (medido chamada a chamada), leitura repetida, busca duplicada, verificação repetida sem alteração, acesso fora do projeto, contexto inicial grande e conversa longa. |

Toda economia exibida diz a base: **medido** (comparação de execuções reais) ou **estimado** (com a suposição escrita ao lado).

## Dados de consumo: de onde vêm

- **Oficial**: o que o Claude Code informa nas execuções do CLAUDIO: tokens, custo equivalente em API, modelo usado e o evento de limite (estado da janela de 5 h e horário de reinício).
- **Observado local**: transcripts do Claude Code em `~/.claude/projects`, lidos de forma incremental por um worker. Incluem o uso pelo terminal e pelo VS Code.
- **Oficial da conta**: o percentual usado da sessão de 5 h e da semana, o mesmo do painel de uso do Claude. O Claude Code não repassa esse número; o CLAUDIO faz a mesma consulta que o painel, com o login que o Claude Code já guarda neste PC. O token é lido na hora, só vai para `api.anthropic.com` e nunca é gravado. Atualiza a cada 5 minutos e depois de cada tarefa. Dá para desligar em Configurações › Claude Code.
- **Estimado**: equivalente em API de sessões externas e percentual da janela depois de calibrado (só quando a leitura da conta está desligada ou fora do ar).

O Claude Code apaga transcripts com mais de ~30 dias; o CLAUDIO guarda o que já leu.

## Agendador

Roda dentro do app, inclusive minimizado na bandeja (fechar a janela não encerra). Com "Iniciar com o Windows", ele sobe na bandeja ao ligar o PC. Horários perdidos com o app fechado, o PC desligado ou suspenso viram registro "perdida" e notificação. Eles só rodam ao voltar se você escolher "Executar ao abrir". Agendamentos nunca recebem terminal: só leem o projeto, ou também editam arquivos se você liberar.

## Segurança

`contextIsolation`, `sandbox`, sem `nodeIntegration`, CSP restrita e protocolo `app://` próprio. A interface fala com o sistema por uma ponte de canais fechados, e caminhos de pasta só entram por diálogos nativos. O app não guarda senhas nem tokens, e textos de processos passam por um filtro que oculta credenciais. Operações destrutivas pedem confirmação. Há backup diário do banco, restauração, exportação/importação em JSON e recuperação automática se o banco corromper.

**Acesso pelo celular** (desligado até você ligar): o servidor escuta só em `127.0.0.1`; quem traz o celular até ele é o Tailscale, com HTTPS. Cada celular entra por um código de uso único que vence em 10 minutos e recebe um segredo próprio; o PC guarda só o resumo dele. Pedidos de outro site ou pela internet aberta (Funnel) são recusados. O celular não abre programas no PC, não troca executáveis, não restaura dados, não vê credenciais e não mexe na configuração do próprio acesso. Ele **pode** pedir tarefas ao Claude, que alteram arquivos e rodam comandos, e pode desligar o PC: perdeu o celular, desconecte em Configurações › Celular. O conteúdo dos avisos vai cifrado do PC até o celular.

## Estrutura

```
src/main/            processo principal
  core.js            serviços montados uma vez só, para o CLAUDIO com e sem janela
  main.js            janela, bandeja, protocolo app://, ciclo de vida
  island.js          janela da ilha: posição, arrastar, estado enviado à tela
  ipc.js             canais permitidos (validação de entrada)
  db.js              SQLite (node:sqlite), migrações, backup e recuperação
  claude/            cli.js (localizar/ambiente), runner.js (execução), stream.js (parser)
  services/          projects, brain, skills, router, economy, usage, scheduler, notify, settings, backup, local, pet
  workers/           leitura incremental dos transcripts
  remote/            celular: server (porta local), channels (o que ele pode pedir), push (avisos), qr, store,
                     tailscale, windows (tarefa e Wake-on-LAN), service (CLAUDIO sem janela), shift (troca de turno)
src/preload/         ponte segura
src/renderer/        interface (HTML/CSS/JS puro, módulos ES)
  js/views/          uma tela por arquivo
  js/chat/           partes da conversa: perguntas, resposta ao vivo, mensagens prontas
  js/palette.js      busca rápida (Ctrl + K)
  island.html, js/island.js, css/island.css   a ilha
  js/mascot.js       o robô dentro do app: anda, reage, menu, arrastar
  js/remote/, css/remote.css   só no celular: conexão, tela de ligar o PC, avisos e layout
  js/pet/            o que o app e a ilha dividem: desenho (art), corpo (robot), regras (mind) e calendário (dates)
tests/               testes da lógica + streams reais gravados
tools/               ícone e teste real com o Claude Code
```

## Limitações conhecidas

- O percentual da conta vem de uma consulta que o painel do Claude usa mas que não é documentada; se ela mudar, o CLAUDIO volta a mostrar só estado e reinício até ser ajustado.
- Agendamentos dependem do CLAUDIO estar aberto, na bandeja ou rodando na tela de senha.
- Pelo celular não dá para adicionar um projeto novo: a pasta é escolhida no PC.
- Ligar o PC de longe depende de serviços de terceiros (Voice Monkey e SimpleWOL) e do Echo estar online. Depois de uma queda de luz, algumas placas só aceitam o sinal depois de o PC ter sido ligado uma vez.
- A ilha não aparece sobre jogos em tela cheia exclusiva (o Windows não permite).
- Instalador sem assinatura digital: o Windows SmartScreen pode pedir confirmação na primeira execução.
