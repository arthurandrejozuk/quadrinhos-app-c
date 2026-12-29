# Definição do Projeto — App de Desenho para Quadrinhos

> Documento vivo. Descreve **o que** o app é e **o que** ele precisa fazer. Decisões técnicas ficam na seção "Decisões em aberto" até serem fechadas.

---

## 1. Visão

Um aplicativo de desenho com **interface limpa**, focado na criação de **quadrinhos e HQs**. O usuário desenha em quadros (painéis) que se interligam para formar páginas completas, com um conjunto rico de ferramentas de desenho (lápis, pincéis, borrachas e outras).

O app deve oferecer a mesma experiência de qualidade **no desktop e no celular**, adaptando-se a **qualquer tamanho de tela**.

## 2. Público-alvo

- Quadrinistas e ilustradores (iniciantes a intermediários).
- Pessoas que desenham no celular/tablet com o dedo ou caneta (stylus).
- Pessoas que desenham no desktop com mouse ou mesa digitalizadora.

## 3. Princípios

1. **Interface limpa** — a tela de desenho é a protagonista. Ferramentas aparecem quando necessárias e podem ser recolhidas.
2. **Multiplataforma de verdade** — desktop e celular são igualmente importantes; nenhum é "versão reduzida" do outro.
3. **Responsivo a qualquer tela** — do celular pequeno ao monitor ultrawide, em retrato ou paisagem.
4. **Nada se perde** — redimensionar, reorganizar ou mover quadros nunca deve destruir o desenho.

## 4. Plataformas

| Plataforma | Entrada principal | Observações |
|---|---|---|
| Desktop (Windows, macOS, Linux) | Mouse, teclado, mesa digitalizadora | Atalhos de teclado, painéis laterais |
| Celular (Android, iOS) | Toque, stylus | Gestos (pinça para zoom, dois dedos para desfazer), barras recolhíveis |
| Tablet | Toque, stylus (com pressão) | Layout intermediário entre celular e desktop |

**Requisitos de adaptação:**
- Layout se reorganiza conforme largura/altura disponíveis (breakpoints).
- Suporte a rotação de tela.
- Suporte a **sensibilidade de pressão** e inclinação quando o dispositivo/caneta oferecer.
- Alvos de toque com tamanho adequado no celular.

## 5. Estrutura do conteúdo

```
Projeto (HQ)
└── Página (conjunto de quadros)
    └── Quadro (painel individual)
        └── Camadas
            └── Traços / elementos
```

- **Projeto**: uma HQ completa, com várias páginas.
- **Página**: uma composição de quadros dispostos num layout.
- **Quadro**: um painel individual com sua própria área de desenho.
- **Camadas**: cada quadro possui camadas (ex.: rascunho, arte-final, cor).

## 6. Telas principais

### 6.1 Tela de Quadros Individuais
Visualização e gerenciamento de quadros isolados.
- Lista/grade de todos os quadros do projeto.
- Criar, duplicar, renomear e excluir quadros.
- Abrir um quadro para desenhar (leva à Tela de Criação e Desenho).
- Ver e alterar o tamanho/proporção de cada quadro.

### 6.2 Tela de Página (Conjunção de Quadros)
Montagem da página inteira a partir dos quadros.
- Visualização da página completa com todos os quadros posicionados.
- Escolher layouts prontos (ex.: 2x2, 3 faixas, quadro grande + menores) ou montar livremente.
- Arrastar, redimensionar e reordenar quadros na página.
- Ajustar espaçamento (calhas) entre quadros e margens da página.
- Interligar quadros: definir a **ordem de leitura** e a sequência entre eles.
- Navegar entre páginas do projeto.

### 6.3 Tela de Criação e Desenho
Onde o desenho acontece.
- Área de desenho (canvas) ocupando o máximo possível da tela.
- Barra de ferramentas (lápis, pincéis, borrachas etc.) recolhível.
- Seletor de cor, tamanho, opacidade e demais ajustes da ferramenta.
- Painel de camadas.
- Zoom, rotação e movimentação do canvas.
- Desfazer / refazer.
- Acesso rápido para voltar à Página ou alternar para o quadro anterior/seguinte.

## 7. Ferramentas de desenho

O app deve ter **muitas opções** de ferramentas, cada uma com ajustes próprios.

### 7.1 Lápis
- Grafite (HB, 2B, 6B — variando dureza e textura)
- Lápis de rascunho (azul/não-reprodutível)
- Lápis de cor
- Lapiseira (traço fino e constante)

