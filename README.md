# Mega-Sena Quadra Max

Aplicação web standalone (HTML, CSS e JavaScript puros, sem dependências externas e pronta para uso offline) para **geração e otimização combinatória de bolões da Mega-Sena**, com foco em cobertura de quadras, controle de repetições, análise probabilística no universo das 60 dezenas e simulação pareada de concursos.

## Principais Recursos

1. **Estratégia e Configuração do Bolão**
   - **Modo Orçamento do Bolão (R$)**: informe o valor total disponível e gere automaticamente a quantidade ideal de jogos de 6 dezenas (usando todas as 60 dezenas ou apenas as do volante).
   - **Estratégias no universo das 60 dezenas**: máximo de combinações únicas sem repetição de quadras (`refBudgetAll60`) e dispersão máxima balanceada (`maxDispersion`).
   - **Estratégias sobre dezenas escolhidas**: cobertura alvo de quadras, blocos por limite de repetições, fechamentos condicionais (4 se 4, 4 se 6) e jogos com dezenas fixas (âncoras).
   - **Filtro Anti-Rateio**: penaliza combinações populares (datas de aniversário, sequências e múltiplos) para reduzir risco de divisão de prêmio.

2. **Volante Inteligente (condicional)**
   - Exibido apenas quando a estratégia selecionada utiliza dezenas escolhidas no volante; ocultado automaticamente nos modos de 60 dezenas.
   - Atalho **Escolha pra mim** para sortear rapidamente `8`, `10`, `12`, `15` ou `18` dezenas.

3. **Análise Estatística e Comparação**
   - Comparação direta com apostas múltiplas de referência (7 a 20 dezenas) no universo real de 60 dezenas, considerando combinações únicas de Sena, Quina e Quadra.
   - Seções expansíveis de **Garantias Condicionais** e **Equilíbrio das Dezenas**.

4. **Jogos Gerados em Blocos de Repetição**
   - Jogos ordenados da menor para a maior repetição de quadras e agrupados por número exato de repetições (`0 repetições`, `1 repetição`, etc.).
   - Seleção independente de blocos com cálculo em tempo real de custo total e valor por participante.
   - Exportação filtrada pelos blocos marcados para **WhatsApp**, **TXT**, **CSV** e **Impressão**.

5. **Simulação de Sorteios e Premiação**
   - Simulação Monte Carlo pareada comparando os jogos gerados contra a aposta de referência no mesmo conjunto de sorteios.
   - Cálculo de premiação baseado nas regras da Caixa (`43,79%` da arrecadação total destinada a prêmios: `40%` Sena, `10%` Quina, `10%` Quadra), incluindo prêmios acumulados de Quina e Quadra ao acertar faixas superiores.

## Como Usar

Basta abrir o arquivo `index.html` diretamente no navegador (não requer servidor, build ou instalação).

Para executar a suíte de testes automatizados (19 testes do motor combinatório), abra `tests.html` no navegador.

## Estrutura do Projeto

- `index.html` — Interface em 5 blocos com navegação fixa.
- `styles.css` — Estilização responsiva e regras de impressão.
- `optimizer.js` — Motor combinatório, cálculo exato de combinações únicas, anti-rateio e simulação Monte Carlo.
- `app.js` — Controle de estado da interface, seleção de blocos e exportações.
- `tests.html` — Testes automatizados do motor combinatório.
