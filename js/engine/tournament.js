    // --- 3. TOURNAMENT CLASS ---
    class Tournament {
      constructor(config = {}) {
        this.id = config.id || `tourney_${Date.now()}`;
        this.name = config.name || "Darts Tournament";
        this.format = config.format || "groups";
        this.players = config.players ? [...config.players] : [];
        this.groupCount = config.groupCount || 2;
        this.advancePerGroup = config.advancePerGroup || 2;
        this.matchSettings = {
          startingScore: config.startingScore || 501,
          legsToWin: config.legsToWin || 3,
          doubleOut: config.doubleOut !== false,
          trackDoubles: config.trackDoubles !== false,
          bullOffAfterRounds: parseInt(config.bullOffAfterRounds, 10) || 0
        };
        this.repechageConfig = {
          enabled: Boolean(config.repechageConfig && config.repechageConfig.enabled)
        };
        this.enableBronzeMatch = config.enableBronzeMatch !== false;
        this.seedBracket = config.seedBracket;
        this.knockoutStrategy = config.knockoutStrategy || "crossover";
        this.boardCount = Math.max(1, Math.min(8, parseInt(config.boardCount, 10) || 1));
        this.groups = [];
        this.knockoutRounds = [];
        this.repechageRounds = [];
        this.bronzeMatch = null;
        this.matchStatsRegistry = {};
        this.status = "setup";
      }

      static fromJSON(data) {
        if (!data || typeof data !== "object") return null;
        if (!Array.isArray(data.players) || data.players.length < 2) return null;
        if (typeof data.status !== "string" || data.status === "setup") return null;

        const t = new Tournament();
        Object.assign(t, data);
        t.players = [...data.players];
        t.matchSettings = {
          startingScore: 501,
          legsToWin: 3,
          doubleOut: true,
          trackDoubles: true,
          bullOffAfterRounds: 0,
          ...(data.matchSettings && typeof data.matchSettings === "object" ? data.matchSettings : {})
        };
        t.repechageConfig = {
          enabled: Boolean(data.repechageConfig && data.repechageConfig.enabled)
        };
        t.groups = Array.isArray(data.groups) ? data.groups : [];
        t.knockoutRounds = Array.isArray(data.knockoutRounds) ? data.knockoutRounds : [];
        t.repechageRounds = Array.isArray(data.repechageRounds) ? data.repechageRounds : [];
        t.bronzeMatch = (data.bronzeMatch && typeof data.bronzeMatch === "object") ? data.bronzeMatch : null;
        t.matchStatsRegistry = (data.matchStatsRegistry && typeof data.matchStatsRegistry === "object" && !Array.isArray(data.matchStatsRegistry))
          ? data.matchStatsRegistry
          : {};
        t.boardCount = Math.max(1, Math.min(8, parseInt(data.boardCount, 10) || 1));
        return t;
      }

      start() {
        if (this.players.length < 2) return false;
        if (this.format === "groups") {
          this.initGroups();
          this.status = "groups";
        } else {
          this.initDirectKnockout();
          this.status = "knockout";
        }
        return true;
      }

      initGroups() {
        const numGroups = Math.max(1, Math.min(this.groupCount, Math.floor(this.players.length / 2)));
        this.groups = [];
        const labels = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

        for (let i = 0; i < numGroups; i++) {
          this.groups.push({
            id: labels[i],
            name: `Group ${labels[i]}`,
            players: [],
            matches: [],
            standings: []
          });
        }

        this.players.forEach((player, idx) => {
          const round = Math.floor(idx / numGroups);
          const pos = idx % numGroups;
          const gIdx = (round % 2 === 0) ? pos : (numGroups - 1 - pos);
          this.groups[gIdx].players.push(player);
        });

        this.groups.forEach(group => {
          const plist = group.players;
          const participants = [...plist];
          if (participants.length % 2 === 1) participants.push(null);
          const m = participants.length;
          const totalRounds = m - 1;
          let mIdx = 1;
          for (let r = 0; r < totalRounds; r++) {
            for (let i = 0; i < m / 2; i++) {
              const p1 = participants[i];
              const p2 = participants[m - 1 - i];
              if (p1 !== null && p2 !== null) {
                group.matches.push({
                  id: `g_${group.id}_m${mIdx++}`,
                  groupId: group.id,
                  stage: "group",
                  stageName: group.name,
                  player1: p1,
                  player2: p2,
                  legsP1: 0,
                  legsP2: 0,
                  winner: null,
                  isFinished: false
                });
              }
            }
            const last = participants.pop();
            participants.splice(1, 0, last);
          }
          this.updateGroupStandings(group);
        });
      }

      updateGroupStandings(group) {
        const table = {};
        group.players.forEach(p => {
          table[p] = {
            player: p,
            played: 0,
            won: 0,
            lost: 0,
            legsFor: 0,
            legsAgainst: 0,
            legDiff: 0,
            points: 0,
            totalScore: 0,
            totalDarts: 0,
            threeDartAvg: 0,
            doubleAttempts: 0,
            doubleHits: 0,
            checkoutPct: 0,
            highestCheckout: 0,
            count180: 0
          };
        });

        group.matches.forEach(m => {
          if (m.isFinished) {
            const s1 = table[m.player1];
            const s2 = table[m.player2];
            if (s1 && s2) {
              s1.played++; s2.played++;
              s1.legsFor += m.legsP1; s1.legsAgainst += m.legsP2;
              s2.legsFor += m.legsP2; s2.legsAgainst += m.legsP1;

              if (m.winner === m.player1) { s1.won++; s1.points += 2; s2.lost++; }
              else if (m.winner === m.player2) { s2.won++; s2.points += 2; s1.lost++; }
              else { s1.points += 1; s2.points += 1; }

              s1.legDiff = s1.legsFor - s1.legsAgainst;
              s2.legDiff = s2.legsFor - s2.legsAgainst;

              const reg = this.matchStatsRegistry && this.matchStatsRegistry[m.id];
              if (reg) {
                if (reg.p1Stats) {
                  s1.totalScore += (reg.p1Stats.totalScore || 0);
                  s1.totalDarts += (reg.p1Stats.totalDarts || 0);
                  s1.doubleAttempts += (reg.p1Stats.doubleAttempts || 0);
                  s1.doubleHits += (reg.p1Stats.doubleHits || 0);
                  s1.count180 += (reg.p1Stats.count180 || 0);
                  if ((reg.p1Stats.highestCheckout || 0) > s1.highestCheckout) {
                    s1.highestCheckout = reg.p1Stats.highestCheckout;
                  }
                }
                if (reg.p2Stats) {
                  s2.totalScore += (reg.p2Stats.totalScore || 0);
                  s2.totalDarts += (reg.p2Stats.totalDarts || 0);
                  s2.doubleAttempts += (reg.p2Stats.doubleAttempts || 0);
                  s2.doubleHits += (reg.p2Stats.doubleHits || 0);
                  s2.count180 += (reg.p2Stats.count180 || 0);
                  if ((reg.p2Stats.highestCheckout || 0) > s2.highestCheckout) {
                    s2.highestCheckout = reg.p2Stats.highestCheckout;
                  }
                }
              }
            }
          }
        });

        Object.values(table).forEach(row => {
          row.threeDartAvg = row.totalDarts > 0 ? Number(((row.totalScore / row.totalDarts) * 3).toFixed(2)) : 0;
          row.checkoutPct = row.doubleAttempts > 0 ? Number(((row.doubleHits / row.doubleAttempts) * 100).toFixed(1)) : 0;
        });

        const allRows = Object.values(table);
        const tieGroups = {};
        allRows.forEach(row => {
          const key = `${row.points}|${row.won}|${row.legDiff}|${row.legsFor}`;
          if (!tieGroups[key]) tieGroups[key] = new Set();
          tieGroups[key].add(row.player);
        });

        const h2hStats = {};
        Object.entries(tieGroups).forEach(([key, playerSet]) => {
          if (playerSet.size < 2) return;
          const mini = {};
          playerSet.forEach(p => {
            mini[p] = { points: 0, legDiff: 0, legsFor: 0 };
          });
          (group.matches || []).forEach(m => {
            if (!m.isFinished || !playerSet.has(m.player1) || !playerSet.has(m.player2)) return;
            const m1 = mini[m.player1];
            const m2 = mini[m.player2];
            m1.legsFor += (m.legsP1 || 0);
            m2.legsFor += (m.legsP2 || 0);
            m1.legDiff += (m.legsP1 || 0) - (m.legsP2 || 0);
            m2.legDiff += (m.legsP2 || 0) - (m.legsP1 || 0);
            if (m.winner === m.player1) m1.points += 2;
            else if (m.winner === m.player2) m2.points += 2;
            else { m1.points += 1; m2.points += 1; }
          });
          h2hStats[key] = mini;
        });

        group.standings = allRows.sort((a, b) => {
          // 1. Points
          if (b.points !== a.points) return b.points - a.points;
          // 2. Wins
          if (b.won !== a.won) return b.won - a.won;
          // 3. Leg Difference (+/-)
          if (b.legDiff !== a.legDiff) return b.legDiff - a.legDiff;
          // 4. Legs Won (Legs For)
          if (b.legsFor !== a.legsFor) return b.legsFor - a.legsFor;
          // 5. Head-to-Head mini-table among all tied players (2-way or multi-way)
          const key = `${a.points}|${a.won}|${a.legDiff}|${a.legsFor}`;
          const mini = h2hStats[key];
          if (mini && mini[a.player] && mini[b.player]) {
            if (mini[b.player].points !== mini[a.player].points) return mini[b.player].points - mini[a.player].points;
            if (mini[b.player].legDiff !== mini[a.player].legDiff) return mini[b.player].legDiff - mini[a.player].legDiff;
            if (mini[b.player].legsFor !== mini[a.player].legsFor) return mini[b.player].legsFor - mini[a.player].legsFor;
          }
          // 6. 3-Dart Average
          if (b.threeDartAvg !== a.threeDartAvg) return b.threeDartAvg - a.threeDartAvg;
          // 7. Checkout Percentage
          if (b.checkoutPct !== a.checkoutPct) return b.checkoutPct - a.checkoutPct;
          // 8. Highest Checkout
          if (b.highestCheckout !== a.highestCheckout) return b.highestCheckout - a.highestCheckout;
          // 9. 180s hit
          if (b.count180 !== a.count180) return b.count180 - a.count180;
          return 0;
        });
      }

      generateKnockoutFromGroups(strategy = undefined) {
        if (strategy) this.knockoutStrategy = strategy;
        const currentStrategy = this.knockoutStrategy || "crossover";
        const slots = this.buildKnockoutSlots(currentStrategy);
        this.status = "knockout";
        this.createBracket(slots, false);
      }

      buildKnockoutSlots(strategy = "crossover") {
        const G = this.groups.length;
        const advance = Math.max(1, this.advancePerGroup);
        if (G === 0) return [];

        const rankStatsFn = (a, b) => {
          if ((b.points || 0) !== (a.points || 0)) return (b.points || 0) - (a.points || 0);
          if ((b.won || 0) !== (a.won || 0)) return (b.won || 0) - (a.won || 0);
          if ((b.legDiff || 0) !== (a.legDiff || 0)) return (b.legDiff || 0) - (a.legDiff || 0);
          if ((b.legsFor || 0) !== (a.legsFor || 0)) return (b.legsFor || 0) - (a.legsFor || 0);
          if ((b.threeDartAvg || 0) !== (a.threeDartAvg || 0)) return (b.threeDartAvg || 0) - (a.threeDartAvg || 0);
          if ((b.checkoutPct || 0) !== (a.checkoutPct || 0)) return (b.checkoutPct || 0) - (a.checkoutPct || 0);
          if ((b.highestCheckout || 0) !== (a.highestCheckout || 0)) return (b.highestCheckout || 0) - (a.highestCheckout || 0);
          if ((b.count180 || 0) !== (a.count180 || 0)) return (b.count180 || 0) - (a.count180 || 0);
          return 0;
        };

        const qualifiers = [];
        for (let r = 0; r < advance; r++) {
          this.groups.forEach((g, gIdx) => {
            const entry = g.standings[r];
            if (entry && entry.player && entry.player !== "BYE") {
              qualifiers.push({
                player: entry.player,
                group: g.id,
                groupIdx: gIdx,
                rank: r,
                stats: entry
              });
            }
          });
        }

        const Q = qualifiers.length;
        if (Q === 0) return [];

        let size = 2;
        while (size < Q) size *= 2;
        const seedOrder = Tournament.getBracketSeedOrder(size);

        const numMatches = size / 2;
        const resolveSameGroupR1 = (slotObjs) => {
          for (let m = 0; m < numMatches; m++) {
            const a = slotObjs[2 * m];
            const b = slotObjs[2 * m + 1];
            if (!a || !b || a.groupIdx !== b.groupIdx) continue;
            let bestIdx2 = -1;
            let bestScore = Infinity;
            for (let m2 = 0; m2 < numMatches; m2++) {
              if (m2 === m) continue;
              for (const offset of [1, 0]) {
                const idx2 = 2 * m2 + offset;
                const cand = slotObjs[idx2];
                const other = slotObjs[2 * m2 + (offset === 1 ? 0 : 1)];
                if (cand && cand.groupIdx === a.groupIdx) continue;
                if (other && b.groupIdx === other.groupIdx) continue;
                const byePenalty = cand ? 0 : 10000;
                const rankPenalty = (cand && cand.rank !== b.rank) ? 100 : 0;
                const dist = Math.abs(m2 - m);
                const score = byePenalty + rankPenalty + dist;
                if (score < bestScore) {
                  bestScore = score;
                  bestIdx2 = idx2;
                }
              }
            }
            if (bestIdx2 !== -1) {
              slotObjs[2 * m + 1] = slotObjs[bestIdx2];
              slotObjs[bestIdx2] = b;
            }
          }
        };

        let slotObjs = null;

        if (strategy === "seeded") {
          const ordered = [...qualifiers].sort((a, b) => (a.rank - b.rank) || rankStatsFn(a.stats, b.stats));
          slotObjs = seedOrder.map(s => (s <= Q ? ordered[s - 1] : null));
          if (G >= 2) resolveSameGroupR1(slotObjs);
        } else if (strategy === "random") {
          const shuffle = (arr) => {
            const a = [...arr];
            for (let i = a.length - 1; i > 0; i--) {
              const j = Math.floor(Math.random() * (i + 1));
              [a[i], a[j]] = [a[j], a[i]];
            }
            return a;
          };
          for (let attempt = 0; attempt < 40; attempt++) {
            const ordered = [];
            for (let r = 0; r < advance; r++) {
              ordered.push(...shuffle(qualifiers.filter(q => q.rank === r)));
            }
            slotObjs = seedOrder.map(s => (s <= Q ? ordered[s - 1] : null));
            if (G < 2) break;
            let hasConflict = false;
            for (let m = 0; m < numMatches; m++) {
              const a = slotObjs[2 * m];
              const b = slotObjs[2 * m + 1];
              if (a && b && a.groupIdx === b.groupIdx) { hasConflict = true; break; }
            }
            if (!hasConflict) break;
          }
          if (G >= 2 && slotObjs) resolveSameGroupR1(slotObjs);
        } else {
          // "crossover": rank 0 winners take top seeds (ordered by group record),
          // remaining qualifiers fill primary & opponent seeds avoiding same-group R1 and same-half clashes.
          const seedHalf = {};
          seedOrder.forEach((s, idx) => {
            seedHalf[s] = (idx < numMatches) ? 0 : 1;
          });

          const winners = qualifiers
            .filter(q => q.rank === 0)
            .sort((a, b) => rankStatsFn(a.stats, b.stats) || (a.groupIdx - b.groupIdx));
          const pool = [];
          for (let r = 1; r < advance; r++) {
            pool.push(...qualifiers.filter(q => q.rank === r));
          }

          const orderedBySeed = new Array(size + 1).fill(null);
          const placedWinners = (winners.length === 4 && size === 8)
            ? [winners[0], winners[1], winners[3], winners[2]]
            : winners;
          placedWinners.forEach((w, idx) => {
            orderedBySeed[idx + 1] = w;
          });

          const halfGroups = [new Set(), new Set()];
          for (let s = 1; s <= placedWinners.length; s++) {
            if (orderedBySeed[s]) halfGroups[seedHalf[s]].add(orderedBySeed[s].groupIdx);
          }

          const pickFromPool = (preferWorstRank, opp, half) => {
            if (pool.length === 0) return null;
            const targetRank = preferWorstRank
              ? pool.reduce((mx, q) => Math.max(mx, q.rank), pool[0].rank)
              : pool.reduce((mn, q) => Math.min(mn, q.rank), pool[0].rank);
            const tier = pool.filter(q => q.rank === targetRank);
            const findValid = (list) => {
              let p = list.find(q => (!opp || q.groupIdx !== opp.groupIdx) && !halfGroups[half].has(q.groupIdx));
              if (!p) p = list.find(q => !opp || q.groupIdx !== opp.groupIdx);
              return p || null;
            };
            const pick = findValid(tier) || findValid(pool) || tier[0] || pool[0];
            pool.splice(pool.indexOf(pick), 1);
            return pick;
          };

          const primaryLimit = Math.min(Q, numMatches);
          for (let s = placedWinners.length + 1; s <= primaryLimit; s++) {
            const h = seedHalf[s];
            const pick = pickFromPool(false, null, h);
            if (pick) {
              orderedBySeed[s] = pick;
              halfGroups[h].add(pick.groupIdx);
            }
          }

          const oppFloor = Math.max(placedWinners.length + 1, numMatches + 1);
          for (let s = Q; s >= oppFloor; s--) {
            const opp = orderedBySeed[size + 1 - s] || null;
            const h = seedHalf[s];
            const pick = pickFromPool(true, opp, h);
            if (pick) {
              orderedBySeed[s] = pick;
              halfGroups[h].add(pick.groupIdx);
            }
          }

          slotObjs = seedOrder.map(s => orderedBySeed[s] || null);
          if (G >= 2) resolveSameGroupR1(slotObjs);
        }

        return slotObjs.map(q => (q ? q.player : "BYE"));
      }

      initDirectKnockout() {
        this.createBracket([...this.players]);
      }

      static getBracketSeedOrder(size) {
        let order = [1, 2];
        while (order.length < size) {
          const nextOrder = [];
          const sum = order.length * 2 + 1;
          for (const seed of order) {
            nextOrder.push(seed);
            nextOrder.push(sum - seed);
          }
          order = nextOrder;
        }
        return order;
      }

      makeMatch(id, roundIndex, matchIndex, stage, stageName, player1 = null, player2 = null) {
        return {
          id,
          roundIndex,
          matchIndex,
          stage,
          stageName,
          player1,
          player2,
          legsP1: 0,
          legsP2: 0,
          winner: null,
          isFinished: false
        };
      }

      createBracket(playerList, seedOverride = undefined) {
        let size = 2;
        while (size < playerList.length) size *= 2;
        const repEnabled = Boolean(this.repechageConfig && this.repechageConfig.enabled && playerList.length >= 3);
        if (size < 4 && repEnabled) size = 4;

        const shouldSeed = (seedOverride !== undefined) ? Boolean(seedOverride) : ((this.seedBracket !== undefined) ? Boolean(this.seedBracket) : (playerList.length < size));
        let bracketPlayers;
        if (shouldSeed) {
          const seedOrder = Tournament.getBracketSeedOrder(size);
          bracketPlayers = seedOrder.map(s => s <= playerList.length ? playerList[s - 1] : "BYE");
        } else if (playerList.length < size) {
          const byeCount = size - playerList.length;
          const numMatches = size / 2;
          const byeMatches = new Set();
          for (let b = 0; b < byeCount; b++) {
            byeMatches.add(Math.floor((b * numMatches) / byeCount));
          }
          bracketPlayers = [];
          let pIdx = 0;
          for (let m = 0; m < numMatches; m++) {
            bracketPlayers.push(playerList[pIdx++]);
            if (byeMatches.has(m)) {
              bracketPlayers.push("BYE");
            } else {
              bracketPlayers.push(playerList[pIdx++]);
            }
          }
        } else {
          bracketPlayers = [...playerList];
        }

        this.knockoutRounds = [];

        if (!repEnabled) {
          // Standard single elimination bracket without repechage
          const firstRoundMatches = [];
          const roundMatchesCount = size / 2;

          for (let i = 0; i < roundMatchesCount; i++) {
            const stageName = (size === 2) ? "🏆 Grand Final" : ((size === 4) ? "Semi-Finals" : ((size === 8) ? "Quarter-Finals" : "Round 1"));
            const match = this.makeMatch(`ko_r1_m${i + 1}`, 0, i, "knockout", stageName, bracketPlayers[i * 2], bracketPlayers[i * 2 + 1]);
            this.checkByeMatch(match);
            firstRoundMatches.push(match);
          }
          this.knockoutRounds.push(firstRoundMatches);

          let currentCount = roundMatchesCount / 2;
          let rIdx = 1;
          while (currentCount >= 1) {
            const round = [];
            for (let i = 0; i < currentCount; i++) {
              const stageName = (currentCount === 1) ? "🏆 Grand Final" : ((currentCount === 2) ? "Semi-Finals" : ((currentCount === 4) ? "Quarter-Finals" : `Round ${rIdx + 1}`));
              round.push(this.makeMatch(`ko_r${rIdx + 1}_m${i + 1}`, rIdx, i, "knockout", stageName));
            }
            this.knockoutRounds.push(round);
            currentCount /= 2;
            rIdx++;
          }
          this.repechageRounds = [];
        } else {
          // Universal Symmetric Double-Elimination Repechage with Semi-Finals Crossover (size >= 4)
          const roundMatchesCount = size / 2;
          const firstRoundMatches = [];

          for (let i = 0; i < roundMatchesCount; i++) {
            const stageName = (size === 4) ? "Round 1 (Half-Finals)" : ((size === 8) ? "Quarter-Finals" : "Round 1");
            const match = this.makeMatch(`ko_r1_m${i + 1}`, 0, i, "knockout", stageName, bracketPlayers[i * 2], bracketPlayers[i * 2 + 1]);
            this.checkByeMatch(match);
            firstRoundMatches.push(match);
          }
          this.knockoutRounds.push(firstRoundMatches);

          let currentCount = roundMatchesCount / 2;
          let rIdx = 1;
          while (currentCount >= 2) {
            const round = [];
            for (let i = 0; i < currentCount; i++) {
              const stageName = (currentCount === 2) ? "Main Half-Finals" : `Round ${rIdx + 1}`;
              round.push(this.makeMatch(`ko_r${rIdx + 1}_m${i + 1}`, rIdx, i, "knockout", stageName));
            }
            this.knockoutRounds.push(round);
            currentCount /= 2;
            rIdx++;
          }

          // Semi-Finals (2 matches)
          this.knockoutRounds.push([
            this.makeMatch(`ko_r${rIdx + 1}_m1`, rIdx, 0, "knockout", "Semi-Final 1 (Top Main vs Bottom Rep)"),
            this.makeMatch(`ko_r${rIdx + 1}_m2`, rIdx, 1, "knockout", "Semi-Final 2 (Bottom Main vs Top Rep)")
          ]);
          rIdx++;

          // Grand Final (1 match)
          this.knockoutRounds.push([
            this.makeMatch(`ko_r${rIdx + 1}_m1`, rIdx, 0, "knockout", "🏆 Grand Final")
          ]);

          // Repechage rounds
          const p = Math.round(Math.log2(size));
          this.repechageRounds = [];
          if (p === 2) {
            // size 4
            this.repechageRounds.push([
              this.makeMatch("ko_rep_r1_m1", 0, 0, "repechage", "Top Repechage Final", null, "BYE"),
              this.makeMatch("ko_rep_r1_m2", 0, 1, "repechage", "Bottom Repechage Final", null, "BYE")
            ]);
          } else {
            const totalRepRounds = 2 * (p - 2);
            let curRepCount = size / 4;
            for (let s = 0; s < totalRepRounds; s++) {
              const isRepFinal = (s === totalRepRounds - 1);
              const isHalving = (s > 0 && s % 2 === 0);
              if (isHalving) curRepCount /= 2;
              const round = [];
              for (let i = 0; i < curRepCount; i++) {
                let name = `Repechage Round ${s + 1}`;
                if (isRepFinal) name = (i === 0) ? "Top Repechage Final" : "Bottom Repechage Final";
                else if (s === 0) name = `Repechage Round 1 (${i < curRepCount / 2 ? "Top" : "Bottom"})`;
                round.push(this.makeMatch(`ko_rep_r${s + 1}_m${i + 1}`, s, i, "repechage", name));
              }
              this.repechageRounds.push(round);
            }
          }
        }

        if (this.enableBronzeMatch && this.knockoutRounds.length >= 2) {
          this.bronzeMatch = this.makeMatch("ko_bronze_m1", -1, 0, "bronze", "🥉 3rd Place Playoff");
        } else {
          this.bronzeMatch = null;
        }

        this.propagateBracket();
      }

      checkByeMatch(match) {
        if (!match || match.isFinished) return false;
        if (match.player1 === "BYE" && match.player2 === "BYE") {
          match.winner = "BYE";
          match.isFinished = true;
          return true;
        }
        if (match.player1 && match.player1 !== "BYE" && match.player2 === "BYE") {
          match.winner = match.player1;
          match.isFinished = true;
          match.legsP1 = this.matchSettings.legsToWin;
          return true;
        } else if (match.player2 && match.player2 !== "BYE" && match.player1 === "BYE") {
          match.winner = match.player2;
          match.isFinished = true;
          match.legsP2 = this.matchSettings.legsToWin;
          return true;
        }
        return false;
      }

      setMatchSlot(match, slot, newPlayer) {
        if (!match || match[slot] === newPlayer) return false;
        match[slot] = newPlayer;
        if (match.isFinished) {
          match.isFinished = false;
          match.winner = null;
          match.legsP1 = 0;
          match.legsP2 = 0;
          if (this.matchStatsRegistry && match.id) {
            delete this.matchStatsRegistry[match.id];
          }
        }
        return true;
      }

      getMatchLoser(m) {
        if (!m || !m.isFinished || !m.winner) return null;
        if (m.winner === "BYE" || m.player1 === "BYE" || m.player2 === "BYE") return "BYE";
        return (m.player1 === m.winner) ? m.player2 : m.player1;
      }

      propagateBracket() {
        const repEnabled = Boolean(this.repechageConfig && this.repechageConfig.enabled && this.repechageRounds.length > 0);

        let changed = false;
        do {
          changed = false;

          if (!repEnabled) {
            for (let r = 0; r < this.knockoutRounds.length - 1; r++) {
              const currentRound = this.knockoutRounds[r];
              const nextRound = this.knockoutRounds[r + 1];

              currentRound.forEach((m, idx) => {
                const nextMatchIdx = Math.floor(idx / 2);
                const slot = (idx % 2 === 0) ? "player1" : "player2";
                const nextMatch = nextRound && nextRound[nextMatchIdx];
                if (nextMatch) {
                  const targetPlayer = (m.isFinished && m.winner) ? m.winner : null;
                  if (this.setMatchSlot(nextMatch, slot, targetPlayer)) changed = true;
                  if (targetPlayer && this.checkByeMatch(nextMatch)) changed = true;
                }
              });
            }

            if (this.enableBronzeMatch && this.knockoutRounds.length >= 2 && this.bronzeMatch) {
              const semiRound = this.knockoutRounds[this.knockoutRounds.length - 2];
              if (semiRound && semiRound.length >= 2) {
                const l1 = (semiRound[0].isFinished && semiRound[0].winner) ? this.getMatchLoser(semiRound[0]) : null;
                const l2 = (semiRound[1].isFinished && semiRound[1].winner) ? this.getMatchLoser(semiRound[1]) : null;
                if (this.setMatchSlot(this.bronzeMatch, "player1", l1)) changed = true;
                if (this.setMatchSlot(this.bronzeMatch, "player2", l2)) changed = true;
                if (l1 && l2 && this.checkByeMatch(this.bronzeMatch)) changed = true;
              }
            }
          } else {
            // Universal Symmetric Double-Elimination Repechage with Semi-Finals Crossover
            const sfRoundIdx = this.knockoutRounds.length - 2;
            const finalRoundIdx = this.knockoutRounds.length - 1;
            const mainHalfFinalIdx = sfRoundIdx - 1;

            // Initial BYE check for KO Round 0
            if (this.knockoutRounds[0]) {
              this.knockoutRounds[0].forEach(m => {
                if (this.checkByeMatch(m)) changed = true;
              });
            }

            if (this.knockoutRounds.length === 3 && this.repechageRounds.length === 1) {
              // Size 4 (p = 2): R0 (2 matches) -> SF (2 matches) -> Final (1 match)
              const r0 = this.knockoutRounds[0];
              const sfRound = this.knockoutRounds[sfRoundIdx];
              const repFinalRound = this.repechageRounds[0];

              // Main R0 winners -> SF slot 1
              const w0 = (r0[0].isFinished && r0[0].winner) ? r0[0].winner : null;
              const w1 = (r0[1].isFinished && r0[1].winner) ? r0[1].winner : null;
              if (this.setMatchSlot(sfRound[0], "player1", w0)) changed = true;
              if (this.setMatchSlot(sfRound[1], "player1", w1)) changed = true;

              // Main R0 losers -> Rep Final slot 1 (slot 2 is already "BYE")
              const l0 = (r0[0].isFinished && r0[0].winner) ? this.getMatchLoser(r0[0]) : null;
              const l1 = (r0[1].isFinished && r0[1].winner) ? this.getMatchLoser(r0[1]) : null;
              if (this.setMatchSlot(repFinalRound[0], "player1", l0)) changed = true;
              if (this.setMatchSlot(repFinalRound[1], "player1", l1)) changed = true;
              repFinalRound.forEach(m => {
                if (m.player1 && m.player2 && this.checkByeMatch(m)) changed = true;
              });

              // Rep Final winners crossover -> SF slot 2
              const rw0 = (repFinalRound[0].isFinished && repFinalRound[0].winner) ? repFinalRound[0].winner : null;
              const rw1 = (repFinalRound[1].isFinished && repFinalRound[1].winner) ? repFinalRound[1].winner : null;
              if (this.setMatchSlot(sfRound[1], "player2", rw0)) changed = true;
              if (this.setMatchSlot(sfRound[0], "player2", rw1)) changed = true;

              sfRound.forEach(m => {
                if (m.player1 && m.player2 && this.checkByeMatch(m)) changed = true;
              });

              // Semi-Finals -> Grand Final and Bronze Match
              const finalMatch = this.knockoutRounds[finalRoundIdx][0];
              const sfw0 = (sfRound[0].isFinished && sfRound[0].winner) ? sfRound[0].winner : null;
              const sfw1 = (sfRound[1].isFinished && sfRound[1].winner) ? sfRound[1].winner : null;
              if (this.setMatchSlot(finalMatch, "player1", sfw0)) changed = true;
              if (this.setMatchSlot(finalMatch, "player2", sfw1)) changed = true;
              if (this.bronzeMatch) {
                const sfl0 = (sfRound[0].isFinished && sfRound[0].winner) ? this.getMatchLoser(sfRound[0]) : null;
                const sfl1 = (sfRound[1].isFinished && sfRound[1].winner) ? this.getMatchLoser(sfRound[1]) : null;
                if (this.setMatchSlot(this.bronzeMatch, "player1", sfl0)) changed = true;
                if (this.setMatchSlot(this.bronzeMatch, "player2", sfl1)) changed = true;
              }
              if (finalMatch && finalMatch.player1 && finalMatch.player2 && this.checkByeMatch(finalMatch)) changed = true;
              if (this.bronzeMatch && this.bronzeMatch.player1 && this.bronzeMatch.player2 && this.checkByeMatch(this.bronzeMatch)) changed = true;
            } else {
              // Size >= 8 (p >= 3)
              // 1. KO rounds before Half-Finals
              for (let r = 0; r < mainHalfFinalIdx; r++) {
                const curRound = this.knockoutRounds[r];
                const nextRound = this.knockoutRounds[r + 1];
                curRound.forEach((m, idx) => {
                  const targetIdx = Math.floor(idx / 2);
                  const slot = (idx % 2 === 0) ? "player1" : "player2";
                  if (nextRound && nextRound[targetIdx]) {
                    const w = (m.isFinished && m.winner) ? m.winner : null;
                    if (this.setMatchSlot(nextRound[targetIdx], slot, w)) changed = true;
                    if (w && this.checkByeMatch(nextRound[targetIdx])) changed = true;
                  }
                });
              }

              // 2. Main R0 losers -> Rep R0
              const r0 = this.knockoutRounds[0];
              const rep0 = this.repechageRounds[0];
              if (r0 && rep0) {
                r0.forEach((m, idx) => {
                  const loser = (m.isFinished && m.winner) ? this.getMatchLoser(m) : null;
                  const targetIdx = Math.floor(idx / 2);
                  const slot = (idx % 2 === 0) ? "player1" : "player2";
                  if (rep0[targetIdx]) {
                    if (this.setMatchSlot(rep0[targetIdx], slot, loser)) changed = true;
                    if (loser && this.checkByeMatch(rep0[targetIdx])) changed = true;
                  }
                });
              }

              // 3. Repechage progression
              for (let s = 0; s < this.repechageRounds.length - 1; s++) {
                const curRep = this.repechageRounds[s];
                const nextRep = this.repechageRounds[s + 1];
                const nextIsIntake = (s % 2 === 0);

                if (nextIsIntake) {
                  // Intake round: winners of curRep -> slot 1 of nextRep
                  // Losers of Main round (s/2 + 1) -> slot 2 of nextRep
                  const mainIntakeRoundIdx = (s / 2) + 1;
                  const mainIntakeRound = this.knockoutRounds[mainIntakeRoundIdx];
                  curRep.forEach((m, idx) => {
                    if (nextRep[idx]) {
                      const w = (m.isFinished && m.winner) ? m.winner : null;
                      if (this.setMatchSlot(nextRep[idx], "player1", w)) changed = true;
                      if (w && this.checkByeMatch(nextRep[idx])) changed = true;
                    }
                  });
                  if (mainIntakeRound) {
                    mainIntakeRound.forEach((m, idx) => {
                      if (nextRep[idx]) {
                        const loser = (m.isFinished && m.winner) ? this.getMatchLoser(m) : null;
                        if (this.setMatchSlot(nextRep[idx], "player2", loser)) changed = true;
                        if (loser && this.checkByeMatch(nextRep[idx])) changed = true;
                      }
                    });
                  }
                } else {
                  // Halving round: winners of curRep -> slot 1 / slot 2 of nextRep
                  curRep.forEach((m, idx) => {
                    const targetIdx = Math.floor(idx / 2);
                    const slot = (idx % 2 === 0) ? "player1" : "player2";
                    if (nextRep[targetIdx]) {
                      const w = (m.isFinished && m.winner) ? m.winner : null;
                      if (this.setMatchSlot(nextRep[targetIdx], slot, w)) changed = true;
                      if (w && this.checkByeMatch(nextRep[targetIdx])) changed = true;
                    }
                  });
                }
              }

              // 4. Main Half-Finals winners -> SF slot 1
              const mainHalfRound = this.knockoutRounds[mainHalfFinalIdx];
              const sfRound = this.knockoutRounds[sfRoundIdx];
              if (mainHalfRound && sfRound) {
                mainHalfRound.forEach((m, idx) => {
                  if (sfRound[idx]) {
                    const w = (m.isFinished && m.winner) ? m.winner : null;
                    if (this.setMatchSlot(sfRound[idx], "player1", w)) changed = true;
                    if (w && this.checkByeMatch(sfRound[idx])) changed = true;
                  }
                });
              }

              // 5. Rep Finals -> SF crossover slot 2
              const repFinalRound = this.repechageRounds[this.repechageRounds.length - 1];
              if (repFinalRound && sfRound) {
                // Top Rep (idx 0) -> SF 2 (sfRound[1].player2)
                if (repFinalRound[0]) {
                  const rw0 = (repFinalRound[0].isFinished && repFinalRound[0].winner) ? repFinalRound[0].winner : null;
                  if (this.setMatchSlot(sfRound[1], "player2", rw0)) changed = true;
                  if (rw0 && this.checkByeMatch(sfRound[1])) changed = true;
                }
                // Bottom Rep (idx 1) -> SF 1 (sfRound[0].player2)
                if (repFinalRound[1]) {
                  const rw1 = (repFinalRound[1].isFinished && repFinalRound[1].winner) ? repFinalRound[1].winner : null;
                  if (this.setMatchSlot(sfRound[0], "player2", rw1)) changed = true;
                  if (rw1 && this.checkByeMatch(sfRound[0])) changed = true;
                }
              }

              // 6. Semi-Finals -> Grand Final and Bronze Match
              const finalMatch = this.knockoutRounds[finalRoundIdx][0];
              if (sfRound[0]) {
                const sfw0 = (sfRound[0].isFinished && sfRound[0].winner) ? sfRound[0].winner : null;
                const sfl0 = (sfRound[0].isFinished && sfRound[0].winner) ? this.getMatchLoser(sfRound[0]) : null;
                if (this.setMatchSlot(finalMatch, "player1", sfw0)) changed = true;
                if (this.bronzeMatch && this.setMatchSlot(this.bronzeMatch, "player1", sfl0)) changed = true;
              }
              if (sfRound[1]) {
                const sfw1 = (sfRound[1].isFinished && sfRound[1].winner) ? sfRound[1].winner : null;
                const sfl1 = (sfRound[1].isFinished && sfRound[1].winner) ? this.getMatchLoser(sfRound[1]) : null;
                if (this.setMatchSlot(finalMatch, "player2", sfw1)) changed = true;
                if (this.bronzeMatch && this.setMatchSlot(this.bronzeMatch, "player2", sfl1)) changed = true;
              }
              if (finalMatch && finalMatch.player1 && finalMatch.player2 && this.checkByeMatch(finalMatch)) changed = true;
              if (this.bronzeMatch && this.bronzeMatch.player1 && this.bronzeMatch.player2 && this.checkByeMatch(this.bronzeMatch)) changed = true;
            }
          }
        } while (changed);

        const finalRound = this.knockoutRounds[this.knockoutRounds.length - 1];
        const finalFinished = Boolean(finalRound && finalRound[0] && finalRound[0].isFinished);
        const bronzeFinished = !this.enableBronzeMatch || !this.bronzeMatch || Boolean(this.bronzeMatch.isFinished);
        if (finalFinished && bronzeFinished) {
          this.status = "finished";
        } else if (this.status === "finished") {
          this.status = "knockout";
        }
      }

      allMatches() {
        const list = [];
        if (Array.isArray(this.groups)) {
          this.groups.forEach(g => {
            if (Array.isArray(g.matches)) list.push(...g.matches);
          });
        }
        if (Array.isArray(this.knockoutRounds)) {
          this.knockoutRounds.forEach(r => {
            if (Array.isArray(r)) list.push(...r);
          });
        }
        if (Array.isArray(this.repechageRounds)) {
          this.repechageRounds.forEach(r => {
            if (Array.isArray(r)) list.push(...r);
          });
        }
        if (this.bronzeMatch) list.push(this.bronzeMatch);
        return list;
      }

      findMatch(matchId) {
        return this.allMatches().find(m => m.id === matchId) || null;
      }

      recordMatchResult(matchId, { winner, legsP1, legsP2, p1Stats, p2Stats, throws, startingScore, doubleOut }) {
        const match = this.findMatch(matchId);
        const ms = this.matchSettings || {};
        this.matchStatsRegistry[matchId] = {
          matchId,
          stage: match ? (match.stage || "group") : "match",
          stageName: match ? (match.stageName || match.groupId || "Match") : "Match",
          player1: match ? match.player1 : (p1Stats && p1Stats.name) || "Player 1",
          player2: match ? match.player2 : (p2Stats && p2Stats.name) || "Player 2",
          startingScore: startingScore || ms.startingScore || 501,
          doubleOut: doubleOut !== undefined ? Boolean(doubleOut) : (ms.doubleOut !== false),
          winner,
          legsP1,
          legsP2,
          p1Stats,
          p2Stats,
          throws: Array.isArray(throws) ? throws : [],
          timestamp: Date.now()
        };

        if (match) {
          match.winner = winner;
          match.legsP1 = legsP1;
          match.legsP2 = legsP2;
          match.isFinished = true;
          if (match.stage === "group" && match.groupId) {
            const group = this.groups.find(g => g.id === match.groupId);
            if (group) this.updateGroupStandings(group);
          }
        }

        this.propagateBracket();
      }

      renamePlayer(oldName, newName) {
        if (!oldName || typeof oldName !== "string") return { success: false, error: "Invalid current name" };
        if (!newName || typeof newName !== "string") return { success: false, error: "Invalid new name" };
        const trimmedNew = newName.trim();
        if (!trimmedNew) return { success: false, error: "Player name cannot be empty" };
        if (["bye", "draw", "tbd"].includes(trimmedNew.toLowerCase())) {
          return { success: false, error: `"${trimmedNew}" is a reserved name` };
        }
        if (oldName === trimmedNew) return { success: true };
        if (this.players.includes(trimmedNew)) {
          return { success: false, error: `A player named "${trimmedNew}" already exists` };
        }

        const pIdx = this.players.indexOf(oldName);
        if (pIdx !== -1) {
          this.players[pIdx] = trimmedNew;
        }

        if (this.groups && Array.isArray(this.groups)) {
          this.groups.forEach(g => {
            if (g.players) {
              const idx = g.players.indexOf(oldName);
              if (idx !== -1) g.players[idx] = trimmedNew;
            }
            if (g.standings) {
              g.standings.forEach(s => {
                if (s.player === oldName) s.player = trimmedNew;
              });
            }
          });
        }

        this.allMatches().forEach(m => {
          if (m.player1 === oldName) m.player1 = trimmedNew;
          if (m.player2 === oldName) m.player2 = trimmedNew;
          if (m.winner === oldName) m.winner = trimmedNew;
        });

        if (this.matchStatsRegistry && typeof this.matchStatsRegistry === "object") {
          Object.values(this.matchStatsRegistry).forEach(reg => {
            if (reg.winner === oldName) reg.winner = trimmedNew;
            if (reg.player1 === oldName) reg.player1 = trimmedNew;
            if (reg.player2 === oldName) reg.player2 = trimmedNew;
            if (reg.p1Stats && reg.p1Stats.name === oldName) reg.p1Stats.name = trimmedNew;
            if (reg.p2Stats && reg.p2Stats.name === oldName) reg.p2Stats.name = trimmedNew;
            if (Array.isArray(reg.throws)) {
              reg.throws.forEach(t => { if (t.player === oldName) t.player = trimmedNew; });
            }
          });
        }

        return { success: true };
      }

      getOverallPlayerStats() {
        const statsMap = {};
        const initPlayer = (name) => {
          if (!statsMap[name]) {
            statsMap[name] = {
              player: name, matchesPlayed: 0, matchesWon: 0, matchesDrawn: 0, matchesLost: 0,
              legsWon: 0, legsLost: 0, totalScore: 0, totalDarts: 0,
              doubleAttempts: 0, doubleHits: 0,
              count180: 0, count140: 0, count100: 0, count60: 0,
              highestVisit: 0, highestCheckout: 0, bestLegDarts: 0, bustCount: 0,
              _f9WeightedSum: 0, _f9Weight: 0
            };
          }
          return statsMap[name];
        };

        this.players.forEach(p => initPlayer(p));

        Object.values(this.matchStatsRegistry).forEach(reg => {
          const { winner, p1Stats, p2Stats } = reg;
          [p1Stats, p2Stats].forEach(st => {
            if (st && st.name) {
              const p = initPlayer(st.name);
              p.matchesPlayed++;
              if (winner === st.name) p.matchesWon++;
              else if (winner === "Draw") p.matchesDrawn++;
              else if (winner) p.matchesLost++;
              p.legsWon += (st.legsWon || 0);
              p.legsLost += (st.legsLost || 0);
              p.totalScore += (st.totalScore || 0);
              p.totalDarts += (st.totalDarts || 0);
              p.doubleAttempts += (st.doubleAttempts || 0);
              p.doubleHits += (st.doubleHits || 0);
              p.count180 += (st.count180 || 0);
              p.count140 += (st.count140 || 0);
              p.count100 += (st.count100 || 0);
              p.count60 += (st.count60 || 0);
              p.bustCount += (st.bustCount || 0);
              if ((st.highestVisit || 0) > p.highestVisit) p.highestVisit = st.highestVisit;
              if ((st.highestCheckout || 0) > p.highestCheckout) p.highestCheckout = st.highestCheckout;
              if (st.bestLegDarts > 0 && (p.bestLegDarts === 0 || st.bestLegDarts < p.bestLegDarts)) {
                p.bestLegDarts = st.bestLegDarts;
              }
              const legsPlayed = (st.legsWon || 0) + (st.legsLost || 0);
              if ((st.first9Avg || 0) > 0 && legsPlayed > 0) {
                p._f9WeightedSum += st.first9Avg * legsPlayed;
                p._f9Weight += legsPlayed;
              }
            }
          });
        });

        return Object.values(statsMap).map(p => {
          const threeDartAvg = p.totalDarts > 0 ? (p.totalScore / p.totalDarts) * 3 : 0;
          const first9Avg = p._f9Weight > 0 ? (p._f9WeightedSum / p._f9Weight) : 0;
          const checkoutPct = p.doubleAttempts > 0 ? (p.doubleHits / p.doubleAttempts) * 100 : 0;
          const winPct = p.matchesPlayed > 0 ? (p.matchesWon / p.matchesPlayed) * 100 : 0;
          const totalLegs = p.legsWon + p.legsLost;
          const avgDartsPerLeg = totalLegs > 0 ? (p.totalDarts / totalLegs) : 0;
          const { _f9WeightedSum, _f9Weight, ...rest } = p;
          return {
            ...rest,
            legDiff: p.legsWon - p.legsLost,
            threeDartAvg: Number(threeDartAvg.toFixed(2)),
            first9Avg: Number(first9Avg.toFixed(2)),
            checkoutPct: Number(checkoutPct.toFixed(1)),
            winPct: Number(winPct.toFixed(1)),
            avgDartsPerLeg: Number(avgDartsPerLeg.toFixed(1))
          };
        }).sort((a, b) => b.threeDartAvg - a.threeDartAvg);
      }

      getPerMatchStats() {
        const regMap = this.matchStatsRegistry || {};
        return Object.entries(regMap).map(([matchId, reg]) => {
          const m = this.findMatch(matchId);
          const p1Name = reg.player1 || (m && m.player1) || (reg.p1Stats && reg.p1Stats.name) || "Player 1";
          const p2Name = reg.player2 || (m && m.player2) || (reg.p2Stats && reg.p2Stats.name) || "Player 2";
          const stage = reg.stage || (m && m.stage) || "match";
          const stageName = reg.stageName || (m && m.stageName) || (m && m.groupId ? `Group ${m.groupId}` : "Match");
          return {
            matchId,
            stage,
            stageName,
            timestamp: reg.timestamp || 0,
            player1: p1Name,
            player2: p2Name,
            legsP1: reg.legsP1 || 0,
            legsP2: reg.legsP2 || 0,
            winner: reg.winner || "",
            startingScore: reg.startingScore || (this.matchSettings && this.matchSettings.startingScore) || 501,
            doubleOut: reg.doubleOut !== undefined ? Boolean(reg.doubleOut) : true,
            p1Stats: reg.p1Stats || { name: p1Name },
            p2Stats: reg.p2Stats || { name: p2Name },
            throws: Array.isArray(reg.throws) ? reg.throws : []
          };
        }).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
      }

      _buildExportTables() {
        const stats = this.getOverallPlayerStats();
        const matches = this.getPerMatchStats();

        const playerHeaders = [
          "Player", "Matches Played", "Won", "Drawn", "Lost", "Win %",
          "Legs Won", "Legs Lost", "Leg Diff", "3-Dart Avg", "First-9 Avg",
          "Checkout %", "Doubles Hit", "Doubles Attempted",
          "180s", "140+", "100+", "60+",
          "Highest Visit", "Highest Checkout", "Best Leg (Darts)", "Busts",
          "Avg Darts/Leg", "Total Score", "Total Darts"
        ];
        const playerRows = stats.map(s => [
          s.player, s.matchesPlayed, s.matchesWon, s.matchesDrawn, s.matchesLost, s.winPct + "%",
          s.legsWon, s.legsLost, s.legDiff, s.threeDartAvg, s.first9Avg,
          s.checkoutPct + "%", s.doubleHits, s.doubleAttempts,
          s.count180, s.count140, s.count100, s.count60,
          s.highestVisit, s.highestCheckout, s.bestLegDarts || "-", s.bustCount,
          s.avgDartsPerLeg, s.totalScore, s.totalDarts
        ]);

        const matchHeaders = [
          "Match ID", "Stage", "Played At", "Player 1", "Player 2", "Score (Legs)", "Winner",
          "Start Score", "Finish Mode",
          "P1 3-Dart Avg", "P2 3-Dart Avg", "P1 First-9 Avg", "P2 First-9 Avg",
          "P1 Checkout %", "P2 Checkout %", "P1 Doubles (H/A)", "P2 Doubles (H/A)",
          "P1 High Visit", "P2 High Visit", "P1 High Out", "P2 High Out",
          "P1 Best Leg", "P2 Best Leg",
          "P1 180/140+/100+/60+", "P2 180/140+/100+/60+",
          "P1 Busts", "P2 Busts", "P1 Darts", "P2 Darts", "Throws Recorded"
        ];
        const matchRows = matches.map(m => {
          const s1 = m.p1Stats || {};
          const s2 = m.p2Stats || {};
          const ts = m.timestamp ? new Date(m.timestamp).toISOString() : "";
          const tons = (s) => `${s.count180 || 0}/${s.count140 || 0}/${s.count100 || 0}/${s.count60 || 0}`;
          return [
            m.matchId, m.stageName, ts, m.player1, m.player2, `${m.legsP1} - ${m.legsP2}`, m.winner,
            m.startingScore, m.doubleOut ? "Double Out" : "Single Out",
            s1.threeDartAvg || 0, s2.threeDartAvg || 0, s1.first9Avg || 0, s2.first9Avg || 0,
            (s1.checkoutPct || 0) + "%", (s2.checkoutPct || 0) + "%",
            `${s1.doubleHits || 0}/${s1.doubleAttempts || 0}`, `${s2.doubleHits || 0}/${s2.doubleAttempts || 0}`,
            s1.highestVisit || 0, s2.highestVisit || 0, s1.highestCheckout || 0, s2.highestCheckout || 0,
            s1.bestLegDarts || "-", s2.bestLegDarts || "-",
            tons(s1), tons(s2),
            s1.bustCount || 0, s2.bustCount || 0, s1.totalDarts || 0, s2.totalDarts || 0,
            m.throws.length
          ];
        });

        const throwHeaders = [
          "Match ID", "Stage", "Leg", "Visit #", "Player",
          "Score", "Score Before", "Remaining", "Darts",
          "Doubles Attempted", "Double Hit", "Bust", "Leg Won", "Dart Breakdown"
        ];
        const throwRows = [];
        matches.forEach(m => {
          m.throws.forEach(t => {
            const detail = Array.isArray(t.dartBreakdown) ? t.dartBreakdown.map(d => d.label).join(" ") : "";
            throwRows.push([
              m.matchId, m.stageName, t.legIndex, t.visitNumber, t.player,
              t.score, t.scoreBefore, t.scoreLeft, t.dartsCount,
              t.doubleAttempts || 0, t.doubleHit || 0,
              t.bust ? "YES" : "NO", t.legWon ? "YES" : "NO", detail
            ]);
          });
        });

        return { playerHeaders, playerRows, matchHeaders, matchRows, throwHeaders, throwRows };
      }

      exportCSV() {
        const escCell = (v) => {
          const s = String(v ?? "");
          return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        };
        const toLines = (headers, rows) => [headers.map(escCell).join(","), ...rows.map(r => r.map(escCell).join(","))];
        const { playerHeaders, playerRows, matchHeaders, matchRows, throwHeaders, throwRows } = this._buildExportTables();

        const lines = [
          `Tournament,${escCell(this.name)},Format,${escCell(this.format)},Status,${escCell(this.status)},Exported,${escCell(new Date().toISOString())}`,
          "",
          "=== PLAYER SUMMARY ===",
          ...toLines(playerHeaders, playerRows),
          "",
          "=== MATCH STATS ===",
          ...toLines(matchHeaders, matchRows),
          "",
          "=== MATCH THROWS ===",
          ...toLines(throwHeaders, throwRows)
        ];
        return lines.join("\r\n");
      }

      exportWorkbookXLS() {
        const escXml = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
        const buildSheet = (name, headers, rows) => {
          const headerCells = headers.map(h => `<Cell ss:StyleID="hdr"><Data ss:Type="String">${escXml(h)}</Data></Cell>`).join("");
          const dataRows = rows.map(r => {
            const cells = r.map(v => {
              const isNum = typeof v === "number" && Number.isFinite(v);
              return `<Cell><Data ss:Type="${isNum ? "Number" : "String"}">${escXml(v)}</Data></Cell>`;
            }).join("");
            return `<Row>${cells}</Row>`;
          }).join("");
          return `<Worksheet ss:Name="${escXml(name)}"><Table><Row>${headerCells}</Row>${dataRows}</Table></Worksheet>`;
        };
        const { playerHeaders, playerRows, matchHeaders, matchRows, throwHeaders, throwRows } = this._buildExportTables();
        return `<?xml version="1.0" encoding="UTF-8"?>` +
          `<?mso-application progid="Excel.Sheet"?>` +
          `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">` +
          `<Styles><Style ss:ID="hdr"><Font ss:Bold="1"/></Style></Styles>` +
          buildSheet("Player Stats", playerHeaders, playerRows) +
          buildSheet("Match Stats", matchHeaders, matchRows) +
          buildSheet("Match Throws", throwHeaders, throwRows) +
          `</Workbook>`;
      }

      getOverviewSnapshot() {
        return {
          id: this.id,
          name: this.name,
          format: this.format,
          status: this.status,
          boardCount: this.boardCount,
          advancePerGroup: this.advancePerGroup,
          enableBronzeMatch: this.enableBronzeMatch,
          repechageConfig: this.repechageConfig,
          groups: this.groups,
          knockoutRounds: this.knockoutRounds,
          repechageRounds: this.repechageRounds,
          bronzeMatch: this.bronzeMatch
        };
      }
    }

    window.Tournament = Tournament;

