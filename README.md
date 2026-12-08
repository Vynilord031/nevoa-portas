# Névoa & Portas v3.0

## Correções da v3.0.2 (sem travadas de verdade + desenhar névoa)
- **Névoa calculada no processador:** em vez de um shader fazendo contas para cada pixel da tela (era isso que travava), a extensão calcula o polígono de visão de cada personagem (até onde as paredes deixam ver) e desenha a névoa e o escuro como formas simples. A placa de vídeo só pinta 3 formas. Arquivos novos: `fogpoly.js` e `polyclip.js` (união de polígonos, MIT). O `world.js` não é mais usado.
- **Escuro com borda suave:** duas camadas (luz forte perto, luz fraca até o raio). O brilho colorido de cada luz continua por cima.
- **Desenhar névoa voltou a funcionar:** enquanto o mestre está com a ferramenta Névoa, as formas ficam à vista; ao trocar de ferramenta elas viram paredes escondidas. O mestre vê as paredes como linhas laranja.
- Modo Exploração: a névoa é refeita a cada quadro pela própria camada do modo.

## Correção da v3.0.1 (Chrome travando)
- **Shader bem menor:** a checagem de paredes aparecia 9 vezes no programa da placa de vídeo (uma por personagem e por luz) e o Chrome travava e fechava. Agora é um laço, com a checagem uma vez só. O resultado na tela é o mesmo.
- **Trava de segurança:** se o navegador fechar logo depois de ligar o efeito, na próxima vez aquele computador avisa e usa o motor clássico nesta versão (não fica travando sem parar).
- Efeito menor (400 células de lado em vez de 1000).

## Novidades da v3.0 (névoa de guerra própria)
- **Névoa e luz próprias, num efeito só:** a extensão não usa mais as luzes e paredes nativas do Owlbear. Um único shader (arquivo novo `world.js`) desenha, em cada computador, a névoa (o que os personagens do jogador não enxergam), o escuro e as luzes coloridas com sombra das paredes, portas fechadas e tokens.
- **Sem travadas:** o efeito fica preso ao personagem principal; o Owlbear passa a posição e o giro dele direto ao shader, então visão e lanterna andam junto em tempo real (arrastando com Mover ou no Modo Exploração).
- **Linha de visão de verdade:** o jogador vê até onde as paredes deixam (cone, olhos fechados e visão no escuro continuam valendo). Tokens que não são dele tapam a visão com o formato do desenho.
- **Escurecer o mapa:** agora é o escuro da extensão (só as luzes iluminam, com a cor delas; azul + vermelho = roxo). O mestre vê o mapa à meia-luz.
- **Migração automática (mestre):** ao abrir a cena, as formas da névoa do Owlbear ficam escondidas (continuam sendo as paredes) e o "preencher com névoa" vira o "Escurecer" da extensão.
- **Motor clássico:** em Ajustes › Avançado › "Motor clássico" volta ao jeito da 2.9 (a extensão mostra as formas da névoa de novo).
- Limites do shader: 64 trechos de parede perto, 6 luzes, 4 tokens tapando, 3 personagens por jogador.

