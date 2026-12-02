(function (root) {
  'use strict';

  var MAX_N = 60;
  var MAX_R = 7;

  // Precompute exact binomial coefficients C[n][r] for 0 <= n <= 60, 0 <= r <= 7
  var C = new Array(MAX_N + 1);
  for (var n = 0; n <= MAX_N; n++) {
    C[n] = new Array(MAX_R + 1);
    for (var r = 0; r <= MAX_R; r++) {
      if (r === 0 || r === n) {
        C[n][r] = 1;
      } else if (r > n) {
        C[n][r] = 0;
      } else {
        C[n][r] = C[n - 1][r - 1] + C[n - 1][r];
      }
    }
  }

  var UNIVERSE_QUADS = C[60][4]; // 487.635
  var UNIVERSE_QUINAS = C[60][5]; // 5.461.512
  var UNIVERSE_SENAS = C[60][6]; // 50.063.860
  var PRIZE_POOL_RATE = 0.4379; // 43,79% da arrecadação vai para premiação
  var DEFAULT_PRIZE_SHARES = {
    sena: 0.40,
    quina: 0.10,
    quadra: 0.10
  };
  var SIMPLE_QUADRA_HITS = 15 * C[54][2]; // 21.465 sorteios pagam Quadra em 1 aposta simples
  var SIMPLE_QUINA_HITS = 6 * 54; // 324 sorteios pagam Quina em 1 aposta simples

  function nowMs() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  // SWAR 32-bit population count
  function popcount32(x) {
    x = x - ((x >>> 1) & 0x55555555);
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
  }

  // 60-bit mask helpers (bits 0..29 in lo, bits 30..59 in hi)
  function ticketToMask(indices) {
    var lo = 0;
    var hi = 0;
    for (var i = 0; i < indices.length; i++) {
      var idx = indices[i];
      if (idx < 30) {
        lo |= (1 << idx);
      } else {
        hi |= (1 << (idx - 30));
      }
    }
    return { lo: lo, hi: hi };
  }

  function maskWithFlip(lo, hi, elem) {
    if (elem < 30) {
      return { lo: lo ^ (1 << elem), hi: hi };
    }
    return { lo: lo, hi: hi ^ (1 << (elem - 30)) };
  }

  function maskKey(m) {
    return m.lo + ':' + m.hi;
  }

  function intersectPopcount(m1, m2) {
    return popcount32(m1.lo & m2.lo) + popcount32(m1.hi & m2.hi);
  }

  // Combinadics: 4-tuple bijection 0 .. C[v][4] - 1 for sorted 0 <= a < b < c < d < v
  function quadIndex(a, b, c, d) {
    return C[a][1] + C[b][2] + C[c][3] + C[d][4];
  }

  // Fast index when a < b < c are sorted and x is distinct from a, b, c
  function quadIdxSorted3Plus1(a, b, c, x) {
    if (x < a) {
      return C[x][1] + C[a][2] + C[b][3] + C[c][4];
    }
    if (x < b) {
      return C[a][1] + C[x][2] + C[b][3] + C[c][4];
    }
    if (x < c) {
      return C[a][1] + C[b][2] + C[x][3] + C[c][4];
    }
    return C[a][1] + C[b][2] + C[c][3] + C[x][4];
  }

  function unrankQuad(idx, v) {
    var rem = idx;
    var d = v - 1;
    while (d > 3 && C[d][4] > rem) {
      d--;
    }
    rem -= C[d][4];

    var c = d - 1;
    while (c > 2 && C[c][3] > rem) {
      c--;
    }
    rem -= C[c][3];

    var b = c - 1;
    while (b > 1 && C[b][2] > rem) {
      b--;
    }
    rem -= C[b][2];

    var a = rem;
    return [a, b, c, d];
  }

  // Precompute all 3-element subsets of positions [0..len-1]
  function getTriplePositions(len) {
    var triples = [];
    for (var i = 0; i < len - 2; i++) {
      for (var j = i + 1; j < len - 1; j++) {
        for (var l = j + 1; l < len; l++) {
          triples.push([i, j, l]);
        }
      }
    }
    return triples;
  }

  var TRIPLES_5 = getTriplePositions(5); // for k=6 (k-1 = 5 -> 10 triples)
  var TRIPLES_6 = getTriplePositions(6); // for k=7 (k-1 = 6 -> 20 triples)
  var TRIPLES_4 = getTriplePositions(4); // 4 triples

  // All 4-tuples of a sorted ticket of size k
  function ticketQuads(ticket) {
    var k = ticket.length;
    var quads = [];
    for (var i = 0; i < k - 3; i++) {
      for (var j = i + 1; j < k - 2; j++) {
        for (var l = j + 1; l < k - 1; l++) {
          for (var m = l + 1; m < k; m++) {
            quads.push(quadIndex(ticket[i], ticket[j], ticket[l], ticket[m]));
          }
        }
      }
    }
    return quads;
  }

  function sortTicketsLex(tickets) {
    return tickets
      .map(function (t) {
        return t.slice().sort(function (a, b) {
          return a - b;
        });
      })
      .sort(function (a, b) {
        for (var i = 0; i < a.length; i++) {
          if (a[i] !== b[i]) return a[i] - b[i];
        }
        return 0;
      });
  }

  function enumerateAllCombinations(v, k) {
    var res = [];
    var cur = new Array(k);
    function backtrack(start, depth) {
      if (depth === k) {
        res.push(cur.slice());
        return;
      }
      var limit = v - (k - depth);
      for (var i = start; i <= limit; i++) {
        cur[depth] = i;
        backtrack(i + 1, depth + 1);
      }
    }
    backtrack(0, 0);
    return res;
  }

  function shuffleArray(arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
  }

  // Deterministic PRNG (Mulberry32) when seed is provided, else Math.random
  function createRng(seed) {
    if (typeof seed !== 'number') {
      return Math.random;
    }
    var state = seed >>> 0;
    return function () {
      state = (state + 0x6d2b79f5) | 0;
      var t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Expand a 4-tuple seed into a k-ticket maximizing newly covered quads (avoiding ticketSet)
  function buildCandidateTicket(seedQuad, v, k, cov, freq, ticketSet, rng) {
    var partial = seedQuad.slice().sort(function (a, b) {
      return a - b;
    });
    var inPartial = new Uint8Array(v);
    for (var i = 0; i < partial.length; i++) {
      inPartial[partial[i]] = 1;
    }

    // Greedily add k - 4 elements
    while (partial.length < k) {
      var len = partial.length;
      var triples = len === 4 ? TRIPLES_4 : len === 5 ? TRIPLES_5 : TRIPLES_6;
      var isLastStep = len === k - 1;
      var pMask = isLastStep ? ticketToMask(partial) : null;

      var bestElem = -1;
      var bestGain = -1;
      var bestOverlap = 1e9;
      var bestFreq = 1e9;
      var bestTie = 1e9;

      for (var x = 0; x < v; x++) {
        if (inPartial[x]) continue;
        if (isLastStep) {
          var candMask = maskWithFlip(pMask.lo, pMask.hi, x);
          if (ticketSet.has(maskKey(candMask))) continue;
        }

        var gain = 0;
        var overlap = 0;
        for (var t = 0; t < triples.length; t++) {
          var tr = triples[t];
          var idx = quadIdxSorted3Plus1(partial[tr[0]], partial[tr[1]], partial[tr[2]], x);
          var cVal = cov[idx];
          if (cVal === 0) gain++;
          overlap += cVal;
        }

        var fVal = freq[x];
        var tie = rng();
        if (
          gain > bestGain ||
          (gain === bestGain &&
            (overlap < bestOverlap ||
              (overlap === bestOverlap &&
                (fVal < bestFreq || (fVal === bestFreq && tie < bestTie)))))
        ) {
          bestElem = x;
          bestGain = gain;
          bestOverlap = overlap;
          bestFreq = fVal;
          bestTie = tie;
        }
      }

      if (bestElem === -1) {
        return null;
      }
      partial.push(bestElem);
      partial.sort(function (a, b) {
        return a - b;
      });
      inPartial[bestElem] = 1;
    }

    // 1-pass single-ticket 1-swap polish against current cov
    var triplesK = k === 6 ? TRIPLES_5 : TRIPLES_6;
    var inTicket = new Uint8Array(v);
    for (var i2 = 0; i2 < k; i2++) {
      inTicket[partial[i2]] = 1;
    }
    var curMask = ticketToMask(partial);

    for (var pos = 0; pos < k; pos++) {
      var outElem = partial[pos];
      var rem = [];
      for (var r = 0; r < k; r++) {
        if (r !== pos) rem.push(partial[r]);
      }
      var baseMask = maskWithFlip(curMask.lo, curMask.hi, outElem);

      var outGain = 0;
      var outOverlap = 0;
      for (var t2 = 0; t2 < triplesK.length; t2++) {
        var tr2 = triplesK[t2];
        var qIdxOut = quadIdxSorted3Plus1(rem[tr2[0]], rem[tr2[1]], rem[tr2[2]], outElem);
        var cvOut = cov[qIdxOut];
        if (cvOut === 0) outGain++;
        outOverlap += cvOut;
      }

      var bestIn = -1;
      var bestDeltaGain = 0;
      var bestDeltaOverlap = 0;
      var bestDeltaFreq = 0;

      for (var inElem = 0; inElem < v; inElem++) {
        if (inTicket[inElem]) continue;
        var nextMask = maskWithFlip(baseMask.lo, baseMask.hi, inElem);
        if (ticketSet.has(maskKey(nextMask))) continue;

        var inGain = 0;
        var inOverlap = 0;
        for (var t3 = 0; t3 < triplesK.length; t3++) {
          var tr3 = triplesK[t3];
          var qIdxIn = quadIdxSorted3Plus1(rem[tr3[0]], rem[tr3[1]], rem[tr3[2]], inElem);
          var cvIn = cov[qIdxIn];
          if (cvIn === 0) inGain++;
          inOverlap += cvIn;
        }

        var dGain = inGain - outGain;
        var dOverlap = inOverlap - outOverlap;
        var dFreq = freq[inElem] - freq[outElem];

        if (
          dGain > bestDeltaGain ||
          (dGain === bestDeltaGain &&
            (dOverlap < bestDeltaOverlap ||
              (dOverlap === bestDeltaOverlap && dFreq < bestDeltaFreq)))
        ) {
          bestIn = inElem;
          bestDeltaGain = dGain;
          bestDeltaOverlap = dOverlap;
          bestDeltaFreq = dFreq;
        }
      }

      if (bestIn !== -1) {
        inTicket[outElem] = 0;
        inTicket[bestIn] = 1;
        partial = rem.concat([bestIn]).sort(function (a, b) {
          return a - b;
        });
        curMask = maskWithFlip(baseMask.lo, baseMask.hi, bestIn);
      }
    }

    return partial;
  }

  function findUncoveredQuad(cov, totalQuads, rng) {
    var start = Math.floor(rng() * totalQuads);
    for (var offset = 0; offset < totalQuads; offset++) {
      var idx = start + offset;
      if (idx >= totalQuads) idx -= totalQuads;
      if (cov[idx] === 0) return idx;
    }
    return -1;
  }

  function pickLowestFreqUniqueTicket(v, k, freq, ticketSet, rng) {
    var elems = [];
    for (var i = 0; i < v; i++) {
      elems.push({ elem: i, f: freq[i], r: rng() });
    }
    elems.sort(function (a, b) {
      if (a.f !== b.f) return a.f - b.f;
      return a.r - b.r;
    });

    // Try greedy first
    var base = elems.slice(0, k).map(function (o) {
      return o.elem;
    });
    base.sort(function (a, b) {
      return a - b;
    });
    if (!ticketSet.has(maskKey(ticketToMask(base)))) {
      return base;
    }

    // Random low-freq perturbation
    for (var attempt = 0; attempt < 200; attempt++) {
      var pool = elems.slice(0, Math.min(v, k + 6));
      shuffleArray(pool, rng);
      var cand = pool.slice(0, k).map(function (o) {
        return o.elem;
      });
      cand.sort(function (a, b) {
        return a - b;
      });
      if (!ticketSet.has(maskKey(ticketToMask(cand)))) {
        return cand;
      }
    }

    // Fallback random unique ticket
    var all = [];
    for (var j = 0; j < v; j++) all.push(j);
    for (var attempt2 = 0; attempt2 < 500; attempt2++) {
      shuffleArray(all, rng);
      var cand2 = all.slice(0, k).sort(function (a, b) {
        return a - b;
      });
      if (!ticketSet.has(maskKey(ticketToMask(cand2)))) {
        return cand2;
      }
    }
    return null;
  }

  // Global 1-swap local search on cov (mutates tickets, cov, freq, ticketSet, stats)
  function runQuadLocalSearch(state, v, k, maxPasses, deadlineMs, rng) {
    var tickets = state.tickets;
    var cov = state.cov;
    var freq = state.freq;
    var ticketSet = state.ticketSet;
    var triplesK = k === 6 ? TRIPLES_5 : TRIPLES_6;

    var order = new Array(tickets.length);
    for (var i = 0; i < tickets.length; i++) order[i] = i;

    for (var pass = 0; pass < maxPasses; pass++) {
      if (nowMs() >= deadlineMs) break;
      var improvedInPass = false;
      shuffleArray(order, rng);

      for (var oi = 0; oi < order.length; oi++) {
        if ((oi & 7) === 0 && nowMs() >= deadlineMs) break;
        var tIdx = order[oi];
        var T = tickets[tIdx];
        var tMask = ticketToMask(T);

        var inTicket = new Uint8Array(v);
        for (var j = 0; j < k; j++) inTicket[T[j]] = 1;

        var bestPos = -1;
        var bestIn = -1;
        var bestDeltaCov = 0;
        var bestDeltaOverlap = 0;
        var bestDeltaFreq = 0;

        for (var pos = 0; pos < k; pos++) {
          var outElem = T[pos];
          var rem = [];
          for (var r = 0; r < k; r++) {
            if (r !== pos) rem.push(T[r]);
          }
          var baseMask = maskWithFlip(tMask.lo, tMask.hi, outElem);

          var lossUnique = 0;
          var outOverlap = 0;
          for (var t = 0; t < triplesK.length; t++) {
            var tr = triplesK[t];
            var qOut = quadIdxSorted3Plus1(rem[tr[0]], rem[tr[1]], rem[tr[2]], outElem);
            var cv = cov[qOut];
            if (cv === 1) lossUnique++;
            outOverlap += cv - 1;
          }

          for (var inElem = 0; inElem < v; inElem++) {
            if (inTicket[inElem]) continue;
            var candMask = maskWithFlip(baseMask.lo, baseMask.hi, inElem);
            if (ticketSet.has(maskKey(candMask))) continue;

            var gainNew = 0;
            var inOverlap = 0;
            for (var t2 = 0; t2 < triplesK.length; t2++) {
              var tr2 = triplesK[t2];
              var qIn = quadIdxSorted3Plus1(rem[tr2[0]], rem[tr2[1]], rem[tr2[2]], inElem);
              var cvIn = cov[qIn];
              if (cvIn === 0) gainNew++;
              inOverlap += cvIn;
            }

            var dCov = gainNew - lossUnique;
            var dOverlap = inOverlap - outOverlap;
            var dFreq = freq[inElem] - (freq[outElem] - 1);

            if (
              dCov > bestDeltaCov ||
              (dCov === bestDeltaCov &&
                (dOverlap < bestDeltaOverlap ||
                  (dOverlap === bestDeltaOverlap && dFreq < bestDeltaFreq)))
            ) {
              bestPos = pos;
              bestIn = inElem;
              bestDeltaCov = dCov;
              bestDeltaOverlap = dOverlap;
              bestDeltaFreq = dFreq;
            }
          }
        }

        if (bestPos !== -1) {
          var oldElem = T[bestPos];
          var newRem = [];
          for (var r2 = 0; r2 < k; r2++) {
            if (r2 !== bestPos) newRem.push(T[r2]);
          }
          var oldMask = ticketToMask(T);
          var newTicket = newRem.concat([bestIn]).sort(function (a, b) {
            return a - b;
          });
          var newMask = ticketToMask(newTicket);

          // Update cov for removed quads
          for (var u = 0; u < triplesK.length; u++) {
            var tru = triplesK[u];
            var qRem = quadIdxSorted3Plus1(newRem[tru[0]], newRem[tru[1]], newRem[tru[2]], oldElem);
            var prev = cov[qRem];
            cov[qRem] = prev - 1;
            if (prev === 1) state.covered--;
            state.overlapSum -= prev - 1;
          }

          // Update cov for added quads
          for (var u2 = 0; u2 < triplesK.length; u2++) {
            var tru2 = triplesK[u2];
            var qAdd = quadIdxSorted3Plus1(newRem[tru2[0]], newRem[tru2[1]], newRem[tru2[2]], bestIn);
            var prevAdd = cov[qAdd];
            cov[qAdd] = prevAdd + 1;
            if (prevAdd === 0) state.covered++;
            state.overlapSum += prevAdd;
          }

          freq[oldElem]--;
          freq[bestIn]++;
          ticketSet.delete(maskKey(oldMask));
          ticketSet.add(maskKey(newMask));
          tickets[tIdx] = newTicket;
          improvedInPass = true;
        }
      }

      if (!improvedInPass) break;
    }
  }

  function computeFreqVariance(freq) {
    var sum = 0;
    var sumSq = 0;
    for (var i = 0; i < freq.length; i++) {
      sum += freq[i];
      sumSq += freq[i] * freq[i];
    }
    var mean = sum / freq.length;
    return sumSq / freq.length - mean * mean;
  }

  function validateInputs(v, k) {
    if (k !== 6 && k !== 7) {
      throw new Error('k must be 6 or 7');
    }
    if (v < k || v > MAX_N) {
      throw new Error('v must be between ' + k + ' and ' + MAX_N);
    }
  }

  /**
   * Mode 1: Maximize distinct 4-tuples covered using exact targetGames tickets of size k.
   */
  function optimizeMaxQuadra(v, k, numGames, options) {
    options = options || {};
    validateInputs(v, k);
    if (!Number.isFinite(numGames) || numGames < 1) {
      throw new Error('numGames must be >= 1');
    }

    var startTime = nowMs();
    var maxPossibleGames = C[v][k];
    var targetGames = Math.min(Math.floor(numGames), maxPossibleGames);
    var cappedToAll = targetGames < Math.floor(numGames);

    if (targetGames === maxPossibleGames) {
      var allTickets = enumerateAllCombinations(v, k);
      return {
        tickets: sortTicketsLex(allTickets),
        cappedToAll: cappedToAll,
        maxPossibleGames: maxPossibleGames,
        elapsedMs: Math.round(nowMs() - startTime)
      };
    }

    var totalQuads = C[v][4];
    var defaultRestarts = targetGames > 150 ? 1 : 3;
    var restarts = typeof options.restarts === 'number' ? options.restarts : defaultRestarts;
    var timeBudgetMs = typeof options.timeBudgetMs === 'number' ? options.timeBudgetMs : 280;
    var deadlineMs = startTime + timeBudgetMs;
    var rng = createRng(options.seed);

    var bestTickets = null;
    var bestCovered = -1;
    var bestOverlap = 1e15;
    var bestFreqVar = 1e15;

    for (var r = 0; r < restarts; r++) {
      if (r > 0 && nowMs() >= deadlineMs) break;

      var cov = new Uint16Array(totalQuads);
      var freq = new Uint16Array(v);
      var ticketSet = new Set();
      var state = {
        tickets: [],
        cov: cov,
        freq: freq,
        ticketSet: ticketSet,
        covered: 0,
        overlapSum: 0
      };

      for (var g = 0; g < targetGames; g++) {
        var ticket = null;
        if (state.covered < totalQuads) {
          var qIdx = findUncoveredQuad(cov, totalQuads, rng);
          if (qIdx !== -1) {
            var seedQuad = unrankQuad(qIdx, v);
            ticket = buildCandidateTicket(seedQuad, v, k, cov, freq, ticketSet, rng);
          }
        }
        if (!ticket) {
          ticket = pickLowestFreqUniqueTicket(v, k, freq, ticketSet, rng);
        }
        if (!ticket) break;

        var quads = ticketQuads(ticket);
        for (var qi = 0; qi < quads.length; qi++) {
          var idx = quads[qi];
          var prev = cov[idx];
          cov[idx] = prev + 1;
          if (prev === 0) state.covered++;
          state.overlapSum += prev;
        }
        for (var ti = 0; ti < k; ti++) freq[ticket[ti]]++;
        ticketSet.add(maskKey(ticketToMask(ticket)));
        state.tickets.push(ticket);
      }

      var perRestartDeadline = Math.min(
        deadlineMs,
        startTime + ((r + 1) * timeBudgetMs) / restarts + 30
      );
      runQuadLocalSearch(state, v, k, 40, perRestartDeadline, rng);

      var freqVar = computeFreqVariance(state.freq);
      if (
        state.covered > bestCovered ||
        (state.covered === bestCovered &&
          (state.overlapSum < bestOverlap ||
            (state.overlapSum === bestOverlap && freqVar < bestFreqVar)))
      ) {
        bestCovered = state.covered;
        bestOverlap = state.overlapSum;
        bestFreqVar = freqVar;
        bestTickets = state.tickets.map(function (t) {
          return t.slice();
        });
      }

      // Early exit if full quad coverage and near-zero overlap or single-ticket perfection
      if (bestCovered === totalQuads && bestOverlap === 0) {
        break;
      }
    }

    return {
      tickets: sortTicketsLex(bestTickets || []),
      cappedToAll: cappedToAll,
      maxPossibleGames: maxPossibleGames,
      elapsedMs: Math.round(nowMs() - startTime)
    };
  }

  /**
   * Mode 2: Cover 100% of all 4-tuples ("Fechamento 4 se 4")
   */
  function optimizeCover4If4(v, k, options) {
    options = options || {};
    validateInputs(v, k);
    var startTime = nowMs();
    var totalQuads = C[v][4];
    var lowerBound = Math.ceil(totalQuads / C[k][4]);
    var maxSupportedV = k === 6 ? 16 : 18;

    if (v > maxSupportedV) {
      return {
        tickets: [],
        achievedFullCoverage: false,
        hitCap: false,
        lowerBound: lowerBound,
        unsupportedReason:
          'Fechamento 4 se 4 suportado até ' +
          maxSupportedV +
          ' dezenas para jogos de ' +
          k +
          ' números (evita excesso de jogos/memória).',
        elapsedMs: Math.round(nowMs() - startTime)
      };
    }

    if (v === k) {
      var single = [];
      for (var s = 0; s < k; s++) single.push(s);
      return {
        tickets: [single],
        achievedFullCoverage: true,
        hitCap: false,
        lowerBound: 1,
        elapsedMs: Math.round(nowMs() - startTime)
      };
    }

    var maxGames = typeof options.maxGames === 'number' ? options.maxGames : 250;
    var timeBudgetMs = typeof options.timeBudgetMs === 'number' ? options.timeBudgetMs : 600;
    var deadlineMs = startTime + timeBudgetMs;
    var rng = createRng(options.seed);

    var cov = new Uint16Array(totalQuads);
    var freq = new Uint16Array(v);
    var ticketSet = new Set();
    var state = {
      tickets: [],
      cov: cov,
      freq: freq,
      ticketSet: ticketSet,
      covered: 0,
      overlapSum: 0
    };

    // Greedy phase
    while (state.covered < totalQuads && state.tickets.length < maxGames && nowMs() < deadlineMs) {
      var bestCand = null;
      var bestCandNew = -1;
      var bestCandOverlap = 1e9;
      var bestCandFreqSum = 1e9;

      // Sample up to 6 uncovered seeds
      var sampleCount = 6;
      var checked = 0;
      var cursor = Math.floor(rng() * totalQuads);
      for (var tries = 0; tries < totalQuads && checked < sampleCount; tries++) {
        var qIdx = cursor + Math.floor((tries * totalQuads) / sampleCount);
        if (qIdx >= totalQuads) qIdx %= totalQuads;
        // Find next uncovered from qIdx
        var found = -1;
        for (var step = 0; step < Math.min(totalQuads, 200); step++) {
          var probe = (qIdx + step) % totalQuads;
          if (cov[probe] === 0) {
            found = probe;
            break;
          }
        }
        if (found === -1) {
          found = findUncoveredQuad(cov, totalQuads, rng);
        }
        if (found === -1) break;
        checked++;

        var cand = buildCandidateTicket(unrankQuad(found, v), v, k, cov, freq, ticketSet, rng);
        if (!cand) continue;

        var cQuads = ticketQuads(cand);
        var newCov = 0;
        var ov = 0;
        for (var qi = 0; qi < cQuads.length; qi++) {
          var cv = cov[cQuads[qi]];
          if (cv === 0) newCov++;
          ov += cv;
        }
        var fSum = 0;
        for (var fi = 0; fi < k; fi++) fSum += freq[cand[fi]];

        if (
          newCov > bestCandNew ||
          (newCov === bestCandNew &&
            (ov < bestCandOverlap || (ov === bestCandOverlap && fSum < bestCandFreqSum)))
        ) {
          bestCand = cand;
          bestCandNew = newCov;
          bestCandOverlap = ov;
          bestCandFreqSum = fSum;
        }
      }

      if (!bestCand) break;

      var commitQuads = ticketQuads(bestCand);
      for (var qj = 0; qj < commitQuads.length; qj++) {
        var idx2 = commitQuads[qj];
        var prev2 = cov[idx2];
        cov[idx2] = prev2 + 1;
        if (prev2 === 0) state.covered++;
        state.overlapSum += prev2;
      }
      for (var tj = 0; tj < k; tj++) freq[bestCand[tj]]++;
      ticketSet.add(maskKey(ticketToMask(bestCand)));
      state.tickets.push(bestCand);
    }

    function pruneRedundantQuadTickets() {
      var changed = true;
      while (changed) {
        changed = false;
        for (var idx = state.tickets.length - 1; idx >= 0; idx--) {
          var t = state.tickets[idx];
          var qs = ticketQuads(t);
          var redundant = true;
          for (var qi = 0; qi < qs.length; qi++) {
            if (cov[qs[qi]] <= 1) {
              redundant = false;
              break;
            }
          }
          if (redundant) {
            for (var qj = 0; qj < qs.length; qj++) {
              var q = qs[qj];
              cov[q]--;
              state.overlapSum -= cov[q];
            }
            for (var ti = 0; ti < k; ti++) freq[t[ti]]--;
            ticketSet.delete(maskKey(ticketToMask(t)));
            state.tickets.splice(idx, 1);
            changed = true;
          }
        }
      }
    }

    // Reduction phase if full coverage was achieved
    if (state.covered === totalQuads) {
      pruneRedundantQuadTickets();

      var attempts = 0;
      while (nowMs() < deadlineMs && state.tickets.length > lowerBound && attempts < 30) {
        attempts++;
        // Find ticket with smallest unique-cover count
        var candList = [];
        for (var ti = 0; ti < state.tickets.length; ti++) {
          var qs = ticketQuads(state.tickets[ti]);
          var uniq = 0;
          for (var qi = 0; qi < qs.length; qi++) {
            if (cov[qs[qi]] === 1) uniq++;
          }
          candList.push({ idx: ti, uniq: uniq });
        }
        candList.sort(function (a, b) {
          return a.uniq - b.uniq;
        });

        var reduced = false;
        for (var ci = 0; ci < Math.min(3, candList.length); ci++) {
          if (nowMs() >= deadlineMs) break;
          var removeIdx = candList[ci].idx;

          // Snapshot state
          var snapCov = new Uint16Array(cov);
          var snapFreq = new Uint16Array(freq);
          var snapTickets = state.tickets.map(function (t) {
            return t.slice();
          });
          var snapSet = new Set(ticketSet);
          var snapCovered = state.covered;
          var snapOverlap = state.overlapSum;

          // Remove ticket
          var removedT = state.tickets.splice(removeIdx, 1)[0];
          var rQuads = ticketQuads(removedT);
          for (var rqi = 0; rqi < rQuads.length; rqi++) {
            var qId = rQuads[rqi];
            var pv = cov[qId];
            cov[qId] = pv - 1;
            if (pv === 1) state.covered--;
            state.overlapSum -= pv - 1;
          }
          for (var rti = 0; rti < k; rti++) freq[removedT[rti]]--;
          ticketSet.delete(maskKey(ticketToMask(removedT)));

          runQuadLocalSearch(state, v, k, 25, Math.min(deadlineMs, nowMs() + 120), rng);

          if (state.covered === totalQuads) {
            pruneRedundantQuadTickets();
            reduced = true;
            break;
          } else {
            // Rollback
            cov.set(snapCov);
            freq.set(snapFreq);
            state.tickets = snapTickets;
            ticketSet.clear();
            snapSet.forEach(function (val) {
              ticketSet.add(val);
            });
            state.covered = snapCovered;
            state.overlapSum = snapOverlap;
          }
        }
        if (!reduced) break;
      }
    }

    return {
      tickets: sortTicketsLex(state.tickets),
      achievedFullCoverage: state.covered === totalQuads,
      hitCap: state.covered < totalQuads && state.tickets.length >= maxGames,
      lowerBound: lowerBound,
      elapsedMs: Math.round(nowMs() - startTime)
    };
  }

  /**
   * Mode 3: Cover 100% of all 6-subsets with at least 4 matches ("Fechamento 4 se 6")
   */
  function optimizeCover4If6(v, k, options) {
    options = options || {};
    validateInputs(v, k);
    var startTime = nowMs();

    if (v > 18) {
      return {
        tickets: [],
        achievedFullCoverage: false,
        hitCap: false,
        unsupportedReason:
          'Fechamento 4 se 6 suportado até 18 dezenas (para garantir desempenho instantâneo no navegador).',
        elapsedMs: Math.round(nowMs() - startTime)
      };
    }

    // Pigeonhole fast path: if v <= k + 2, any 1 ticket shares at least k + 6 - v >= 4 numbers with any 6-subset
    if (v <= k + 2) {
      var single = [];
      for (var i = 0; i < k; i++) single.push(i);
      return {
        tickets: [single],
        achievedFullCoverage: true,
        hitCap: false,
        elapsedMs: Math.round(nowMs() - startTime)
      };
    }

    var maxGames = typeof options.maxGames === 'number' ? options.maxGames : 250;
    var timeBudgetMs = typeof options.timeBudgetMs === 'number' ? options.timeBudgetMs : 650;
    var deadlineMs = startTime + timeBudgetMs;
    var rng = createRng(options.seed);

    // Enumerate all S = C[v][6] 6-subsets as 32-bit masks (since v <= 18)
    var S = C[v][6];
    var sixMasks = new Int32Array(S);
    var sixIdx = 0;
    for (var a = 0; a < v - 5; a++) {
      var mA = 1 << a;
      for (var b = a + 1; b < v - 4; b++) {
        var mB = mA | (1 << b);
        for (var c = b + 1; c < v - 3; c++) {
          var mC = mB | (1 << c);
          for (var d = c + 1; d < v - 2; d++) {
            var mD = mC | (1 << d);
            for (var e = d + 1; e < v - 1; e++) {
              var mE = mD | (1 << e);
              for (var f = e + 1; f < v; f++) {
                sixMasks[sixIdx++] = mE | (1 << f);
              }
            }
          }
        }
      }
    }

    var sixCov = new Uint16Array(S);
    var covered6 = 0;
    var tickets = [];
    var ticketMasks = [];
    var ticketSet = new Set();

    function mask32Of(arr) {
      var m = 0;
      for (var i = 0; i < arr.length; i++) m |= 1 << arr[i];
      return m;
    }

    function extractElements32(mask) {
      var res = [];
      for (var i = 0; i < v; i++) {
        if ((mask & (1 << i)) !== 0) res.push(i);
      }
      return res;
    }

    function countUncoveredHit(candMask, uncovIndices) {
      var hit = 0;
      for (var i = 0; i < uncovIndices.length; i++) {
        if (popcount32(candMask & sixMasks[uncovIndices[i]]) >= 4) {
          hit++;
        }
      }
      return hit;
    }

    function countTotalHit(candMask) {
      var hit = 0;
      for (var i = 0; i < S; i++) {
        if (popcount32(candMask & sixMasks[i]) >= 4) hit++;
      }
      return hit;
    }

    // Greedy loop
    while (covered6 < S && tickets.length < maxGames && nowMs() < deadlineMs) {
      var uncovIndices = [];
      for (var i = 0; i < S; i++) {
        if (sixCov[i] === 0) uncovIndices.push(i);
      }
      if (uncovIndices.length === 0) break;

      // Pick a few uncovered 6-subsets as seeds, build and hill-climb candidate tickets
      var bestMask = 0;
      var bestNewHit = -1;
      var bestTotalHit = -1;

      var numSeeds = Math.min(3, uncovIndices.length);
      for (var sIdx = 0; sIdx < numSeeds; sIdx++) {
        var pickIdx = uncovIndices[Math.floor((sIdx * uncovIndices.length) / numSeeds)];
        var seed6Elems = extractElements32(sixMasks[pickIdx]);
        // Start with 4 elements from seed6 + (k - 4) elements maximizing uncovered 6-subsets
        shuffleArray(seed6Elems, rng);
        var curElems = seed6Elems.slice(0, 4);
        var inCur = new Uint8Array(v);
        for (var ci = 0; ci < 4; ci++) inCur[curElems[ci]] = 1;

        var curMask = mask32Of(curElems);
        while (curElems.length < k) {
          var isLast = curElems.length === k - 1;
          var bestAdd = -1;
          var bestAddHit = -1;
          // If still < 4 + (k-4) elements, score by popcount >= 4 or partial overlap when < 6
          for (var x = 0; x < v; x++) {
            if (inCur[x]) continue;
            var candM = curMask | (1 << x);
            if (isLast && ticketSet.has(candM)) continue;
            var h = 0;
            if (isLast) {
              h = countUncoveredHit(candM, uncovIndices);
            } else {
              // k=7, curElems.length=4 -> size 5: count >= 3 or >= 4
              for (var ui = 0; ui < uncovIndices.length; ui++) {
                var pc = popcount32(candM & sixMasks[uncovIndices[ui]]);
                if (pc >= 4) h += 10;
                else if (pc === 3) h += 1;
              }
            }
            if (h > bestAddHit) {
              bestAddHit = h;
              bestAdd = x;
            }
          }
          if (bestAdd === -1) break;
          curElems.push(bestAdd);
          inCur[bestAdd] = 1;
          curMask |= 1 << bestAdd;
        }

        if (curElems.length !== k) continue;

        // 1-swap hill climbing on curMask against uncovIndices
        var curHit = countUncoveredHit(curMask, uncovIndices);
        var improved = true;
        var passes = 0;
        while (improved && passes < 6 && nowMs() < deadlineMs) {
          improved = false;
          passes++;
          for (var pos = 0; pos < curElems.length; pos++) {
            var outE = curElems[pos];
            var baseM = curMask & ~(1 << outE);
            var bestIn = -1;
            var bestInHit = curHit;
            for (var inE = 0; inE < v; inE++) {
              if (inCur[inE]) continue;
              var testM = baseM | (1 << inE);
              if (ticketSet.has(testM)) continue;
              var testHit = countUncoveredHit(testM, uncovIndices);
              if (testHit > bestInHit) {
                bestInHit = testHit;
                bestIn = inE;
              }
            }
            if (bestIn !== -1) {
              inCur[outE] = 0;
              inCur[bestIn] = 1;
              curElems[pos] = bestIn;
              curMask = baseM | (1 << bestIn);
              curHit = bestInHit;
              improved = true;
            }
          }
        }

        var totalHit = countTotalHit(curMask);
        if (
          curHit > bestNewHit ||
          (curHit === bestNewHit && totalHit > bestTotalHit)
        ) {
          bestMask = curMask;
          bestNewHit = curHit;
          bestTotalHit = totalHit;
        }
      }

      if (bestMask === 0) break;

      var newTicket = extractElements32(bestMask);
      tickets.push(newTicket);
      ticketMasks.push(bestMask);
      ticketSet.add(bestMask);
      for (var si = 0; si < S; si++) {
        if (popcount32(bestMask & sixMasks[si]) >= 4) {
          if (sixCov[si] === 0) covered6++;
          sixCov[si]++;
        }
      }
    }

    function pruneRedundantSix() {
      var changed = true;
      while (changed) {
        changed = false;
        for (var ti = tickets.length - 1; ti >= 0; ti--) {
          var tM = ticketMasks[ti];
          var redundant = true;
          for (var si = 0; si < S; si++) {
            if (popcount32(tM & sixMasks[si]) >= 4 && sixCov[si] <= 1) {
              redundant = false;
              break;
            }
          }
          if (redundant) {
            for (var sj = 0; sj < S; sj++) {
              if (popcount32(tM & sixMasks[sj]) >= 4) {
                sixCov[sj]--;
              }
            }
            ticketSet.delete(tM);
            ticketMasks.splice(ti, 1);
            tickets.splice(ti, 1);
            changed = true;
          }
        }
      }
    }

    // Reduction phase for 4-se-6
    if (covered6 === S && tickets.length > 1) {
      pruneRedundantSix();

      var attempts = 0;
      while (nowMs() < deadlineMs && tickets.length > 2 && attempts < 20) {
        attempts++;
        var uniqCounts = [];
        for (var ti = 0; ti < tickets.length; ti++) {
          var tM = ticketMasks[ti];
          var u = 0;
          for (var si = 0; si < S; si++) {
            if (sixCov[si] === 1 && popcount32(tM & sixMasks[si]) >= 4) u++;
          }
          uniqCounts.push({ idx: ti, uniq: u });
        }
        uniqCounts.sort(function (a, b) {
          return a.uniq - b.uniq;
        });

        var reduced = false;
        for (var ci = 0; ci < Math.min(3, uniqCounts.length); ci++) {
          if (nowMs() >= deadlineMs) break;
          var removeIdx = uniqCounts[ci].idx;

          var snapCov = new Uint16Array(sixCov);
          var snapCovered = covered6;
          var snapMasks = ticketMasks.slice();
          var snapTickets = tickets.map(function (t) {
            return t.slice();
          });
          var snapSet = new Set(ticketSet);

          var remMask = ticketMasks.splice(removeIdx, 1)[0];
          tickets.splice(removeIdx, 1);
          ticketSet.delete(remMask);
          for (var si2 = 0; si2 < S; si2++) {
            if (popcount32(remMask & sixMasks[si2]) >= 4) {
              if (sixCov[si2] === 1) covered6--;
              sixCov[si2]--;
            }
          }

          // Local search recovery on sixCov
          var recoveryDeadline = Math.min(deadlineMs, nowMs() + 120);
          var pass = 0;
          while (covered6 < S && pass < 12 && nowMs() < recoveryDeadline) {
            pass++;
            var anyMove = false;
            var uncovList = [];
            for (var ui = 0; ui < S; ui++) {
              if (sixCov[ui] === 0) uncovList.push(ui);
            }
            if (uncovList.length === 0) break;

            for (var ti2 = 0; ti2 < tickets.length && covered6 < S; ti2++) {
              if (nowMs() >= recoveryDeadline) break;
              var curT = tickets[ti2];
              var curM = ticketMasks[ti2];

              // Collect indices where this ticket is the unique cover (sixCov === 1)
              var uniqueHit = [];
              for (var si3 = 0; si3 < S; si3++) {
                if (sixCov[si3] === 1 && popcount32(curM & sixMasks[si3]) >= 4) {
                  uniqueHit.push(si3);
                }
              }

              var inCurT = new Uint8Array(v);
              for (var ei = 0; ei < curT.length; ei++) inCurT[curT[ei]] = 1;

              var bPos = -1;
              var bIn = -1;
              var bDelta = 0;

              for (var pos = 0; pos < curT.length; pos++) {
                var outE = curT[pos];
                var baseM = curM & ~(1 << outE);

                for (var inE = 0; inE < v; inE++) {
                  if (inCurT[inE]) continue;
                  var newM = baseM | (1 << inE);
                  if (ticketSet.has(newM)) continue;

                  var gain = 0;
                  for (var gi = 0; gi < uncovList.length; gi++) {
                    if (popcount32(newM & sixMasks[uncovList[gi]]) >= 4) gain++;
                  }
                  if (gain === 0) continue;

                  var loss = 0;
                  for (var li = 0; li < uniqueHit.length; li++) {
                    if (popcount32(newM & sixMasks[uniqueHit[li]]) < 4) loss++;
                  }

                  var delta = gain - loss;
                  if (delta > bDelta) {
                    bDelta = delta;
                    bPos = pos;
                    bIn = inE;
                  }
                }
              }

              if (bPos !== -1) {
                var oldM = curM;
                var oldE = curT[bPos];
                var nextM = (oldM & ~(1 << oldE)) | (1 << bIn);
                for (var sj = 0; sj < S; sj++) {
                  var wasHit = popcount32(oldM & sixMasks[sj]) >= 4;
                  var isHit = popcount32(nextM & sixMasks[sj]) >= 4;
                  if (wasHit && !isHit) {
                    if (sixCov[sj] === 1) covered6--;
                    sixCov[sj]--;
                  } else if (!wasHit && isHit) {
                    if (sixCov[sj] === 0) covered6++;
                    sixCov[sj]++;
                  }
                }
                ticketSet.delete(oldM);
                ticketSet.add(nextM);
                ticketMasks[ti2] = nextM;
                tickets[ti2] = extractElements32(nextM);
                anyMove = true;
                uncovList = [];
                for (var ui2 = 0; ui2 < S; ui2++) {
                  if (sixCov[ui2] === 0) uncovList.push(ui2);
                }
              }
            }
            if (!anyMove) break;
          }

          if (covered6 === S) {
            pruneRedundantSix();
            reduced = true;
            break;
          } else {
            sixCov.set(snapCov);
            covered6 = snapCovered;
            ticketMasks = snapMasks;
            tickets = snapTickets;
            ticketSet.clear();
            snapSet.forEach(function (val) {
              ticketSet.add(val);
            });
          }
        }
        if (!reduced) break;
      }
    }

    return {
      tickets: sortTicketsLex(tickets),
      achievedFullCoverage: covered6 === S,
      hitCap: covered6 < S && tickets.length >= maxGames,
      elapsedMs: Math.round(nowMs() - startTime)
    };
  }

  /**
   * Compute exact reference statistics for a single multiple bet of baselineN numbers (7..20)
   */
  function getBaselineStats(baselineN, unitPrice) {
    if (baselineN === undefined) {
      baselineN = 8;
    }
    if (!Number.isInteger(baselineN) || baselineN < 7 || baselineN > 20) {
      throw new RangeError('baselineN must be an integer between 7 and 20');
    }
    if (typeof unitPrice !== 'number' || unitPrice <= 0) {
      unitPrice = 6;
    }

    var comb6 = C[baselineN][6];
    var cost = comb6 * unitPrice;
    var quads = C[baselineN][4];
    var quinas = C[baselineN][5];
    var outside = 60 - baselineN;
    var probQuadra =
      (C[baselineN][4] * C[outside][2] +
        C[baselineN][5] * C[outside][1] +
        C[baselineN][6]) /
      UNIVERSE_SENAS;
    var oddsQuadra = Math.round(1 / probQuadra);
    var probQuina =
      (C[baselineN][5] * C[outside][1] + C[baselineN][6]) / UNIVERSE_SENAS;
    var oddsQuina = Math.round(1 / probQuina);
    var probSena = comb6 / UNIVERSE_SENAS;
    var oddsSena = Math.round(1 / probSena);

    return {
      n: baselineN,
      comb6: comb6,
      cost: cost,
      quads: quads,
      quinas: quinas,
      quadUniverseCoverage: quads / UNIVERSE_QUADS,
      quinaUniverseCoverage: quinas / UNIVERSE_QUINAS,
      senaUniverseCoverage: comb6 / UNIVERSE_SENAS,
      probQuadra: probQuadra,
      oddsQuadra: oddsQuadra,
      probQuina: probQuina,
      oddsQuina: oddsQuina,
      probSena: probSena,
      oddsSena: oddsSena,
      expectedQuadras: comb6 * (SIMPLE_QUADRA_HITS / UNIVERSE_SENAS),
      expectedQuinas: comb6 * (SIMPLE_QUINA_HITS / UNIVERSE_SENAS),
      expectedSenas: comb6 / UNIVERSE_SENAS,
      quadrasOn4Hits: C[baselineN - 4][2],
      quinasOn6Hits: 6 * (baselineN - 6),
      quadrasOn6Hits: 15 * C[baselineN - 6][2]
    };
  }

  /**
   * Evaluate exact/estimated probabilities, coverage, frequency balance, and comparison vs reference bet
   */
  function evaluateTickets(v, k, tickets, unitPrice, baselineN) {
    validateInputs(v, k);
    if (typeof unitPrice !== 'number' || unitPrice <= 0) {
      unitPrice = 6;
    }

    var totalQuads = C[v][4];
    var cov4 = new Uint8Array(totalQuads);
    var c4 = 0;
    var freq = new Array(v);
    for (var fi = 0; fi < v; fi++) freq[fi] = 0;

    var tMasks = new Array(tickets.length);
    for (var ti = 0; ti < tickets.length; ti++) {
      var t = tickets[ti];
      tMasks[ti] = ticketToMask(t);
      for (var ei = 0; ei < t.length; ei++) {
        freq[t[ei]]++;
      }
      var qs = ticketQuads(t);
      for (var qi = 0; qi < qs.length; qi++) {
        var idx = qs[qi];
        if (cov4[idx] === 0) {
          cov4[idx] = 1;
          c4++;
        }
      }
    }

    var p4 = totalQuads > 0 ? c4 / totalQuads : 0;

    var total5 = C[v][5];
    var total6 = C[v][6];
    var c5 = 0;
    var c6 = 0;
    var h6_5 = 0;
    var p5 = 0;
    var p6 = 0;
    var isEstimated56 = v > 20;

    if (tickets.length > 0) {
      if (!isEstimated56) {
        // Exact 32-bit bitmask enumeration for v <= 20
        var tMasks32 = new Int32Array(tickets.length);
        for (var mIdx = 0; mIdx < tickets.length; mIdx++) {
          tMasks32[mIdx] = tMasks[mIdx].lo;
        }

        // 5-subsets
        for (var a = 0; a < v - 4; a++) {
          var mA = 1 << a;
          for (var b = a + 1; b < v - 3; b++) {
            var mB = mA | (1 << b);
            for (var c = b + 1; c < v - 2; c++) {
              var mC = mB | (1 << c);
              for (var d = c + 1; d < v - 1; d++) {
                var mD = mC | (1 << d);
                for (var e = d + 1; e < v; e++) {
                  var sub5 = mD | (1 << e);
                  for (var ti5 = 0; ti5 < tMasks32.length; ti5++) {
                    if (popcount32(sub5 & tMasks32[ti5]) >= 4) {
                      c5++;
                      break;
                    }
                  }
                }
              }
            }
          }
        }
        p5 = total5 > 0 ? c5 / total5 : 0;

        // 6-subsets
        for (var a6 = 0; a6 < v - 5; a6++) {
          var mA6 = 1 << a6;
          for (var b6 = a6 + 1; b6 < v - 4; b6++) {
            var mB6 = mA6 | (1 << b6);
            for (var c6i = b6 + 1; c6i < v - 3; c6i++) {
              var mC6 = mB6 | (1 << c6i);
              for (var d6 = c6i + 1; d6 < v - 2; d6++) {
                var mD6 = mC6 | (1 << d6);
                for (var e6 = d6 + 1; e6 < v - 1; e6++) {
                  var mE6 = mD6 | (1 << e6);
                  for (var f6 = e6 + 1; f6 < v; f6++) {
                    var sub6 = mE6 | (1 << f6);
                    var hit4 = false;
                    var hit5 = false;
                    for (var ti6 = 0; ti6 < tMasks32.length; ti6++) {
                      var pc6 = popcount32(sub6 & tMasks32[ti6]);
                      if (pc6 >= 4) hit4 = true;
                      if (pc6 >= 5) hit5 = true;
                      if (hit4 && hit5) break;
                    }
                    if (hit4) c6++;
                    if (hit5) h6_5++;
                  }
                }
              }
            }
          }
        }
        p6 = total6 > 0 ? c6 / total6 : 0;
      } else if (v === 60) {
        // High-precision importance sampling for full 60-number universe (near-zero variance in ~3ms)
        var rng60 = createRng(7331 + k * 13 + tickets.length * 17);
        var w4 = C[k][4] * C[60 - k][2];
        var w5 = C[k][5] * C[60 - k][1];
        var w6 = C[k][6];
        var H4 = w4 + w5 + w6;
        var H5 = w5 + w6;
        var w5_4 = C[k][4] * (60 - k);
        var w5_5 = C[k][5];
        var H4_5 = w5_4 + w5_5;

        function sampleDrawFromTicket(tk, h, drawSize) {
          var inTk = new Uint8Array(60);
          for (var z = 0; z < tk.length; z++) inTk[tk[z]] = 1;
          var tkCopy = tk.slice();
          for (var a = 0; a < h; a++) {
            var ra = a + Math.floor(rng60() * (tkCopy.length - a));
            var tmpA = tkCopy[a];
            tkCopy[a] = tkCopy[ra];
            tkCopy[ra] = tmpA;
          }
          var lo = 0;
          var hi = 0;
          for (var b = 0; b < h; b++) {
            var el = tkCopy[b];
            if (el < 30) lo |= 1 << el;
            else hi |= 1 << (el - 30);
          }
          var needOut = drawSize - h;
          var pickedOut = 0;
          while (pickedOut < needOut) {
            var cand = Math.floor(rng60() * 60);
            if (inTk[cand]) continue;
            inTk[cand] = 1;
            if (cand < 30) lo |= 1 << cand;
            else hi |= 1 << (cand - 30);
            pickedOut++;
          }
          return { lo: lo, hi: hi };
        }

        // 1. Estimate c6 (6-subsets hitting >= 4)
        var samples6 = 4000;
        var invSum6 = 0;
        for (var s6 = 0; s6 < samples6; s6++) {
          var ti6i = Math.floor(rng60() * tickets.length);
          var u6 = rng60() * H4;
          var h6 = u6 < w4 ? 4 : u6 < w4 + w5 ? 5 : 6;
          var dm6 = sampleDrawFromTicket(tickets[ti6i], h6, 6);
          var mult6 = 0;
          for (var tj6 = 0; tj6 < tMasks.length; tj6++) {
            if (popcount32(dm6.lo & tMasks[tj6].lo) + popcount32(dm6.hi & tMasks[tj6].hi) >= 4) {
              mult6++;
            }
          }
          if (mult6 > 0) invSum6 += 1 / mult6;
        }
        c6 = Math.min(total6, Math.round(tickets.length * H4 * (invSum6 / samples6)));
        p6 = c6 / total6;

        // 2. Compute h6_5 (6-subsets hitting >= 5): exact if 0 repeated quadras!
        if (c4 === tickets.length * C[k][4]) {
          h6_5 = Math.min(total6, tickets.length * H5);
        } else {
          var samples65 = 2000;
          var invSum65 = 0;
          for (var s65 = 0; s65 < samples65; s65++) {
            var ti65 = Math.floor(rng60() * tickets.length);
            var h65 = rng60() * H5 < w5 ? 5 : 6;
            var dm65 = sampleDrawFromTicket(tickets[ti65], h65, 6);
            var mult65 = 0;
            for (var tj65 = 0; tj65 < tMasks.length; tj65++) {
              if (popcount32(dm65.lo & tMasks[tj65].lo) + popcount32(dm65.hi & tMasks[tj65].hi) >= 5) {
                mult65++;
              }
            }
            if (mult65 > 0) invSum65 += 1 / mult65;
          }
          h6_5 = Math.min(total6, Math.round(tickets.length * H5 * (invSum65 / samples65)));
        }

        // 3. Estimate c5 (5-subsets hitting >= 4)
        var samples5 = 2000;
        var invSum5 = 0;
        for (var s5 = 0; s5 < samples5; s5++) {
          var ti5i = Math.floor(rng60() * tickets.length);
          var h5 = rng60() * H4_5 < w5_4 ? 4 : 5;
          var dm5 = sampleDrawFromTicket(tickets[ti5i], h5, 5);
          var mult5 = 0;
          for (var tj5 = 0; tj5 < tMasks.length; tj5++) {
            if (popcount32(dm5.lo & tMasks[tj5].lo) + popcount32(dm5.hi & tMasks[tj5].hi) >= 4) {
              mult5++;
            }
          }
          if (mult5 > 0) invSum5 += 1 / mult5;
        }
        c5 = Math.min(total5, Math.round(tickets.length * H4_5 * (invSum5 / samples5)));
        p5 = c5 / total5;
      } else {
        // Monte Carlo with 25,000 samples for 20 < v < 60 using 60-bit masks
        var samples = 25000;
        var rng = createRng(1337 + v * 31 + k * 7 + tickets.length);
        var pool = new Array(v);
        for (var pi = 0; pi < v; pi++) pool[pi] = pi;

        var hit5 = 0;
        var hit6 = 0;
        var hit6_5Count = 0;

        for (var s = 0; s < samples; s++) {
          // Fisher-Yates partial shuffle for first 6 elements
          for (var j = 0; j < 6; j++) {
            var rIdx = j + Math.floor(rng() * (v - j));
            var tmp = pool[j];
            pool[j] = pool[rIdx];
            pool[rIdx] = tmp;
          }

          var lo5 = 0;
          var hi5 = 0;
          for (var x5 = 0; x5 < 5; x5++) {
            var el5 = pool[x5];
            if (el5 < 30) lo5 |= 1 << el5;
            else hi5 |= 1 << (el5 - 30);
          }

          for (var t5 = 0; t5 < tMasks.length; t5++) {
            if (popcount32(lo5 & tMasks[t5].lo) + popcount32(hi5 & tMasks[t5].hi) >= 4) {
              hit5++;
              break;
            }
          }

          var el6 = pool[5];
          var lo6 = lo5;
          var hi6 = hi5;
          if (el6 < 30) lo6 |= 1 << el6;
          else hi6 |= 1 << (el6 - 30);

          var hit6_4 = false;
          var hit6_5 = false;
          for (var t6 = 0; t6 < tMasks.length; t6++) {
            var pc6mc = popcount32(lo6 & tMasks[t6].lo) + popcount32(hi6 & tMasks[t6].hi);
            if (pc6mc >= 4) hit6_4 = true;
            if (pc6mc >= 5) hit6_5 = true;
            if (hit6_4 && hit6_5) break;
          }
          if (hit6_4) hit6++;
          if (hit6_5) hit6_5Count++;
        }

        p5 = hit5 / samples;
        p6 = hit6 / samples;
        c5 = Math.round(p5 * total5);
        c6 = Math.round(p6 * total6);
        h6_5 = Math.round((hit6_5Count / samples) * total6);
      }
    }

    var outside = 60 - v;
    var probQuadra =
      (c4 * C[outside][2] + c5 * C[outside][1] + c6) / UNIVERSE_SENAS;
    var oddsQuadra = probQuadra > 0 ? Math.round(1 / probQuadra) : Infinity;

    // Distinct Quinas (5-subsets) covered across all tickets
    var quinaSet = new Set();
    for (var tq = 0; tq < tickets.length; tq++) {
      var tkq = tickets[tq];
      if (k === 6) {
        for (var omitQ6 = 0; omitQ6 < 6; omitQ6++) {
          var subQ6 = [];
          for (var pq6 = 0; pq6 < 6; pq6++) {
            if (pq6 !== omitQ6) subQ6.push(tkq[pq6]);
          }
          quinaSet.add(maskKey(ticketToMask(subQ6)));
        }
      } else {
        for (var o1 = 0; o1 < 7; o1++) {
          for (var o2 = o1 + 1; o2 < 7; o2++) {
            var subQ7 = [];
            for (var pq7 = 0; pq7 < 7; pq7++) {
              if (pq7 !== o1 && pq7 !== o2) subQ7.push(tkq[pq7]);
            }
            quinaSet.add(maskKey(ticketToMask(subQ7)));
          }
        }
      }
    }
    var distinctQuinas = quinaSet.size;
    var probQuina = (distinctQuinas * C[outside][1] + h6_5) / UNIVERSE_SENAS;
    var oddsQuina = probQuina > 0 ? Math.round(1 / probQuina) : Infinity;

    // Distinct Senas covered & simultaneous Quinas/Quadras won if a covered Sena is drawn
    var distinctSenas = 0;
    var avgQuinasOnSena = 0;
    var avgQuadrasOnSena = 0;
    if (k === 6) {
      distinctSenas = tickets.length;
      if (tickets.length > 1) {
        var sumQ5_6 = 0;
        var sumQ4_6 = 0;
        for (var i6 = 0; i6 < tickets.length; i6++) {
          var mI = tMasks[i6];
          for (var j6 = 0; j6 < tickets.length; j6++) {
            if (j6 === i6) continue;
            var pcSim6 = intersectPopcount(mI, tMasks[j6]);
            if (pcSim6 === 5) sumQ5_6++;
            else if (pcSim6 === 4) sumQ4_6++;
          }
        }
        avgQuinasOnSena = sumQ5_6 / tickets.length;
        avgQuadrasOnSena = sumQ4_6 / tickets.length;
      }
    } else {
      var senaSet = new Set();
      var senaMasks = [];
      for (var ts = 0; ts < tickets.length; ts++) {
        var tk = tickets[ts];
        for (var omit = 0; omit < 7; omit++) {
          var subArr = [];
          for (var p = 0; p < 7; p++) {
            if (p !== omit) subArr.push(tk[p]);
          }
          var sMask = ticketToMask(subArr);
          var sKey = maskKey(sMask);
          if (!senaSet.has(sKey)) {
            senaSet.add(sKey);
            senaMasks.push(sMask);
          }
        }
      }
      distinctSenas = senaSet.size;
      if (senaMasks.length > 0) {
        var sampleLimit = Math.min(100, senaMasks.length);
        var sumQ5_7 = 0;
        var sumQ4_7 = 0;
        for (var si7 = 0; si7 < sampleLimit; si7++) {
          var sIdx7 = Math.floor((si7 * senaMasks.length) / sampleLimit);
          var sm7 = senaMasks[sIdx7];
          for (var tj7 = 0; tj7 < tMasks.length; tj7++) {
            var pcSim7 = intersectPopcount(sm7, tMasks[tj7]);
            if (pcSim7 === 6) {
              sumQ5_7 += 6;
            } else if (pcSim7 === 5) {
              sumQ5_7 += 2;
              sumQ4_7 += 5;
            } else if (pcSim7 === 4) {
              sumQ4_7 += 3;
            }
          }
        }
        avgQuinasOnSena = sumQ5_7 / sampleLimit;
        avgQuadrasOnSena = sumQ4_7 / sampleLimit;
      }
    }

    var probSena = distinctSenas / UNIVERSE_SENAS;
    var oddsSena = probSena > 0 ? Math.round(1 / probSena) : Infinity;

    var simplePerTicket = k === 6 ? 1 : 7;
    var totalSimpleBets = tickets.length * simplePerTicket;
    var ticketCost = simplePerTicket * unitPrice;
    var totalCost = tickets.length * ticketCost;
    var maxSlotsQuads = tickets.length * C[k][4];
    var efficiency = maxSlotsQuads > 0 ? c4 / maxSlotsQuads : 0;

    // Baseline: 1 single bet of baselineN numbers (7..20, default 8)
    var baseline = getBaselineStats(baselineN, unitPrice);
    var baselineCost = baseline.cost;
    var baselineQuads = baseline.quads;
    var baselineProbQuadra = baseline.probQuadra;

    var efficiencyPerReal = totalCost > 0 ? c4 / totalCost : 0;
    var baselineEfficiencyPerReal = baselineCost > 0 ? baselineQuads / baselineCost : 0;

    return {
      v: v,
      k: k,
      numGames: tickets.length,
      unitPrice: unitPrice,
      totalSimpleBets: totalSimpleBets,
      c4: c4,
      totalQuads: totalQuads,
      p4: p4,
      c5: c5,
      total5: total5,
      p5: p5,
      c6: c6,
      total6: total6,
      p6: p6,
      isEstimated56: isEstimated56,
      quadUniverseTotal: UNIVERSE_QUADS,
      quadUniverseCoverage: c4 / UNIVERSE_QUADS,
      quadUniverseOdds: c4 > 0 ? Math.round(UNIVERSE_QUADS / c4) : Infinity,
      quinaUniverseTotal: UNIVERSE_QUINAS,
      quinaUniverseCoverage: distinctQuinas / UNIVERSE_QUINAS,
      quinaUniverseOdds: distinctQuinas > 0 ? Math.round(UNIVERSE_QUINAS / distinctQuinas) : Infinity,
      senaUniverseTotal: UNIVERSE_SENAS,
      senaUniverseCoverage: distinctSenas / UNIVERSE_SENAS,
      probQuadra: probQuadra,
      oddsQuadra: oddsQuadra,
      distinctQuinas: distinctQuinas,
      probQuina: probQuina,
      oddsQuina: oddsQuina,
      distinctSenas: distinctSenas,
      probSena: probSena,
      oddsSena: oddsSena,
      expectedQuadras: totalSimpleBets * (SIMPLE_QUADRA_HITS / UNIVERSE_SENAS),
      expectedQuinas: totalSimpleBets * (SIMPLE_QUINA_HITS / UNIVERSE_SENAS),
      expectedSenas: totalSimpleBets / UNIVERSE_SENAS,
      avgQuinasOnSena: avgQuinasOnSena,
      avgQuadrasOnSena: avgQuadrasOnSena,
      ticketCost: ticketCost,
      totalCost: totalCost,
      efficiency: efficiency,
      freq: freq,
      baseline: baseline,
      ratios: {
        quadCoverageRatio: c4 / baselineQuads,
        probQuadraRatio: probQuadra / baselineProbQuadra,
        efficiencyPerRealRatio:
          baselineEfficiencyPerReal > 0 ? efficiencyPerReal / baselineEfficiencyPerReal : 0
      }
    };
  }

  /**
   * Estimate tier prize pools, payouts per winning simple bet, and Expected Value (EV)
   * given "Arrecadação total do concurso" and Caixa's 43.79% pool rate (40% Sena / 10% Quina / 10% Quadra).
   */
  function estimatePrizeMetrics(metrics, totalRevenue, shares) {
    var revenue =
      typeof totalRevenue === 'number' && Number.isFinite(totalRevenue) && totalRevenue > 0
        ? totalRevenue
        : 50000000;
    shares = shares || {};
    var senaShare = typeof shares.sena === 'number' ? shares.sena : DEFAULT_PRIZE_SHARES.sena;
    var quinaShare = typeof shares.quina === 'number' ? shares.quina : DEFAULT_PRIZE_SHARES.quina;
    var quadraShare = typeof shares.quadra === 'number' ? shares.quadra : DEFAULT_PRIZE_SHARES.quadra;
    var poolRate = typeof shares.poolRate === 'number' ? shares.poolRate : PRIZE_POOL_RATE;

    var unitPrice = metrics && metrics.unitPrice > 0 ? metrics.unitPrice : 6;
    var totalPrizePool = revenue * poolRate;
    var senaPool = totalPrizePool * senaShare;
    var quinaPool = totalPrizePool * quinaShare;
    var quadraPool = totalPrizePool * quadraShare;

    var contestSimpleBets = revenue / unitPrice;
    var estContestWinners = {
      sena: Math.max(1, contestSimpleBets / UNIVERSE_SENAS),
      quina: Math.max(1, (contestSimpleBets * SIMPLE_QUINA_HITS) / UNIVERSE_SENAS),
      quadra: Math.max(1, (contestSimpleBets * SIMPLE_QUADRA_HITS) / UNIVERSE_SENAS)
    };

    var perWinner = {
      sena: senaPool / estContestWinners.sena,
      quina: quinaPool / estContestWinners.quina,
      quadra: quadraPool / estContestWinners.quadra
    };

    var evSena = metrics.expectedSenas * perWinner.sena;
    var evQuina = metrics.expectedQuinas * perWinner.quina;
    var evQuadra = metrics.expectedQuadras * perWinner.quadra;
    var evTotal = evSena + evQuina + evQuadra;
    var evRoiPct = metrics.totalCost > 0 ? evTotal / metrics.totalCost : 0;
    var avgQuadrasGivenHit = metrics.probQuadra > 0 ? metrics.expectedQuadras / metrics.probQuadra : 0;
    var senaComboPayout =
      perWinner.sena +
      (metrics.avgQuinasOnSena || 0) * perWinner.quina +
      (metrics.avgQuadrasOnSena || 0) * perWinner.quadra;
    var singleTicketQuadraPayout = (metrics.k === 6 ? 1 : 3) * perWinner.quadra;

    var b = metrics.baseline;
    var refEvSena = b.expectedSenas * perWinner.sena;
    var refEvQuina = b.expectedQuinas * perWinner.quina;
    var refEvQuadra = b.expectedQuadras * perWinner.quadra;
    var refEvTotal = refEvSena + refEvQuina + refEvQuadra;
    var refEvRoiPct = b.cost > 0 ? refEvTotal / b.cost : 0;
    var refAvgQuadrasGivenHit = b.probQuadra > 0 ? b.expectedQuadras / b.probQuadra : 0;
    var refQuadraOn4HitsPayout = b.quadrasOn4Hits * perWinner.quadra;
    var refSenaComboPayout =
      perWinner.sena + b.quinasOn6Hits * perWinner.quina + b.quadrasOn6Hits * perWinner.quadra;

    return {
      totalRevenue: revenue,
      contestSimpleBets: contestSimpleBets,
      shares: {
        sena: senaShare,
        quina: quinaShare,
        quadra: quadraShare,
        poolRate: poolRate
      },
      pools: {
        totalPrizePool: totalPrizePool,
        senaPool: senaPool,
        quinaPool: quinaPool,
        quadraPool: quadraPool
      },
      estContestWinners: estContestWinners,
      perWinner: perWinner,
      generated: {
        evSena: evSena,
        evQuina: evQuina,
        evQuadra: evQuadra,
        evTotal: evTotal,
        evRoiPct: evRoiPct,
        avgQuadrasGivenHit: avgQuadrasGivenHit,
        senaComboPayout: senaComboPayout,
        singleTicketQuadraPayout: singleTicketQuadraPayout
      },
      reference: {
        evSena: refEvSena,
        evQuina: refEvQuina,
        evQuadra: refEvQuadra,
        evTotal: refEvTotal,
        evRoiPct: refEvRoiPct,
        avgQuadrasGivenHit: refAvgQuadrasGivenHit,
        quadraOn4HitsPayout: refQuadraOn4HitsPayout,
        senaComboPayout: refSenaComboPayout
      }
    };
  }

  /**
   * Mode 4: Reach target percentage of all C(v, 4) quadras (e.g. 70%) with minimum quadra repetition.
   */
  function optimizeTargetQuadraCoverage(v, k, targetPct, options) {
    options = options || {};
    validateInputs(v, k);
    var startTime = nowMs();

    var pct =
      typeof targetPct === 'number' && Number.isFinite(targetPct)
        ? Math.min(1, Math.max(0.05, targetPct))
        : 0.7;

    var totalQuads = C[v][4];
    var targetQuads = Math.min(totalQuads, Math.max(1, Math.ceil(totalQuads * pct)));
    var quadsPerTicket = C[k][4];
    var lowerBound = Math.ceil(targetQuads / quadsPerTicket);
    var maxGames = typeof options.maxGames === 'number' ? options.maxGames : 500;
    var timeBudgetMs = typeof options.timeBudgetMs === 'number' ? options.timeBudgetMs : 550;
    var deadlineMs = startTime + timeBudgetMs;

    if (lowerBound > maxGames) {
      return {
        tickets: [],
        targetPct: pct,
        targetQuads: targetQuads,
        achievedQuads: 0,
        achievedTarget: false,
        repeatedQuadSlots: 0,
        hitCap: true,
        lowerBound: lowerBound,
        unsupportedReason:
          'Para cobrir ' +
          Math.round(pct * 100) +
          '% das ' +
          totalQuads.toLocaleString('pt-BR') +
          ' quadras (' +
          targetQuads.toLocaleString('pt-BR') +
          ' quadras) com jogos de ' +
          k +
          ' nº, o mínimo teórico sem repetição é de ' +
          lowerBound.toLocaleString('pt-BR') +
          ' jogos (acima do limite de ' +
          maxGames +
          ' jogos). Reduza a meta % ou a quantidade de dezenas.',
        elapsedMs: Math.round(nowMs() - startTime)
      };
    }

    if (v === k) {
      var single = [];
      for (var s = 0; s < k; s++) single.push(s);
      return {
        tickets: [single],
        targetPct: pct,
        targetQuads: targetQuads,
        achievedQuads: totalQuads,
        achievedTarget: true,
        repeatedQuadSlots: 0,
        hitCap: false,
        lowerBound: 1,
        elapsedMs: Math.round(nowMs() - startTime)
      };
    }

    var rng = createRng(options.seed);
    var cov = new Uint16Array(totalQuads);
    var freq = new Uint16Array(v);
    var ticketSet = new Set();
    var state = {
      tickets: [],
      cov: cov,
      freq: freq,
      ticketSet: ticketSet,
      covered: 0,
      overlapSum: 0
    };

    // Phase 1: Greedy construction maximizing newly covered quadras (= minimizing repeated quadras)
    while (state.covered < targetQuads && state.tickets.length < maxGames && nowMs() < deadlineMs) {
      var bestCand = null;
      var bestCandNew = -1;
      var bestCandOverlap = 1e9;
      var bestCandFreqSum = 1e9;

      var sampleCount = 6;
      var checked = 0;
      var cursor = Math.floor(rng() * totalQuads);
      for (var tries = 0; tries < totalQuads && checked < sampleCount; tries++) {
        var qIdx = (cursor + Math.floor((tries * totalQuads) / sampleCount)) % totalQuads;
        var found = -1;
        for (var step = 0; step < Math.min(totalQuads, 200); step++) {
          var probe = (qIdx + step) % totalQuads;
          if (cov[probe] === 0) {
            found = probe;
            break;
          }
        }
        if (found === -1) {
          found = findUncoveredQuad(cov, totalQuads, rng);
        }
        if (found === -1) break;
        checked++;

        var cand = buildCandidateTicket(unrankQuad(found, v), v, k, cov, freq, ticketSet, rng);
        if (!cand) continue;

        var cQuads = ticketQuads(cand);
        var newCov = 0;
        var ov = 0;
        for (var qi = 0; qi < cQuads.length; qi++) {
          var cv = cov[cQuads[qi]];
          if (cv === 0) newCov++;
          ov += cv;
        }
        var fSum = 0;
        for (var fi = 0; fi < k; fi++) fSum += freq[cand[fi]];

        if (
          newCov > bestCandNew ||
          (newCov === bestCandNew &&
            (ov < bestCandOverlap || (ov === bestCandOverlap && fSum < bestCandFreqSum)))
        ) {
          bestCand = cand;
          bestCandNew = newCov;
          bestCandOverlap = ov;
          bestCandFreqSum = fSum;
        }
      }

      if (!bestCand) break;

      var commitQuads = ticketQuads(bestCand);
      for (var qj = 0; qj < commitQuads.length; qj++) {
        var idx2 = commitQuads[qj];
        var prev2 = cov[idx2];
        cov[idx2] = prev2 + 1;
        if (prev2 === 0) state.covered++;
        state.overlapSum += prev2;
      }
      for (var tj = 0; tj < k; tj++) freq[bestCand[tj]]++;
      ticketSet.add(maskKey(ticketToMask(bestCand)));
      state.tickets.push(bestCand);
    }

    // Phase 2a: Try reducing ticket count while staying >= targetQuads
    if (state.covered >= targetQuads) {
      var attempts = 0;
      while (nowMs() < deadlineMs && state.tickets.length > lowerBound && attempts < 20) {
        attempts++;
        var minUniq = 1e9;
        var removeIdx = -1;
        for (var ti = 0; ti < state.tickets.length; ti++) {
          var qs = ticketQuads(state.tickets[ti]);
          var uniq = 0;
          for (var qi2 = 0; qi2 < qs.length; qi2++) {
            if (cov[qs[qi2]] === 1) uniq++;
          }
          if (uniq < minUniq) {
            minUniq = uniq;
            removeIdx = ti;
          }
        }
        if (removeIdx === -1) break;

        var snapCov = new Uint16Array(cov);
        var snapFreq = new Uint16Array(freq);
        var snapTickets = state.tickets.map(function (t) {
          return t.slice();
        });
        var snapSet = new Set(ticketSet);
        var snapCovered = state.covered;
        var snapOverlap = state.overlapSum;

        var removedT = state.tickets.splice(removeIdx, 1)[0];
        var rQuads = ticketQuads(removedT);
        for (var rqi = 0; rqi < rQuads.length; rqi++) {
          var qId = rQuads[rqi];
          var pv = cov[qId];
          cov[qId] = pv - 1;
          if (pv === 1) state.covered--;
          state.overlapSum -= pv - 1;
        }
        for (var rti = 0; rti < k; rti++) freq[removedT[rti]]--;
        ticketSet.delete(maskKey(ticketToMask(removedT)));

        if (state.covered < targetQuads) {
          runQuadLocalSearch(state, v, k, 20, Math.min(deadlineMs, nowMs() + 90), rng);
        }

        if (state.covered < targetQuads) {
          cov.set(snapCov);
          freq.set(snapFreq);
          state.tickets = snapTickets;
          ticketSet.clear();
          snapSet.forEach(function (val) {
            ticketSet.add(val);
          });
          state.covered = snapCovered;
          state.overlapSum = snapOverlap;
          break;
        }
      }

      // Phase 2b: Final polish minimizing repeated quadras & balancing frequencies
      if (nowMs() < deadlineMs) {
        runQuadLocalSearch(state, v, k, 25, deadlineMs, rng);
      }
    }

    var repeatedQuadSlots = state.tickets.length * quadsPerTicket - state.covered;

    return {
      tickets: sortTicketsLex(state.tickets),
      targetPct: pct,
      targetQuads: targetQuads,
      achievedQuads: state.covered,
      achievedTarget: state.covered >= targetQuads,
      repeatedQuadSlots: repeatedQuadSlots,
      hitCap: state.covered < targetQuads && state.tickets.length >= maxGames,
      lowerBound: lowerBound,
      elapsedMs: Math.round(nowMs() - startTime)
    };
  }

  /**
   * Order a set of tickets greedily by maximum marginal new quadras (= minimum repetition),
   * and partition them into 3 priority blocks (Bloco 1 = least repetition, Bloco 3 = most redundant).
   */
  function orderTicketsByMinRepetition(v, k, tickets) {
    validateInputs(v, k);
    var N = tickets.length;
    var totalQuads = C[v][4];
    var quadsPerTicket = C[k][4];

    if (N === 0) {
      return { orderedTickets: [], steps: [], blocks: [] };
    }

    // Precompute sorted tickets and their 4-tuple indices
    var sortedInput = sortTicketsLex(tickets);
    var tQuads = new Array(N);
    for (var i = 0; i < N; i++) {
      tQuads[i] = ticketQuads(sortedInput[i]);
    }

    var seenQuad = new Uint16Array(totalQuads);
    var freq = new Uint16Array(v);
    var used = new Uint8Array(N);
    var orderedTickets = new Array(N);
    var steps = new Array(N);
    var cumCovered = 0;

    for (var s = 0; s < N; s++) {
      var bestIdx = -1;
      var bestNew = -1;
      var bestOverlap = 1e12;
      var bestFreqSum = 1e12;

      for (var cand = 0; cand < N; cand++) {
        if (used[cand]) continue;
        var qs = tQuads[cand];
        var newQ = 0;
        var ov = 0;
        for (var qi = 0; qi < qs.length; qi++) {
          var cnt = seenQuad[qs[qi]];
          if (cnt === 0) newQ++;
          ov += cnt;
        }
        var fSum = 0;
        var tk = sortedInput[cand];
        for (var ei = 0; ei < k; ei++) fSum += freq[tk[ei]];

        if (
          newQ > bestNew ||
          (newQ === bestNew &&
            (ov < bestOverlap || (ov === bestOverlap && fSum < bestFreqSum)))
        ) {
          bestIdx = cand;
          bestNew = newQ;
          bestOverlap = ov;
          bestFreqSum = fSum;
        }
      }

      used[bestIdx] = 1;
      var chosen = sortedInput[bestIdx];
      var chosenQuads = tQuads[bestIdx];
      for (var qj = 0; qj < chosenQuads.length; qj++) {
        var qId = chosenQuads[qj];
        if (seenQuad[qId] === 0) cumCovered++;
        seenQuad[qId]++;
      }
      for (var ej = 0; ej < k; ej++) freq[chosen[ej]]++;

      orderedTickets[s] = chosen.slice();
      steps[s] = {
        index: s,
        newQuads: bestNew,
        repeatedQuads: quadsPerTicket - bestNew,
        quadsPerTicket: quadsPerTicket,
        marginalEfficiency: quadsPerTicket > 0 ? bestNew / quadsPerTicket : 0,
        cumQuads: cumCovered,
        cumPct: totalQuads > 0 ? cumCovered / totalQuads : 0
      };
    }

    // Group contiguous runs by exact repeatedQuads per game (0 repetitions, 1 repetition, 2, ...)
    var blocks = [];
    var start = 0;
    while (start < N) {
      var rVal = steps[start].repeatedQuads;
      var end = start;
      while (end + 1 < N && steps[end + 1].repeatedQuads === rVal) {
        end++;
      }
      var cnt = end - start + 1;
      var blockNew = 0;
      var blockRep = 0;
      for (var si = start; si <= end; si++) {
        blockNew += steps[si].newQuads;
        blockRep += steps[si].repeatedQuads;
      }
      var blockSlots = cnt * quadsPerTicket;
      blocks.push({
        id: blocks.length + 1,
        repeatedPerGame: rVal,
        newPerGame: quadsPerTicket - rVal,
        startIndex: start,
        endIndex: end,
        count: cnt,
        newQuads: blockNew,
        repeatedQuads: blockRep,
        efficiency: blockSlots > 0 ? blockNew / blockSlots : 0,
        cumQuads: steps[end].cumQuads,
        cumPct: steps[end].cumPct
      });
      start = end + 1;
    }

    return {
      orderedTickets: orderedTickets,
      steps: steps,
      blocks: blocks
    };
  }

  function buildOrderingForSequence(v, k, orderedTickets) {
    validateInputs(v, k);
    var N = orderedTickets.length;
    var totalQuads = C[v][4];
    var quadsPerTicket = C[k][4];
    if (N === 0) {
      return { orderedTickets: [], steps: [], blocks: [] };
    }

    var seenQuad = new Uint16Array(totalQuads);
    var steps = new Array(N);
    var cumCovered = 0;

    for (var s = 0; s < N; s++) {
      var qs = ticketQuads(orderedTickets[s]);
      var newQ = 0;
      for (var qi = 0; qi < qs.length; qi++) {
        var qId = qs[qi];
        if (seenQuad[qId] === 0) {
          newQ++;
          cumCovered++;
        }
        seenQuad[qId]++;
      }
      steps[s] = {
        index: s,
        newQuads: newQ,
        repeatedQuads: quadsPerTicket - newQ,
        quadsPerTicket: quadsPerTicket,
        marginalEfficiency: quadsPerTicket > 0 ? newQ / quadsPerTicket : 0,
        cumQuads: cumCovered,
        cumPct: totalQuads > 0 ? cumCovered / totalQuads : 0
      };
    }

    var blocks = [];
    var start = 0;
    while (start < N) {
      var rVal = steps[start].repeatedQuads;
      var end = start;
      while (end + 1 < N && steps[end + 1].repeatedQuads === rVal) {
        end++;
      }
      var cnt = end - start + 1;
      var blockNew = 0;
      var blockRep = 0;
      for (var si = start; si <= end; si++) {
        blockNew += steps[si].newQuads;
        blockRep += steps[si].repeatedQuads;
      }
      var blockSlots = cnt * quadsPerTicket;
      blocks.push({
        id: blocks.length + 1,
        repeatedPerGame: rVal,
        newPerGame: quadsPerTicket - rVal,
        startIndex: start,
        endIndex: end,
        count: cnt,
        newQuads: blockNew,
        repeatedQuads: blockRep,
        efficiency: blockSlots > 0 ? blockNew / blockSlots : 0,
        cumQuads: steps[end].cumQuads,
        cumPct: steps[end].cumPct
      });
      start = end + 1;
    }

    return {
      orderedTickets: orderedTickets.map(function (t) {
        return t.slice();
      }),
      steps: steps,
      blocks: blocks
    };
  }

  /**
   * Mode 5: Pack as many games as possible level-by-level (0 rep, then 1 rep, ..., up to maxRep)
   * from the user's v selected numbers so EVERY game has at most maxRep repeated quadras.
   */
  function optimizeByMaxRepetitions(v, k, maxRep, options) {
    options = options || {};
    validateInputs(v, k);
    var startTime = nowMs();

    var quadsPerTicket = C[k][4];
    var repCap =
      typeof maxRep === 'number' && Number.isFinite(maxRep)
        ? Math.min(quadsPerTicket - 1, Math.max(0, Math.floor(maxRep)))
        : 0;
    var maxGames = typeof options.maxGames === 'number' ? options.maxGames : 500;
    var timeBudgetMs = typeof options.timeBudgetMs === 'number' ? options.timeBudgetMs : 550;
    var deadlineMs = startTime + timeBudgetMs;

    if (v === k) {
      var single = [];
      for (var s = 0; s < k; s++) single.push(s);
      return {
        tickets: [single],
        maxRep: repCap,
        repeatedQuadSlots: 0,
        hitCap: false,
        preserveOrder: true,
        elapsedMs: Math.round(nowMs() - startTime)
      };
    }

    var totalQuads = C[v][4];
    var rng = createRng(options.seed);
    var cov = new Uint16Array(totalQuads);
    var freq = new Uint16Array(v);
    var ticketSet = new Set();
    var tickets = [];
    var covered = 0;

    function findBestNextForLevel(sampleCount, targetNew) {
      var bestCand = null;
      var bestCandNew = -1;
      var bestCandOverlap = 1e9;
      var bestCandFreqSum = 1e9;

      var checked = 0;
      var cursor = Math.floor(rng() * totalQuads);
      for (var tries = 0; tries < totalQuads && checked < sampleCount; tries++) {
        var qIdx = (cursor + Math.floor((tries * totalQuads) / sampleCount)) % totalQuads;
        var found = -1;
        for (var step = 0; step < Math.min(totalQuads, 200); step++) {
          var probe = (qIdx + step) % totalQuads;
          if (cov[probe] === 0) {
            found = probe;
            break;
          }
        }
        if (found === -1) {
          found = findUncoveredQuad(cov, totalQuads, rng);
        }
        if (found === -1) break;
        checked++;

        var cand = buildCandidateTicket(unrankQuad(found, v), v, k, cov, freq, ticketSet, rng);
        if (!cand) continue;

        var cQuads = ticketQuads(cand);
        var newCov = 0;
        var ov = 0;
        for (var qi = 0; qi < cQuads.length; qi++) {
          var cv = cov[cQuads[qi]];
          if (cv === 0) newCov++;
          ov += cv;
        }
        var fSum = 0;
        for (var fi = 0; fi < k; fi++) fSum += freq[cand[fi]];

        if (
          newCov > bestCandNew ||
          (newCov === bestCandNew &&
            (ov < bestCandOverlap || (ov === bestCandOverlap && fSum < bestCandFreqSum)))
        ) {
          bestCand = cand;
          bestCandNew = newCov;
          bestCandOverlap = ov;
          bestCandFreqSum = fSum;
          if (bestCandNew >= targetNew && ov === quadsPerTicket - targetNew) break;
        }
      }
      return { cand: bestCand, newCov: bestCandNew };
    }

    // Level-by-level packing: exhaust 0-rep first, then 1-rep, ..., up to repCap
    for (var level = 0; level <= repCap; level++) {
      var minNewForLevel = Math.max(1, quadsPerTicket - level);
      while (covered < totalQuads && tickets.length < maxGames && nowMs() < deadlineMs) {
        var pick = findBestNextForLevel(8, minNewForLevel);
        if (!pick.cand || pick.newCov < minNewForLevel) {
          if (nowMs() < deadlineMs) {
            var retry = findBestNextForLevel(20, minNewForLevel);
            if (retry.cand && retry.newCov >= minNewForLevel) {
              pick = retry;
            } else {
              break;
            }
          } else {
            break;
          }
        }

        var commitQuads = ticketQuads(pick.cand);
        for (var qj = 0; qj < commitQuads.length; qj++) {
          var idx2 = commitQuads[qj];
          if (cov[idx2] === 0) covered++;
          cov[idx2]++;
        }
        for (var tj = 0; tj < k; tj++) freq[pick.cand[tj]]++;
        ticketSet.add(maskKey(ticketToMask(pick.cand)));
        tickets.push(pick.cand);
      }
    }

    return {
      tickets: tickets,
      maxRep: repCap,
      repeatedQuadSlots: tickets.length * quadsPerTicket - covered,
      hitCap: tickets.length >= maxGames && covered < totalQuads,
      preserveOrder: true,
      elapsedMs: Math.round(nowMs() - startTime)
    };
  }

  /**
   * Mode 6: Ignore selected numbers and use all 60 Mega-Sena numbers (0..59) to generate
   * targetGames tickets (matching reference bet budget) with <= maxRep (0 or 1) repeated quadras.
   */
  function optimizeRefBudgetAll60(k, numGames, maxRep, options) {
    options = options || {};
    validateInputs(60, k);
    var startTime = nowMs();

    var quadsPerTicket = C[k][4];
    var repCap =
      typeof maxRep === 'number' && Number.isFinite(maxRep)
        ? Math.min(quadsPerTicket - 1, Math.max(0, Math.floor(maxRep)))
        : 0;
    var maxGames = typeof options.maxGames === 'number' ? options.maxGames : 500;
    var targetGames = Math.min(Math.max(1, Math.floor(numGames)), maxGames);
    var cappedToMax = Math.floor(numGames) > maxGames;

    var cov = new Uint8Array(UNIVERSE_QUADS);
    var freq = new Uint16Array(60);
    var ticketSet = new Set();
    var tickets = [];
    var covered = 0;
    var rng = createRng(options.seed);

    var order = new Array(60);
    for (var i = 0; i < 60; i++) order[i] = i;

    for (var g = 0; g < targetGames; g++) {
      var bestCand = null;
      var bestRep = 1e9;
      var bestFreqSum = 1e9;

      // Sort 0..59 by lowest frequency (with random tie-breaking) for balanced distribution
      var ranked = new Array(60);
      for (var ri = 0; ri < 60; ri++) {
        ranked[ri] = { elem: ri, f: freq[ri], r: rng() };
      }
      ranked.sort(function (a, b) {
        if (a.f !== b.f) return a.f - b.f;
        return a.r - b.r;
      });

      var attempts = 250;
      for (var att = 0; att < attempts; att++) {
        var cand;
        if (att === 0) {
          cand = new Array(k);
          for (var c0 = 0; c0 < k; c0++) cand[c0] = ranked[c0].elem;
        } else if (att < 120) {
          // Pick from lowest-frequency pool of size min(60, k + 14)
          var poolSize = Math.min(60, k + 14);
          var picked = new Uint8Array(poolSize);
          cand = new Array(k);
          var pc = 0;
          while (pc < k) {
            var pIdx = Math.floor(rng() * poolSize);
            if (!picked[pIdx]) {
              picked[pIdx] = 1;
              cand[pc++] = ranked[pIdx].elem;
            }
          }
        } else {
          // Pure random sample from all 60
          var pickedAll = new Uint8Array(60);
          cand = new Array(k);
          var pc2 = 0;
          while (pc2 < k) {
            var pIdx2 = Math.floor(rng() * 60);
            if (!pickedAll[pIdx2]) {
              pickedAll[pIdx2] = 1;
              cand[pc2++] = pIdx2;
            }
          }
        }

        cand.sort(function (a, b) {
          return a - b;
        });
        var key = maskKey(ticketToMask(cand));
        if (ticketSet.has(key)) continue;

        var qs = ticketQuads(cand);
        var rep = 0;
        for (var qi = 0; qi < qs.length; qi++) {
          if (cov[qs[qi]] > 0) rep++;
        }
        var popPen = 0;
        if (options.antiRateio) {
          var actualC = new Array(k);
          for (var ac = 0; ac < k; ac++) actualC[ac] = cand[ac] + 1;
          popPen = popularityPenalty(actualC);
        }
        var fSum = 0;
        for (var fi = 0; fi < k; fi++) fSum += freq[cand[fi]];

        if (
          rep < bestRep ||
          (rep === bestRep && (popPen * 1000 + fSum < bestFreqSum))
        ) {
          bestCand = cand;
          bestRep = rep;
          bestFreqSum = popPen * 1000 + fSum;
          if (rep <= repCap && popPen === 0) break;
        }
      }

      if (!bestCand) break;
      var commitQs = ticketQuads(bestCand);
      for (var qj = 0; qj < commitQs.length; qj++) {
        if (cov[commitQs[qj]] === 0) {
          cov[commitQs[qj]] = 1;
          covered++;
        }
      }
      for (var tj = 0; tj < k; tj++) freq[bestCand[tj]]++;
      ticketSet.add(maskKey(ticketToMask(bestCand)));
      tickets.push(bestCand);
    }

    return {
      tickets: tickets,
      maxRep: repCap,
      repeatedQuadSlots: tickets.length * quadsPerTicket - covered,
      cappedToMax: cappedToMax,
      requestedGames: Math.floor(numGames),
      elapsedMs: Math.round(nowMs() - startTime)
    };
  }

  /**
   * Paired Monte Carlo contest simulator: runs numContests random 6-of-60 Mega-Sena draws
   * simultaneously on actualTickets (1..60) and a single reference bet of refN numbers (7..20).
   */
  function simulateContests(actualTickets, k, refN, numContests, unitPrice, totalRevenue, options) {
    options = options || {};
    var startTime = nowMs();

    var contests = Math.min(200000, Math.max(1, Math.floor(numContests || 10000)));
    var uPrice = typeof unitPrice === 'number' && unitPrice > 0 ? unitPrice : 6;
    var revenue =
      typeof totalRevenue === 'number' && Number.isFinite(totalRevenue) && totalRevenue > 0
        ? totalRevenue
        : 50000000;
    var baseline = getBaselineStats(refN, uPrice);
    var mRef = baseline.n;

    var totalPrizePool = revenue * PRIZE_POOL_RATE;
    var senaPool = totalPrizePool * DEFAULT_PRIZE_SHARES.sena;
    var quinaPool = totalPrizePool * DEFAULT_PRIZE_SHARES.quina;
    var quadraPool = totalPrizePool * DEFAULT_PRIZE_SHARES.quadra;
    var contestSimpleBets = revenue / uPrice;
    var perWinner = {
      sena: senaPool / Math.max(1, contestSimpleBets / UNIVERSE_SENAS),
      quina: quinaPool / Math.max(1, (contestSimpleBets * SIMPLE_QUINA_HITS) / UNIVERSE_SENAS),
      quadra: quadraPool / Math.max(1, (contestSimpleBets * SIMPLE_QUADRA_HITS) / UNIVERSE_SENAS)
    };

    // Convert actualTickets (1..60) to 0..59 bitmasks
    var N = actualTickets.length;
    var tLo = new Int32Array(N);
    var tHi = new Int32Array(N);
    for (var i = 0; i < N; i++) {
      var lo = 0;
      var hi = 0;
      var tk = actualTickets[i];
      for (var j = 0; j < tk.length; j++) {
        var idx = tk[j] - 1;
        if (idx < 30) lo |= 1 << idx;
        else hi |= 1 << (idx - 30);
      }
      tLo[i] = lo;
      tHi[i] = hi;
    }

    // Build reference bet mask of mRef distinct numbers (prefer user's referenceNumbers if supplied)
    var refNums = [];
    var refSeen = new Uint8Array(60);
    if (Array.isArray(options.referenceNumbers)) {
      for (var ri = 0; ri < options.referenceNumbers.length && refNums.length < mRef; ri++) {
        var rIdx = options.referenceNumbers[ri] - 1;
        if (rIdx >= 0 && rIdx < 60 && !refSeen[rIdx]) {
          refSeen[rIdx] = 1;
          refNums.push(rIdx);
        }
      }
    }
    for (var fill = 0; fill < 60 && refNums.length < mRef; fill++) {
      if (!refSeen[fill]) {
        refSeen[fill] = 1;
        refNums.push(fill);
      }
    }
    var refMask = ticketToMask(refNums);
    var refLo = refMask.lo;
    var refHi = refMask.hi;

    // Precompute exact payout multipliers for reference bet of mRef numbers given h = 4, 5, 6 hits
    var refQ4_on4 = C[mRef - 4][2];
    var refQ5_on5 = mRef - 5;
    var refQ4_on5 = 5 * C[mRef - 5][2];
    var refQ5_on6 = 6 * (mRef - 6);
    var refQ4_on6 = 15 * C[mRef - 6][2];

    var ticketCost = (k === 6 ? 1 : 7) * uPrice;
    var genCostPerContest = N * ticketCost;
    var refCostPerContest = baseline.cost;

    var gen = {
      contestsWithPrize: 0,
      contestsInProfit: 0,
      quadrasWon: 0,
      quinasWon: 0,
      senasWon: 0,
      totalWon: 0,
      bestContestPayout: 0
    };
    var ref = {
      contestsWithPrize: 0,
      contestsInProfit: 0,
      quadrasWon: 0,
      quinasWon: 0,
      senasWon: 0,
      totalWon: 0,
      bestContestPayout: 0
    };

    var rng = createRng(options.seed);
    var pool = new Array(60);
    for (var p = 0; p < 60; p++) pool[p] = p;

    for (var c = 0; c < contests; c++) {
      // Sample 6 distinct numbers from 0..59
      var dLo = 0;
      var dHi = 0;
      for (var d = 0; d < 6; d++) {
        var rPos = d + Math.floor(rng() * (60 - d));
        var picked = pool[rPos];
        pool[rPos] = pool[d];
        pool[d] = picked;
        if (picked < 30) dLo |= 1 << picked;
        else dHi |= 1 << (picked - 30);
      }

      // Evaluate generated tickets
      var gQ4 = 0;
      var gQ5 = 0;
      var gQ6 = 0;
      for (var ti = 0; ti < N; ti++) {
        var h = popcount32(dLo & tLo[ti]) + popcount32(dHi & tHi[ti]);
        if (h >= 4) {
          if (k === 6) {
            if (h === 4) gQ4++;
            else if (h === 5) gQ5++;
            else gQ6++;
          } else {
            if (h === 4) {
              gQ4 += 3;
            } else if (h === 5) {
              gQ5 += 2;
              gQ4 += 5;
            } else {
              gQ6 += 1;
              gQ5 += 6;
            }
          }
        }
      }
      if (gQ4 > 0 || gQ5 > 0 || gQ6 > 0) {
        gen.contestsWithPrize++;
        gen.quadrasWon += gQ4;
        gen.quinasWon += gQ5;
        gen.senasWon += gQ6;
        var gPayout =
          gQ4 * perWinner.quadra + gQ5 * perWinner.quina + gQ6 * perWinner.sena;
        gen.totalWon += gPayout;
        if (gPayout > genCostPerContest) gen.contestsInProfit++;
        if (gPayout > gen.bestContestPayout) gen.bestContestPayout = gPayout;
      }

      // Evaluate reference bet on the exact same draw
      var hRef = popcount32(dLo & refLo) + popcount32(dHi & refHi);
      if (hRef >= 4) {
        var rQ4 = 0;
        var rQ5 = 0;
        var rQ6 = 0;
        if (hRef === 4) {
          rQ4 = refQ4_on4;
        } else if (hRef === 5) {
          rQ5 = refQ5_on5;
          rQ4 = refQ4_on5;
        } else {
          rQ6 = 1;
          rQ5 = refQ5_on6;
          rQ4 = refQ4_on6;
        }
        ref.contestsWithPrize++;
        ref.quadrasWon += rQ4;
        ref.quinasWon += rQ5;
        ref.senasWon += rQ6;
        var rPayout =
          rQ4 * perWinner.quadra + rQ5 * perWinner.quina + rQ6 * perWinner.sena;
        ref.totalWon += rPayout;
        if (rPayout > refCostPerContest) ref.contestsInProfit++;
        if (rPayout > ref.bestContestPayout) ref.bestContestPayout = rPayout;
      }
    }

    var genTotalSpent = contests * genCostPerContest;
    var refTotalSpent = contests * refCostPerContest;

    return {
      numContests: contests,
      refN: mRef,
      totalRevenue: revenue,
      pools: {
        totalPrizePool: totalPrizePool,
        senaPool: senaPool,
        quinaPool: quinaPool,
        quadraPool: quadraPool
      },
      perWinner: perWinner,
      generated: {
        costPerContest: genCostPerContest,
        totalSpent: genTotalSpent,
        contestsWithPrize: gen.contestsWithPrize,
        hitRate: gen.contestsWithPrize / contests,
        contestsInProfit: gen.contestsInProfit,
        profitRate: gen.contestsInProfit / contests,
        quadrasWon: gen.quadrasWon,
        quinasWon: gen.quinasWon,
        senasWon: gen.senasWon,
        totalWon: gen.totalWon,
        avgReturnPerContest: gen.totalWon / contests,
        roiPct: genTotalSpent > 0 ? gen.totalWon / genTotalSpent : 0,
        bestContestPayout: gen.bestContestPayout
      },
      reference: {
        costPerContest: refCostPerContest,
        totalSpent: refTotalSpent,
        contestsWithPrize: ref.contestsWithPrize,
        hitRate: ref.contestsWithPrize / contests,
        contestsInProfit: ref.contestsInProfit,
        profitRate: ref.contestsInProfit / contests,
        quadrasWon: ref.quadrasWon,
        quinasWon: ref.quinasWon,
        senasWon: ref.senasWon,
        totalWon: ref.totalWon,
        avgReturnPerContest: ref.totalWon / contests,
        roiPct: refTotalSpent > 0 ? ref.totalWon / refTotalSpent : 0,
        bestContestPayout: ref.bestContestPayout
      },
      elapsedMs: Math.round(nowMs() - startTime)
    };
  }

  /**
   * Anti-Rateio popularity penalty for a sorted ticket of actual 1..60 numbers.
   * Higher score = more popular human pattern (more likely to split prize).
   * Score 0 = clean, unpopular combination.
   */
  function popularityPenalty(actualNums) {
    var k = actualNums.length;
    var penalty = 0;

    // 1. Birthday bias (numbers <= 31)
    var le31 = 0;
    for (var i = 0; i < k; i++) {
      if (actualNums[i] <= 31) le31++;
    }
    if (le31 === k) penalty += 4;
    else if (le31 === k - 1) penalty += 2;

    // 2. Consecutive sequences
    var adjPairs = 0;
    var maxRun = 1;
    var curRun = 1;
    for (var j = 1; j < k; j++) {
      if (actualNums[j] === actualNums[j - 1] + 1) {
        adjPairs++;
        curRun++;
        if (curRun > maxRun) maxRun = curRun;
      } else {
        curRun = 1;
      }
    }
    if (maxRun >= 3) penalty += (maxRun - 2) * 3;
    else if (adjPairs >= 2) penalty += 1;

    // 3. Multiples of 5 & constant arithmetic step
    var mult5 = 0;
    for (var m = 0; m < k; m++) {
      if (actualNums[m] % 5 === 0) mult5++;
    }
    if (mult5 >= 4) penalty += 2;

    var step0 = actualNums[1] - actualNums[0];
    var isArith = step0 > 0;
    for (var a = 2; a < k; a++) {
      if (actualNums[a] - actualNums[a - 1] !== step0) {
        isArith = false;
        break;
      }
    }
    if (isArith) penalty += 4;

    // 4. Same volante row (decade) or same ending digit clustering
    var rowCounts = [0, 0, 0, 0, 0, 0];
    var colCounts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (var r = 0; r < k; r++) {
      var n = actualNums[r];
      rowCounts[Math.floor((n - 1) / 10)]++;
      colCounts[n % 10]++;
    }
    for (var ri = 0; ri < 6; ri++) {
      if (rowCounts[ri] >= 4) penalty += 2;
    }
    for (var ci = 0; ci < 10; ci++) {
      if (colCounts[ci] >= 4) penalty += 2;
    }

    return penalty;
  }

  function evaluateAntiRateio(actualTickets) {
    var N = actualTickets.length;
    if (N === 0) {
      return { avgPenalty: 0, cleanPct: 1, highNumPct: 0, birthdayOnlyCount: 0 };
    }
    var sumPen = 0;
    var clean = 0;
    var highCount = 0;
    var totalNums = 0;
    var bdayOnly = 0;

    for (var i = 0; i < N; i++) {
      var t = actualTickets[i];
      var pen = popularityPenalty(t);
      sumPen += pen;
      if (pen === 0) clean++;
      var le31 = 0;
      for (var j = 0; j < t.length; j++) {
        totalNums++;
        if (t[j] > 31) highCount++;
        else le31++;
      }
      if (le31 === t.length) bdayOnly++;
    }

    return {
      avgPenalty: sumPen / N,
      cleanPct: clean / N,
      highNumPct: totalNums > 0 ? highCount / totalNums : 0,
      birthdayOnlyCount: bdayOnly
    };
  }

  function pairIndex(a, b) {
    return C[a][1] + C[b][2];
  }

  function tripleIndex(a, b, c) {
    return C[a][1] + C[b][2] + C[c][3];
  }

  /**
   * Strategy 1 (User Suggestion): Maximum Dispersion — minimizes repeated quadras,
   * repeated triples, AND repeated pairs (with optional Anti-Rateio scoring).
   */
  function optimizeMaxDispersion(v, k, numGames, options) {
    options = options || {};
    validateInputs(v, k);
    var startTime = nowMs();

    var maxPossible = C[v][k];
    var maxGames = typeof options.maxGames === 'number' ? options.maxGames : 500;
    var targetGames = Math.min(Math.max(1, Math.floor(numGames)), maxPossible, maxGames);
    var useAntiRateio = Boolean(options.antiRateio);
    var actualMap = Array.isArray(options.actualNumbers) && options.actualNumbers.length === v
      ? options.actualNumbers
      : null;

    var quadCov = new Uint8Array(C[v][4]);
    var tripleCov = new Uint8Array(C[v][3]);
    var pairCov = new Uint16Array(C[v][2]);
    var freq = new Uint16Array(v);
    var ticketSet = new Set();
    var tickets = [];
    var rng = createRng(options.seed);

    var repeatedQuads = 0;
    var repeatedTriples = 0;
    var repeatedPairs = 0;

    function ticketActualNums(idxTicket) {
      if (!actualMap) {
        var out = new Array(k);
        for (var i = 0; i < k; i++) out[i] = idxTicket[i] + 1;
        return out;
      }
      var mapped = new Array(k);
      for (var j = 0; j < k; j++) mapped[j] = actualMap[idxTicket[j]];
      return mapped;
    }

    var timeBudgetMs = typeof options.timeBudgetMs === 'number' ? options.timeBudgetMs : 450;
    var deadlineMs = startTime + timeBudgetMs;

    for (var g = 0; g < targetGames; g++) {
      // Rank 0..v-1 by lowest frequency (with random tie-breaking)
      var ranked = new Array(v);
      for (var ri = 0; ri < v; ri++) {
        ranked[ri] = { elem: ri, f: freq[ri], r: rng() };
      }
      ranked.sort(function (a, b) {
        if (a.f !== b.f) return a.f - b.f;
        return a.r - b.r;
      });

      var bestCand = null;
      var bestScore = 1e18;
      var bestRepQ = 0;
      var bestRepT = 0;
      var bestRepP = 0;

      var attempts = nowMs() < deadlineMs ? (v >= 30 ? 220 : 160) : 30;
      var poolSize = Math.min(v, k + Math.max(8, Math.floor(v / 3)));

      for (var att = 0; att < attempts; att++) {
        var cand = new Array(k);
        if (att === 0) {
          for (var c0 = 0; c0 < k; c0++) cand[c0] = ranked[c0].elem;
        } else if (att < attempts * 0.65) {
          var picked = new Uint8Array(poolSize);
          var pc = 0;
          while (pc < k) {
            var pIdx = Math.floor(rng() * poolSize);
            if (!picked[pIdx]) {
              picked[pIdx] = 1;
              cand[pc++] = ranked[pIdx].elem;
            }
          }
        } else {
          var pickedAll = new Uint8Array(v);
          var pc2 = 0;
          while (pc2 < k) {
            var pIdx2 = Math.floor(rng() * v);
            if (!pickedAll[pIdx2]) {
              pickedAll[pIdx2] = 1;
              cand[pc2++] = pIdx2;
            }
          }
        }

        cand.sort(function (a, b) {
          return a - b;
        });
        var key = maskKey(ticketToMask(cand));
        if (ticketSet.has(key)) continue;

        // Count repeated quads, triples, and pairs
        var rQ = 0;
        var rT = 0;
        var rP = 0;
        var fSum = 0;
        for (var a = 0; a < k; a++) {
          fSum += freq[cand[a]];
          for (var b = a + 1; b < k; b++) {
            if (pairCov[pairIndex(cand[a], cand[b])] > 0) rP++;
            for (var c = b + 1; c < k; c++) {
              if (tripleCov[tripleIndex(cand[a], cand[b], cand[c])] > 0) rT++;
              for (var d = c + 1; d < k; d++) {
                if (quadCov[quadIndex(cand[a], cand[b], cand[c], cand[d])] > 0) rQ++;
              }
            }
          }
        }

        var popPen = useAntiRateio ? popularityPenalty(ticketActualNums(cand)) : 0;
        var score = rQ * 1000000 + rT * 10000 + rP * 100 + popPen * 15 + fSum * 0.1;

        if (score < bestScore) {
          bestScore = score;
          bestCand = cand;
          bestRepQ = rQ;
          bestRepT = rT;
          bestRepP = rP;
          if (rQ === 0 && rT === 0 && rP === 0 && popPen === 0) break;
        }
      }

      if (!bestCand) break;

      // Commit bestCand
      for (var a2 = 0; a2 < k; a2++) {
        freq[bestCand[a2]]++;
        for (var b2 = a2 + 1; b2 < k; b2++) {
          var pId = pairIndex(bestCand[a2], bestCand[b2]);
          if (pairCov[pId] > 0) repeatedPairs++;
          pairCov[pId]++;
          for (var c2 = b2 + 1; c2 < k; c2++) {
            var tId = tripleIndex(bestCand[a2], bestCand[b2], bestCand[c2]);
            if (tripleCov[tId] > 0) repeatedTriples++;
            tripleCov[tId] = 1;
            for (var d2 = c2 + 1; d2 < k; d2++) {
              var qId = quadIndex(bestCand[a2], bestCand[b2], bestCand[c2], bestCand[d2]);
              if (quadCov[qId] > 0) repeatedQuads++;
              quadCov[qId] = 1;
            }
          }
        }
      }
      ticketSet.add(maskKey(ticketToMask(bestCand)));
      tickets.push(bestCand);
    }

    return {
      tickets: tickets,
      repeatedQuads: repeatedQuads,
      repeatedTriples: repeatedTriples,
      repeatedPairs: repeatedPairs,
      elapsedMs: Math.round(nowMs() - startTime)
    };
  }

  /**
   * Strategy 2 (User Suggestion): Fixed Anchor Numbers (1..3 fixed) + minimum quadra repetition
   * rotation of the remaining variable numbers.
   */
  function optimizeFixedAnchors(v, k, fixedIndices, numGames, options) {
    options = options || {};
    validateInputs(v, k);
    var startTime = nowMs();

    var fixedSet = new Set();
    var fixed = [];
    for (var fi = 0; fi < fixedIndices.length; fi++) {
      var idx = fixedIndices[fi];
      if (Number.isInteger(idx) && idx >= 0 && idx < v && !fixedSet.has(idx)) {
        fixedSet.add(idx);
        fixed.push(idx);
      }
    }
    fixed.sort(function (a, b) {
      return a - b;
    });

    var fCount = fixed.length;
    if (fCount < 1 || fCount > 3) {
      return {
        tickets: [],
        unsupportedReason: 'Escolha entre 1 e 3 dezenas fixas (âncoras) para este modo.',
        elapsedMs: Math.round(nowMs() - startTime)
      };
    }

    var varNeeded = k - fCount;
    var varPool = [];
    for (var vi = 0; vi < v; vi++) {
      if (!fixedSet.has(vi)) varPool.push(vi);
    }
    if (varPool.length < varNeeded) {
      return {
        tickets: [],
        unsupportedReason: 'Selecione mais dezenas no volante para completar os jogos além das fixas.',
        elapsedMs: Math.round(nowMs() - startTime)
      };
    }

    var maxPossible = C[varPool.length][varNeeded];
    var maxGames = typeof options.maxGames === 'number' ? options.maxGames : 500;
    var targetGames = Math.min(Math.max(1, Math.floor(numGames)), maxPossible, maxGames);
    var useAntiRateio = Boolean(options.antiRateio);
    var actualMap = Array.isArray(options.actualNumbers) && options.actualNumbers.length === v
      ? options.actualNumbers
      : null;

    var quadCov = new Uint16Array(C[v][4]);
    var freq = new Uint16Array(v);
    var ticketSet = new Set();
    var tickets = [];
    var rng = createRng(options.seed);
    var timeBudgetMs = typeof options.timeBudgetMs === 'number' ? options.timeBudgetMs : 400;
    var deadlineMs = startTime + timeBudgetMs;

    function mapActual(idxTicket) {
      var out = new Array(k);
      for (var i = 0; i < k; i++) {
        out[i] = actualMap ? actualMap[idxTicket[i]] : idxTicket[i] + 1;
      }
      return out;
    }

    for (var g = 0; g < targetGames; g++) {
      var rankedVar = varPool.map(function (el) {
        return { elem: el, f: freq[el], r: rng() };
      });
      rankedVar.sort(function (a, b) {
        if (a.f !== b.f) return a.f - b.f;
        return a.r - b.r;
      });

      var bestCand = null;
      var bestNew = -1;
      var bestOverlap = 1e12;
      var bestPop = 1e9;
      var bestFreqSum = 1e12;

      var attempts = nowMs() < deadlineMs ? 160 : 25;
      var subPool = Math.min(varPool.length, varNeeded + Math.max(6, Math.floor(varPool.length / 2)));

      for (var att = 0; att < attempts; att++) {
        var chosenVar = new Array(varNeeded);
        if (att === 0) {
          for (var c0 = 0; c0 < varNeeded; c0++) chosenVar[c0] = rankedVar[c0].elem;
        } else if (att < attempts * 0.65) {
          var picked = new Uint8Array(subPool);
          var pc = 0;
          while (pc < varNeeded) {
            var pIdx = Math.floor(rng() * subPool);
            if (!picked[pIdx]) {
              picked[pIdx] = 1;
              chosenVar[pc++] = rankedVar[pIdx].elem;
            }
          }
        } else {
          var pickedAll = new Uint8Array(varPool.length);
          var pc2 = 0;
          while (pc2 < varNeeded) {
            var pIdx2 = Math.floor(rng() * varPool.length);
            if (!pickedAll[pIdx2]) {
              pickedAll[pIdx2] = 1;
              chosenVar[pc2++] = varPool[pIdx2];
            }
          }
        }

        var cand = fixed.concat(chosenVar).sort(function (a, b) {
          return a - b;
        });
        var key = maskKey(ticketToMask(cand));
        if (ticketSet.has(key)) continue;

        var qs = ticketQuads(cand);
        var newQ = 0;
        var ov = 0;
        for (var qi = 0; qi < qs.length; qi++) {
          var cv = quadCov[qs[qi]];
          if (cv === 0) newQ++;
          ov += cv;
        }
        var popPen = useAntiRateio ? popularityPenalty(mapActual(cand)) : 0;
        var fSum = 0;
        for (var ei = 0; ei < varNeeded; ei++) fSum += freq[chosenVar[ei]];

        if (
          newQ > bestNew ||
          (newQ === bestNew &&
            (ov < bestOverlap ||
              (ov === bestOverlap &&
                (popPen < bestPop || (popPen === bestPop && fSum < bestFreqSum)))))
        ) {
          bestCand = cand;
          bestNew = newQ;
          bestOverlap = ov;
          bestPop = popPen;
          bestFreqSum = fSum;
        }
      }

      if (!bestCand) break;
      var commitQs = ticketQuads(bestCand);
      for (var qj = 0; qj < commitQs.length; qj++) quadCov[commitQs[qj]]++;
      for (var tj = 0; tj < k; tj++) freq[bestCand[tj]]++;
      ticketSet.add(maskKey(ticketToMask(bestCand)));
      tickets.push(bestCand);
    }

    // Estimate conditional Quadra+ probability given all fCount fixed numbers are drawn (10,000 samples)
    var condProb = 0;
    if (tickets.length > 0) {
      var needVarHits = 4 - fCount;
      var drawRem = 6 - fCount;
      // Map fixed numbers to actual 0..59 space; remaining 60 - fCount pool
      var remPool = [];
      for (var n60 = 0; n60 < 60; n60++) {
        if (!fixedSet.has(n60)) remPool.push(n60);
      }
      var varMasks = tickets.map(function (t) {
        var vars = t.filter(function (x) {
          return !fixedSet.has(x);
        });
        return ticketToMask(vars);
      });
      var condSamples = 10000;
      var condHits = 0;
      var cRng = createRng(5557 + fCount * 97 + tickets.length);
      for (var cs = 0; cs < condSamples; cs++) {
        var dLo = 0;
        var dHi = 0;
        for (var dr = 0; dr < drawRem; dr++) {
          var rp = dr + Math.floor(cRng() * (remPool.length - dr));
          var pk = remPool[rp];
          remPool[rp] = remPool[dr];
          remPool[dr] = pk;
          if (pk < 30) dLo |= 1 << pk;
          else dHi |= 1 << (pk - 30);
        }
        for (var tm = 0; tm < varMasks.length; tm++) {
          if (
            popcount32(dLo & varMasks[tm].lo) + popcount32(dHi & varMasks[tm].hi) >=
            needVarHits
          ) {
            condHits++;
            break;
          }
        }
      }
      condProb = condHits / condSamples;
    }

    return {
      tickets: tickets,
      fixedIndices: fixed,
      conditionalProbGivenFixed: condProb,
      conditionalOddsGivenFixed: condProb > 0 ? Math.round(1 / condProb) : Infinity,
      maxPossibleGames: maxPossible,
      elapsedMs: Math.round(nowMs() - startTime)
    };
  }

  var api = {
    C: C,
    UNIVERSE_QUADS: UNIVERSE_QUADS,
    UNIVERSE_QUINAS: UNIVERSE_QUINAS,
    UNIVERSE_SENAS: UNIVERSE_SENAS,
    PRIZE_POOL_RATE: PRIZE_POOL_RATE,
    DEFAULT_PRIZE_SHARES: DEFAULT_PRIZE_SHARES,
    SIMPLE_QUADRA_HITS: SIMPLE_QUADRA_HITS,
    SIMPLE_QUINA_HITS: SIMPLE_QUINA_HITS,
    popcount32: popcount32,
    ticketToMask: ticketToMask,
    maskKey: maskKey,
    intersectPopcount: intersectPopcount,
    quadIndex: quadIndex,
    quadIdxSorted3Plus1: quadIdxSorted3Plus1,
    unrankQuad: unrankQuad,
    popularityPenalty: popularityPenalty,
    evaluateAntiRateio: evaluateAntiRateio,
    optimizeMaxQuadra: optimizeMaxQuadra,
    optimizeCover4If4: optimizeCover4If4,
    optimizeCover4If6: optimizeCover4If6,
    optimizeTargetQuadraCoverage: optimizeTargetQuadraCoverage,
    optimizeByMaxRepetitions: optimizeByMaxRepetitions,
    optimizeRefBudgetAll60: optimizeRefBudgetAll60,
    optimizeMaxDispersion: optimizeMaxDispersion,
    optimizeFixedAnchors: optimizeFixedAnchors,
    orderTicketsByMinRepetition: orderTicketsByMinRepetition,
    buildOrderingForSequence: buildOrderingForSequence,
    getBaselineStats: getBaselineStats,
    evaluateTickets: evaluateTickets,
    estimatePrizeMetrics: estimatePrizeMetrics,
    simulateContests: simulateContests
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.MegaSenaOptimizer = api;
})(typeof window !== 'undefined' ? window : globalThis);