(function () {
  'use strict';

  var Opt = window.MegaSenaOptimizer;
  var INITIAL_NUMBERS = [3, 7, 12, 18, 22, 27, 33, 38, 42, 47, 53, 58];
  var MAX_UI_GAMES = 500;

  var state = {
    selectedNumbers: INITIAL_NUMBERS.slice(),
    k: 6,
    refNumbers: 8,
    mode: 'maxQuadra', // 'maxQuadra' | 'budgetMode' | 'maxDispersion' | 'fixedAnchors' | 'maxRepBlocks' | 'refBudgetAll60' | 'cover4if6' | 'cover4if4'
    numGames: 28,
    budgetAmount: 168,
    budgetAll60: true,
    maxRep: 0,
    all60MaxRep: 0,
    dispersionAll60: true,
    fixedAnchors: [3, 7],
    antiRateio: false,
    matchedCappedEquiv: 0,
    selectedBlockIds: new Set(),
    people: 8,
    unitPrice: 6.0,
    totalRevenue: 50000000,
    simContests: 10000,
    simRunCounter: 1,
    tickets: [], // array of actual 1..60 number arrays
    lastGeneratedNumbers: [],
    lastIndexTickets: [],
    lastGeneratedK: 6,
    lastOrdering: null,
    lastMetrics: null,
    lastElapsedMs: 0,
    lastResultMeta: null,
    drawnNumbers: [],
    lastSeedCounter: 1
  };

  // DOM helpers
  function $(id) {
    return document.getElementById(id);
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function formatBRL(val) {
    return val.toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL'
    });
  }

  function formatInt(val) {
    if (!Number.isFinite(val)) return '∞';
    return Math.round(val).toLocaleString('pt-BR');
  }

  function formatPct(p) {
    var pct = p * 100;
    if (pct >= 99.9999) return '100%';
    if (pct >= 10) return pct.toFixed(1).replace('.', ',') + '%';
    if (pct >= 1) return pct.toFixed(2).replace('.', ',') + '%';
    return pct.toFixed(2).replace('.', ',') + '%';
  }

  function formatRoiPct(ratio) {
    var pct = ratio * 100;
    return pct.toFixed(1).replace('.', ',') + '%';
  }

  function formatRatio(r) {
    if (!Number.isFinite(r)) return '—';
    return r.toFixed(2).replace('.', ',') + '×';
  }

  function parseNumberList(text) {
    var matches = String(text || '').match(/\d+/g);
    if (!matches) return [];
    var seen = new Set();
    var out = [];
    for (var i = 0; i < matches.length; i++) {
      var n = parseInt(matches[i], 10);
      if (n >= 1 && n <= 60 && !seen.has(n)) {
        seen.add(n);
        out.push(n);
      }
    }
    return out.sort(function (a, b) {
      return a - b;
    });
  }

  function getMatchingRefGamesCount(k, refN) {
    var comb6 = Opt.C[refN][6];
    return k === 6 ? comb6 : Math.floor(comb6 / 7);
  }

  function populateRefSelect() {
    var sel = $('ref-numbers-select');
    sel.innerHTML = '';
    for (var m = 7; m <= 20; m++) {
      var stats = Opt.getBaselineStats(m, state.unitPrice);
      var opt = document.createElement('option');
      opt.value = String(m);
      opt.textContent =
        m +
        ' números (' +
        formatBRL(stats.cost) +
        ') — ' +
        formatInt(stats.comb6) +
        ' comb.';
      sel.appendChild(opt);
    }
    sel.value = String(state.refNumbers);
  }

  function buildVolante() {
    var grid = $('volante-grid');
    grid.innerHTML = '';
    for (var n = 1; n <= 60; n++) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ball-btn';
      btn.textContent = pad2(n);
      btn.dataset.num = String(n);
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', onBallClick);
      grid.appendChild(btn);
    }
  }

  function onBallClick(e) {
    var num = parseInt(e.currentTarget.dataset.num, 10);
    var idx = state.selectedNumbers.indexOf(num);
    if (idx === -1) {
      state.selectedNumbers.push(num);
      state.selectedNumbers.sort(function (a, b) {
        return a - b;
      });
    } else {
      state.selectedNumbers.splice(idx, 1);
    }
    updateSelectionUI();
    updateConfigUI();
  }

  function updateSelectionUI() {
    var set = new Set(state.selectedNumbers);
    var buttons = $('volante-grid').querySelectorAll('.ball-btn');
    for (var i = 0; i < buttons.length; i++) {
      var n = parseInt(buttons[i].dataset.num, 10);
      var isSel = set.has(n);
      buttons[i].classList.toggle('selected', isSel);
      buttons[i].setAttribute('aria-pressed', isSel ? 'true' : 'false');
    }

    var count = state.selectedNumbers.length;
    $('selected-count-badge').textContent =
      count === 1 ? '1 selecionada' : count + ' selecionadas';

    $('selected-preview').textContent =
      count > 0
        ? 'Selecionadas: ' + state.selectedNumbers.map(pad2).join(', ')
        : 'Nenhuma dezena selecionada ainda.';
  }

  function updateConfigUI() {
    var v = state.selectedNumbers.length;
    var k = state.k;
    var unitPrice = state.unitPrice;
    var ticketPrice = (k === 6 ? 1 : 7) * unitPrice;
    var baselineStats = Opt.getBaselineStats(state.refNumbers, unitPrice);
    var baselinePrice = baselineStats.cost;

    $('price-k6-label').textContent = '(' + formatBRL(unitPrice) + ')';
    $('price-k7-label').textContent = '(' + formatBRL(7 * unitPrice) + ')';
    $('header-ref-n').textContent = String(state.refNumbers);
    $('header-baseline-price').textContent = formatBRL(baselinePrice);
    $('banner-ref-n').textContent = String(state.refNumbers);
    $('banner-price').textContent = formatBRL(baselinePrice);
    $('match-ref-n').textContent = String(state.refNumbers);
    $('match-8-price').textContent = formatBRL(baselinePrice);

    $('btn-k-6').classList.toggle('active', k === 6);
    $('btn-k-7').classList.toggle('active', k === 7);

    var isMaxMode = state.mode === 'maxQuadra';
    var isBudgetMode = state.mode === 'budgetMode';
    var isDispMode = state.mode === 'maxDispersion';
    var isFixedMode = state.mode === 'fixedAnchors';
    var isMaxRepMode = state.mode === 'maxRepBlocks';
    var isAll60Mode = state.mode === 'refBudgetAll60';
    var usesNumGames = isMaxMode || isDispMode || isFixedMode;
    var usesAll60 =
      isAll60Mode ||
      (isDispMode && state.dispersionAll60) ||
      (isBudgetMode && state.budgetAll60);

    // Conditionally hide volante when strategy uses all 60 numbers
    $('volante-card').classList.toggle('hidden', usesAll60);
    $('top-grid').classList.toggle('single-col', usesAll60);
    $('mode-all60-badge').classList.toggle('hidden', !usesAll60);

    $('num-games-group').classList.toggle('hidden', !usesNumGames);
    $('budget-group').classList.toggle('hidden', !isBudgetMode);
    $('dispersion-group').classList.toggle('hidden', !isDispMode);
    $('fixed-anchors-group').classList.toggle('hidden', !isFixedMode);
    $('max-rep-group').classList.toggle('hidden', !isMaxRepMode);
    $('ref-all60-group').classList.toggle('hidden', !isAll60Mode);
    $('covering-info-box').classList.toggle(
      'hidden',
      usesNumGames || isBudgetMode || isMaxRepMode || isAll60Mode
    );

    if (state.mode === 'maxQuadra') {
      $('mode-description').textContent =
        'Distribui suas dezenas em exatamente N jogos para cobrir o maior número possível de combinações de 4 dezenas.';
    } else if (state.mode === 'budgetMode') {
      $('mode-description').textContent =
        'Informe quanto o bolão arrecadou em R$ e o gerador calcula automaticamente quantos jogos cabem no orçamento com dispersão máxima.';
    } else if (state.mode === 'maxDispersion') {
      $('mode-description').textContent =
        'Minimiza repetições de quadras, triplas e duplas simultaneamente para levar a chance de premiação ao teto matemático do orçamento.';
    } else if (state.mode === 'fixedAnchors') {
      $('mode-description').textContent =
        'Trava de 1 a 3 dezenas fixas em todos os jogos e rotaciona as demais dezenas com o mínimo de repetição de quadras.';
    } else if (state.mode === 'maxRepBlocks') {
      $('mode-description').textContent =
        'Gera todos os jogos possíveis com suas dezenas respeitando o limite de repetições de quadras por jogo (ex.: apenas bloco de 0 repetições, ou até 1 repetição), revelando o valor exato da aposta correspondente.';
    } else if (state.mode === 'refBudgetAll60') {
      $('mode-description').textContent =
        'Ignora as dezenas marcadas no volante e usa todos os 60 números da Mega-Sena com o mesmo orçamento da aposta de referência, gerando jogos sem quadras repetidas (ou no máximo 1 repetição).';
    } else if (state.mode === 'cover4if6') {
      $('mode-description').textContent =
        'Garante pelo menos 1 Quadra (100%) caso os 6 números sorteados estejam entre as suas dezenas escolhidas.';
    } else {
      $('mode-description').textContent =
        'Garante pelo menos 1 Quadra (100%) caso quaisquer 4 dos 6 números sorteados estejam entre as suas dezenas.';
    }

    // Sync fixed anchors with selectedNumbers
    if (isFixedMode) {
      var selSet = new Set(state.selectedNumbers);
      state.fixedAnchors = state.fixedAnchors.filter(function (num) {
        return selSet.has(num);
      });
      if (state.fixedAnchors.length === 0 && state.selectedNumbers.length >= 2) {
        state.fixedAnchors = state.selectedNumbers.slice(0, 2);
      } else if (state.fixedAnchors.length === 0 && state.selectedNumbers.length === 1) {
        state.fixedAnchors = state.selectedNumbers.slice(0, 1);
      }
      renderAnchorChips();
      $('fixed-anchors-hint').textContent =
        state.fixedAnchors.length > 0
          ? 'Fixas selecionadas (' +
            state.fixedAnchors.length +
            '/3): ' +
            state.fixedAnchors.map(pad2).join(', ') +
            ' — aparecem em todos os jogos.'
          : 'Clique em 1 a 3 dezenas acima para fixar como âncoras.';
    }

    if (isDispMode) {
      $('dispersion-hint').textContent = state.dispersionAll60
        ? 'Usando todos os 60 números: com até 10 jogos de 6, os bilhetes são 100% disjuntos; com 28 jogos de 6, evita colisões de duplas, triplas e quadras.'
        : 'Usando as ' + v + ' dezenas marcadas no volante com dispersão máxima de duplas, triplas e quadras.';
    }

    // Cap games input cleanly when C(v, k) or MAX_UI_GAMES is smaller
    var effectiveV = usesAll60 ? 60 : v;
    var maxPossible = effectiveV >= k ? Opt.C[effectiveV][k] : 1;
    if (isFixedMode && v >= k && state.fixedAnchors.length >= 1) {
      maxPossible = Opt.C[v - state.fixedAnchors.length][k - state.fixedAnchors.length];
    }
    var maxAllowed = Math.min(MAX_UI_GAMES, Math.max(1, maxPossible));
    var sliderMax = Math.min(120, Math.max(1, maxAllowed));
    $('num-games-range').max = String(sliderMax);
    $('num-games-input').max = String(Math.max(1, maxAllowed));

    if (effectiveV >= k && state.numGames > maxAllowed) {
      state.numGames = maxAllowed;
      $('num-games-input').value = String(maxAllowed);
      $('num-games-range').value = String(Math.min(sliderMax, maxAllowed));
      $('games-cap-hint').textContent =
        maxPossible <= MAX_UI_GAMES
          ? 'Máximo de combinações distintas possíveis com ' +
            v +
            ' dezenas em jogos de ' +
            k +
            ': ' +
            formatInt(maxPossible) +
            '.'
          : 'Limite de ' +
            MAX_UI_GAMES +
            ' jogos por geração para manter o navegador rápido.';
    } else if (state.matchedCappedEquiv > MAX_UI_GAMES && state.numGames === maxAllowed) {
      $('num-games-range').value = String(Math.min(sliderMax, state.numGames));
      $('games-cap-hint').textContent =
        '1 aposta de ' +
        state.refNumbers +
        ' nº equivale a ' +
        formatInt(state.matchedCappedEquiv) +
        ' jogos de ' +
        k +
        '; limitado a ' +
        MAX_UI_GAMES +
        ' jogos na tela (a comparação por R$ considera o valor integral).';
    } else {
      $('num-games-range').value = String(Math.min(sliderMax, state.numGames));
      $('games-cap-hint').textContent =
        v >= k
          ? 'Com ' +
            v +
            ' dezenas existem até ' +
            formatInt(maxPossible) +
            ' jogos distintos de ' +
            k +
            ' números' +
            (maxPossible > MAX_UI_GAMES ? ' (geração na tela até ' + MAX_UI_GAMES + ').' : '.')
          : 'Selecione pelo menos ' + k + ' dezenas no volante.';
    }

    // Covering info & warnings
    var warnEl = $('config-warning');
    warnEl.classList.add('hidden');
    warnEl.textContent = '';

    var estGames = state.numGames;
    var exactCostPreview = usesNumGames;
    if (isBudgetMode) {
      var rawBudgetGames = Math.floor(state.budgetAmount / ticketPrice);
      var budgetCap = Math.min(MAX_UI_GAMES, maxPossible);
      var budgetGames = Math.min(budgetCap, Math.max(0, rawBudgetGames));
      estGames = Math.max(1, budgetGames);
      exactCostPreview = true;
      var spent = budgetGames * ticketPrice;
      var leftover = Math.max(0, state.budgetAmount - spent);
      if (rawBudgetGames < 1) {
        warnEl.textContent =
          'Orçamento abaixo do valor de 1 jogo de ' + k + ' números (' + formatBRL(ticketPrice) + ').';
        warnEl.classList.remove('hidden');
        $('budget-hint').textContent =
          'Aumente o orçamento para pelo menos ' + formatBRL(ticketPrice) + '.';
      } else {
        $('budget-hint').textContent =
          'Cabem ' +
          formatInt(budgetGames) +
          ' ' +
          (budgetGames === 1 ? 'jogo' : 'jogos') +
          ' de ' +
          k +
          ' nº (' +
          formatBRL(spent) +
          ')' +
          (leftover > 0.01 ? ' • Sobra: ' + formatBRL(leftover) : ' • Valor exato!') +
          (rawBudgetGames > MAX_UI_GAMES ? ' (limitado a ' + MAX_UI_GAMES + ' jogos na tela).' : '.');
      }
      if (!usesAll60 && v < k) {
        warnEl.textContent =
          'Selecione pelo menos ' + k + ' dezenas no volante para gerar jogos de ' + k + ' números.';
        warnEl.classList.remove('hidden');
      }
    } else if (isAll60Mode) {
      var equiv60 = getMatchingRefGamesCount(k, state.refNumbers);
      var capped60 = Math.min(MAX_UI_GAMES, equiv60);
      estGames = capped60;
      exactCostPreview = true;
      $('ref-all60-hint').textContent =
        equiv60 > MAX_UI_GAMES
          ? 'Ignora o volante e usa os 60 números • 1 aposta de ' +
            state.refNumbers +
            ' nº equivale a ' +
            formatInt(equiv60) +
            ' jogos de ' +
            k +
            ' (limitado a ' +
            MAX_UI_GAMES +
            ' jogos na tela = ' +
            formatBRL(capped60 * ticketPrice) +
            ').'
          : 'Ignora o volante e usa os 60 números • ' +
            formatInt(equiv60) +
            ' jogos de ' +
            k +
            ' nº (' +
            formatBRL(equiv60 * ticketPrice) +
            ') — mesmo orçamento de 1 aposta de ' +
            state.refNumbers +
            ' nº.';
    } else if (!usesAll60 && v < k) {
      warnEl.textContent =
        'Selecione pelo menos ' + k + ' dezenas no volante para gerar jogos de ' + k + ' números.';
      warnEl.classList.remove('hidden');
    } else if (isMaxRepMode) {
      var maxRepAllowed = Opt.C[k][4] - 1;
      $('max-rep-input').max = String(maxRepAllowed);
      $('max-rep-range').max = String(Math.min(10, maxRepAllowed));
      var repText =
        state.maxRep === 0
          ? 'apenas jogos com 0 repetições (100% quadras inéditas)'
          : 'blocos de 0 até ' + state.maxRep + (state.maxRep === 1 ? ' repetição' : ' repetições') + ' por jogo';
      $('max-rep-hint').textContent =
        'Com ' +
        v +
        ' dezenas (' +
        formatInt(Opt.C[v][4]) +
        ' quadras possíveis), gera ' +
        repText +
        '. Clique em Gerar para ver a quantidade exata de jogos e o custo total.';
      estGames = state.tickets.length || Math.min(MAX_UI_GAMES, Math.floor(Opt.C[v][4] / Opt.C[k][4]));
    } else if (state.mode === 'cover4if4') {
      var maxV44 = k === 6 ? 16 : 18;
      var lb44 = Math.ceil(Opt.C[v][4] / Opt.C[k][4]);
      $('covering-info-text').innerHTML =
        'Mínimo teórico matemático para <strong>4 se 4</strong> com ' +
        v +
        ' dezenas (jogos de ' +
        k +
        '): <strong>' +
        lb44 +
        ' jogos</strong> (máximo suportado: ' +
        maxV44 +
        ' dezenas).';
      if (v > maxV44) {
        warnEl.textContent =
          'O modo Fechamento 4 se 4 suporta até ' +
          maxV44 +
          ' dezenas para jogos de ' +
          k +
          ' números. Reduza as dezenas ou use "Maximizar Quadra".';
        warnEl.classList.remove('hidden');
      }
      estGames = lb44;
    } else if (state.mode === 'cover4if6') {
      $('covering-info-text').innerHTML =
        'O modo <strong>4 se 6</strong> garante Quadra se os 6 números sorteados caírem entre suas <strong>' +
        v +
        ' dezenas</strong> (suportado até 18 dezenas).';
      if (v > 18) {
        warnEl.textContent =
          'O modo Fechamento 4 se 6 suporta até 18 dezenas para manter resposta instantânea. Reduza as dezenas ou use "Maximizar Quadra".';
        warnEl.classList.remove('hidden');
      }
      estGames = state.tickets.length || 1;
    }

    var totalCost = (exactCostPreview ? estGames : estGames) * ticketPrice;
    var perPerson = totalCost / Math.max(1, state.people);
    $('preview-total-cost').textContent =
      (exactCostPreview ? '' : '~') + formatBRL(totalCost);
    $('preview-per-person').textContent =
      (exactCostPreview ? '' : '~') + formatBRL(perPerson);
  }

  function renderAnchorChips() {
    var box = $('anchor-chips');
    if (!box) return;
    box.innerHTML = '';
    var activeSet = new Set(state.fixedAnchors);
    for (var i = 0; i < state.selectedNumbers.length; i++) {
      var num = state.selectedNumbers[i];
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'anchor-chip' + (activeSet.has(num) ? ' active' : '');
      btn.textContent = pad2(num);
      btn.dataset.anchorNum = String(num);
      btn.addEventListener('click', function (e) {
        var n = parseInt(e.currentTarget.dataset.anchorNum, 10);
        var idx = state.fixedAnchors.indexOf(n);
        if (idx !== -1) {
          state.fixedAnchors.splice(idx, 1);
        } else if (state.fixedAnchors.length < 3) {
          state.fixedAnchors.push(n);
          state.fixedAnchors.sort(function (a, b) {
            return a - b;
          });
        }
        updateConfigUI();
      });
      box.appendChild(btn);
    }
  }

  function generateGames(useNewSeed) {
    var isAll60 =
      state.mode === 'refBudgetAll60' ||
      (state.mode === 'maxDispersion' && state.dispersionAll60) ||
      (state.mode === 'budgetMode' && state.budgetAll60);
    var activeNumbers = isAll60
      ? (function () {
          var a = [];
          for (var n = 1; n <= 60; n++) a.push(n);
          return a;
        })()
      : state.selectedNumbers;
    var v = activeNumbers.length;
    var k = state.k;
    var warnEl = $('config-warning');

    if (!isAll60 && v < k) {
      warnEl.textContent =
        'Selecione pelo menos ' + k + ' dezenas no volante antes de gerar.';
      warnEl.classList.remove('hidden');
      return;
    }

    if (useNewSeed) {
      state.lastSeedCounter++;
    }
    var seed = useNewSeed ? 1000 + state.lastSeedCounter * 7919 : 20261201;

    var res;
    if (state.mode === 'maxQuadra') {
      res = Opt.optimizeMaxQuadra(v, k, state.numGames, {
        restarts: 3,
        timeBudgetMs: 280,
        seed: seed
      });
    } else if (state.mode === 'budgetMode') {
      var ticketCostB = (k === 6 ? 1 : 7) * state.unitPrice;
      var budgetGamesCount = Math.floor(state.budgetAmount / ticketCostB);
      if (budgetGamesCount < 1) {
        warnEl.textContent =
          'Orçamento insuficiente para 1 jogo de ' + k + ' números (' + formatBRL(ticketCostB) + ').';
        warnEl.classList.remove('hidden');
        return;
      }
      res = Opt.optimizeMaxDispersion(v, k, budgetGamesCount, {
        maxGames: MAX_UI_GAMES,
        timeBudgetMs: 450,
        antiRateio: state.antiRateio,
        actualNumbers: activeNumbers,
        seed: seed
      });
    } else if (state.mode === 'maxDispersion') {
      res = Opt.optimizeMaxDispersion(v, k, state.numGames, {
        maxGames: MAX_UI_GAMES,
        timeBudgetMs: 450,
        antiRateio: state.antiRateio,
        actualNumbers: activeNumbers,
        seed: seed
      });
    } else if (state.mode === 'fixedAnchors') {
      var fixedIdxs = state.fixedAnchors
        .map(function (num) {
          return activeNumbers.indexOf(num);
        })
        .filter(function (idx) {
          return idx !== -1;
        });
      res = Opt.optimizeFixedAnchors(v, k, fixedIdxs, state.numGames, {
        maxGames: MAX_UI_GAMES,
        timeBudgetMs: 400,
        antiRateio: state.antiRateio,
        actualNumbers: activeNumbers,
        seed: seed
      });
    } else if (state.mode === 'maxRepBlocks') {
      res = Opt.optimizeByMaxRepetitions(v, k, state.maxRep, {
        maxGames: MAX_UI_GAMES,
        timeBudgetMs: 550,
        seed: seed
      });
    } else if (state.mode === 'refBudgetAll60') {
      var equivGames = getMatchingRefGamesCount(k, state.refNumbers);
      res = Opt.optimizeRefBudgetAll60(k, equivGames, state.all60MaxRep, {
        maxGames: MAX_UI_GAMES,
        antiRateio: state.antiRateio,
        seed: seed
      });
    } else if (state.mode === 'cover4if4') {
      res = Opt.optimizeCover4If4(v, k, {
        maxGames: 250,
        timeBudgetMs: 600,
        seed: seed
      });
    } else {
      res = Opt.optimizeCover4If6(v, k, {
        maxGames: 250,
        timeBudgetMs: 650,
        seed: seed
      });
    }

    if (res.unsupportedReason) {
      warnEl.textContent = res.unsupportedReason;
      warnEl.classList.remove('hidden');
      return;
    }

    warnEl.classList.add('hidden');
    var ordered = res.preserveOrder
      ? Opt.buildOrderingForSequence(v, k, res.tickets)
      : Opt.orderTicketsByMinRepetition(v, k, res.tickets);
    var indexTickets = ordered.orderedTickets;
    var metrics = Opt.evaluateTickets(v, k, indexTickets, state.unitPrice, state.refNumbers);

    // Map 0..v-1 indices to actual 1..60 numbers
    var actualTickets = indexTickets.map(function (t) {
      return t.map(function (idx) {
        return activeNumbers[idx];
      });
    });

    state.tickets = actualTickets;
    state.lastGeneratedNumbers = activeNumbers.slice();
    state.lastIndexTickets = indexTickets.map(function (t) {
      return t.slice();
    });
    state.lastGeneratedK = k;
    state.lastOrdering = ordered;
    state.selectedBlockIds = new Set(
      ordered.blocks.map(function (b) {
        return b.id;
      })
    );
    state.lastMetrics = metrics;
    state.lastElapsedMs = res.elapsedMs;
    state.lastResultMeta = res;

    renderAnalytics();
    renderTickets();
  }

  function renderAnalytics() {
    var m = state.lastMetrics;
    if (!m) return;

    $('elapsed-badge').textContent = 'Otimizado em ' + m.elapsedMs + ' ms';
    if (typeof state.lastElapsedMs === 'number') {
      $('elapsed-badge').textContent = 'Otimizado em ' + state.lastElapsedMs + ' ms';
    }

    var modeText =
      state.mode === 'maxQuadra'
        ? 'Estratégia: Maximizar Quadra (' + m.numGames + ' jogos de ' + m.k + ' nº)'
        : state.mode === 'budgetMode'
        ? 'Estratégia: Orçamento ' +
          formatBRL(state.budgetAmount) +
          ' (' +
          m.numGames +
          ' jogos de ' +
          m.k +
          ' nº • ' +
          formatInt(state.lastResultMeta ? state.lastResultMeta.repeatedQuads : 0) +
          ' quadras, ' +
          formatInt(state.lastResultMeta ? state.lastResultMeta.repeatedTriples : 0) +
          ' triplas e ' +
          formatInt(state.lastResultMeta ? state.lastResultMeta.repeatedPairs : 0) +
          ' duplas rep.)'
        : state.mode === 'maxDispersion'
        ? 'Estratégia: Dispersão Máxima (' +
          m.numGames +
          ' jogos de ' +
          m.k +
          ' nº • ' +
          formatInt(state.lastResultMeta ? state.lastResultMeta.repeatedQuads : 0) +
          ' quadras, ' +
          formatInt(state.lastResultMeta ? state.lastResultMeta.repeatedTriples : 0) +
          ' triplas e ' +
          formatInt(state.lastResultMeta ? state.lastResultMeta.repeatedPairs : 0) +
          ' duplas rep.)'
        : state.mode === 'fixedAnchors'
        ? 'Estratégia: Dezenas Fixas (' +
          state.fixedAnchors.map(pad2).join(', ') +
          ') • ' +
          m.numGames +
          ' jogos de ' +
          m.k +
          ' nº'
        : state.mode === 'maxRepBlocks'
        ? 'Estratégia: Blocos até ' +
          state.maxRep +
          (state.maxRep === 1 ? ' repetição' : ' repetições') +
          '/jogo (' +
          m.numGames +
          ' jogos de ' +
          m.k +
          ' nº • ' +
          formatBRL(m.totalCost) +
          ' • aproveitamento ' +
          formatPct(m.efficiency) +
          ')'
        : state.mode === 'refBudgetAll60'
        ? 'Estratégia: Orçamento de ' +
          state.refNumbers +
          ' nº nos 60 números (até ' +
          state.all60MaxRep +
          (state.all60MaxRep === 1 ? ' rep.' : ' rep.') +
          ' • ' +
          m.numGames +
          ' jogos de ' +
          m.k +
          ' nº • aproveitamento ' +
          formatPct(m.efficiency) +
          ')'
        : state.mode === 'cover4if6'
        ? 'Estratégia: Fechamento 4 se 6 (' + m.numGames + ' jogos de ' + m.k + ' nº)'
        : 'Estratégia: Fechamento 4 se 4 (' + m.numGames + ' jogos de ' + m.k + ' nº)';

    if (state.lastResultMeta && state.lastResultMeta.hitCap) {
      modeText += ' — limite de jogos atingido';
    }
    $('analytics-subtitle').textContent = modeText;

    var b = m.baseline;
    $('analytics-title').textContent =
      '3. Análise e Comparação vs 1 Aposta de ' + b.n + ' Números';

    // KPI 1: Quadras únicas cobertas
    $('kpi-c4').textContent =
      formatInt(m.c4) + ' / ' + formatInt(m.quadUniverseTotal);
    var c4RatioEl = $('kpi-c4-ratio');
    c4RatioEl.textContent = formatRatio(m.ratios.quadCoverageRatio);
    c4RatioEl.classList.toggle('neutral', m.ratios.quadCoverageRatio < 1);
    $('kpi-c4-ref-text').textContent =
      'vs ' + formatInt(b.quads) + ' da aposta de ' + b.n + ' nº';

    // KPI 2: Chance Real de Ganhar (Quadra+)
    $('kpi-odds-quadra').textContent = '1 em ' + formatInt(m.oddsQuadra);
    var probRatioEl = $('kpi-prob-ratio');
    probRatioEl.textContent = formatRatio(m.ratios.probQuadraRatio);
    probRatioEl.classList.toggle('neutral', m.ratios.probQuadraRatio < 1);
    $('kpi-prob-ref-text').textContent =
      'vs 1 em ' + formatInt(b.oddsQuadra) + ' (' + b.n + ' nº)';

    // KPI 3: Custo & Eficiência por Real
    var perPerson = m.totalCost / Math.max(1, state.people);
    $('kpi-cost').textContent = formatBRL(m.totalCost);
    $('kpi-cost-sub').textContent =
      formatBRL(perPerson) +
      '/pess. • Eficiência/R$: ' +
      formatRatio(m.ratios.efficiencyPerRealRatio) +
      ' vs ' +
      b.n +
      ' nº (' +
      formatBRL(b.cost) +
      ')';

    // KPI 4: Aproveitamento sem repetição
    var totalSlots = m.numGames * Opt.C[m.k][4];
    var repeatedSlots = totalSlots - m.c4;
    $('kpi-efficiency').textContent = formatPct(m.efficiency);
    $('kpi-sena-sub').textContent =
      formatInt(repeatedSlots) +
      ' quadras repetidas • ' +
      formatInt(m.distinctQuinas) +
      ' quinas e ' +
      formatInt(m.distinctSenas) +
      ' senas únicas';

    // Extra banner for Fixed Anchors conditional boost and/or Anti-Rateio quality
    var extraParts = [];
    if (state.mode === 'fixedAnchors' && state.lastResultMeta && state.lastResultMeta.fixedIndices) {
      var fNums = state.fixedAnchors.map(pad2).join(', ');
      extraParts.push(
        '<strong>Âncoras fixas (' +
          fNums +
          '):</strong> se as ' +
          state.fixedAnchors.length +
          ' dezenas fixas forem sorteadas, sua chance condicional de acertar pelo menos 1 Quadra sobe para <strong>' +
          formatPct(state.lastResultMeta.conditionalProbGivenFixed) +
          ' (1 em ' +
          formatInt(state.lastResultMeta.conditionalOddsGivenFixed) +
          ')</strong>.'
      );
    }
    if (state.antiRateio && state.tickets.length > 0) {
      var ar = Opt.evaluateAntiRateio(state.tickets);
      extraParts.push(
        '<strong>Filtro Anti-Rateio ativo:</strong> ' +
          formatPct(ar.cleanPct) +
          ' dos jogos livres de padrões populares • ' +
          formatPct(ar.highNumPct) +
          ' dezenas acima de 31 • ' +
          ar.birthdayOnlyCount +
          ' jogo(s) concentrado(s) em 01–31.'
      );
    }
    var extraEl = $('strategy-extra-banner');
    if (extraParts.length > 0) {
      extraEl.innerHTML = extraParts.join('<br/>');
      extraEl.classList.remove('hidden');
    } else {
      extraEl.classList.add('hidden');
      extraEl.innerHTML = '';
    }

    // Unique combinations & real probabilities table (60 numbers universe)
    $('universe-quad-highlight').textContent =
      formatInt(m.c4) +
      ' de ' +
      formatInt(m.quadUniverseTotal) +
      ' quadras nos 60 nº (' +
      formatUniversePct(m.quadUniverseCoverage) +
      ')';
    $('prob-ref-uniq-col').textContent = 'Únicas (Ref. ' + b.n + ' nº)';
    $('prob-ref-col').textContent = 'Chance Real (Ref. ' + b.n + ' nº)';

    var ratioQuadra = b.probQuadra > 0 ? m.probQuadra / b.probQuadra : 0;
    var ratioQuina = b.probQuina > 0 ? m.probQuina / b.probQuina : 0;
    var ratioSena = b.probSena > 0 ? m.probSena / b.probSena : 0;

    var uniqueRows = '';
    uniqueRows +=
      '<tr>' +
      '<td><strong>Quadra (4 acertos)</strong></td>' +
      '<td>' + formatInt(m.quadUniverseTotal) + '</td>' +
      '<td><strong>' + formatInt(m.c4) + '</strong><span class="prob-sub">' + formatUniversePct(m.quadUniverseCoverage) + '</span></td>' +
      '<td>' + formatInt(b.quads) + '<span class="prob-sub">' + formatUniversePct(b.quadUniverseCoverage) + '</span></td>' +
      '<td><strong>1 em ' + formatInt(m.oddsQuadra) + '</strong><span class="prob-sub">' + formatUniversePct(m.probQuadra) + '</span></td>' +
      '<td>1 em ' + formatInt(b.oddsQuadra) + '<span class="prob-sub">' + formatUniversePct(b.probQuadra) + '</span></td>' +
      '<td><span class="ratio-pill' + (ratioQuadra < 1 ? ' neutral' : '') + '">' + formatRatio(ratioQuadra) + '</span></td>' +
      '</tr>';

    uniqueRows +=
      '<tr>' +
      '<td><strong>Quina (5 acertos)</strong></td>' +
      '<td>' + formatInt(m.quinaUniverseTotal) + '</td>' +
      '<td><strong>' + formatInt(m.distinctQuinas) + '</strong><span class="prob-sub">' + formatUniversePct(m.quinaUniverseCoverage) + '</span></td>' +
      '<td>' + formatInt(b.quinas) + '<span class="prob-sub">' + formatUniversePct(b.quinaUniverseCoverage) + '</span></td>' +
      '<td><strong>1 em ' + formatInt(m.oddsQuina) + '</strong><span class="prob-sub">' + formatUniversePct(m.probQuina) + '</span></td>' +
      '<td>1 em ' + formatInt(b.oddsQuina) + '<span class="prob-sub">' + formatUniversePct(b.probQuina) + '</span></td>' +
      '<td><span class="ratio-pill' + (ratioQuina < 1 ? ' neutral' : '') + '">' + formatRatio(ratioQuina) + '</span></td>' +
      '</tr>';

    uniqueRows +=
      '<tr>' +
      '<td><strong>Sena (6 acertos)</strong></td>' +
      '<td>' + formatInt(m.senaUniverseTotal) + '</td>' +
      '<td><strong>' + formatInt(m.distinctSenas) + '</strong><span class="prob-sub">' + formatUniversePct(m.senaUniverseCoverage) + '</span></td>' +
      '<td>' + formatInt(b.comb6) + '<span class="prob-sub">' + formatUniversePct(b.senaUniverseCoverage) + '</span></td>' +
      '<td><strong>1 em ' + formatInt(m.oddsSena) + '</strong><span class="prob-sub">' + formatUniversePct(m.probSena) + '</span></td>' +
      '<td>1 em ' + formatInt(b.oddsSena) + '<span class="prob-sub">' + formatUniversePct(b.probSena) + '</span></td>' +
      '<td><span class="ratio-pill' + (ratioSena < 1 ? ' neutral' : '') + '">' + formatRatio(ratioSena) + '</span></td>' +
      '</tr>';

    $('prob-unique-tbody').innerHTML = uniqueRows;

    // Conditional guarantee bars
    $('guarantees-summary-meta').textContent =
      '4 nº: ' +
      formatPct(m.p4) +
      ' • 5 nº: ' +
      (m.isEstimated56 ? '~' : '') +
      formatPct(m.p5) +
      ' • 6 nº: ' +
      (m.isEstimated56 ? '~' : '') +
      formatPct(m.p6);
    $('bar-p4-label').textContent = formatPct(m.p4);
    $('bar-p4-fill').style.width = Math.min(100, m.p4 * 100).toFixed(2) + '%';
    $('bar-p4-foot').textContent =
      formatInt(m.c4) + ' de ' + formatInt(m.totalQuads) + ' combinações de 4';

    var estPrefix = m.isEstimated56 ? '~' : '';
    $('bar-p5-label').textContent = estPrefix + formatPct(m.p5);
    $('bar-p5-fill').style.width = Math.min(100, m.p5 * 100).toFixed(2) + '%';
    $('bar-p5-foot').textContent =
      estPrefix +
      formatInt(m.c5) +
      ' de ' +
      formatInt(m.total5) +
      ' combinações de 5' +
      (m.isEstimated56 ? ' (estimado)' : '');

    $('bar-p6-label').textContent = estPrefix + formatPct(m.p6);
    $('bar-p6-fill').style.width = Math.min(100, m.p6 * 100).toFixed(2) + '%';
    $('bar-p6-foot').textContent =
      estPrefix +
      formatInt(m.c6) +
      ' de ' +
      formatInt(m.total6) +
      ' combinações de 6' +
      (m.isEstimated56 ? ' (estimado)' : '');

    // Number balance strip
    var strip = $('balance-strip');
    strip.innerHTML = '';
    var minF = Infinity;
    var maxF = -Infinity;
    for (var i = 0; i < m.freq.length; i++) {
      if (m.freq[i] < minF) minF = m.freq[i];
      if (m.freq[i] > maxF) maxF = m.freq[i];
      var pill = document.createElement('div');
      pill.className = 'balance-pill';
      pill.innerHTML =
        '<span class="balance-num">' +
        pad2(state.lastGeneratedNumbers[i]) +
        '</span><span class="balance-count">' +
        m.freq[i] +
        '×</span>';
      strip.appendChild(pill);
    }
    $('balance-summary').textContent =
      'Mín: ' + minF + '× • Máx: ' + maxF + '× por dezena (' + m.v + ' dezenas)';

    renderPrizeAndUniversePanel();
  }

  function formatUniversePct(ratio) {
    var pct = ratio * 100;
    if (pct >= 1) return pct.toFixed(2).replace('.', ',') + '%';
    if (pct >= 0.01) return pct.toFixed(3).replace('.', ',') + '%';
    return pct.toFixed(5).replace('.', ',') + '%';
  }

  function updateRevenuePreview() {
    var totalPrizePool = state.totalRevenue * Opt.PRIZE_POOL_RATE;
    $('revenue-pool-preview').innerHTML =
      'Premiação total (43,79%): <strong>' + formatBRL(totalPrizePool) + '</strong>';
  }

  function buildSimRowsHtml(s, theoreticalEv, theoreticalRoi) {
    return (
      '<div class="sim-row highlight"><span class="sim-row-label">Concursos com prêmio</span><span class="sim-row-val">' +
      formatInt(s.contestsWithPrize) +
      ' (' +
      formatUniversePct(s.hitRate) +
      ')</span></div>' +
      '<div class="sim-row"><span class="sim-row-label">Concursos com lucro</span><span class="sim-row-val">' +
      formatInt(s.contestsInProfit) +
      ' (' +
      formatUniversePct(s.profitRate) +
      ')</span></div>' +
      '<div class="sim-row"><span class="sim-row-label">Prêmios acumulados</span><span class="sim-row-val">' +
      formatInt(s.quadrasWon) +
      ' Quadra(s) • ' +
      formatInt(s.quinasWon) +
      ' Quina(s) • ' +
      formatInt(s.senasWon) +
      ' Sena(s)</span></div>' +
      '<div class="sim-row"><span class="sim-row-label">Total investido</span><span class="sim-row-val">' +
      formatBRL(s.totalSpent) +
      '</span></div>' +
      '<div class="sim-row"><span class="sim-row-label">Total ganho na simulação</span><span class="sim-row-val">' +
      formatBRL(s.totalWon) +
      ' (' +
      formatRoiPct(s.roiPct) +
      ')</span></div>' +
      '<div class="sim-row"><span class="sim-row-label">Retorno médio / concurso</span><span class="sim-row-val">' +
      formatBRL(s.avgReturnPerContest) +
      ' <span class="prob-sub" style="display:inline">(EV teórico: ' +
      formatBRL(theoreticalEv) +
      ' / ' +
      formatRoiPct(theoreticalRoi) +
      ')</span></span></div>' +
      '<div class="sim-row"><span class="sim-row-label">Maior prêmio em 1 concurso</span><span class="sim-row-val">' +
      formatBRL(s.bestContestPayout) +
      '</span></div>'
    );
  }

  function renderPrizeAndUniversePanel(useFreshSeed) {
    var m = state.lastMetrics;
    if (!m) return;

    updateRevenuePreview();

    var b = m.baseline;
    var pm = Opt.estimatePrizeMetrics(m, state.totalRevenue);

    $('tier-sena-value').textContent = formatBRL(pm.pools.senaPool);
    $('tier-sena-meta').textContent =
      'Ganhadores est.: ' +
      pm.estContestWinners.sena.toFixed(1).replace('.', ',') +
      ' • Média/acerto: ' +
      formatBRL(pm.perWinner.sena);

    $('tier-quina-value').textContent = formatBRL(pm.pools.quinaPool);
    $('tier-quina-meta').textContent =
      'Ganhadores est.: ' +
      formatInt(pm.estContestWinners.quina) +
      ' • Média/acerto: ' +
      formatBRL(pm.perWinner.quina);

    $('tier-quadra-value').textContent = formatBRL(pm.pools.quadraPool);
    $('tier-quadra-meta').textContent =
      'Ganhadores est.: ' +
      formatInt(pm.estContestWinners.quadra) +
      ' • Média/acerto: ' +
      formatBRL(pm.perWinner.quadra);

    if (useFreshSeed) {
      state.simRunCounter++;
    }
    var simSeed = 9001 + state.simRunCounter * 104729 + state.simContests + m.numGames * 17;
    var sim = Opt.simulateContests(
      state.tickets,
      m.k,
      b.n,
      state.simContests,
      state.unitPrice,
      state.totalRevenue,
      {
        seed: simSeed,
        referenceNumbers: state.selectedNumbers
      }
    );

    $('sim-gen-title').textContent =
      'Seus Jogos (' + m.numGames + ' de ' + m.k + ' nº • ' + formatBRL(m.totalCost) + '/conc.)';
    $('sim-ref-title').textContent =
      'Referência: 1 Aposta de ' + b.n + ' nº (' + formatBRL(b.cost) + '/conc.)';
    $('sim-elapsed-badge').textContent = 'Simulado em ' + sim.elapsedMs + ' ms';
    $('sim-contests-badge').textContent = formatInt(sim.numContests) + ' sorteios';

    var gHits = sim.generated.contestsWithPrize;
    var rHits = sim.reference.contestsWithPrize;
    var verdictRatio = rHits > 0 ? gHits / rHits : gHits > 0 ? Infinity : 1;
    var verdictText =
      'Em <strong>' +
      formatInt(sim.numContests) +
      ' concursos simulados</strong> com os mesmos sorteios: seus jogos premiaram em <strong>' +
      formatInt(gHits) +
      ' concursos</strong> (' +
      formatUniversePct(sim.generated.hitRate) +
      '), contra <strong>' +
      formatInt(rHits) +
      ' concursos</strong> (' +
      formatUniversePct(sim.reference.hitRate) +
      ') da aposta única de ' +
      b.n +
      ' nº';
    if (Number.isFinite(verdictRatio) && rHits > 0) {
      verdictText +=
        ' — <strong>' +
        formatRatio(verdictRatio) +
        '</strong> a frequência de premiação observada na simulação.';
    } else {
      verdictText += '.';
    }
    $('sim-verdict').innerHTML = verdictText;

    $('sim-gen-metrics').innerHTML = buildSimRowsHtml(
      sim.generated,
      pm.generated.evTotal,
      pm.generated.evRoiPct
    );
    $('sim-ref-metrics').innerHTML = buildSimRowsHtml(
      sim.reference,
      pm.reference.evTotal,
      pm.reference.evRoiPct
    );

    $('sena-combo-box').innerHTML =
      '<strong>Cenário ao acertar a Sena (6 números sorteados):</strong> Em teoria combinatória, 6 dezenas contêm 6 quinas (C(6,5)) e 15 quadras (C(6,4)). Pela regra da Caixa, cada aposta simples de 6 números recebe apenas a maior faixa, enquanto <strong>apostas de 7 a 20 dezenas e os demais bilhetes do bolão</strong> pagam todas as Quinas e Quadras simultâneas:' +
      '<ul>' +
      '<li><strong>Seus jogos gerados (média ao fazer a Sena):</strong> 1 Sena + ' +
      m.avgQuinasOnSena.toFixed(2).replace('.', ',') +
      ' Quina(s) + ' +
      m.avgQuadrasOnSena.toFixed(2).replace('.', ',') +
      ' Quadra(s) ≈ <strong>' +
      formatBRL(pm.generated.senaComboPayout) +
      '</strong></li>' +
      '<li><strong>Aposta única de ' +
      b.n +
      ' números (ao fazer a Sena):</strong> 1 Sena + ' +
      formatInt(b.quinasOn6Hits) +
      ' Quina(s) + ' +
      formatInt(b.quadrasOn6Hits) +
      ' Quadra(s) ≈ <strong>' +
      formatBRL(pm.reference.senaComboPayout) +
      '</strong></li>' +
      '</ul>';
  }

  function getBlockMeta(block) {
    var r = block.repeatedPerGame;
    var repLabel = r === 0 ? '0 repetições' : r === 1 ? '1 repetição' : r + ' repetições';
    var badge = 'Bloco ' + block.id + ' • ' + repLabel;
    var title =
      r === 0
        ? '100% quadras inéditas (máximo retorno por real)'
        : '+' +
          block.newPerGame +
          ' quadras inéditas por jogo (' +
          formatPct(block.efficiency) +
          ' de aproveitamento)';
    var tierClass = r === 0 ? 'block-1' : block.efficiency >= 0.8 ? 'block-2' : 'block-3';
    return {
      badge: badge,
      title: title,
      tierClass: tierClass
    };
  }

  function copyTextToClipboard(text, btn, defaultLabel) {
    function markCopied() {
      btn.textContent = 'Copiado!';
      setTimeout(function () {
        btn.textContent = defaultLabel;
      }, 1800);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(markCopied, function () {
        window.prompt('Copie o texto abaixo:', text);
      });
    } else {
      var ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        markCopied();
      } catch (err) {
        window.prompt('Copie o texto abaixo:', text);
      }
      document.body.removeChild(ta);
    }
  }

  function buildBlockWhatsAppText(block) {
    var m = state.lastMetrics;
    var meta = getBlockMeta(block);
    var blockCost = m ? block.count * m.ticketCost : 0;
    var lines = [];
    lines.push('🍀 *Bolão Mega-Sena — ' + meta.badge + '*');
    lines.push(
      block.count +
        ' jogos (' +
        formatBRL(blockCost) +
        ') • +' +
        formatInt(block.newQuads) +
        ' quadras inéditas (' +
        formatPct(block.efficiency) +
        ' aproveitamento) • Cobertura acum.: ' +
        formatPct(block.cumPct)
    );
    lines.push('');
    for (var i = block.startIndex; i <= block.endIndex; i++) {
      lines.push('Jogo ' + pad2(i + 1) + ': ' + state.tickets[i].map(pad2).join(' - '));
    }
    return lines.join('\n');
  }

  function updateBlockSelectionBar() {
    var m = state.lastMetrics;
    var blocks = state.lastOrdering && state.lastOrdering.blocks ? state.lastOrdering.blocks : [];
    var selBlocks = 0;
    var selGames = 0;
    for (var i = 0; i < blocks.length; i++) {
      if (state.selectedBlockIds.has(blocks[i].id)) {
        selBlocks++;
        selGames += blocks[i].count;
      }
    }
    var selCost = m ? selGames * m.ticketCost : 0;
    var perPerson = selCost / Math.max(1, state.people);
    var infoEl = $('block-selection-info');
    if (infoEl) {
      infoEl.textContent =
        'Blocos selecionados: ' +
        selBlocks +
        ' de ' +
        blocks.length +
        ' • ' +
        selGames +
        ' ' +
        (selGames === 1 ? 'jogo' : 'jogos') +
        ' • Total: ' +
        formatBRL(selCost) +
        ' (' +
        formatBRL(perPerson) +
        '/pess.)';
    }
  }

  function getSelectedTicketEntries() {
    var blocks = state.lastOrdering && state.lastOrdering.blocks ? state.lastOrdering.blocks : [];
    var entries = [];
    if (blocks.length > 0) {
      for (var bi = 0; bi < blocks.length; bi++) {
        var blk = blocks[bi];
        if (!state.selectedBlockIds.has(blk.id)) continue;
        for (var i = blk.startIndex; i <= blk.endIndex; i++) {
          entries.push({ num: i + 1, ticket: state.tickets[i] });
        }
      }
    } else {
      for (var j = 0; j < state.tickets.length; j++) {
        entries.push({ num: j + 1, ticket: state.tickets[j] });
      }
    }
    return entries;
  }

  function renderTickets() {
    var container = $('tickets-grid');
    container.innerHTML = '';

    var count = state.tickets.length;
    $('games-count-pill').textContent =
      count === 1 ? '1 jogo' : count + ' jogos';
    if ($('nav-games-count')) {
      $('nav-games-count').textContent = String(count);
    }

    var m = state.lastMetrics;
    if (m) {
      var perPerson = m.totalCost / Math.max(1, state.people);
      $('games-subtitle').textContent =
        count +
        ' jogos de ' +
        m.k +
        ' números ordenados pela menor repetição de quadras • Total ' +
        formatBRL(m.totalCost) +
        ' (' +
        formatBRL(perPerson) +
        ' por pessoa)';

      var baseNumsLabel =
        state.lastGeneratedNumbers.length === 60
          ? 'Todas as 60 dezenas (01 a 60)'
          : state.lastGeneratedNumbers.map(pad2).join(', ');
      $('print-meta').textContent =
        'Mega-Sena Quadra Max • ' +
        count +
        ' jogos de ' +
        m.k +
        ' números (agrupados em blocos por nº de repetições de quadras) • Dezenas: ' +
        baseNumsLabel +
        ' • Total: ' +
        formatBRL(m.totalCost) +
        ' (' +
        formatBRL(perPerson) +
        ' / pessoa)';
    }

    var drawSet = new Set(state.drawnNumbers);
    var hasDraw = state.drawnNumbers.length === 6;

    var quadras = 0;
    var quinas = 0;
    var senas = 0;

    var ordering = state.lastOrdering;
    var blocks = ordering && ordering.blocks ? ordering.blocks : [];
    var steps = ordering && ordering.steps ? ordering.steps : [];

    for (var bi = 0; bi < blocks.length; bi++) {
      var block = blocks[bi];
      var meta = getBlockMeta(block);
      var blockCost = m ? block.count * m.ticketCost : 0;
      var cumCost = m ? (block.endIndex + 1) * m.ticketCost : 0;
      var isChecked = state.selectedBlockIds.has(block.id);

      var blockEl = document.createElement('div');
      blockEl.className =
        'ticket-block ' + meta.tierClass + (isChecked ? '' : ' block-unchecked');
      blockEl.dataset.blockId = String(block.id);
      blockEl.dataset.repeatedPerGame = String(block.repeatedPerGame);

      var headerEl = document.createElement('div');
      headerEl.className = 'block-header';

      var leftEl = document.createElement('div');
      leftEl.innerHTML =
        '<div class="block-title-row">' +
        '<label class="block-check-label no-print">' +
        '<input type="checkbox" class="block-select-chk" data-block-id="' +
        block.id +
        '"' +
        (isChecked ? ' checked' : '') +
        ' />' +
        '<span class="block-badge">' +
        meta.badge +
        '</span>' +
        '</label>' +
        '<h3 class="block-title">' +
        meta.title +
        '</h3>' +
        '</div>' +
        '<p class="block-stats">' +
        'Jogos ' +
        pad2(block.startIndex + 1) +
        '–' +
        pad2(block.endIndex + 1) +
        ' (' +
        block.count +
        ' ' +
        (block.count === 1 ? 'jogo' : 'jogos') +
        ' • ' +
        formatBRL(blockCost) +
        ' | Acum.: ' +
        formatBRL(cumCost) +
        ') • <strong>+' +
        formatInt(block.newQuads) +
        ' quadras inéditas</strong> • ' +
        formatInt(block.repeatedQuads) +
        ' repetidas (' +
        formatPct(block.efficiency) +
        ' aprov.) • Cobertura acum.: <strong>' +
        formatInt(block.cumQuads) +
        '/' +
        formatInt(m ? m.totalQuads : 0) +
        ' (' +
        formatPct(block.cumPct) +
        ')</strong></p>';

      var chkEl = leftEl.querySelector('.block-select-chk');
      (function (blkId, bEl) {
        chkEl.addEventListener('change', function (e) {
          if (e.target.checked) {
            state.selectedBlockIds.add(blkId);
            bEl.classList.remove('block-unchecked');
          } else {
            state.selectedBlockIds.delete(blkId);
            bEl.classList.add('block-unchecked');
          }
          updateBlockSelectionBar();
        });
      })(block.id, blockEl);

      var copyBlockBtn = document.createElement('button');
      copyBlockBtn.type = 'button';
      copyBlockBtn.className = 'btn btn-secondary btn-sm no-print';
      copyBlockBtn.textContent = 'Copiar Bloco ' + block.id;
      (function (blk, btnEl) {
        btnEl.addEventListener('click', function () {
          copyTextToClipboard(buildBlockWhatsAppText(blk), btnEl, 'Copiar Bloco ' + blk.id);
        });
      })(block, copyBlockBtn);

      headerEl.appendChild(leftEl);
      headerEl.appendChild(copyBlockBtn);
      blockEl.appendChild(headerEl);

      var grid = document.createElement('div');
      grid.className = 'tickets-grid';

      for (var i = block.startIndex; i <= block.endIndex; i++) {
        var t = state.tickets[i];
        var step = steps[i];
        var hits = 0;
        if (hasDraw) {
          for (var j = 0; j < t.length; j++) {
            if (drawSet.has(t[j])) hits++;
          }
          if (hits === 4) quadras++;
          else if (hits === 5) quinas++;
          else if (hits === 6) senas++;
        }

        var card = document.createElement('div');
        card.className = 'ticket-card';
        if (hits === 4) card.classList.add('win-quadra');
        else if (hits === 5) card.classList.add('win-quina');
        else if (hits === 6) card.classList.add('win-sena');

        var head = document.createElement('div');
        head.className = 'ticket-head';
        var titleSpan = document.createElement('span');
        titleSpan.textContent = 'Jogo ' + pad2(i + 1);
        head.appendChild(titleSpan);

        if (hasDraw) {
          if (hits >= 4) {
            var winTag = document.createElement('span');
            winTag.className =
              'win-tag ' + (hits === 4 ? 'quadra' : hits === 5 ? 'quina' : 'sena');
            winTag.textContent =
              hits === 4 ? 'QUADRA' : hits === 5 ? 'QUINA' : 'SENA';
            head.appendChild(winTag);
          } else {
            var hitSpan = document.createElement('span');
            hitSpan.textContent = hits + (hits === 1 ? ' acerto' : ' acertos');
            head.appendChild(hitSpan);
          }
        }

        var ballsDiv = document.createElement('div');
        ballsDiv.className = 'ticket-balls';
        for (var b = 0; b < t.length; b++) {
          var ball = document.createElement('span');
          ball.className = 't-ball';
          if (hasDraw && drawSet.has(t[b])) {
            ball.classList.add('hit');
          }
          ball.textContent = pad2(t[b]);
          ballsDiv.appendChild(ball);
        }

        card.appendChild(head);
        card.appendChild(ballsDiv);

        if (step) {
          var metaDiv = document.createElement('div');
          metaDiv.className = 'ticket-meta';
          metaDiv.innerHTML =
            '<span>+' +
            step.newQuads +
            ' inéditas (' +
            step.repeatedQuads +
            ' rep.)</span><span>Acum.: ' +
            formatPct(step.cumPct) +
            '</span>';
          card.appendChild(metaDiv);
        }

        grid.appendChild(card);
      }

      blockEl.appendChild(grid);
      container.appendChild(blockEl);
    }

    updateBlockSelectionBar();

    // Update checker balls & summary
    var cBalls = $('checker-balls');
    cBalls.innerHTML = '';
    for (var d = 0; d < state.drawnNumbers.length; d++) {
      var db = document.createElement('span');
      db.className = 'draw-ball';
      db.textContent = pad2(state.drawnNumbers[d]);
      cBalls.appendChild(db);
    }

    var sumEl = $('checker-summary');
    if (hasDraw) {
      sumEl.classList.remove('hidden');
      var totalWins = quadras + quinas + senas;
      sumEl.classList.toggle('has-win', totalWins > 0);
      sumEl.textContent =
        quadras +
        ' Quadra(s) • ' +
        quinas +
        ' Quina(s) • ' +
        senas +
        ' Sena(s)' +
        (totalWins === 0 ? ' (nenhum jogo premiado neste sorteio)' : '');
    } else if (state.drawnNumbers.length > 0) {
      sumEl.classList.remove('hidden');
      sumEl.classList.remove('has-win');
      sumEl.textContent =
        'Informe exatamente 6 dezenas distintas (1 a 60) para conferir.';
    } else {
      sumEl.classList.add('hidden');
      sumEl.textContent = '';
    }
  }

  function applyPreset(count) {
    var pool = [];
    for (var i = 1; i <= 60; i++) pool.push(i);
    for (var j = pool.length - 1; j > 0; j--) {
      var r = Math.floor(Math.random() * (j + 1));
      var tmp = pool[j];
      pool[j] = pool[r];
      pool[r] = tmp;
    }
    state.selectedNumbers = pool.slice(0, count).sort(function (a, b) {
      return a - b;
    });
    updateSelectionUI();
    updateConfigUI();
  }

  function buildWhatsAppText() {
    var m = state.lastMetrics;
    var blocks = state.lastOrdering && state.lastOrdering.blocks ? state.lastOrdering.blocks : [];
    var selectedBlocks = blocks.filter(function (blk) {
      return state.selectedBlockIds.has(blk.id);
    });
    var selCount = selectedBlocks.reduce(function (acc, blk) {
      return acc + blk.count;
    }, 0);
    var selTotalCost = m ? selCount * m.ticketCost : 0;
    var perPerson = selTotalCost / Math.max(1, state.people);
    var lines = [];
    lines.push('🍀 *Bolão Mega-Sena (Foco em Quadra)*');
    if (state.lastGeneratedNumbers.length === 60) {
      lines.push('Dezenas base: Todas as 60 dezenas (01 a 60)');
    } else {
      lines.push(
        'Dezenas base (' +
          state.lastGeneratedNumbers.length +
          '): ' +
          state.lastGeneratedNumbers.map(pad2).join(' - ')
      );
    }
    if (m) {
      lines.push(
        selCount +
          ' jogos de ' +
          m.k +
          ' números • Total: ' +
          formatBRL(selTotalCost) +
          ' (' +
          formatBRL(perPerson) +
          ' p/ cada um dos ' +
          state.people +
          ' participantes)'
      );
    }
    lines.push('');
    if (selectedBlocks.length > 0) {
      for (var bi = 0; bi < selectedBlocks.length; bi++) {
        var blk = selectedBlocks[bi];
        var meta = getBlockMeta(blk);
        var blkCost = m ? blk.count * m.ticketCost : 0;
        lines.push(
          '*' +
            meta.badge +
            '* (' +
            blk.count +
            ' jogos • ' +
            formatBRL(blkCost) +
            ' • +' +
            formatInt(blk.newQuads) +
            ' inéditas • Acum.: ' +
            formatPct(blk.cumPct) +
            ')'
        );
        for (var i = blk.startIndex; i <= blk.endIndex; i++) {
          lines.push('Jogo ' + pad2(i + 1) + ': ' + state.tickets[i].map(pad2).join(' - '));
        }
        if (bi < selectedBlocks.length - 1) lines.push('');
      }
    } else {
      lines.push('(Nenhum bloco selecionado)');
    }
    return lines.join('\n');
  }

  function downloadFile(filename, content, mimeType) {
    var blob = new Blob([content], { type: mimeType });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function simulateDraw(require4InChosen) {
    var chosen = state.selectedNumbers;
    var drawn = [];
    if (require4InChosen && chosen.length >= 4) {
      var chosenCopy = chosen.slice();
      for (var i = chosenCopy.length - 1; i > 0; i--) {
        var r = Math.floor(Math.random() * (i + 1));
        var tmp = chosenCopy[i];
        chosenCopy[i] = chosenCopy[r];
        chosenCopy[r] = tmp;
      }
      drawn = chosenCopy.slice(0, 4);
      var chosenSet = new Set(chosen);
      var outside = [];
      for (var n = 1; n <= 60; n++) {
        if (!chosenSet.has(n)) outside.push(n);
      }
      for (var j = outside.length - 1; j > 0; j--) {
        var r2 = Math.floor(Math.random() * (j + 1));
        var tmp2 = outside[j];
        outside[j] = outside[r2];
        outside[r2] = tmp2;
      }
      while (drawn.length < 6 && outside.length > 0) {
        drawn.push(outside.pop());
      }
      // Fallback if user selected >= 59 numbers
      if (drawn.length < 6) {
        for (var k = 4; k < chosenCopy.length && drawn.length < 6; k++) {
          drawn.push(chosenCopy[k]);
        }
      }
    } else {
      var pool = [];
      for (var n2 = 1; n2 <= 60; n2++) pool.push(n2);
      for (var j2 = pool.length - 1; j2 > 0; j2--) {
        var r3 = Math.floor(Math.random() * (j2 + 1));
        var tmp3 = pool[j2];
        pool[j2] = pool[r3];
        pool[r3] = tmp3;
      }
      drawn = pool.slice(0, 6);
    }

    drawn.sort(function (a, b) {
      return a - b;
    });
    state.drawnNumbers = drawn;
    $('draw-input').value = drawn.map(pad2).join(' ');
    renderTickets();
  }

  function bindEvents() {
    $('dismiss-banner-btn').addEventListener('click', function () {
      $('example-banner').classList.add('hidden');
    });

    var presetButtons = document.querySelectorAll('[data-preset]');
    for (var i = 0; i < presetButtons.length; i++) {
      presetButtons[i].addEventListener('click', function (e) {
        var count = parseInt(e.currentTarget.dataset.preset, 10);
        applyPreset(count);
      });
    }

    $('clear-volante-btn').addEventListener('click', function () {
      state.selectedNumbers = [];
      updateSelectionUI();
      updateConfigUI();
    });

    $('apply-paste-btn').addEventListener('click', function () {
      var parsed = parseNumberList($('paste-numbers-input').value);
      if (parsed.length > 0) {
        state.selectedNumbers = parsed;
        updateSelectionUI();
        updateConfigUI();
      }
    });

    $('paste-numbers-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        $('apply-paste-btn').click();
      }
    });

    function setK(newK) {
      state.k = newK;
      state.matchedCappedEquiv = 0;
      var equiv6 = getMatchingRefGamesCount(6, state.refNumbers);
      var equiv7 = getMatchingRefGamesCount(7, state.refNumbers);
      // Sensible auto-adjustment when clicking between 6 and 7 if matching the current ref bet
      if (newK === 7 && state.numGames === Math.min(MAX_UI_GAMES, equiv6)) {
        state.numGames = Math.min(MAX_UI_GAMES, equiv7);
      } else if (newK === 6 && state.numGames === Math.min(MAX_UI_GAMES, equiv7)) {
        state.numGames = Math.min(MAX_UI_GAMES, equiv6);
      }
      $('num-games-input').value = String(state.numGames);
      updateConfigUI();
    }

    $('btn-k-6').addEventListener('click', function () {
      setK(6);
    });
    $('btn-k-7').addEventListener('click', function () {
      setK(7);
    });

    $('ref-numbers-select').addEventListener('change', function (e) {
      var val = parseInt(e.target.value, 10);
      if (Number.isInteger(val) && val >= 7 && val <= 20) {
        state.refNumbers = val;
        state.matchedCappedEquiv = 0;
        updateConfigUI();
        if (state.lastIndexTickets.length > 0) {
          state.lastMetrics = Opt.evaluateTickets(
            state.lastGeneratedNumbers.length,
            state.lastGeneratedK,
            state.lastIndexTickets,
            state.unitPrice,
            state.refNumbers
          );
          renderAnalytics();
          renderTickets();
        }
      }
    });

    $('mode-select').addEventListener('change', function (e) {
      state.mode = e.target.value;
      updateConfigUI();
    });

    $('dispersion-all60-chk').addEventListener('change', function (e) {
      state.dispersionAll60 = Boolean(e.target.checked);
      updateConfigUI();
    });

    function syncBudgetPresets() {
      var btns = document.querySelectorAll('[data-budget]');
      for (var i = 0; i < btns.length; i++) {
        var val = parseFloat(btns[i].dataset.budget);
        btns[i].classList.toggle('active', val === state.budgetAmount);
      }
    }

    $('budget-input').addEventListener('input', function (e) {
      var val = parseFloat(e.target.value);
      if (Number.isFinite(val) && val >= 1) {
        state.budgetAmount = val;
        syncBudgetPresets();
        updateConfigUI();
      }
    });

    var budgetBtns = document.querySelectorAll('[data-budget]');
    for (var bi2 = 0; bi2 < budgetBtns.length; bi2++) {
      budgetBtns[bi2].addEventListener('click', function (e) {
        var val = parseFloat(e.currentTarget.dataset.budget);
        if (Number.isFinite(val) && val >= 1) {
          state.budgetAmount = val;
          $('budget-input').value = String(val);
          syncBudgetPresets();
          updateConfigUI();
        }
      });
    }

    $('budget-all60-chk').addEventListener('change', function (e) {
      state.budgetAll60 = Boolean(e.target.checked);
      updateConfigUI();
    });

    $('select-all-blocks-btn').addEventListener('click', function () {
      var blocks = state.lastOrdering && state.lastOrdering.blocks ? state.lastOrdering.blocks : [];
      state.selectedBlockIds = new Set(blocks.map(function (b) { return b.id; }));
      renderTickets();
    });

    $('select-zero-rep-btn').addEventListener('click', function () {
      var blocks = state.lastOrdering && state.lastOrdering.blocks ? state.lastOrdering.blocks : [];
      state.selectedBlockIds = new Set(
        blocks.filter(function (b) { return b.repeatedPerGame === 0; }).map(function (b) { return b.id; })
      );
      renderTickets();
    });

    $('anti-rateio-chk').addEventListener('change', function (e) {
      state.antiRateio = Boolean(e.target.checked);
    });

    function syncMaxRepPresets() {
      var btns = document.querySelectorAll('[data-max-rep]');
      for (var i = 0; i < btns.length; i++) {
        var val = parseInt(btns[i].dataset.maxRep, 10);
        btns[i].classList.toggle('active', val === state.maxRep);
      }
    }

    $('max-rep-range').addEventListener('input', function (e) {
      var val = Math.max(0, parseInt(e.target.value, 10) || 0);
      state.maxRep = val;
      $('max-rep-input').value = String(val);
      syncMaxRepPresets();
      updateConfigUI();
    });

    $('max-rep-input').addEventListener('input', function (e) {
      var val = parseInt(e.target.value, 10);
      var cap = Opt.C[state.k][4] - 1;
      if (Number.isFinite(val) && val >= 0 && val <= cap) {
        state.maxRep = val;
        $('max-rep-range').value = String(Math.min(10, val));
        syncMaxRepPresets();
        updateConfigUI();
      }
    });

    var maxRepBtns = document.querySelectorAll('[data-max-rep]');
    for (var ri = 0; ri < maxRepBtns.length; ri++) {
      maxRepBtns[ri].addEventListener('click', function (e) {
        var val = parseInt(e.currentTarget.dataset.maxRep, 10);
        if (Number.isFinite(val) && val >= 0) {
          state.maxRep = val;
          $('max-rep-range').value = String(Math.min(10, val));
          $('max-rep-input').value = String(val);
          syncMaxRepPresets();
          updateConfigUI();
        }
      });
    }

    var all60Btns = document.querySelectorAll('[data-all60-rep]');
    for (var ai = 0; ai < all60Btns.length; ai++) {
      all60Btns[ai].addEventListener('click', function (e) {
        var val = parseInt(e.currentTarget.dataset.all60Rep, 10);
        if (val === 0 || val === 1) {
          state.all60MaxRep = val;
          for (var j = 0; j < all60Btns.length; j++) {
            all60Btns[j].classList.toggle('active', parseInt(all60Btns[j].dataset.all60Rep, 10) === val);
          }
          updateConfigUI();
        }
      });
    }

    $('match-8-btn').addEventListener('click', function () {
      var v = state.selectedNumbers.length;
      var maxPossible = v >= state.k ? Opt.C[v][state.k] : MAX_UI_GAMES;
      var equivGames = getMatchingRefGamesCount(state.k, state.refNumbers);
      state.matchedCappedEquiv = equivGames > MAX_UI_GAMES ? equivGames : 0;
      state.numGames = Math.max(1, Math.min(equivGames, maxPossible, MAX_UI_GAMES));
      $('num-games-input').value = String(state.numGames);
      updateConfigUI();
    });

    $('num-games-range').addEventListener('input', function (e) {
      state.matchedCappedEquiv = 0;
      state.numGames = Math.max(1, parseInt(e.target.value, 10) || 1);
      $('num-games-input').value = String(state.numGames);
      updateConfigUI();
    });

    $('num-games-input').addEventListener('input', function (e) {
      var val = parseInt(e.target.value, 10);
      if (Number.isFinite(val) && val >= 1) {
        state.matchedCappedEquiv = 0;
        state.numGames = Math.min(MAX_UI_GAMES, val);
        updateConfigUI();
      }
    });

    $('people-input').addEventListener('input', function (e) {
      var val = parseInt(e.target.value, 10);
      if (Number.isFinite(val) && val >= 1) {
        state.people = val;
        updateConfigUI();
        if (state.lastMetrics) {
          renderAnalytics();
          renderTickets();
        }
      }
    });

    $('unit-price-input').addEventListener('input', function (e) {
      var val = parseFloat(e.target.value);
      if (Number.isFinite(val) && val > 0) {
        state.unitPrice = val;
        populateRefSelect();
        updateConfigUI();
        if (state.lastIndexTickets.length > 0) {
          state.lastMetrics = Opt.evaluateTickets(
            state.lastGeneratedNumbers.length,
            state.lastGeneratedK,
            state.lastIndexTickets,
            state.unitPrice,
            state.refNumbers
          );
          renderAnalytics();
          renderTickets();
        }
      }
    });

    function syncRevenuePresetActive() {
      var btns = document.querySelectorAll('[data-revenue]');
      for (var i = 0; i < btns.length; i++) {
        var val = parseFloat(btns[i].dataset.revenue);
        btns[i].classList.toggle('active', val === state.totalRevenue);
      }
    }

    $('revenue-input').addEventListener('input', function (e) {
      var val = parseFloat(e.target.value);
      if (Number.isFinite(val) && val > 0) {
        state.totalRevenue = val;
        syncRevenuePresetActive();
        updateRevenuePreview();
        renderPrizeAndUniversePanel();
      }
    });

    var revenuePresetButtons = document.querySelectorAll('[data-revenue]');
    for (var pi = 0; pi < revenuePresetButtons.length; pi++) {
      revenuePresetButtons[pi].addEventListener('click', function (e) {
        var val = parseFloat(e.currentTarget.dataset.revenue);
        if (Number.isFinite(val) && val > 0) {
          state.totalRevenue = val;
          $('revenue-input').value = String(val);
          syncRevenuePresetActive();
          updateRevenuePreview();
          renderPrizeAndUniversePanel();
        }
      });
    }

    $('generate-btn').addEventListener('click', function () {
      generateGames(false);
    });

    $('reoptimize-btn').addEventListener('click', function () {
      generateGames(true);
    });

    // Contest Simulation controls
    var simPresetBtns = document.querySelectorAll('[data-sim-contests]');
    for (var si = 0; si < simPresetBtns.length; si++) {
      simPresetBtns[si].addEventListener('click', function (e) {
        var val = parseInt(e.currentTarget.dataset.simContests, 10);
        if (Number.isFinite(val) && val >= 10) {
          state.simContests = val;
          for (var j = 0; j < simPresetBtns.length; j++) {
            simPresetBtns[j].classList.toggle(
              'active',
              parseInt(simPresetBtns[j].dataset.simContests, 10) === val
            );
          }
          renderPrizeAndUniversePanel(true);
        }
      });
    }

    $('run-sim-btn').addEventListener('click', function () {
      renderPrizeAndUniversePanel(true);
    });

    // Export actions
    $('copy-whatsapp-btn').addEventListener('click', function () {
      copyTextToClipboard(
        buildWhatsAppText(),
        $('copy-whatsapp-btn'),
        'Copiar Selecionados (WhatsApp)'
      );
    });

    $('download-txt-btn').addEventListener('click', function () {
      var entries = getSelectedTicketEntries();
      var lines = entries.map(function (e) {
        return 'Jogo ' + pad2(e.num) + ': ' + e.ticket.map(pad2).join(' ');
      });
      downloadFile('megasena-jogos.txt', lines.join('\r\n'), 'text/plain;charset=utf-8');
    });

    $('download-csv-btn').addEventListener('click', function () {
      var entries = getSelectedTicketEntries();
      var headers = ['Jogo'];
      for (var i = 1; i <= state.lastGeneratedK; i++) headers.push('D' + i);
      var rows = [headers.join(';')];
      for (var r = 0; r < entries.length; r++) {
        rows.push([entries[r].num].concat(entries[r].ticket.map(pad2)).join(';'));
      }
      downloadFile('megasena-jogos.csv', rows.join('\r\n'), 'text/csv;charset=utf-8');
    });

    $('print-btn').addEventListener('click', function () {
      window.print();
    });

    // Conferidor / Simulador
    $('draw-input').addEventListener('input', function (e) {
      state.drawnNumbers = parseNumberList(e.target.value).slice(0, 6);
      renderTickets();
    });

    $('sim-4-hits-btn').addEventListener('click', function () {
      simulateDraw(true);
    });

    $('sim-random-btn').addEventListener('click', function () {
      simulateDraw(false);
    });

    $('clear-draw-btn').addEventListener('click', function () {
      state.drawnNumbers = [];
      $('draw-input').value = '';
      renderTickets();
    });
  }

  function init() {
    buildVolante();
    populateRefSelect();
    bindEvents();
    updateSelectionUI();
    updateConfigUI();
    generateGames(false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();