## Novidades da v2.9.6 (sombra com o formato do token)
- **Sombra dos tokens no formato do desenho:** a extensão lê a transparência do PNG de cada token (uma vez) e usa o contorno dele (polígono de até 8 pontos) para projetar a sombra no brilho. Antes todo token virava um círculo "chapado". O próprio token continua aceso. Se a imagem não puder ser lida, volta ao círculo.
- **Sombras no lugar certo:** o brilho não usa mais a "matriz" do Owlbear (na sala real ela deslocava as sombras e criava manchas escuras sem motivo, como a sombra redonda embaixo da lâmpada). Tudo é calculado pelo centro e giro da luz, conferido no Skia.
## Correção da v2.9.5 (a cor parando de verdade na parede)
- **Causa real achada na sua sala:** as paredes eram mandadas ao shader do brilho "coladas" (4 números por parede), mas o shader lê de 2 em 2 paredes com um espaço sobrando. Da 3ª parede em diante, tudo era lido deslocado: as paredes de verdade sumiam e apareciam paredes "fantasmas" em lugares aleatórios (por isso a cor vazava e às vezes fazia um recorte estranho em cunha). Corrigido e conferido no Skia com as paredes reais da sala: a cor fica no corredor e só passa onde a parede acaba.
## Correções da v2.9.4 (cor que vazava pela parede + luz em tempo real)
- **Cor/intensidade do brilho refeita:** testado na sala real, a parede estava na lista do brilho, mas o shader convertia a posição com a matriz do Owlbear num formato errado, e as paredes iam parar no lugar errado (a cor atravessava tudo). Agora o brilho usa o mesmo centro e giro da luz; a matriz do Owlbear só é usada se passar numa conferência. Conferido no Skia (o mesmo motor do Owlbear): a cor para na parede.
- **Modo Exploração:** a lanterna, o brilho, a visão e a máscara do cone agora são movidos pela própria camada do modo, no mesmo quadro do token e da câmera (antes davam uma volta pelo background e chegavam atrasados).
- Toque rápido numa tecla (W/A/S/D) não se perde mais.
- A mira vai aos outros jogadores a cada 50 ms (antes 80 ms).
## Correções da v2.9.3 (Modo Exploração sem trancos)
- A posição só é gravada na cena quando o personagem para (ou a cada 1,5 s andando). Antes gravava 3 vezes por segundo e cada gravação redesenhava tudo em todos os computadores: era isso que dava os trancos.
- As luzes do personagem não "voltam" mais para uma posição velha durante um redesenho (lanterna e visão ficam firmes enquanto anda).
- O brilho colorido pega as paredes do lugar novo enquanto você anda (antes podia vazar pela parede até gravar a posição).
- A câmera fica colada no personagem e é atualizada a cada quadro, sem andar aos pulos.
## Correções da v2.9.2 (Modo Exploração mais rápido)
- O andar (WASD), a mira e a câmera agora rodam direto na tela do jogador, a cada quadro: resposta imediata, sem tecla "presa" e sem o token continuar andando depois de soltar.
- A lanterna, o brilho e a visão do seu personagem acompanham você em tempo real enquanto anda e mira (os outros jogadores veem a mira atualizada também).
- Luzes coloridas agora se somam em vez de se cortarem (azul perto de vermelho fica rosado).
- Arquivos antigos que não eram mais usados foram removidos (ícones e imagens SVG velhas, `fog.js`, `explore-hud.html`, `eyes.html`). Cenas antigas com interruptores em SVG são convertidas para PNG automaticamente pelo mestre.
## Correções da v2.9.1 (Modo Exploração)

- **Escolher o token:** o Owlbear tira a seleção ao trocar de ferramenta, então o modo dizia "selecione" mesmo com o token selecionado. Agora ele guarda a seleção no clique. Se não houver nenhuma, pede para **clicar no token que você quer controlar**. Jogador com um personagem só entra direto.
- **Sem conflito com os atalhos do Owlbear:** enquanto o modo está ligado, uma camada transparente por cima da tela recebe o teclado e o mouse. As letras (W, A, S, D, E, F, R) não disparam mais as ferramentas do Owlbear. A camada também cobre as barras do Owlbear (mais imersão); para sair, Esc ou o botão Sair.
- **Mira certa:** a posição do mouse vem exata da camada, e a extensão confere com o próprio Owlbear como converter tela → mapa. Antes a visão podia apontar para um lugar aleatório.
- **O token não gira mais:** só a lanterna, a visão e o cone seguem o mouse. A direção fica gravada no token e é enviada aos outros jogadores ao vivo.
- **Câmera mais leve:** segue o personagem sem atraso, olha para o canto suavemente e o laço roda a 60 quadros por segundo.
- **Zoom sem tremer:** a rodinha do mouse dá zoom pelo modo (não pelo Owlbear). Zoom e posição vão juntos numa animação só.
- `explore-hud.html` e `eyes.html` não são mais usados (pode apagar do GitHub). Novo: `explore-play.html`.

## Novidades da v2.9 (Modo Exploração)

- **Nova ferramenta 🧭 Modo Exploração** (barra da esquerda, ou atalhos no painel). Antes de entrar aparece um aviso com as teclas, e dá para marcar "não mostrar de novo". Ao entrar, o painel da extensão fecha e uma barrinha discreta mostra as teclas.
  - **W A S D** (ou setas): anda na velocidade de *Ajustes › Modo Exploração* (padrão 1,5 m/s ou 5 ft/s). **Shift** corre o dobro. Esbarra nas paredes e desliza ao longo delas.
  - **Mouse:** o personagem vira para o mouse, e a lanterna e o cone de visão vão junto. A câmera segue o personagem. Com o mouse no canto da tela, ela vai até lá e se afasta um pouco (dá para desligar em Ajustes).
  - **E:** interage com a porta, interruptor ou botão mais perto. Um balão "E Abrir / Fechar / Ligar…" surge suave em cima do que está ao alcance.
  - **F:** liga/desliga a lanterna do personagem.
  - **R:** fecha os olhos (pálpebras animadas, o personagem para e não enxerga) e abre de novo.
  - **Arrastar a porta:** puxa ou empurra com a mão, igual à ferramenta Apontar. A porta ao alcance fica destacada e o cursor vira mãozinha.
  - **Esc:** sai e volta à ferramenta anterior.
