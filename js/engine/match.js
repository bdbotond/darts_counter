class DartsMatch {
      constructor(config = {}) {
        this.id = config.id || `match_${Date.now()}`;
        this.player1 = config.player1 || "Player 1";
        this.player2 = config.player2 || "Player 2";
        this.startingScore = config.startingScore || 501;
        this.legsToWin = config.legsToWin || 3;
        this.doubleOut = config.doubleOut !== false;
        this.trackDoubles = config.trackDoubles !== false;
        this.bullOffAfterRounds = parseInt(config.bullOffAfterRounds, 10) || 0;
        this.startingPlayer = (config.startingPlayer === 1 || config.startingPlayer === "1") ? 1 : 0;

        this.legsP1 = 0;
        this.legsP2 = 0;
        this.currentLegIndex = 1;
        this.currentTurn = this.startingPlayer;
        this.legs = [];
        this.history = [];
        this.isFinished = false;
        this.winner = null;

        this.initLeg();
      }

      initLeg() {
        const legStarter = (this.currentLegIndex % 2 === 1) ? this.startingPlayer : (1 - this.startingPlayer);
        this.currentTurn = legStarter;
        this.currentLeg = {
          legIndex: this.currentLegIndex,
          starter: legStarter,
          scores: [this.startingScore, this.startingScore],
          visits: [[], []],
          winner: null
        };
      }

      setStartingPlayer(playerIndex) {
        if (this.history.length > 0) return false;
        this.startingPlayer = playerIndex === 1 ? 1 : 0;
        this.currentLegIndex = 1;
        this.initLeg();
        return true;
      }

      getActiveVisitKey() {
        if (!this.currentLeg) return `${this.id}_L1_V1`;
        const vNum = (this.currentLeg.visits[0] ? this.currentLeg.visits[0].length : 0) +
                     (this.currentLeg.visits[1] ? this.currentLeg.visits[1].length : 0) + 1;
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
          scores: [this.currentLeg.scores[0], this.currentLeg.scores[1]],
          visits: [[...this.currentLeg.visits[0]], [...this.currentLeg.visits[1]]],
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
        const visitNumber = (this.currentLeg.visits[0] ? this.currentLeg.visits[0].length : 0) +
                            (this.currentLeg.visits[1] ? this.currentLeg.visits[1].length : 0) + 1;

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
          prevLegs: [this.legsP1, this.legsP2]
        };

        if (isWon) {
          this.currentLeg.winner = pIdx;
          if (pIdx === 0) this.legsP1++;
          else this.legsP2++;

          this.legs.push(this.cloneCurrentLeg());

          if (this.legsP1 >= this.legsToWin || this.legsP2 >= this.legsToWin) {
            this.isFinished = true;
            if (this.legsP1 > this.legsP2) this.winner = this.player1;
            else if (this.legsP2 > this.legsP1) this.winner = this.player2;
            else this.winner = "Draw";
            historyEntry.matchWon = true;
            visitRecord.matchWon = true;
          } else {
            this.currentLegIndex++;
            this.initLeg();
          }
        } else {
          this.currentTurn = 1 - this.currentTurn;
        }

        this.history.push(historyEntry);
      }

      getCurrentRound() {
        if (!this.currentLeg) return 1;
        const v1 = this.currentLeg.visits[0].length;
        const v2 = this.currentLeg.visits[1].length;
        return Math.min(v1, v2) + 1;
      }

      resolveBullOff(winnerIndex, decideEntireMatch = false) {
        if (this.isFinished) return false;
        this.currentLeg.winner = winnerIndex;
        this.currentLeg.decidedBy = "bull_off";
        const prevLegs = [this.legsP1, this.legsP2];

        if (decideEntireMatch) {
          if (winnerIndex === 0) {
            this.legsP1 = Math.max(this.legsP1 + 1, this.legsToWin);
            this.winner = this.player1;
          } else {
            this.legsP2 = Math.max(this.legsP2 + 1, this.legsToWin);
            this.winner = this.player2;
          }
          this.isFinished = true;
          this.legs.push(this.cloneCurrentLeg());
          this.history.push({
            type: "bull_off",
            legIndex: this.currentLegIndex,
            turn: winnerIndex,
            winner: winnerIndex,
            legWon: true,
            matchWon: true,
            prevLegs
          });
          return { success: true, isFinished: true, winner: this.winner };
        }

        if (winnerIndex === 0) this.legsP1++;
        else this.legsP2++;

        this.legs.push(this.cloneCurrentLeg());

        const wonByLegs = (this.legsP1 >= this.legsToWin || this.legsP2 >= this.legsToWin);

        const historyEntry = {
          type: "bull_off",
          legIndex: this.currentLegIndex,
          turn: winnerIndex,
          winner: winnerIndex,
          legWon: true,
          matchWon: false,
          prevLegs
        };

        if (wonByLegs) {
          this.isFinished = true;
          if (this.legsP1 > this.legsP2) this.winner = this.player1;
          else if (this.legsP2 > this.legsP1) this.winner = this.player2;
          else {
            // Bull-off tiebreaker resolves winner
            this.winner = winnerIndex === 0 ? this.player1 : this.player2;
          }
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
          if (lastAction.prevLegs) {
            this.legsP1 = lastAction.prevLegs[0];
            this.legsP2 = lastAction.prevLegs[1];
          } else {
            if (lastAction.winner === 0) this.legsP1--;
            else this.legsP2--;
          }

          this.currentLegIndex = restoredLeg.legIndex;
          this.currentLeg = restoredLeg;
          this.currentLeg.winner = null;
          this.currentLeg.decidedBy = null;
          const v1 = this.currentLeg.visits[0].length;
          const v2 = this.currentLeg.visits[1].length;
          this.currentTurn = (v1 === v2) ? this.currentLeg.starter : (v1 > v2 ? 1 : 0);
          return true;
        }

        if (lastAction.legWon) {
          const restoredLeg = this.legs.pop();
          if (lastAction.prevLegs) {
            this.legsP1 = lastAction.prevLegs[0];
            this.legsP2 = lastAction.prevLegs[1];
          } else {
            if (lastAction.turn === 0) this.legsP1--;
            else this.legsP2--;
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
        const name = pIdx === 0 ? this.player1 : this.player2;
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
          if (leg.winner === pIdx && legDarts > 0 && (bestLegDarts === 0 || legDarts < bestLegDarts)) {
            bestLegDarts = legDarts;
          }
        });

        const threeDartAvg = totalDarts > 0 ? (totalScore / totalDarts) * 3 : 0;
        const first9Avg = first9Darts > 0 ? (first9Score / first9Darts) * 3 : 0;
        const checkoutPct = doubleAttempts > 0 ? (doubleHits / doubleAttempts) * 100 : 0;

        return {
          name,
          legsWon: pIdx === 0 ? this.legsP1 : this.legsP2,
          legsLost: pIdx === 0 ? this.legsP2 : this.legsP1,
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
        allLegs.forEach((leg, idx) => {
          const legIndex = leg.legIndex || (idx + 1);
          [0, 1].forEach(pIdx => {
            const pName = pIdx === 0 ? this.player1 : this.player2;
            (leg.visits[pIdx] || []).forEach((v, vIdx) => {
              throwsList.push({
                legIndex,
                visitNumber: v.visitNumber || (vIdx * 2 + pIdx + 1),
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
          });
        });
        throwsList.sort((a, b) => (a.legIndex - b.legIndex) || (a.visitNumber - b.visitNumber));
        return throwsList;
      }

      getLastPlayerVisit(pIdx) {
        if (this.currentLeg && this.currentLeg.visits[pIdx].length > 0) {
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
        return {
          id: this.id,
          player1: this.player1,
          player2: this.player2,
          startingScore: this.startingScore,
          startingPlayer: this.startingPlayer,
          legStarter: this.currentLeg ? this.currentLeg.starter : this.startingPlayer,
          legsP1: this.legsP1,
          legsP2: this.legsP2,
          legsToWin: this.legsToWin,
          doubleOut: this.doubleOut,
          trackDoubles: this.trackDoubles,
          currentTurn: this.currentTurn,
          currentLegIndex: this.currentLegIndex,
          activeVisitKey: this.getActiveVisitKey(),
          currentVisitNumber: this.currentLeg ? ((this.currentLeg.visits[0] ? this.currentLeg.visits[0].length : 0) + (this.currentLeg.visits[1] ? this.currentLeg.visits[1].length : 0) + 1) : 1,
          scores: [...this.currentLeg.scores],
          p1Checkout: this.getSuggestedCheckout(0),
          p2Checkout: this.getSuggestedCheckout(1),
          p1Stats: this.getPlayerStats(0),
          p2Stats: this.getPlayerStats(1),
          isFinished: this.isFinished,
          winner: this.winner,
          bullOffAfterRounds: this.bullOffAfterRounds,
          currentRound: this.getCurrentRound(),
          roundsRemaining: this.bullOffAfterRounds > 0
            ? Math.max(0, this.bullOffAfterRounds - Math.min(this.currentLeg.visits[0].length, this.currentLeg.visits[1].length))
            : 0,
          isBullOffDue: (this.bullOffAfterRounds > 0 && !this.isFinished &&
                         this.currentLeg.visits[0].length >= this.bullOffAfterRounds &&
                         this.currentLeg.visits[1].length >= this.bullOffAfterRounds),
          historyLength: this.history.length,
          lastVisit: this.history.length > 0 ? this.history[this.history.length - 1].visit : null,
          p1LastVisit: this.getLastPlayerVisit(0),
          p2LastVisit: this.getLastPlayerVisit(1),
          p1Visits: this.getRecentVisits(0),
          p2Visits: this.getRecentVisits(1)
        };
      }
    }

    window.DartsMatch = DartsMatch;