### 7.2 Canetas e nanquim
- Caneta nanquim (traço fixo)
- Pena (traço variável por pressão — ideal para arte-final)
- Marcador / caneta hidrográfica
- Caneta técnica

### 7.3 Pincéis
- Pincel redondo
- Pincel chato
- Aquarela
- Óleo / tinta acrílica
- Aerógrafo (airbrush)
- Pincéis de textura (giz, carvão, pastel)
- Pincéis de efeito (hachura, retícula, linhas de velocidade)

### 7.4 Borrachas
- Borracha dura (apaga total, borda nítida)
- Borracha macia (apaga com suavidade/opacidade)
- Borracha de traço (apaga o traço inteiro com um toque)
- Borracha de textura
- Borracha por área / seleção

### 7.5 Outras ferramentas
- Balde de tinta (preenchimento)
- Conta-gotas (selecionar cor da tela)
- Formas (linha, retângulo, elipse, polígono)
- Régua e guias de perspectiva
- Seleção (laço, retangular) com mover/transformar
- Balões de fala e caixas de texto
- Retículas (tons de cinza típicos de mangá/HQ)

### 7.6 Ajustes comuns por ferramenta
- Tamanho, opacidade, dureza da borda
- Resposta à pressão (tamanho e/ou opacidade)
- Suavização do traço (estabilizador)
- Salvar presets personalizados

## 8. Tamanho da tela de desenho e redimensionamento

- Ao criar um **quadro** ou **página**, o usuário escolhe o tamanho:
  - Predefinições (ex.: formato americano, mangá, tirinha, A4, quadrado, formatos de redes sociais).
  - Tamanho personalizado (largura × altura, com unidade: px, cm, pol) e resolução (DPI).
- O tamanho pode ser **alterado depois**, com duas opções:
  - **Redimensionar o desenho** — o conteúdo é escalado para caber no novo tamanho.
  - **Redimensionar a área** — o canvas cresce/diminui e o desenho mantém sua escala (com escolha de ancoragem: centro, cantos, bordas).
- Opção de manter a proporção travada.
- Pré-visualização antes de confirmar.
- O redimensionamento deve preservar a qualidade o máximo possível (ver "Decisões em aberto" sobre traços vetoriais vs. raster).

## 9. Funcionalidades gerais

- Salvamento automático.
- Histórico de desfazer/refazer com vários níveis.
- Exportação: PNG, JPG, PDF (página/projeto inteiro); formato próprio para preservar camadas.
- Importação de imagens como referência.
- Modo claro e escuro.

## 10. Requisitos não-funcionais

- **Desempenho**: traço sem atraso perceptível (meta: < 20 ms entre toque e traço na tela).
- **Fluidez**: zoom e movimentação do canvas a 60 fps.
- **Confiabilidade**: nenhuma perda de trabalho em caso de fechamento inesperado.
- **Acessibilidade**: contraste adequado, ícones com rótulos, tamanhos de toque confortáveis.

## 11. Escopo por fases (proposta)

**MVP**
- Tela de Criação e Desenho com lápis, caneta, 2–3 pincéis e 2 borrachas.
- Camadas básicas, desfazer/refazer, zoom.
- Quadros individuais com tamanho escolhido na criação.
- Página com layouts prontos.
- Layout responsivo desktop + celular.
- Salvar/abrir projeto, exportar PNG.

**Fase 2**
- Conjunto completo de ferramentas (seção 7).
- Redimensionamento posterior (desenho e área).
- Layout livre de página e ordem de leitura.
- Balões de fala e texto.
- Exportação PDF.

**Fase 3**
- Presets personalizados de pincel.
- Guias de perspectiva e retículas.
- Sincronização entre dispositivos (nuvem).

## 12. Decisões em aberto

- [ ] **Tecnologia multiplataforma** — uma base de código para desktop e celular? Opções: Flutter, React Native + Skia, Web (PWA) + Tauri/Capacitor, Kotlin Multiplatform.
- [ ] **Motor de desenho** — traços em raster (pixels), vetor, ou híbrido? Impacta diretamente a qualidade do redimensionamento.
- [ ] **Armazenamento** — apenas local ou com nuvem/sincronização?
- [ ] **Formato de arquivo** do projeto.
- [ ] **Modelo de negócio** — gratuito, pago, freemium?
- [ ] **Idiomas** suportados no lançamento.