- **Mestre:** selecione o token antes de entrar no modo.
- **Correção:** o brilho da lanterna não seguia o ajuste *Direção da lanterna* (a visão e a máscara do cone seguiam). Com o ajuste ligado, os dois cones apontavam para lados diferentes. Agora apontam juntos.
- **Limites:**
  - Extensões não conseguem esconder as barras do próprio Owlbear. Use F11 para tela cheia.
  - Se alguma letra for atalho do Owlbear e trocar de ferramenta, o modo volta sozinho.
- Arquivos novos: `explore.js`, `explore-intro.html`, `explore-hud.html`, `eyes.html`, `walk.svg`. Alterados: todos os `.js` e `.html`, `style.css`, `manifest.json`.

## Novidades da v2.8 (sombras)

- **Brilho colorido não atravessa mais paredes em mapas grandes.** O brilho só conseguia considerar as 64 paredes mais próximas de cada luz. Com muitas salas e portas, as de longe ficavam de fora e a cor vazava por elas. Agora a extensão lança raios a partir da luz e usa só as paredes que a luz "vê" primeiro. Num teste com 936 trechos de parede, os pontos com sombra errada caíram de 5,9% para 0,02%.
- **Tokens fazem sombra na luz colorida:** quem está entre a luz (tocha, lampião, lanterna) e o chão projeta uma sombra atrás de si. O token que carrega a luz não faz sombra nela.
- **Tokens tapam a visão do jogador:** um personagem ou NPC na frente esconde o que está atrás dele. Funciona só na tela de cada jogador (o mestre vendo tudo não é afetado). Tokens com luz acesa não tapam, para a luz deles não ficar presa.

## Novidades da v2.7 (menu mais simples)

- **Painel em 4 abas:**
  - **🏠 Início:** passo a passo com ✔ (escurecer o mapa → paredes → luz → portas → testar), com um botão em cada passo.
  - **🎯 Selecionado:** abre sozinha quando você clica num item ou dá Ctrl+clique numa porta.
  - **⚙️ Ajustes:** o básico na frente, o resto em "Avançado".
  - **❓ Ajuda:** perguntas curtas.
- **Atalhos no Início:**
  - 🚪 Criar porta, 👁️ Ver como jogadores (clique de novo para voltar) e 🧱 Desenhar paredes. Eles já ativam a ferramenta certa.
  - 🔌 Interruptor, 🔘 Botão e 🔗 Ligar.
- **Resumo no topo:** mapa escuro/claro, quantidade de paredes, luzes e portas, e um aviso quando você está "vendo como jogador". Clique no aviso para sair.
- **Objeto comum:** botões grandes "O que este objeto vai ser?":
  - Luz: 🔥 Tocha, 🕯️ Vela, 🏮 Lampião, 🪵 Fogueira, ✨ Mágica e 🔦 Lanterna.
  - Personagem: 👁️ Visão no escuro.
  - Controle: 🔌 Interruptor e 🔘 Botão.
- **Luz e lanterna:**
  - Presets em botões e alcance com barra + número.
  - Cor, brilho, animação e interruptor ficam em "Mais opções".
  - As abas mostram uma bolinha quando a luz está acesa.
- **Porta:**
  - Estilo em 4 botões com ícone e uma frase explicando cada um.
  - Só aparecem as opções que valem para o estilo escolhido (ex.: "ângulo" não aparece na porta que some).
- **Chaves liga/desliga** no lugar das caixinhas, inclusive na lista de jogadores do token. A abertura do cone só aparece com o cone ligado.
- **Tela do jogador:** cartões dos personagens e das portas perto, e dicas curtas de como andar, abrir portas e usar interruptores.

## Correções da v2.6.6

