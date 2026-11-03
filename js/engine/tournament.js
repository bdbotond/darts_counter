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
          maxLegs: config.maxLegs || 0,
          doubleOut: config.doubleOut !== false,
          trackDoubles: config.trackDoubles !== false,
          bullOffAfterRounds: parseInt(config.bullOffAfterRounds, 10) || 0
        };
        this.repechageConfig = config.repechageConfig || {
          enabled: false,
          fromRound: 0,
          toRound: 0,
          reEntryRound: 1
        };
        this.enableBronzeMatch = config.enableBronzeMatch !== false;
        this.seedBracket = config.seedBracket;
        this.knockoutStrategy = config.knockoutStrategy || "crossover";
        this.groups = [];
        this.knockoutRounds = [];
        this.repechageRounds = [];
        this.bronzeMatch = null;
        this.matchStatsRegistry = {};
        this.status = "setup";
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
          this.groups[idx % numGroups].players.push(player);
        });

        this.groups.forEach(group => {
          const plist = group.players;
          let mIdx = 1;
          for (let i = 0; i < plist.length; i++) {
            for (let j = i + 1; j < plist.length; j++) {
              group.matches.push({
                id: `g_${group.id}_m${mIdx++}`,
                groupId: group.id,
                stage: "group",
                stageName: group.name,
                player1: plist[i],
                player2: plist[j],
                legsP1: 0,
                legsP2: 0,
                winner: null,
                isFinished: false
              });
            }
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
            diff: 0,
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
              s1.diff = s1.legDiff;
              s2.legDiff = s2.legsFor - s2.legsAgainst;
              s2.diff = s2.legDiff;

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
        group.standings = allRows.sort((a, b) => {
          // 1. Points
          if (b.points !== a.points) return b.points - a.points;
          // 2. Wins
          if (b.won !== a.won) return b.won - a.won;
          // 3. Leg Difference (+/-)
          if (b.legDiff !== a.legDiff) return b.legDiff - a.legDiff;
          // 4. Legs Won (Legs For)
          if (b.legsFor !== a.legsFor) return b.legsFor - a.legsFor;
          // 5. Head-to-Head (applied when exactly 2 players are tied to preserve transitive ordering)
          const tied = allRows.filter(p => p.points === a.points && p.won === a.won && p.legDiff === a.legDiff && p.legsFor === a.legsFor);
          if (tied.length === 2) {
            const h2h = group.matches && group.matches.find(m => m.isFinished &&
              ((m.player1 === a.player && m.player2 === b.player) || (m.player1 === b.player && m.player2 === a.player)));
            if (h2h) {
              if (h2h.winner === a.player) return -1;
              if (h2h.winner === b.player) return 1;
            }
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

      getGroupStandings(groupId) {
        const group = this.groups.find(g => g.id === groupId);
        return group ? group.standings : [];
      }

      advanceFromGroupsToKnockout(strategy = undefined) {
        return this.generateKnockoutFromGroups(strategy);
      }

      generateKnockoutFromGroups(strategy = undefined) {
        if (strategy) this.knockoutStrategy = strategy;
        const currentStrategy = this.knockoutStrategy || "crossover";
        const slots = this.buildKnockoutSlots(currentStrategy);
        this.createBracket(slots, false);
        this.status = "knockout";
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

        if (G === 1) {
          const pList = this.groups[0].standings.slice(0, advance).map(s => s.player);
          let size = 2;
          while (size < pList.length) size *= 2;
          while (pList.length < size) pList.push("BYE");
          return pList;
        }

        if (advance === 1) {
          let winners = this.groups.map(g => ({
            player: g.standings[0]?.player || "BYE",
            group: g.id,
            stats: g.standings[0] || {}
          }));
          if (strategy === "seeded") {
            winners.sort((a, b) => rankStatsFn(a.stats, b.stats));
          } else if (strategy === "random") {
            for (let i = winners.length - 1; i > 0; i--) {
              const j = Math.floor(Math.random() * (i + 1));
              [winners[i], winners[j]] = [winners[j], winners[i]];
            }
          }
          let size = 2;
          while (size < winners.length) size *= 2;
          const slots = [];
          for (let i = 0; i < size; i++) slots.push(winners[i] ? winners[i].player : "BYE");
          return slots;
        }

        // advance >= 2
        const totalQualifiers = G * advance;
        let size = 2;
        while (size < totalQualifiers) size *= 2;
        const numMatches = size / 2;
        const halfMatches = numMatches / 2;

        const topRanks = Math.ceil(advance / 2);
        const winners = [];
        for (let r = 0; r < topRanks; r++) {
          this.groups.forEach(g => {
            winners.push({
              player: g.standings[r]?.player || "BYE",
              group: g.id,
              rank: r,
              stats: g.standings[r] || {}
            });
          });
        }

        const runners = [];
        for (let r = topRanks; r < advance; r++) {
          this.groups.forEach(g => {
            runners.push({
              player: g.standings[r]?.player || "BYE",
              group: g.id,
              rank: r,
              stats: g.standings[r] || {}
            });
          });
        }

        if (strategy === "seeded") {
          winners.sort((a, b) => rankStatsFn(a.stats, b.stats));
          runners.sort((a, b) => rankStatsFn(a.stats, b.stats));

          const matches = Array.from({ length: numMatches }, () => ({ p1: null, p2: null, g1: null, g2: null }));

          const winnerMatchPositions = [];
          if (numMatches === 2) {
            winnerMatchPositions.push(0, 1);
          } else if (numMatches === 4) {
            winnerMatchPositions.push(0, 3, 2, 1);
          } else if (numMatches === 8) {
            winnerMatchPositions.push(0, 7, 4, 3, 2, 5, 6, 1);
          } else {
            for (let i = 0; i < numMatches; i++) {
              winnerMatchPositions.push(i % 2 === 0 ? Math.floor(i / 2) : (numMatches - 1 - Math.floor(i / 2)));
            }
          }

          winners.forEach((w, idx) => {
            if (idx < winnerMatchPositions.length) {
              const mIdx = winnerMatchPositions[idx];
              matches[mIdx].p1 = w.player;
              matches[mIdx].g1 = w.group;
            }
          });

          const availableRunners = [...runners].reverse();
          for (let m = 0; m < numMatches; m++) {
            const match = matches[m];
            if (!match.p1) continue;
            const isUpper = m < halfMatches;
            let candIdx = availableRunners.findIndex(r => {
              if (r.group === match.g1) return false;
              const wMatch = matches.findIndex(om => om.g1 === r.group);
              if (wMatch !== -1 && (wMatch < halfMatches) === isUpper) return false;
              return true;
            });
            if (candIdx === -1) {
              candIdx = availableRunners.findIndex(r => r.group !== match.g1);
            }
            if (candIdx === -1 && availableRunners.length > 0) candIdx = 0;

            if (candIdx !== -1) {
              const r = availableRunners.splice(candIdx, 1)[0];
              match.p2 = r.player;
              match.g2 = r.group;
            } else {
              match.p2 = "BYE";
            }
          }

          matches.forEach(m => {
            if (!m.p1) m.p1 = "BYE";
            if (!m.p2) m.p2 = "BYE";
          });

          const slots = [];
          matches.forEach(m => slots.push(m.p1, m.p2));
          return slots;
        }

        if (strategy === "random") {
          function shuffle(arr) {
            const a = [...arr];
            for (let i = a.length - 1; i > 0; i--) {
              const j = Math.floor(Math.random() * (i + 1));
              [a[i], a[j]] = [a[j], a[i]];
            }
            return a;
          }

          for (let attempt = 0; attempt < 50; attempt++) {
            const shufWinners = shuffle(winners);
            const matches = Array.from({ length: numMatches }, () => ({ p1: null, p2: null, g1: null, g2: null }));

            shufWinners.forEach((w, idx) => {
              if (idx < numMatches) {
                matches[idx].p1 = w.player;
                matches[idx].g1 = w.group;
              }
            });

            const shufRunners = shuffle(runners);
            let valid = true;

            for (let m = 0; m < numMatches; m++) {
              const match = matches[m];
              if (!match.p1) continue;
              const isUpper = m < halfMatches;
              const candIdx = shufRunners.findIndex(r => {
                if (r.group === match.g1) return false;
                const wMatch = matches.findIndex(om => om.g1 === r.group);
                if (wMatch !== -1 && (wMatch < halfMatches) === isUpper) return false;
                return true;
              });

              if (candIdx === -1) {
                valid = false;
                break;
              }
              const r = shufRunners.splice(candIdx, 1)[0];
              match.p2 = r.player;
              match.g2 = r.group;
            }

            if (valid) {
              matches.forEach(m => {
                if (!m.p1) m.p1 = "BYE";
                if (!m.p2) m.p2 = "BYE";
              });
              const slots = [];
              matches.forEach(m => slots.push(m.p1, m.p2));
              return slots;
            }
          }
        }

        // Default: "crossover"
        if (G === 2) {
          const gA = this.groups[0].standings;
          const gB = this.groups[1].standings;
          const matches = Array.from({ length: numMatches }, () => ({ p1: "BYE", p2: "BYE" }));
          for (let i = 0; i < advance; i++) {
            const opp = advance - 1 - i;
            const pA = gA[i]?.player || "BYE";
            const pB = gB[opp]?.player || "BYE";
            if (i % 2 === 0) {
              const mIdx = Math.floor(i / 2);
              if (mIdx < halfMatches) matches[mIdx] = { p1: pA, p2: pB };
            } else {
              const mIdx = halfMatches + Math.floor(i / 2);
              if (mIdx < numMatches) matches[mIdx] = { p1: pB, p2: pA };
            }
          }
          const slots = [];
          matches.forEach(m => slots.push(m.p1, m.p2));
          return slots;
        }

        const matches = Array.from({ length: numMatches }, () => ({ p1: null, p2: null, g1: null, g2: null }));

        if (G % 2 === 0) {
          const numPairs = G / 2;
          for (let k = 0; k < numPairs; k++) {
            const gX = this.groups[2 * k];
            const gY = this.groups[2 * k + 1];
            for (let i = 0; i < advance; i++) {
              const opp = advance - 1 - i;
              const pX = gX.standings[i]?.player || "BYE";
              const pY = gY.standings[opp]?.player || "BYE";
              const slotOffset = k + Math.floor(i / 2) * numPairs;
              if (i % 2 === 0) {
                if (slotOffset < halfMatches) {
                  matches[slotOffset] = { p1: pX, p2: pY, g1: gX.id, g2: gY.id };
                }
              } else {
                const lowerIdx = halfMatches + slotOffset;
                if (lowerIdx < numMatches) {
                  matches[lowerIdx] = { p1: pY, p2: pX, g1: gY.id, g2: gX.id };
                }
              }
            }
          }
          for (let m = 0; m < numMatches; m++) {
            if (!matches[m].p1 && !matches[m].p2) {
              matches[m] = { p1: "BYE", p2: "BYE", g1: null, g2: null };
            }
          }
        } else {
          // Odd G (e.g. G=3, 5, 7)
          const rankedWinners = [...winners].sort((a, b) => (a.rank - b.rank) || rankStatsFn(a.stats, b.stats));
          const byesNeeded = size - totalQualifiers;

          for (let i = 0; i < byesNeeded && i < rankedWinners.length; i++) {
            const w = rankedWinners[i];
            const isUpper = (i % 2 === 0);
            const matchIdx = isUpper ? Math.floor(i / 2) : (halfMatches + Math.floor(i / 2));
            matches[matchIdx] = { p1: w.player, p2: "BYE", g1: w.group, g2: null };
          }

          const upperAvailable = [];
          const lowerAvailable = [];
          const availRunners = [...runners];

          winners.forEach(w => {
            const mIdx = matches.findIndex(m => m.p1 === w.player);
            const rIdx = availRunners.findIndex(item => item.group === w.group);
            const r = rIdx !== -1 ? availRunners.splice(rIdx, 1)[0] : null;
            if (mIdx !== -1) {
              if (r) {
                if (mIdx < halfMatches) lowerAvailable.push(r);
                else upperAvailable.push(r);
              }
            } else {
              const emptyUpper = matches.slice(0, halfMatches).filter(m => !m.p1 || !m.p2).length;
              const emptyLower = matches.slice(halfMatches).filter(m => !m.p1 || !m.p2).length;
              if (emptyLower >= emptyUpper) {
                lowerAvailable.push(w);
                if (r) upperAvailable.push(r);
              } else {
                upperAvailable.push(w);
                if (r) lowerAvailable.push(r);
              }
            }
          });
          availRunners.forEach((r, idx) => {
            if (idx % 2 === 0) upperAvailable.push(r);
            else lowerAvailable.push(r);
          });

          const fillHalf = (halfStart, halfEnd, available) => {
            for (let m = halfStart; m < halfEnd; m++) {
              if (!matches[m].p1 && available.length > 0) {
                const item = available.shift();
                matches[m].p1 = item.player;
                matches[m].g1 = item.group;
              }
              if (!matches[m].p2 && available.length > 0) {
                const candIdx = available.findIndex(c => c.group !== matches[m].g1);
                const item = candIdx !== -1 ? available.splice(candIdx, 1)[0] : available.shift();
                matches[m].p2 = item.player;
                matches[m].g2 = item.group;
              }
            }
          };
          fillHalf(0, halfMatches, upperAvailable);
          fillHalf(halfMatches, numMatches, lowerAvailable);
        }

        matches.forEach(m => {
          if (!m.p1) m.p1 = "BYE";
          if (!m.p2) m.p2 = "BYE";
        });

        const slots = [];
        matches.forEach(m => slots.push(m.p1, m.p2));
        return slots;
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
        } else {
          bracketPlayers = [...playerList];
          while (bracketPlayers.length < size) bracketPlayers.push("BYE");
        }

        this.knockoutRounds = [];

        if (!repEnabled) {
          // Standard single elimination bracket without repechage
          const firstRoundMatches = [];
          const roundMatchesCount = size / 2;

          for (let i = 0; i < roundMatchesCount; i++) {
            const match = {
              id: `ko_r1_m${i + 1}`,
              roundIndex: 0,
              matchIndex: i,
              stage: "knockout",
              stageName: (size === 2) ? "🏆 Grand Final" : ((size === 4) ? "Semi-Finals" : ((size === 8) ? "Quarter-Finals" : "Round 1")),
              player1: bracketPlayers[i * 2],
              player2: bracketPlayers[i * 2 + 1],
              legsP1: 0,
              legsP2: 0,
              winner: null,
              isFinished: false
            };
            this.checkByeMatch(match);
            firstRoundMatches.push(match);
          }
          this.knockoutRounds.push(firstRoundMatches);

          let currentCount = roundMatchesCount / 2;
          let rIdx = 1;
          while (currentCount >= 1) {
            const round = [];
            for (let i = 0; i < currentCount; i++) {
              round.push({
                id: `ko_r${rIdx + 1}_m${i + 1}`,
                roundIndex: rIdx,
                matchIndex: i,
                stage: "knockout",
                stageName: (currentCount === 1) ? "🏆 Grand Final" : ((currentCount === 2) ? "Semi-Finals" : ((currentCount === 4) ? "Quarter-Finals" : `Round ${rIdx + 1}`)),
                player1: null,
                player2: null,
                legsP1: 0,
                legsP2: 0,
                winner: null,
                isFinished: false
              });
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
            const match = {
              id: `ko_r1_m${i + 1}`,
              roundIndex: 0,
              matchIndex: i,
              stage: "knockout",
              stageName: (size === 4) ? "Round 1 (Half-Finals)" : ((size === 8) ? "Quarter-Finals" : "Round 1"),
              player1: bracketPlayers[i * 2],
              player2: bracketPlayers[i * 2 + 1],
              legsP1: 0,
              legsP2: 0,
              winner: null,
              isFinished: false
            };
            this.checkByeMatch(match);
            firstRoundMatches.push(match);
          }
          this.knockoutRounds.push(firstRoundMatches);

          let currentCount = roundMatchesCount / 2;
          let rIdx = 1;
          while (currentCount >= 2) {
            const round = [];
            for (let i = 0; i < currentCount; i++) {
              round.push({
                id: `ko_r${rIdx + 1}_m${i + 1}`,
                roundIndex: rIdx,
                matchIndex: i,
                stage: "knockout",
                stageName: (currentCount === 2) ? "Main Half-Finals" : `Round ${rIdx + 1}`,
                player1: null,
                player2: null,
                legsP1: 0,
                legsP2: 0,
                winner: null,
                isFinished: false
              });
            }
            this.knockoutRounds.push(round);
            currentCount /= 2;
            rIdx++;
          }

          // Semi-Finals (2 matches)
          this.knockoutRounds.push([
            {
              id: `ko_r${rIdx + 1}_m1`,
              roundIndex: rIdx,
              matchIndex: 0,
              stage: "knockout",
              stageName: "Semi-Final 1 (Top Main vs Bottom Rep)",
              player1: null,
              player2: null,
              legsP1: 0,
              legsP2: 0,
              winner: null,
              isFinished: false
            },
            {
              id: `ko_r${rIdx + 1}_m2`,
              roundIndex: rIdx,
              matchIndex: 1,
              stage: "knockout",
              stageName: "Semi-Final 2 (Bottom Main vs Top Rep)",
              player1: null,
              player2: null,
              legsP1: 0,
              legsP2: 0,
              winner: null,
              isFinished: false
            }
          ]);
          rIdx++;

          // Grand Final (1 match)
          this.knockoutRounds.push([
            {
              id: `ko_r${rIdx + 1}_m1`,
              roundIndex: rIdx,
              matchIndex: 0,
              stage: "knockout",
              stageName: "🏆 Grand Final",
              player1: null,
              player2: null,
              legsP1: 0,
              legsP2: 0,
              winner: null,
              isFinished: false
            }
          ]);

          // Repechage rounds
          const p = Math.round(Math.log2(size));
          this.repechageRounds = [];
          if (p === 2) {
            // size 4
            this.repechageRounds.push([
              {
                id: "ko_rep_r1_m1",
                roundIndex: 0,
                matchIndex: 0,
                stage: "repechage",
                stageName: "Top Repechage Final",
                player1: null,
                player2: "BYE",
                legsP1: 0,
                legsP2: 0,
                winner: null,
                isFinished: false
              },
              {
                id: "ko_rep_r1_m2",
                roundIndex: 0,
                matchIndex: 1,
                stage: "repechage",
                stageName: "Bottom Repechage Final",
                player1: null,
                player2: "BYE",
                legsP1: 0,
                legsP2: 0,
                winner: null,
                isFinished: false
              }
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
                round.push({
                  id: `ko_rep_r${s + 1}_m${i + 1}`,
                  roundIndex: s,
                  matchIndex: i,
                  stage: "repechage",
                  stageName: name,
                  player1: null,
                  player2: null,
                  legsP1: 0,
                  legsP2: 0,
                  winner: null,
                  isFinished: false
                });
              }
              this.repechageRounds.push(round);
            }
          }
        }

        if (this.enableBronzeMatch && this.knockoutRounds.length >= 2) {
          this.bronzeMatch = {
            id: "ko_bronze_m1",
            roundIndex: -1,
            matchIndex: 0,
            stage: "bronze",
            stageName: "🥉 3rd Place Playoff",
            player1: null,
            player2: null,
            legsP1: 0,
            legsP2: 0,
            winner: null,
            isFinished: false
          };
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

      recordMatchResult(matchId, { winner, legsP1, legsP2, p1Stats, p2Stats }) {
        this.matchStatsRegistry[matchId] = { winner, legsP1, legsP2, p1Stats, p2Stats, timestamp: Date.now() };

        let found = false;
        for (const group of this.groups) {
          const match = group.matches.find(m => m.id === matchId);
          if (match) {
            match.winner = winner;
            match.legsP1 = legsP1;
            match.legsP2 = legsP2;
            match.isFinished = true;
            this.updateGroupStandings(group);
            found = true;
            break;
          }
        }

        if (!found) {
          for (const round of this.knockoutRounds) {
            const match = round.find(m => m.id === matchId);
            if (match) {
              match.winner = winner;
              match.legsP1 = legsP1;
              match.legsP2 = legsP2;
              match.isFinished = true;
              found = true;
              break;
            }
          }
        }

        if (!found && this.repechageRounds) {
          for (const round of this.repechageRounds) {
            const match = round.find(m => m.id === matchId);
            if (match) {
              match.winner = winner;
              match.legsP1 = legsP1;
              match.legsP2 = legsP2;
              match.isFinished = true;
              found = true;
              break;
            }
          }
        }

        if (!found && this.bronzeMatch && this.bronzeMatch.id === matchId) {
          this.bronzeMatch.winner = winner;
          this.bronzeMatch.legsP1 = legsP1;
          this.bronzeMatch.legsP2 = legsP2;
          this.bronzeMatch.isFinished = true;
          found = true;
        }

        this.propagateBracket();
      }

      renamePlayer(oldName, newName) {
        if (!oldName || typeof oldName !== "string") return { success: false, error: "Invalid current name" };
        if (!newName || typeof newName !== "string") return { success: false, error: "Invalid new name" };
        const trimmedNew = newName.trim();
        if (!trimmedNew) return { success: false, error: "Player name cannot be empty" };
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
            if (g.matches) {
              g.matches.forEach(m => {
                if (m.player1 === oldName) m.player1 = trimmedNew;
                if (m.player2 === oldName) m.player2 = trimmedNew;
                if (m.winner === oldName) m.winner = trimmedNew;
              });
            }
          });
        }

        const renameInMatch = (m) => {
          if (!m) return;
          if (m.player1 === oldName) m.player1 = trimmedNew;
          if (m.player2 === oldName) m.player2 = trimmedNew;
          if (m.winner === oldName) m.winner = trimmedNew;
        };

        if (this.knockoutRounds && Array.isArray(this.knockoutRounds)) {
          this.knockoutRounds.forEach(round => {
            if (Array.isArray(round)) round.forEach(renameInMatch);
          });
        }

        if (this.repechageRounds && Array.isArray(this.repechageRounds)) {
          this.repechageRounds.forEach(round => {
            if (Array.isArray(round)) round.forEach(renameInMatch);
          });
        }

        if (this.bronzeMatch) {
          renameInMatch(this.bronzeMatch);
        }

        if (this.matchStatsRegistry && typeof this.matchStatsRegistry === "object") {
          Object.values(this.matchStatsRegistry).forEach(reg => {
            if (reg.winner === oldName) reg.winner = trimmedNew;
            if (reg.p1Stats && reg.p1Stats.name === oldName) reg.p1Stats.name = trimmedNew;
            if (reg.p2Stats && reg.p2Stats.name === oldName) reg.p2Stats.name = trimmedNew;
          });
        }

        return { success: true };
      }

      getOverallPlayerStats() {
        const statsMap = {};
        const initPlayer = (name) => {
          if (!statsMap[name]) {
            statsMap[name] = {
              player: name, matchesPlayed: 0, matchesWon: 0, matchesLost: 0,
              legsWon: 0, legsLost: 0, totalScore: 0, totalDarts: 0,
              doubleAttempts: 0, doubleHits: 0, count180: 0, count140: 0, count100: 0,
              highestCheckout: 0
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
              else if (winner && winner !== "Draw") p.matchesLost++;
              p.legsWon += (st.legsWon || 0);
              p.legsLost += (st.legsLost || 0);
              p.totalScore += (st.totalScore || 0);
              p.totalDarts += (st.totalDarts || 0);
              p.doubleAttempts += (st.doubleAttempts || 0);
              p.doubleHits += (st.doubleHits || 0);
              p.count180 += (st.count180 || 0);
              p.count140 += (st.count140 || 0);
              p.count100 += (st.count100 || 0);
              if (st.highestCheckout > p.highestCheckout) p.highestCheckout = st.highestCheckout;
            }
          });
        });

        return Object.values(statsMap).map(p => {
          const threeDartAvg = p.totalDarts > 0 ? (p.totalScore / p.totalDarts) * 3 : 0;
          const checkoutPct = p.doubleAttempts > 0 ? (p.doubleHits / p.doubleAttempts) * 100 : 0;
          const winPct = p.matchesPlayed > 0 ? (p.matchesWon / p.matchesPlayed) * 100 : 0;
          return {
            ...p,
            threeDartAvg: Number(threeDartAvg.toFixed(2)),
            checkoutPct: Number(checkoutPct.toFixed(1)),
            winPct: Number(winPct.toFixed(1))
          };
        }).sort((a, b) => b.threeDartAvg - a.threeDartAvg);
      }

      exportCSV() {
        const stats = this.getOverallPlayerStats();
        const headers = ["Player", "Matches Played", "Matches Won", "Matches Lost", "Win %", "Legs Won", "Legs Lost", "3-Dart Avg", "Checkout %", "Doubles Hit", "Doubles Attempted", "180s", "140+", "100+", "Highest Checkout", "Total Darts"];
        const rows = stats.map(s => [
          `"${s.player.replace(/"/g, '""')}"`, s.matchesPlayed, s.matchesWon, s.matchesLost, s.winPct + "%", s.legsWon, s.legsLost, s.threeDartAvg, s.checkoutPct + "%", s.doubleHits, s.doubleAttempts, s.count180, s.count140, s.count100, s.highestCheckout, s.totalDarts
        ]);
        return [headers.join(","), ...rows.map(r => r.join(","))].join("\r\n");
      }
    }

    window.Tournament = Tournament;

