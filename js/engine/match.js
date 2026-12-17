class DartsMatch {
      constructor(config = {}) {
        this.id = config.id || `match_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const rawPlayers = Array.isArray(config.players) && config.players.length >= 2
          ? config.players
          : [config.player1 || "Player 1", config.player2 || "Player 2"];
        this.players = rawPlayers.map((name, idx) => {
          const trimmed = String(name ?? "").trim();
          return trimmed || `Player ${idx + 1}`;
        });

        this.startingScore = config.startingScore || 501;
        this.legsToWin = config.legsToWin || 3;
        this.doubleOut = config.doubleOut !== false;
        this.trackDoubles = config.trackDoubles !== false;
        this.bullOffAfterRounds = parseInt(config.bullOffAfterRounds, 10) || 0;

        const parsedStarter = parseInt(config.startingPlayer, 10);
        this.startingPlayer = (!isNaN(parsedStarter) && parsedStarter >= 0 && parsedStarter < this.players.length)
          ? parsedStarter
          : 0;

        this.legsWon = new Array(this.players.length).fill(0);
        this.currentLegIndex = 1;
        this.currentTurn = this.startingPlayer;
        this.legs = [];
        this.history = [];
        this.isFinished = false;
        this.winner = null;

        this.initLeg();
      }

      get player1() { return this.players[0]; }
      set player1(val) { this.players[0] = val; }
      get player2() { return this.players[1]; }
      set player2(val) { this.players[1] = val; }
      get legsP1() { return this.legsWon[0] || 0; }
      set legsP1(val) { this.legsWon[0] = val; }
      get legsP2() { return this.legsWon[1] || 0; }
      set legsP2(val) { this.legsWon[1] = val; }

      initLeg() {
        const n = this.players.length;
        const legStarter = (this.startingPlayer + this.currentLegIndex - 1) % n;
        this.currentTurn = legStarter;
        this.currentLeg = {
          legIndex: this.currentLegIndex,
          starter: legStarter,
          scores: new Array(n).fill(this.startingScore),
          visits: Array.from({ length: n }, () => []),
          winner: null
        };
      }

      setStartingPlayer(playerIndex) {
        if (this.history.length > 0) return false;
        const idx = parseInt(playerIndex, 10);
        if (isNaN(idx) || idx < 0 || idx >= this.players.length) return false;
        this.startingPlayer = idx;
        this.currentLegIndex = 1;
        this.initLeg();
        return true;
      }

      getTotalLegVisits() {
        if (!this.currentLeg || !Array.isArray(this.currentLeg.visits)) return 0;
        return this.currentLeg.visits.reduce((acc, list) => acc + (list ? list.length : 0), 0);
      }

      isBullOffDue() {
        return Boolean(
          this.bullOffAfterRounds > 0 &&
          !this.isFinished &&
          this.currentLeg &&
          this.currentLeg.visits.every(v => v.length >= this.bullOffAfterRounds)
        );
      }

      getActiveVisitKey() {
        if (!this.currentLeg) return `${this.id}_L1_V1`;
        const vNum = this.getTotalLegVisits() + 1;
        return `${this.id}_L${this.currentLegIndex}_V${vNum}`;
      }

      getSuggestedCheckout(playerIndex) {
        const score = this.currentLeg.scores[playerIndex];
        return getCheckout(score, this.doubleOut);
      }

      cloneCurrentLeg() {
        return {
          legIndex: this.currentLeg.legIndex,
          starter: this.currentLeg.starter,
          scores: [...this.currentLeg.scores],
          visits: this.currentLeg.visits.map(v => [...v]),
          winner: this.currentLeg.winner,
          decidedBy: this.currentLeg.decidedBy || null
        };
      }

      recordVisit({ score, dartsCount = 3, doubleAttempts = 0, dartBreakdown = null, bust = false }) {
        if (this.isFinished) return;
        const pIdx = this.currentTurn;
        const currentScore = this.currentLeg.scores[pIdx];
        let isBust = Boolean(bust);
        let isWon = false;
        let actualDoubleAttempts = Number(doubleAttempts) || 0;
        let actualDoubleHit = 0;
        let finalDartsCount = Math.min(Math.max(dartsCount, 1), 3);
        let finalScoreLeft = currentScore;
        let visitScore = score;

        if (dartBreakdown && dartBreakdown.length > 0) {
          isBust = false;
          // Dart-by-dart exact verification (keypad mode)
          let running = currentScore;
          let thrown = 0;
          let totalPts = 0;
          let keypadDoubleAttempts = 0;
          const limit = Math.min(dartBreakdown.length, 3);

          for (let i = 0; i < limit; i++) {
            const d = dartBreakdown[i];
            thrown++;
            const onDirectDouble = this.doubleOut && (running === 50 || (running >= 2 && running <= 40 && running % 2 === 0));
            if (onDirectDouble) {
              keypadDoubleAttempts++;
            }

            totalPts += d.score;
            const next = running - d.score;

            if (this.doubleOut) {
              if (next < 0 || next === 1) {
                isBust = true;
                break;
              } else if (next === 0) {
                if (d.isDouble) {
                  isWon = true;
                  actualDoubleHit = 1;
                  running = 0;
                  break;
                } else {
                  // Reached 0 on single/triple in double out = BUST
                  isBust = true;
                  break;
                }
              } else {
                running = next;
              }
            } else {
              if (next < 0) {
                isBust = true;
                break;
              } else if (next === 0) {
                isWon = true;
                running = 0;
                break;
              } else {
                running = next;
              }
            }
          }

          finalDartsCount = thrown;
          actualDoubleAttempts = keypadDoubleAttempts;
          dartBreakdown = dartBreakdown.slice(0, thrown);
          score = totalPts;
          if (isBust) {
            finalScoreLeft = currentScore;
            visitScore = 0;
          } else {
            finalScoreLeft = running;
            visitScore = totalPts;
          }
        } else {
          // Numeric visit input
          const validScore = isValidThreeDartScore(score);
          if (isBust || !validScore) {
            isBust = true;
            finalScoreLeft = currentScore;
            visitScore = 0;
          } else {
            const remaining = currentScore - score;

            if (this.doubleOut) {
              if (remaining < 0 || remaining === 1) {
                isBust = true;
              } else if (remaining === 0) {
                // Valid checkout must be in CHECKOUT_TABLE (<=170 and not a bogey number)
                const canFinish = isFinishPossible(currentScore, true);
                if (canFinish) {
                  isWon = true;
                  actualDoubleHit = 1;
                  if (actualDoubleAttempts === 0) actualDoubleAttempts = 1;
                  const minDarts = (currentScore === 50 || (currentScore <= 40 && currentScore % 2 === 0)) ? 1 :
                    ((currentScore <= 110 && ![99, 102, 103, 105, 106, 108, 109].includes(currentScore)) ? 2 : 3);
                  if (finalDartsCount < minDarts) finalDartsCount = minDarts;
                } else {
                  // Impossible checkout from 180, 169, 168, etc. -> BUST
                  isBust = true;
                }
              }
            } else {
              if (remaining < 0) {
                isBust = true;
              } else if (remaining === 0) {
                if (isFinishPossible(currentScore, false)) {
                  isWon = true;
                  const minDarts = (currentScore === 50 || currentScore === 25 || currentScore <= 20 || (currentScore <= 40 && currentScore % 2 === 0) || (currentScore <= 60 && currentScore % 3 === 0)) ? 1 :
                    ((currentScore <= 120 && ![103, 106, 109, 112, 113, 115, 116, 118, 119].includes(currentScore)) ? 2 : 3);
                  if (finalDartsCount < minDarts) finalDartsCount = minDarts;
                } else {
                  isBust = true;
                }
              }
            }

            finalScoreLeft = isBust ? currentScore : remaining;
            visitScore = isBust ? 0 : score;
          }
        }

        if (!this.doubleOut) {
          actualDoubleAttempts = 0;
          actualDoubleHit = 0;
        } else {
          actualDoubleAttempts = Math.min(Math.max(actualDoubleAttempts, actualDoubleHit), finalDartsCount);
        }
        this.currentLeg.scores[pIdx] = finalScoreLeft;

        const activeVisitKey = this.getActiveVisitKey();
        const visitNumber = this.getTotalLegVisits() + 1;

        const visitRecord = {
          id: `v_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
          visitKey: activeVisitKey,
          legIndex: this.currentLegIndex,
          visitNumber,
          playerIndex: pIdx,
          score: visitScore,
          enteredScore: Number(score) || 0,
          dartsCount: finalDartsCount,
          doubleAttempts: actualDoubleAttempts,
          doubleHit: actualDoubleHit,
          bust: isBust,
          legWon: isWon,
          matchWon: false,
          scoreBefore: currentScore,
          scoreLeft: finalScoreLeft,
          dartBreakdown
        };

        this.currentLeg.visits[pIdx].push(visitRecord);

        const historyEntry = {
          type: "visit",
          visitKey: activeVisitKey,
          legIndex: this.currentLegIndex,
          turn: pIdx,
          visit: visitRecord,
          legWon: isWon,
          matchWon: false,
          prevLegs: [...this.legsWon]
        };

        if (isWon) {
          this.currentLeg.winner = pIdx;
          this.legsWon[pIdx]++;

          this.legs.push(this.cloneCurrentLeg());

          if (this.legsWon[pIdx] >= this.legsToWin) {
            this.isFinished = true;
            this.winner = this.players[pIdx];
            historyEntry.matchWon = true;
            visitRecord.matchWon = true;
          } else {
            this.currentLegIndex++;
            this.initLeg();
          }
        } else {
          this.currentTurn = (this.currentTurn + 1) % this.players.length;
        }

        this.history.push(historyEntry);
      }

      getCurrentRound() {
        if (!this.currentLeg || !this.currentLeg.visits.length) return 1;
        return Math.min(...this.currentLeg.visits.map(v => v.length)) + 1;
      }

      resolveBullOff(winnerIndex, decideEntireMatch = false) {
        if (this.isFinished) return false;
        const wIdx = parseInt(winnerIndex, 10);
        if (isNaN(wIdx) || wIdx < 0 || wIdx >= this.players.length) return false;

        this.currentLeg.winner = wIdx;
        this.currentLeg.decidedBy = "bull_off";
        const prevLegs = [...this.legsWon];
        const prevTurn = this.currentTurn;

        if (decideEntireMatch) {
          this.legsWon[wIdx] = Math.max(this.legsWon[wIdx] + 1, this.legsToWin);
          this.winner = this.players[wIdx];
          this.isFinished = true;
          this.legs.push(this.cloneCurrentLeg());
          this.history.push({
            type: "bull_off",
            legIndex: this.currentLegIndex,
            turn: wIdx,
            prevTurn,
            winner: wIdx,
            legWon: true,
            matchWon: true,
            prevLegs
          });
          return { success: true, isFinished: true, winner: this.winner };
        }

        this.legsWon[wIdx]++;
        this.legs.push(this.cloneCurrentLeg());

        const wonByLegs = this.legsWon[wIdx] >= this.legsToWin;

        const historyEntry = {
          type: "bull_off",
          legIndex: this.currentLegIndex,
          turn: wIdx,
          prevTurn,
          winner: wIdx,
          legWon: true,
          matchWon: false,
          prevLegs
        };

        if (wonByLegs) {
          this.isFinished = true;
          this.winner = this.players[wIdx];
          historyEntry.matchWon = true;
        } else {
          this.currentLegIndex++;
          this.initLeg();
        }

        this.history.push(historyEntry);
        return { success: true, isFinished: this.isFinished, winner: this.winner };
      }

      undo() {
        if (this.history.length === 0) return false;
        const lastAction = this.history.pop();
        this.lastUndoneVisitKey = lastAction.visitKey || (lastAction.visit ? lastAction.visit.visitKey : null);

        if (lastAction.matchWon) {
          this.isFinished = false;
          this.winner = null;
        }

        if (lastAction.type === "bull_off") {
          const restoredLeg = this.legs.pop();
          if (Array.isArray(lastAction.prevLegs)) {
            this.legsWon = [...lastAction.prevLegs];
          } else if (typeof lastAction.winner === "number" && this.legsWon[lastAction.winner] > 0) {
            this.legsWon[lastAction.winner]--;
          }

          this.currentLegIndex = restoredLeg.legIndex;
          this.currentLeg = restoredLeg;
          this.currentLeg.winner = null;
          this.currentLeg.decidedBy = null;
          this.currentTurn = typeof lastAction.prevTurn === "number"
            ? lastAction.prevTurn
            : (this.currentLeg.starter + this.getTotalLegVisits()) % this.players.length;
          return true;
        }

        if (lastAction.legWon) {
          const restoredLeg = this.legs.pop();
          if (Array.isArray(lastAction.prevLegs)) {
            this.legsWon = [...lastAction.prevLegs];
          } else if (typeof lastAction.turn === "number" && this.legsWon[lastAction.turn] > 0) {
            this.legsWon[lastAction.turn]--;
          }

          this.currentLegIndex = restoredLeg.legIndex;
          this.currentLeg = restoredLeg;
          this.currentLeg.winner = null;
          this.currentLeg.visits[lastAction.turn].pop();
          this.currentLeg.scores[lastAction.turn] = lastAction.visit.scoreBefore;
          this.currentTurn = lastAction.turn;
        } else {
          const pIdx = lastAction.turn;
          this.currentLeg.visits[pIdx].pop();
          this.currentLeg.scores[pIdx] = lastAction.visit.scoreBefore;
          this.currentTurn = pIdx;
        }
        return true;
      }

      getPlayerStats(pIdx) {
        const name = this.players[pIdx] || `Player ${pIdx + 1}`;
        let totalScore = 0, totalDarts = 0, doubleAttempts = 0, doubleHits = 0;
        let count180 = 0, count140 = 0, count100 = 0, count60 = 0, highestCheckout = 0;
        let first9Score = 0, first9Darts = 0, highestVisit = 0, bestLegDarts = 0, bustCount = 0, visitsCount = 0;

        const allLegs = [...this.legs];
        if (!this.isFinished && this.currentLeg) allLegs.push(this.currentLeg);

        allLegs.forEach(leg => {
          const pVisits = leg.visits[pIdx] || [];
          let legDarts = 0;
          pVisits.forEach((v, vIdx) => {
            const sc = v.bust ? 0 : v.score;
            const darts = v.dartsCount || 3;
            totalScore += sc;
            totalDarts += darts;
            legDarts += darts;
            visitsCount++;
            if (v.bust) bustCount++;
            doubleAttempts += (v.doubleAttempts || 0);
            doubleHits += (v.doubleHit || 0);

            if (vIdx < 3) {
              first9Score += sc;
              first9Darts += darts;
            }
            if (!v.bust && sc > highestVisit) highestVisit = sc;

            if (sc === 180) count180++;
            else if (sc >= 140) count140++;
            else if (sc >= 100) count100++;
            else if (sc >= 60) count60++;

            if ((v.doubleHit || (!v.bust && v.scoreLeft === 0)) && sc > highestCheckout) highestCheckout = sc;
          });
          if (leg.winner === pIdx && leg.decidedBy !== "bull_off" && legDarts > 0 && (bestLegDarts === 0 || legDarts < bestLegDarts)) {
            bestLegDarts = legDarts;
          }
        });

        const threeDartAvg = totalDarts > 0 ? (totalScore / totalDarts) * 3 : 0;
        const first9Avg = first9Darts > 0 ? (first9Score / first9Darts) * 3 : 0;
        const checkoutPct = doubleAttempts > 0 ? (doubleHits / doubleAttempts) * 100 : 0;
        const legsWon = this.legsWon[pIdx] || 0;
        const legsLost = this.legsWon.reduce((acc, w, idx) => acc + (idx === pIdx ? 0 : w), 0);

        return {
          name,
          legsWon,
          legsLost,
          threeDartAvg: Number(threeDartAvg.toFixed(2)),
          first9Avg: Number(first9Avg.toFixed(2)),
          doubleAttempts,
          doubleHits,
          checkoutPct: Number(checkoutPct.toFixed(1)),
          highestVisit,
          highestCheckout,
          bestLegDarts,
          bustCount,
          visitsCount,
          count180, count140, count100, count60,
          totalDarts, totalScore
        };
      }

      getMatchThrows() {
        const allLegs = [...this.legs];
        if (!this.isFinished && this.currentLeg) allLegs.push(this.currentLeg);
        const throwsList = [];
        const n = this.players.length;
        allLegs.forEach((leg, idx) => {
          const legIndex = leg.legIndex || (idx + 1);
          for (let pIdx = 0; pIdx < n; pIdx++) {
            const pName = this.players[pIdx];
            (leg.visits[pIdx] || []).forEach((v, vIdx) => {
              throwsList.push({
                legIndex,
                visitNumber: v.visitNumber || (vIdx * n + pIdx + 1),
                playerIndex: pIdx,
                player: pName,
                score: v.bust ? 0 : (v.score || 0),
                enteredScore: typeof v.enteredScore === "number" ? v.enteredScore : (v.score || 0),
                scoreBefore: typeof v.scoreBefore === "number" ? v.scoreBefore : this.startingScore,
                scoreLeft: typeof v.scoreLeft === "number" ? v.scoreLeft : 0,
                dartsCount: v.dartsCount || 3,
                doubleAttempts: v.doubleAttempts || 0,
                doubleHit: v.doubleHit || 0,
                bust: Boolean(v.bust),
                legWon: Boolean(v.legWon),
                dartBreakdown: Array.isArray(v.dartBreakdown)
                  ? v.dartBreakdown.map(d => ({ label: d.label || String(d.score || 0), score: d.score || 0, isDouble: Boolean(d.isDouble) }))
                  : null
              });
            });
          }
        });
        throwsList.sort((a, b) => (a.legIndex - b.legIndex) || (a.visitNumber - b.visitNumber));
        return throwsList;
      }

      getLastPlayerVisit(pIdx) {
        if (this.currentLeg && this.currentLeg.visits[pIdx] && this.currentLeg.visits[pIdx].length > 0) {
          return this.currentLeg.visits[pIdx][this.currentLeg.visits[pIdx].length - 1];
        }
        for (let i = this.legs.length - 1; i >= 0; i--) {
          const v = this.legs[i].visits[pIdx];
          if (v && v.length > 0) return v[v.length - 1];
        }
        return null;
      }

      getRecentVisits(pIdx, limit = 8) {
        if (!this.currentLeg || !this.currentLeg.visits[pIdx]) return [];
        return this.currentLeg.visits[pIdx].slice(-limit).map(v => ({
          score: v.score,
          enteredScore: v.enteredScore,
          left: v.scoreLeft,
          bust: Boolean(v.bust),
          darts: v.dartsCount
        }));
      }

      getStatePayload() {
        const checkouts = this.players.map((_, i) => this.getSuggestedCheckout(i));
        const playerStats = this.players.map((_, i) => this.getPlayerStats(i));
        const lastVisits = this.players.map((_, i) => this.getLastPlayerVisit(i));
        const recentVisits = this.players.map((_, i) => this.getRecentVisits(i));
        const minVisits = this.currentLeg && this.currentLeg.visits.length
          ? Math.min(...this.currentLeg.visits.map(v => v.length))
          : 0;

        return {
          id: this.id,
          players: [...this.players],
          player1: this.players[0],
          player2: this.players[1],
          startingScore: this.startingScore,
          startingPlayer: this.startingPlayer,
          legStarter: this.currentLeg ? this.currentLeg.starter : this.startingPlayer,
          legsWon: [...this.legsWon],
          legsP1: this.legsWon[0] || 0,
          legsP2: this.legsWon[1] || 0,
          legsToWin: this.legsToWin,
          doubleOut: this.doubleOut,
          trackDoubles: this.trackDoubles,
          currentTurn: this.currentTurn,
          currentLegIndex: this.currentLegIndex,
          activeVisitKey: this.getActiveVisitKey(),
          currentVisitNumber: this.currentLeg ? (this.getTotalLegVisits() + 1) : 1,
          scores: [...this.currentLeg.scores],
          checkouts,
          p1Checkout: checkouts[0] || "",
          p2Checkout: checkouts[1] || "",
          playerStats,
          p1Stats: playerStats[0],
          p2Stats: playerStats[1],
          isFinished: this.isFinished,
          winner: this.winner,
          bullOffAfterRounds: this.bullOffAfterRounds,
          currentRound: this.getCurrentRound(),
          roundsRemaining: this.bullOffAfterRounds > 0
            ? Math.max(0, this.bullOffAfterRounds - minVisits)
            : 0,
          isBullOffDue: this.isBullOffDue(),
          historyLength: this.history.length,
          lastVisit: this.history.length > 0 ? this.history[this.history.length - 1].visit : null,
          lastVisits,
          p1LastVisit: lastVisits[0] || null,
          p2LastVisit: lastVisits[1] || null,
          recentVisits,
          p1Visits: recentVisits[0] || [],
          p2Visits: recentVisits[1] || []
        };
      }

      toJSON() {
        const cloneLeg = (leg) => leg ? ({
          legIndex: leg.legIndex,
          starter: leg.starter,
          scores: [...(leg.scores || [])],
          visits: (leg.visits || []).map(list => (list || []).map(v => ({
            ...v,
            dartBreakdown: Array.isArray(v.dartBreakdown) ? v.dartBreakdown.map(d => ({ ...d })) : null
          }))),
          winner: leg.winner !== undefined ? leg.winner : null,
          decidedBy: leg.decidedBy || null
        }) : null;

        return {
          id: this.id,
          players: [...this.players],
          startingScore: this.startingScore,
          legsToWin: this.legsToWin,
          doubleOut: this.doubleOut,
          trackDoubles: this.trackDoubles,
          bullOffAfterRounds: this.bullOffAfterRounds,
          startingPlayer: this.startingPlayer,
          legsWon: [...this.legsWon],
          currentLegIndex: this.currentLegIndex,
          currentTurn: this.currentTurn,
          currentLeg: cloneLeg(this.currentLeg),
          legs: (this.legs || []).map(cloneLeg),
          history: (this.history || []).map(h => ({
            ...h,
            prevLegs: Array.isArray(h.prevLegs) ? [...h.prevLegs] : undefined,
            visit: h.visit ? {
              ...h.visit,
              dartBreakdown: Array.isArray(h.visit.dartBreakdown) ? h.visit.dartBreakdown.map(d => ({ ...d })) : null
            } : undefined
          })),
          isFinished: Boolean(this.isFinished),
          winner: this.winner || null,
          lastUndoneVisitKey: this.lastUndoneVisitKey || null,
          _recordedToTournament: Boolean(this._recordedToTournament),
          _savedToRecentHistory: Boolean(this._savedToRecentHistory)
        };
      }

      static fromJSON(data) {
        if (!data || typeof data !== "object") return null;
        if (!Array.isArray(data.players) || data.players.length < 2) return null;
        const m = new DartsMatch({
          id: data.id,
          players: data.players,
          startingScore: data.startingScore || 501,
          legsToWin: data.legsToWin || 3,
          doubleOut: data.doubleOut !== false,
          trackDoubles: data.trackDoubles !== false,
          bullOffAfterRounds: data.bullOffAfterRounds || 0,
          startingPlayer: data.startingPlayer || 0
        });
        const n = m.players.length;
        const cloneLeg = (leg) => ({
          legIndex: leg.legIndex || 1,
          starter: typeof leg.starter === "number" ? leg.starter : 0,
          scores: Array.isArray(leg.scores) && leg.scores.length === n ? [...leg.scores] : new Array(n).fill(m.startingScore),
          visits: Array.isArray(leg.visits) && leg.visits.length === n
            ? leg.visits.map(list => Array.isArray(list) ? list.map(v => ({
                ...v,
                dartBreakdown: Array.isArray(v.dartBreakdown) ? v.dartBreakdown.map(d => ({ ...d })) : null
              })) : [])
            : Array.from({ length: n }, () => []),
          winner: leg.winner !== undefined ? leg.winner : null,
          decidedBy: leg.decidedBy || null
        });
        m.legsWon = Array.isArray(data.legsWon) && data.legsWon.length === n ? [...data.legsWon] : new Array(n).fill(0);
        m.currentLegIndex = data.currentLegIndex || 1;
        m.currentTurn = typeof data.currentTurn === "number" ? data.currentTurn : m.startingPlayer;
        m.currentLeg = data.currentLeg ? cloneLeg(data.currentLeg) : m.currentLeg;
        m.legs = Array.isArray(data.legs) ? data.legs.map(cloneLeg) : [];
        m.history = Array.isArray(data.history) ? data.history.map(h => ({
          ...h,
          prevLegs: Array.isArray(h.prevLegs) ? [...h.prevLegs] : undefined,
          visit: h.visit ? {
            ...h.visit,
            dartBreakdown: Array.isArray(h.visit.dartBreakdown) ? h.visit.dartBreakdown.map(d => ({ ...d })) : null
          } : undefined
        })) : [];
        m.isFinished = Boolean(data.isFinished);
        m.winner = data.winner || null;
        m.lastUndoneVisitKey = data.lastUndoneVisitKey || null;
        m._recordedToTournament = Boolean(data._recordedToTournament);
        m._savedToRecentHistory = Boolean(data._savedToRecentHistory);
        return m;
      }
    }

    window.DartsMatch = DartsMatch;