- **Cone de verdade:** com **Só enxerga à frente (cone)**, uma máscara da cor da névoa, presa ao token, cobre tudo fora do cone. Ela anda e gira junto com o token. Assim nenhuma luz (nem as lâmpadas do mapa) aparece atrás ou dos lados. Funciona quando o jogador tem um token em cone.
- **Brilho não atravessa parede:** o brilho colorido das luzes carregadas por tokens agora também faz sombra nas paredes e portas, como já acontecia com as lâmpadas do mapa.

## Novidades da v2.6.5

- **Luz piscando com timer:** em Animação, escolha **Piscar (timer)**. Aparecem **acesa por (s)** e **apagada por (s)**. A luz apaga de verdade, então a sala escurece na névoa também. Funciona na luz e na lanterna. Todas as luzes com os mesmos tempos piscam juntas, e todos os jogadores veem igual.
- **Duração da animação da porta sem limite:** antes o máximo era 5 s; agora vale qualquer valor.

## Correção da v2.6.4 (cone)

- Com o cone ligado, as lâmpadas do mapa não aparecem mais atrás e dos lados do personagem. O anel que mantém o próprio token visível não conta mais como linha de visão.

## Novidades da v2.6.3 (visão em cone)

- No token, aba 🧍 **Jogadores** › **Visão em cone**: marque **Só enxerga à frente (cone)** e ajuste a **Abertura do cone (°)** (10° a 359°).
- Com o cone ligado, o jogador só vê à frente do personagem (topo da imagem); atrás e dos lados fica escuro. A luz do próprio token também vira cone. Gire o token para olhar em volta.
- O alcance continua sendo o "Enxerga no escuro até" e o raio da luz do token.
- O mestre vendo tudo não é limitado; em **Ver como** (jogador ou 👁) o cone aparece.
- Se o cone apontar para o lado errado, use **Direção da lanterna** no menu.

## Novidades da v2.6.2 (mão do Apontar)

- **Porta dupla com a mão:** empurre qualquer uma das folhas e as duas abrem juntas (para dentro ou para fora).
- **Porta deslizante com a mão:** encoste a mão na folha e arraste para o lado; ela corre para dentro da parede. Para fechar, pegue a ponta que ficou para fora e puxe de volta. Mão longe da parede não pega a porta.
- A porta que some continua abrindo só com clique.

## Correção da v2.6.1 (interruptor/botão preto)
- O Owlbear desenha as imagens da mesa com WebGL e não aceita SVG: os interruptores e botões apareciam como um
  quadrado preto. Agora as imagens são PNG (512 px, fundo transparente). Os controles já criados são trocados
  para PNG sozinhos quando o mestre abre a cena, no mesmo tamanho e lugar.

## Novidades da v2.6
- **Selecionar na ferramenta Névoa.** Novo ícone na barra da Névoa do Owlbear (mestre): clique numa porta para
  selecioná-la (o painel abre com o editor dela), numa luz/lâmpada ou num interruptor/botão. Delete apaga a porta
  selecionada, Esc solta. As formas da névoa continuam no modo de seleção do próprio Owlbear.
- **Apagar porta com Shift.** No "Criar porta", segure Shift: a porta sob o cursor fica vermelha; clique apaga.
- **Ver como os jogadores.** Botão 👁 na barra da Névoa (e "Jogadores" em Cena › Ver como): o mestre passa a ver só
  o que os jogadores enxergam — as luzes do mapa viram secundárias e só aparecem onde a visão deles alcança.
  A prévia da névoa do próprio Owlbear não é aberta às extensões; se ela guardar o estado de forma legível, a
  extensão acompanha sozinha, senão use o 👁.
- **Porta dupla:** duas folhas, uma em cada ponta do vão, abrindo juntas para o mesmo lado (abre com clique).
- **Cor em RGB:** luz, lanterna e porta têm seletor de cor com amostra, código hex e barras R, G, B.
- **Aparências de interruptor e botão:** 4 de cada (placa de parede, alavanca, botão giratório, cristal mágico;
  botão redondo, placa de pressão, emergência, pedra rúnica). Ao criar, aparece uma grade para escolher; dá para
  trocar depois na aba Selecionado.

## Novidades da v2.5 (interruptores, botões, estilos de porta)
- **Visão no escuro atualiza na hora.** Mudar a distância (aba 🧍 Jogadores) não fazia efeito: a extensão mandava a
  mudança pelo "fast update" do Owlbear, que só aplica posição/rotação. Agora raio, tipo e cor vão por atualização
  normal; mover o token continua rápido. O token do jogador (criou ou move) também ganha a visão dele.
- **🔌 Interruptores** ligam/desligam um grupo de lâmpadas. **🔘 Botões** abrem/fecham um grupo de portas; porta
  ligada a um botão só abre por ele.
  - Criar: **Cena › Criar interruptor / Criar botão** (objeto top-down no centro da tela) ou selecionar um objeto seu
    › **Virar interruptor / botão**.
  - Grupo: escolha ou crie (＋ Novo grupo) e dê nome na aba Selecionado. A lâmpada escolhe o interruptor na aba 💡 Luz;
    a porta escolhe o botão no editor da porta.
  - **🔗 Linkar** (ferramenta Névoa & Portas): clique no interruptor/botão e depois nas lâmpadas/portas (de novo tira).
    O mestre vê linhas do controle até o que ele controla.
  - Acionar: clique com **Apontar** (ou na ferramenta Portas), ou botão direito › **Acionar**. Jogador precisa estar
    perto (mesma distância das portas) e o mestre confirma. A imagem do controle criado muda ligado/desligado.
- **3 estilos de porta:** gira (padrão, para dentro e fora), **desliza** para o lado (entra na parede) e **some e
  aparece**. Deslizante e "some" abrem com clique (não empurram).

## Novidades da v2.4 (luz do mapa só aparece onde o jogador enxerga)
- **Luz do mapa não revela a sala para o jogador.** Lâmpadas, tochas e qualquer luz sem jogador viram luz
  *secundária* do Owlbear para os jogadores: só aparecem onde a visão do próprio personagem (luz primária) alcança.
  Sala acesa atrás de parede ou porta fechada continua escondida até o jogador olhar pelo vão. O mestre continua vendo tudo.
- **Luz invade o outro cômodo pela porta.** O brilho colorido das luzes do mapa agora respeita paredes e portas:
  a cor escapa só pelo vão da porta aberta e entra no corredor, na forma da abertura. (Brilho de token continua sem
  sombra para não quebrar ao arrastar.)

## Correções da v2.3.1 (jogador não abria porta)
- **Erro no código do jogador corrigido.** A mensagem de "sem personagem" usava um nome que não existia e travava
  a abertura da porta para jogadores. O editor de portas também tinha imports faltando.
- **Jogador agora sempre pede ao mestre** (não tenta gravar na cena). O mestre confere tranca e alcance, grava e
  **responde**: se recusar, o jogador vê o motivo (trancada, longe, sem personagem). Se o mestre não responder em
  4 s, aparece um aviso (mestre fora da cena ou extensão desatualizada no PC dele).
- **Token posto pelo mestre conta como do jogador** depois que o jogador o move (além de tokens criados por ele e
  dos marcados na aba 🧍 Jogadores). Camada Montaria também vale.
- Painel do jogador: o botão Abrir/Fechar das portas próximas voltou a funcionar.

## Correções da v2.3
- **Ponteiro nativo empurra de verdade.** Ao escolher a ferramenta **Apontar** do Owlbear, a extensão liga o modo
  mão dentro dela (o mesmo ponteiro do Owlbear, visto por todos) e insiste se o Owlbear voltar ao modo padrão.
  A mão agora é um corpo: onde ela encosta na folha, a porta gira para longe e fica encostada, dos dois lados,
  mesmo com movimento rápido. Soltando a porta quase no batente, ela fecha. Clique na porta com o ponteiro: abre/fecha.
- **Jogador abre portas.** O personagem do jogador agora vale também se ele é o dono do token no Owlbear (não só
  pela aba 🧍 Jogadores). O jogador sempre avisa o mestre também, caso o Owlbear não deixe o jogador gravar na cena.
  Se o jogador não tiver personagem, aparece um aviso explicando como vincular.
- **Criar porta mostra onde.** No modo *Criar porta*, as bordas da névoa (paredes) aparecem destacadas **por cima**
  da névoa, e um marcador mostra onde a porta vai encaixar. A prévia e o contorno da porta selecionada também
  ficam por cima da névoa.
- **Token selecionado mostra a luz de novo.** Uma porta recém-criada ficava selecionada e escondia o editor de luz
  do token; agora selecionar um token sempre mostra a luz dele.
- Arquivos alterados: **todos os .js e .html**, `manifest.json`. Atualize com `manifest.json?v=261`.

## Novidades da v2.2
- **Portas sem desenho.** As portas agora ficam nos dados da cena, não em desenhos escondidos. As portas antigas
  são convertidas sozinhas quando o mestre abre a cena (o desenho some, a porta continua no lugar e no estado).
- **Mão = ponteiro do Owlbear.** Com a ferramenta **Apontar** do Owlbear (ela já abre no modo mão), arraste:
  - começando **sobre a folha** da porta, você a segura e ela segue a mão;
  - passando a mão **através** da folha, você a empurra.
  A porta se mexe em tempo real para todos e é gravada ao soltar. O ponteiro aparece para todos, como o normal.
  O mesmo vale arrastando com a ferramenta *Névoa & Portas › Portas*.
- **Alcance da mão**: *Cena* › "Distância máxima do personagem…" (m/ft). O ponteiro só mexe em portas se estiver
  a essa distância de um personagem do jogador. O mestre alcança tudo. 0 = sem limite.
- **Colisão**: ao soltar o token, se o caminho atravessa uma parede (borda da névoa) ou a folha de uma porta, ele
  para encostado nela. Porta aberta deixa passar pelo vão. O mestre atravessa. Desligável em *Cena*.
- Portas abrem para **os dois lados** (padrão novo): clicando, abre para o lado oposto ao do personagem.
- **Mestre**: Ctrl+clique numa porta seleciona; o painel (aba *Selecionado*) mostra lado, dobradiça, ângulo,
  trancar e **Apagar porta**. Delete também apaga. Trancada: ninguém empurra.
- Arquivos alterados: **todos os .js e .html**, `manifest.json`. Atualize com `manifest.json?v=230`.

## Correção da v2.1.1

## Correção da v2.1.1
- Ao começar a arrastar um token, o brilho da lanterna/luz encolhia e aparecia um segundo cone. Era a sombra que
  o próprio brilho calculava a partir da posição antiga do token. O brilho agora é só cor e animação, preso ao
  token; quem respeita as paredes é a luz nativa do Owlbear, que acompanha o arrasto.
- Arquivos alterados: **todos os .js e .html**, `manifest.json`. Atualize com `manifest.json?v=220`.

## Novidades da v2.1
- **A luz revela a névoa do Owlbear.** Cada luz/lanterna cria uma luz nativa do Owlbear, presa ao token, que corta
  a névoa. As bordas das formas de névoa viram paredes nativas: a luz não passa delas, só pelo vão das portas abertas.
  Para escurecer o mapa inteiro: painel › *Cena* › **Cobrir o mapa todo com névoa**.
- **Visão por jogador.** No token, aba 🧍 *Jogadores*: marque quem enxerga por ele. Cada jogador só vê a névoa
  revelada pelos **próprios** tokens, mais as luzes do mapa (objetos com luz sem nenhum jogador marcado).
  O jogador sempre vê o próprio token. Novo campo **Enxerga no escuro até (m/ft)** para visão no escuro.
- **Prévia do mestre**: *Cena* › **Ver como** mostra a névoa como um jogador vê (só no computador do mestre).
- *Cena* › **Direção da lanterna**: se o cone apontar para o lado errado, clique para girar de 90 em 90°.
- *Cena* › **Borda da área revelada suave** (ligado) ou nítida.
- Arquivos alterados: **todos os .js e .html**, `manifest.json`. Atualize com `manifest.json?v=210`.

## Novidades da v2.0
- **Sem névoa própria.** A extensão não desenha mais escuridão nem camadas de penumbra: quem esconde o mapa é a
  **névoa do próprio Owlbear**. A extensão só põe as luzes e a lanterna **por cima** dela, com sombra nas paredes.
- **Sombra em tempo real com a ferramenta Mover padrão.** O brilho fica preso ao token e a sombra das paredes é
  calculada na placa de vídeo, a cada quadro, a partir da posição e do giro reais do token. Arrastar ou girar com
  a ferramenta normal do Owlbear atualiza na hora, perto ou longe das paredes.
- **Sem piscar.** Nada é reenviado enquanto nada muda; a tremida/pulso/falha da luz é animada direto na placa de vídeo.
- **A mão ✋ saiu.** Use a ferramenta Mover do Owlbear. A ferramenta da extensão agora tem só dois modos:
  🚪 *Portas* (clique para abrir/fechar, para todos) e 🚪+ *Criar porta* (mestre).
- **Distâncias em m / ft do mapa.** Raio da luz, alcance da lanterna e alcance das portas seguem a escala da grade
  do Owlbear (ex.: 1,5 m ou 5 ft por quadrado). Cenas antigas são convertidas sozinhas.
- Não há mais visão individual por jogador: cada um vê o que a névoa do Owlbear mostra, iluminado pelas luzes.
- Arquivos alterados: **todos os .js e .html**, `manifest.json` e o novo `door-add.svg`.
  Atualize com `manifest.json?v=200`. Não são mais usados (pode apagar do GitHub): `fog.js`, `hand.svg`,
  `rect.svg`, `circle.svg`, `poly.svg`, `wall.svg`.
- O que vem abaixo, das versões antigas, cita a névoa própria, a mão e ferramentas de parede que não existem mais.

## Novidades da v1.4
- **Paredes = névoa do próprio Owlbear.** As ferramentas de parede da extensão saíram. Desenhe as paredes com a
  ferramenta **Névoa** do Owlbear (retângulo, polígono, pincel…): a borda de cada forma de névoa bloqueia visão,
  luz e passagem. As paredes antigas da extensão deixam de valer; na aba *Cena* aparece um botão para apagá-las.
- **Porta só sobre parede**: a ferramenta 🚪 só cria a porta se o clique cair na borda de uma forma de névoa
  do Owlbear. O 2º ponto desliza pela mesma borda e encaixa na grade (Alt = sem grade).
- **Lanterna gira com o token**: girando o token com a ferramenta normal do Owlbear, o brilho da lanterna gira
  junto, na hora. (A névoa segue o novo ângulo ao soltar; com a ✋ tudo é ao vivo.)
- **Mais rápido**: a névoa atualiza ~3x mais rápido (cena de teste com 150 paredes: 244 → 83 ms; com penumbra
  609 → 133 ms). Raios testam só as paredes da sua direção, luzes paradas não são recalculadas e a visão não
  vai além da luz mais distante.
- **Luz com borda suave**: a escuridão cresce aos poucos do centro da luz até a borda (penumbra), em vez de um
  recorte sólido. Desligável na aba *Cena* › "Luz com borda suave (penumbra)".
- Arquivos alterados: **todos os .js e .html**, manifest.json. Atualize com `manifest.json?v=140`.
- O que vem abaixo, das versões antigas, pode citar ferramentas de parede que não existem mais.

## Correção da v1.3.1
- Depois de atualizar, a ferramenta sumia e a névoa/paredes/portas paravam: o navegador, dentro do Owlbear,
  guardava por ~10 min cópias antigas de alguns arquivos e misturava com os novos, e o carregamento quebrava.
  Agora todos os arquivos são carregados com a versão no endereço (`?v=131`), então nunca se misturam.
- Se uma parte falhar (ferramenta, menu), a névoa continua funcionando.
- Arquivos alterados: **todos os .js e .html**, manifest.json, README.md. Atualize com `manifest.json?v=131`.
- Nas próximas versões, troque o `131` em todos os arquivos pelo número novo.

## Novidades da v1.3
- O modo de mover com luz ao vivo agora fica **dentro da ferramenta Mover do próprio Owlbear** (ícone de mão na
  barrinha de modos dela). Quando o jogador escolhe a ferramenta Mover, ela já abre nesse modo.
  O modo normal do Owlbear continua na mesma barra, a um clique. Ajustes na aba *Cena*:
  "Ferramenta Mover dos jogadores já usa luz ao vivo" (ligado) e "Minha ferramenta Mover também" (desligado).
- Limite do Owlbear: o modo de mover padrão dele não avisa as extensões durante o arrasto, só ao soltar.
  Por isso a luz ao vivo, a colisão e as portas de empurrar só funcionam no nosso modo.
- Arquivos alterados: tools.js, shared.js, popover.html, manifest.json. Atualize com `manifest.json?v=13`.

## Novidades da v1.2
- **Arrastar com a ferramenta ✋ (mão)**: o token se move com a luz, a lanterna e a névoa recalculadas
  **durante** o arrasto, para você e para os outros jogadores (a posição vai pela rede ao vivo e é gravada ao soltar).
  Encaixa no centro da célula ao soltar (Alt = solto).
- **Colisão**: tokens dos jogadores não atravessam paredes nem portas fechadas (deslizam ao longo delas).
  O mestre atravessa por padrão; Alt inverte. Os dois ajustes ficam na aba *Cena*.
- **Porta de empurrar**: na porta, "Como abre" › *Empurrar com o token*. A porta gira na hora, na medida em que o
  token empurra, sem animação; fica onde parou. Só abre para o lado escolhido (dentro/fora) e, trancada, vira parede.
  Clique continua abrindo/fechando por completo.
- **Brilho preso ao token**: mesmo arrastando com a ferramenta normal do Owlbear, o brilho acompanha
  (a névoa, nesse caso, só atualiza ao soltar; para tempo real use a ✋).
- **Lanterna**: presets *Lanterna normal* e *Lanterna fraca (falhando)*. A fraca pisca e apaga de vez em quando,
  e quando apaga a névoa escurece de verdade. A animação "Falhando" também existe para luzes comuns.
- Arquivos alterados: core.js, shared.js, background.js, tools.js, editor.js, popover.html, manifest.json.
  Atualize com `manifest.json?v=12`.

Extensão do Owlbear Rodeo feita do zero. **Não usa o Dynamic Fog**: tem névoa de guerra própria, paredes,
portas animadas, luz de personagem e lanterna. Cada jogador enxerga só pelos tokens que o mestre vincular a ele.

## Instalação / atualização (GitHub Pages)
1. Repositório **`nevoa-portas`** na conta `vynilord031`, com Pages ativo na branch `main` (pasta raiz).
2. Envie **todos** os arquivos desta pasta (na v1.1 há arquivos novos: `tools.js`, `editor.js`, `menu.html`,
   `style.css`, `rect.svg`, `circle.svg`, `poly.svg`).
3. No Owlbear: remova o Dynamic Fog e a antiga "Luzes Dinâmicas" da sala.
4. Remova e adicione de novo a extensão com `https://vynilord031.github.io/nevoa-portas/manifest.json?v=11`
   e dê Ctrl+F5.

## Novidades da v1.1
- **Ferramentas de parede como as do Owlbear** (barra da esquerda › Névoa & Portas):
  ✋ mão (portas) · 🧱 linha · ▭ retângulo (arraste) · ◯ círculo/elipse (arraste) · ⬠ polígono · 🚪 porta.
  Shift = quadrado/círculo perfeito · Alt desliga o ímã · Esc cancela.
- **Qualquer desenho do Owlbear vira parede**: retângulo, círculo, triângulo, hexágono, linha, polígono, pincel.
  Botão direito › Névoa & Portas › *Usar como parede*.
- **Porta**: dois cliques **ou arrastar** sobre a parede. O 2º ponto desliza pela parede. Avisa se ficar fora de uma parede.
- **Menu dinâmico**: botão direito em qualquer coisa › *Névoa & Portas* abre o editor ali mesmo, e ele muda
  sozinho conforme o que está selecionado (token: abas Visão / Luz / Lanterna; porta: abrir, trancar, lado,
  dobradiça; parede: visível ou não; objeto comum: botões para virar token, luz ou parede).
  O mesmo editor está na aba *Selecionado* do painel.
- **Visão sem jogadores na sala**: opção "Todos os jogadores" no token, e na aba *Cena* a prévia
  "Token selecionado (testar)" para o mestre ver exatamente o que aquele token enxerga.

## Passo a passo rápido
1. Desenhe as paredes (ferramentas acima ou desenhos do Owlbear + *Usar como parede*).
2. Coloque portas sobre as paredes. Selecione a porta para ajustar: abre para dentro/fora, dobradiça, ângulo, tempo.
3. Botão direito no token › Névoa & Portas › **Token com visão** › marque o jogador (ou "Todos").
4. Luz: aba 💡 (presets tocha, vela, lampião, fogueira, mágica). Lanterna: aba 🔦, na mão esquerda, direita ou centro.
5. Para testar sozinho: painel › Cena › Prévia: **Token selecionado** e selecione o token.

## Portas
- **Jogador**: ferramenta mão › clique na porta, ou no painel em "Portas ao alcance". Só abre destrancada e perto.
- **Mestre**: mão › clique abre/fecha mesmo trancada; Shift+clique tranca; Ctrl+clique seleciona.
- A porta gira suavemente e a visão/luz é recalculada a cada quadro durante o movimento.

## Limitações conhecidas
- Não há memória de áreas exploradas; a borda da névoa é nítida.
- Pedidos de jogador para abrir portas são validados pelo mestre: o mestre precisa estar na sala.
- Triângulo e hexágono do Owlbear como parede usam uma forma aproximada; confira com a prévia.
