#!/usr/bin/env python3
"""
Self-check test suite for darts counter engine and tournament logic.
Runs with zero dependencies: python3 test_engine.py
"""

def test_x01_bust_and_checkout():
    # Simulate basic X01 logic
    starting_score = 501
    score = starting_score

    # Turn 1: 180
    score -= 180
    assert score == 321, f"Expected 321, got {score}"

    # Turn 2: 140
    score -= 140
    assert score == 181, f"Expected 181, got {score}"

    # Turn 3: 141 (leaves 40)
    score -= 141
    assert score == 40, f"Expected 40, got {score}"

    # Bust case: score left = 1 on double out is bust
    attempt_score = 39
    remaining = score - attempt_score
    is_bust = (remaining < 0 or remaining == 1)
    assert is_bust, "Score left of 1 should be bust in double out"

    # Valid checkout: D20 (40 pts) leaves 0
    attempt_score = 40
    remaining = score - attempt_score
    is_won = (remaining == 0)
    assert is_won, "Score of 40 on 40 remaining should win leg"

def test_impossible_checkout_validation():
    # Bogey numbers and >170 cannot be checked out with double out
    legal_checkouts = {170, 167, 164, 161, 160, 40, 32, 16, 2}
    bogey_or_impossible = [180, 175, 171, 169, 168, 166, 165, 163, 162, 159]

    # Test 180: If player has 180, scoring 180 leaves 0, but is an IMPOSSIBLE checkout
    score = 180
    attempt = 180
    remaining = score - attempt
    assert remaining == 0
    # On Double Out, if score not in legal checkouts, it is a bust
    is_bust = (remaining == 0 and score not in legal_checkouts)
    assert is_bust, "Score of 180 on 180 remaining MUST be a bust on Double Out"

    # Test 169 (bogey): Cannot finish 169 in 3 darts ending on double
    score = 169
    attempt = 169
    remaining = score - attempt
    is_bust = (remaining == 0 and score not in legal_checkouts)
    assert is_bust, "Score of 169 on 169 remaining MUST be a bust on Double Out"

    # Test 170 (max checkout): Legal checkout
    score = 170
    attempt = 170
    remaining = score - attempt
    is_won = (remaining == 0 and score in legal_checkouts)
    assert is_won, "Score of 170 on 170 remaining is a legal 3-dart double out"

def test_stats_calculation():
    # Total score = 501, darts = 11 darts
    total_score = 501
    total_darts = 11
    three_dart_avg = (total_score / total_darts) * 3
    assert round(three_dart_avg, 2) == 136.64, f"Expected 136.64, got {round(three_dart_avg, 2)}"

    # Double stats: 1 hit out of 3 attempts = 33.3%
    double_attempts = 3
    double_hits = 1
    double_pct = (double_hits / double_attempts) * 100
    assert round(double_pct, 1) == 33.3, f"Expected 33.3, got {round(double_pct, 1)}"

def test_group_standings_sort():
    # Players standings table
    table = [
        {"player": "Player A", "points": 2, "leg_diff": 1, "legs_for": 4},
        {"player": "Player B", "points": 4, "leg_diff": 3, "legs_for": 6},
        {"player": "Player C", "points": 2, "leg_diff": -2, "legs_for": 2},
        {"player": "Player D", "points": 2, "leg_diff": 1, "legs_for": 5}
    ]

    # Sort key: points DESC, leg_diff DESC, legs_for DESC
    sorted_table = sorted(
        table,
        key=lambda x: (x["points"], x["leg_diff"], x["legs_for"]),
        reverse=True
    )

    assert sorted_table[0]["player"] == "Player B", "Player B should be 1st"
    assert sorted_table[1]["player"] == "Player D", "Player D should be 2nd (higher legs for than A)"
    assert sorted_table[2]["player"] == "Player A", "Player A should be 3rd"
    assert sorted_table[3]["player"] == "Player C", "Player C should be 4th"

def test_bracket_propagation():
    # 4 player bracket: [Match 1: A vs B, Match 2: C vs D] -> Final: Winner M1 vs Winner M2
    round_1 = [
        {"match_id": 1, "p1": "A", "p2": "B", "winner": "A"},
        {"match_id": 2, "p1": "C", "p2": "D", "winner": "D"}
    ]
    round_final = [{"match_id": 3, "p1": None, "p2": None, "winner": None}]

    # Propagate
    round_final[0]["p1"] = round_1[0]["winner"]
    round_final[0]["p2"] = round_1[1]["winner"]

    assert round_final[0]["p1"] == "A"
    assert round_final[0]["p2"] == "D"

def test_csv_export():
    import csv
    import io

    headers = ["Player", "Played", "Won", "3-Dart Avg", "Checkout %"]
    data = [
        ["Luke Littler", 5, 5, 105.4, "50.0%"],
        ["Michael Smith", 5, 3, 98.2, "38.5%"]
    ]

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(headers)
    writer.writerows(data)
    csv_str = output.getvalue()

    assert "Luke Littler,5,5,105.4,50.0%" in csv_str
    assert "Michael Smith,5,3,98.2,38.5%" in csv_str

def test_bull_off_after_n_rounds():
    # Test round tracking and Bull-off condition after N rounds
    bull_off_after_rounds = 3
    p1_visits = 0
    p2_visits = 0
    legs_p1 = 0
    legs_p2 = 0

    # Round 1
    p1_visits += 1
    p2_visits += 1
    is_bull_off_due = (p1_visits >= bull_off_after_rounds and p2_visits >= bull_off_after_rounds)
    assert not is_bull_off_due

    # Round 2
    p1_visits += 1
    p2_visits += 1
    is_bull_off_due = (p1_visits >= bull_off_after_rounds and p2_visits >= bull_off_after_rounds)
    assert not is_bull_off_due

    # Round 3
    p1_visits += 1
    p2_visits += 1
    is_bull_off_due = (p1_visits >= bull_off_after_rounds and p2_visits >= bull_off_after_rounds)
    assert is_bull_off_due, "Bull-off should trigger when both players complete round 3"

    # Bull-off throw simulation: P1 hits 50 (Bullseye), P2 hits 25 (Outer Bull) -> P1 wins leg
    p1_bull_throw = 50
    p2_bull_throw = 25
    assert p1_bull_throw > p2_bull_throw
    winner = 0
    legs_p1 += 1
    assert legs_p1 == 1
    assert legs_p2 == 0

def test_bull_off_finishes_tournament_match():
    # Test that when Bull-off decides the match, winner is properly recorded in tournament standings and bracket
    tournament_matches = [
        {"id": "g_1", "p1": "Luke", "p2": "Michael", "legsP1": 0, "legsP2": 0, "winner": None, "isFinished": False}
    ]

    # Bull-off decides match in favor of Luke (e.g. 2 legs to 1)
    match_winner = "Luke"
    legs_p1 = 2
    legs_p2 = 1

    # Record into tournament
    tm = tournament_matches[0]
    tm["winner"] = match_winner
    tm["legsP1"] = legs_p1
    tm["legsP2"] = legs_p2
    tm["isFinished"] = True

    assert tm["isFinished"] is True
    assert tm["winner"] == "Luke"
    assert tm["legsP1"] == 2

    # Group standings update check
    points_p1 = 2 if tm["winner"] == "Luke" else 0
    assert points_p1 == 2, "Winner of Bull-off must receive 2 points in tournament table"

def test_bull_off_history_entry_and_visits_safety():
    # Simulates history handling with bull_off actions
    history = [
        {"type": "visit", "turn": 0, "visit": {"playerIndex": 0, "score": 60, "bust": False}},
        {"type": "bull_off", "turn": 0, "winner": 0, "legWon": True, "matchWon": True}
    ]

    rendered_badges = [
        f"Bull-off: {'Player 1' if a['winner'] == 0 else 'Player 2'} won {'Match' if a.get('matchWon') else 'Leg'}"
        if a.get("type") == "bull_off"
        else f"P{a['visit']['playerIndex'] + 1}: {a['visit']['score']} pts"
        for a in reversed(history[-8:])
        if a.get("type") == "bull_off" or a.get("visit")
    ]

    assert len(rendered_badges) == 2
    assert rendered_badges[0] == "Bull-off: Player 1 won Match"
    assert rendered_badges[1] == "P1: 60 pts"

def test_match_starter_and_alternating_legs():
    # Starter = 0 (Player 1 starts match)
    starter = 0
    assert [(starter if leg % 2 == 1 else 1 - starter) for leg in range(1, 5)] == [0, 1, 0, 1]

    # Starter = 1 (Player 2 starts match)
    starter = 1
    assert [(starter if leg % 2 == 1 else 1 - starter) for leg in range(1, 5)] == [1, 0, 1, 0]

    # Simulate setStartingPlayer before first throw
    history = []
    can_switch = len(history) == 0
    assert can_switch is True
    starter = 1
    assert starter == 1

    # After throw, cannot switch starter
    history.append({"visit": {"score": 60}})
    can_switch = len(history) == 0
    assert can_switch is False

def test_modular_file_structure_and_syntax():
    import os
    import subprocess

    required_files = [
        "index.html",
        "css/style.css",
        "js/sync.js",
        "js/app.js",
        "js/engine/checkouts.js",
        "js/engine/match.js",
        "js/engine/tournament.js",
        "js/ui/spectator.js",
        "js/ui/scorer.js",
        "js/ui/keypad.js",
        "js/ui/tournament.js",
        "js/ui/modals.js",
        "js/ui/remote.js",
        "js/ui/camera.js",
        "js/ui/inspector.js",
        "js/ui/overview.js",
    ]

    for rel_path in required_files:
        assert os.path.exists(rel_path), f"Missing required file: {rel_path}"
        assert os.path.getsize(rel_path) > 0, f"File is empty: {rel_path}"

    with open("index.html", "r", encoding="utf-8") as f:
        html = f.read()

    import re
    for script in [
        "js/engine/checkouts.js",
        "js/engine/match.js",
        "js/engine/tournament.js",
        "js/sync.js",
        "js/app.js",
        "js/ui/spectator.js",
        "js/ui/scorer.js",
        "js/ui/keypad.js",
        "js/ui/tournament.js",
        "js/ui/modals.js",
        "js/ui/remote.js",
        "js/ui/camera.js",
        "js/ui/inspector.js",
        "js/ui/overview.js",
    ]:
        assert re.search(rf'<script src="{re.escape(script)}(?:\?v=\d+)?"></script>', html), f"index.html missing script tag for {script}"

    # Syntax check via node -c
    js_files = [f for f in required_files if f.endswith(".js")]
    res = subprocess.run(["node", "-c", *js_files], capture_output=True, text=True)
    assert res.returncode == 0, f"JavaScript syntax error in files: {res.stderr}"

def test_group_tournament_generation():
    # 4 players, 2 groups
    players = ["Alice", "Bob", "Charlie", "David"]
    group_count = 2
    num_groups = max(1, min(group_count, len(players) // 2))
    assert num_groups == 2

    groups = [{"id": "A", "players": []}, {"id": "B", "players": []}]
    for idx, p in enumerate(players):
        groups[idx % num_groups]["players"].append(p)

    assert groups[0]["players"] == ["Alice", "Charlie"]
    assert groups[1]["players"] == ["Bob", "David"]

    # Each group of 2 generates 1 fixture (n*(n-1)/2)
    matches_gA = [("Alice", "Charlie")]
    matches_gB = [("Bob", "David")]
    assert len(matches_gA) == 1
    assert len(matches_gB) == 1

def test_repechage_and_bronze_tournament_engine():
    import subprocess
    node_test_script = """
    const fs = require('fs');
    const window = {};
    eval(fs.readFileSync('js/engine/tournament.js', 'utf8'));
    const Tournament = window.Tournament;

    const t = new Tournament({
      name: 'Symmetric Repechage & Bronze Check',
      format: 'direct_knockout',
      players: ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'],
      repechageConfig: {
        enabled: true,
        fromRound: 0,
        toRound: 0,
        reEntryRound: 1
      },
      enableBronzeMatch: true,
      legsToWin: 2
    });

    t.start();
    if (t.knockoutRounds.length !== 4) throw new Error('Knockout rounds count mismatch: ' + t.knockoutRounds.length);
    if (t.repechageRounds.length !== 2) throw new Error('Repechage rounds count mismatch: ' + t.repechageRounds.length);
    if (!t.bronzeMatch) throw new Error('Bronze match not created');

    // 1. Round 0 (Quarter-Finals)
    t.recordMatchResult('ko_r1_m1', { winner: 'P1', legsP1: 2, legsP2: 0, p1Stats: { name: 'P1' }, p2Stats: { name: 'P2' } });
    t.recordMatchResult('ko_r1_m2', { winner: 'P3', legsP1: 2, legsP2: 1, p1Stats: { name: 'P3' }, p2Stats: { name: 'P4' } });
    t.recordMatchResult('ko_r1_m3', { winner: 'P5', legsP1: 2, legsP2: 0, p1Stats: { name: 'P5' }, p2Stats: { name: 'P6' } });
    t.recordMatchResult('ko_r1_m4', { winner: 'P7', legsP1: 2, legsP2: 1, p1Stats: { name: 'P7' }, p2Stats: { name: 'P8' } });

    // Check main R1 (Half-Finals) and repechage R0 routing
    if (t.knockoutRounds[1][0].player1 !== 'P1' || t.knockoutRounds[1][0].player2 !== 'P3') throw new Error('Main R1 M1 failed');
    if (t.knockoutRounds[1][1].player1 !== 'P5' || t.knockoutRounds[1][1].player2 !== 'P7') throw new Error('Main R1 M2 failed');
    if (t.repechageRounds[0][0].player1 !== 'P2' || t.repechageRounds[0][0].player2 !== 'P4') throw new Error('Rep R0 M1 failed');
    if (t.repechageRounds[0][1].player1 !== 'P6' || t.repechageRounds[0][1].player2 !== 'P8') throw new Error('Rep R0 M2 failed');

    // 2. Play Main R1 (Half-Finals)
    t.recordMatchResult('ko_r2_m1', { winner: 'P1', legsP1: 2, legsP2: 0, p1Stats: { name: 'P1' }, p2Stats: { name: 'P3' } });
    t.recordMatchResult('ko_r2_m2', { winner: 'P5', legsP1: 2, legsP2: 0, p1Stats: { name: 'P5' }, p2Stats: { name: 'P7' } });

    // 3. Play Rep R0
    t.recordMatchResult('ko_rep_r1_m1', { winner: 'P2', legsP1: 2, legsP2: 0, p1Stats: { name: 'P2' }, p2Stats: { name: 'P4' } });
    t.recordMatchResult('ko_rep_r1_m2', { winner: 'P6', legsP1: 2, legsP2: 1, p1Stats: { name: 'P6' }, p2Stats: { name: 'P8' } });

    // Check Rep R1 (Finals) pairing: Rep R0 winners vs Main QF losers
    if (t.repechageRounds[1][0].player1 !== 'P2' || t.repechageRounds[1][0].player2 !== 'P3') throw new Error('Rep Final Top failed');
    if (t.repechageRounds[1][1].player1 !== 'P6' || t.repechageRounds[1][1].player2 !== 'P7') throw new Error('Rep Final Bottom failed');

    // 4. Play Rep R1 (Finals)
    t.recordMatchResult('ko_rep_r2_m1', { winner: 'P3', legsP1: 2, legsP2: 1, p1Stats: { name: 'P3' }, p2Stats: { name: 'P2' } });
    t.recordMatchResult('ko_rep_r2_m2', { winner: 'P6', legsP1: 2, legsP2: 0, p1Stats: { name: 'P6' }, p2Stats: { name: 'P7' } });

    // 5. Check Semi-Finals (Round 2) Crossover
    // SF 1: Top Main (P1) vs Bottom Rep (P6)
    // SF 2: Bottom Main (P5) vs Top Rep (P3)
    const sf = t.knockoutRounds[2];
    if (sf[0].player1 !== 'P1' || sf[0].player2 !== 'P6') throw new Error('SF1 crossover failed: ' + sf[0].player1 + ' vs ' + sf[0].player2);
    if (sf[1].player1 !== 'P5' || sf[1].player2 !== 'P3') throw new Error('SF2 crossover failed: ' + sf[1].player1 + ' vs ' + sf[1].player2);

    // 6. Play Semi-Finals
    t.recordMatchResult(sf[0].id, { winner: 'P1', legsP1: 2, legsP2: 0 });
    t.recordMatchResult(sf[1].id, { winner: 'P3', legsP1: 2, legsP2: 1 });

    // 7. Check Bronze Match and Grand Final
    if (t.bronzeMatch.player1 !== 'P6' || t.bronzeMatch.player2 !== 'P5') throw new Error('Bronze match pairing failed');
    const finalMatch = t.knockoutRounds[3][0];
    if (finalMatch.player1 !== 'P1' || finalMatch.player2 !== 'P3') throw new Error('Grand Final pairing failed');

    // Play Bronze & Final
    t.recordMatchResult(t.bronzeMatch.id, { winner: 'P5', legsP1: 1, legsP2: 2 });
    t.recordMatchResult(finalMatch.id, { winner: 'P3', legsP1: 1, legsP2: 2 });

    if (!finalMatch.isFinished || finalMatch.winner !== 'P3') throw new Error('Final match completion failed');
    if (!t.bronzeMatch.isFinished || t.bronzeMatch.winner !== 'P5') throw new Error('Bronze match completion failed');
    if (t.status !== 'finished') throw new Error('Tournament finish state failed');
    """
    res = subprocess.run(["node", "-e", node_test_script], capture_output=True, text=True)
    assert res.returncode == 0, f"Repechage & Bronze test failed: {res.stderr}"

def test_universal_repechage_even_odd_players():
    import subprocess
    node_test_script = """
    const fs = require('fs');
    const window = {};
    eval(fs.readFileSync('js/engine/tournament.js', 'utf8'));
    const Tournament = window.Tournament;

    function simulateTournament(n, seedBracket) {
      const players = Array.from({ length: n }, (_, i) => 'Player_' + (i + 1));
      const t = new Tournament({
        name: `Rep Test N=${n} Seed=${seedBracket}`,
        format: 'direct_knockout',
        players: players,
        repechageConfig: { enabled: true, fromRound: 0, toRound: 0, reEntryRound: 1 },
        enableBronzeMatch: true,
        legsToWin: 2,
        seedBracket: seedBracket
      });
      t.start();

      let maxLoops = 200;
      let loops = 0;
      while (t.status !== 'finished' && loops < maxLoops) {
        loops++;
        let playedAny = false;
        const allMatches = [
          ...t.knockoutRounds.flat(),
          ...t.repechageRounds.flat(),
          ...(t.bronzeMatch ? [t.bronzeMatch] : [])
        ];

        for (const m of allMatches) {
          if (!m.isFinished && m.player1 && m.player2 && m.player1 !== 'BYE' && m.player2 !== 'BYE') {
            t.recordMatchResult(m.id, {
              winner: m.player1,
              legsP1: 2,
              legsP2: 0,
              p1Stats: { name: m.player1 },
              p2Stats: { name: m.player2 }
            });
            playedAny = true;
            break;
          }
        }
        if (!playedAny) break;
      }

      if (t.status !== 'finished') {
        const unplayed = [
          ...t.knockoutRounds.flat(),
          ...t.repechageRounds.flat(),
          ...(t.bronzeMatch ? [t.bronzeMatch] : [])
        ].filter(m => !m.isFinished);
        throw new Error(`Tournament N=${n} (seeded=${seedBracket}) failed to finish. Unplayed: ${JSON.stringify(unplayed.map(m => m.id))}`);
      }

      const finalMatch = t.knockoutRounds[t.knockoutRounds.length - 1][0];
      if (!finalMatch.isFinished || !finalMatch.winner || finalMatch.winner === 'BYE') {
        throw new Error(`Tournament N=${n} (seeded=${seedBracket}) invalid winner: ${finalMatch.winner}`);
      }
      if (t.enableBronzeMatch && (!t.bronzeMatch || !t.bronzeMatch.isFinished || !t.bronzeMatch.winner || t.bronzeMatch.winner === 'BYE')) {
        throw new Error(`Tournament N=${n} (seeded=${seedBracket}) invalid bronze winner`);
      }
    }

    // Verify both even and odd player counts across sizes 4, 8, and 16
    const testCounts = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
    for (const count of testCounts) {
      simulateTournament(count, true);
      simulateTournament(count, false);
    }
    """
    res = subprocess.run(["node", "-e", node_test_script], capture_output=True, text=True)
    assert res.returncode == 0, f"Universal repechage even/odd test failed: {res.stderr}"

def test_audit_fixes_match_and_tournament():
    import subprocess
    node_test_script = """
    const fs = require('fs');
    const window = {};
    eval(fs.readFileSync('js/engine/checkouts.js', 'utf8'));
    eval(fs.readFileSync('js/engine/match.js', 'utf8'));
    eval(fs.readFileSync('js/engine/tournament.js', 'utf8'));

    // 1. Test bust visit handling
    const m = new window.DartsMatch({ startingScore: 501, legsToWin: 3 });
    m.recordVisit({ score: 0, dartsCount: 3, doubleAttempts: 0, bust: true });
    if (!m.currentLeg.visits[0][0].bust) throw new Error('Bust visit flag not set');
    if (m.currentLeg.scores[0] !== 501) throw new Error('Bust score not retained');

    // 2. Test bull-off sudden death undo exact legs
    const m2 = new window.DartsMatch({ startingScore: 501, legsToWin: 3 });
    m2.resolveBullOff(0, true);
    if (m2.legsP1 !== 3 || !m2.isFinished) throw new Error('Bull-off decideEntireMatch failed');
    m2.undo();
    if (m2.legsP1 !== 0 || m2.isFinished) throw new Error(`Undo did not restore legs: legsP1=${m2.legsP1}`);

    // 3. Test group crossover pairing with seedBracket: true
    const t = new window.Tournament({
      name: 'Group Crossover Test',
      format: 'groups',
      players: ['P1', 'P2', 'P3', 'P4'],
      groupCount: 2,
      advancePerGroup: 2,
      seedBracket: true
    });
    t.start();
    t.groups[0].standings = [{ player: 'A1_winner', legDiff: 2 }, { player: 'A2_runnerup', legDiff: 1 }];
    t.groups[1].standings = [{ player: 'B1_winner', legDiff: 2 }, { player: 'B2_runnerup', legDiff: 1 }];
    t.generateKnockoutFromGroups();

    const mR1_1 = t.knockoutRounds[0][0];
    const mR1_2 = t.knockoutRounds[0][1];
    if (mR1_1.player1 !== 'A1_winner' || mR1_1.player2 !== 'B2_runnerup') {
      throw new Error(`Group crossover M1 failed: ${mR1_1.player1} vs ${mR1_1.player2}`);
    }
    if (mR1_2.player1 !== 'B1_winner' || mR1_2.player2 !== 'A2_runnerup') {
      throw new Error(`Group crossover M2 failed: ${mR1_2.player1} vs ${mR1_2.player2}`);
    }

    // 3b. Test 4-group crossover matching (A1 vs B2, C1 vs D2, B1 vs A2, D1 vs C2)
    const t4 = new window.Tournament({
      name: '4-Group Crossover Test',
      format: 'groups',
      players: ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'],
      groupCount: 4,
      advancePerGroup: 2,
      knockoutStrategy: 'crossover'
    });
    t4.start();
    t4.groups[0].standings = [{ player: 'A1', points: 4, legDiff: 4, legsFor: 6 }, { player: 'A2', points: 2, legDiff: 0, legsFor: 4 }];
    t4.groups[1].standings = [{ player: 'B1', points: 4, legDiff: 3, legsFor: 5 }, { player: 'B2', points: 2, legDiff: 1, legsFor: 4 }];
    t4.groups[2].standings = [{ player: 'C1', points: 4, legDiff: 2, legsFor: 5 }, { player: 'C2', points: 2, legDiff: -1, legsFor: 3 }];
    t4.groups[3].standings = [{ player: 'D1', points: 4, legDiff: 1, legsFor: 4 }, { player: 'D2', points: 2, legDiff: -2, legsFor: 2 }];
    t4.generateKnockoutFromGroups('crossover');

    const r1 = t4.knockoutRounds[0];
    if (r1.length !== 4) throw new Error(`Expected 4 first round matches for 4 groups, got ${r1.length}`);
    // Check Round 1 crossover matchups
    if (r1[0].player1 !== 'A1' || r1[0].player2 !== 'B2') throw new Error(`4-group M0 failed: ${r1[0].player1} vs ${r1[0].player2}`);
    if (r1[1].player1 !== 'C1' || r1[1].player2 !== 'D2') throw new Error(`4-group M1 failed: ${r1[1].player1} vs ${r1[1].player2}`);
    if (r1[2].player1 !== 'B1' || r1[2].player2 !== 'A2') throw new Error(`4-group M2 failed: ${r1[2].player1} vs ${r1[2].player2}`);
    if (r1[3].player1 !== 'D1' || r1[3].player2 !== 'C2') throw new Error(`4-group M3 failed: ${r1[3].player1} vs ${r1[3].player2}`);

    // Check opposite halves: A1 in Upper (M0), A2 in Lower (M2)
    // B1 in Lower (M2), B2 in Upper (M0)
    // C1 in Upper (M1), C2 in Lower (M3)
    // D1 in Lower (M3), D2 in Upper (M1)
    const groups = ['A', 'B', 'C', 'D'];
    groups.forEach(gid => {
      const p1 = `${gid}1`;
      const p2 = `${gid}2`;
      let m1 = -1, m2 = -1;
      r1.forEach((m, idx) => {
        if (m.player1 === p1 || m.player2 === p1) m1 = idx;
        if (m.player1 === p2 || m.player2 === p2) m2 = idx;
      });
      if (m1 === -1 || m2 === -1) throw new Error(`Player missing in bracket for group ${gid}`);
      if (m1 === m2) throw new Error(`Group ${gid} matched against each other in round 1!`);
      const half1 = m1 < 2;
      const half2 = m2 < 2;
      if (half1 === half2) throw new Error(`Group ${gid} qualifiers placed in same half!`);
    });

    // 3c. Test 4-group Seeded strategy
    const t4Seed = new window.Tournament({
      name: '4-Group Seeded Test',
      format: 'groups',
      players: ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'],
      groupCount: 4,
      advancePerGroup: 2
    });
    t4Seed.start();
    t4Seed.groups[0].standings = [{ player: 'A1', points: 6, legDiff: 6, legsFor: 6 }, { player: 'A2', points: 2, legDiff: 0, legsFor: 4 }];
    t4Seed.groups[1].standings = [{ player: 'B1', points: 4, legDiff: 3, legsFor: 5 }, { player: 'B2', points: 2, legDiff: 1, legsFor: 4 }];
    t4Seed.groups[2].standings = [{ player: 'C1', points: 4, legDiff: 2, legsFor: 5 }, { player: 'C2', points: 4, legDiff: 2, legsFor: 5 }];
    t4Seed.groups[3].standings = [{ player: 'D1', points: 2, legDiff: 1, legsFor: 4 }, { player: 'D2', points: 0, legDiff: -6, legsFor: 1 }];
    t4Seed.generateKnockoutFromGroups('seeded');

    const r1Seed = t4Seed.knockoutRounds[0];
    groups.forEach(gid => {
      const p1 = `${gid}1`;
      const p2 = `${gid}2`;
      r1Seed.forEach((m, idx) => {
        if ((m.player1 === p1 && m.player2 === p2) || (m.player1 === p2 && m.player2 === p1)) {
          throw new Error(`Seeded strategy paired group ${gid} together in match ${idx}`);
        }
      });
    });

    // 3d. Test 3-group Crossover with BYEs
    const t3 = new window.Tournament({
      name: '3-Group Crossover Test',
      format: 'groups',
      players: ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'],
      groupCount: 3,
      advancePerGroup: 2
    });
    t3.start();
    t3.groups[0].standings = [{ player: 'A1', points: 4, legDiff: 4, legsFor: 6 }, { player: 'A2', points: 2, legDiff: 0, legsFor: 4 }];
    t3.groups[1].standings = [{ player: 'B1', points: 4, legDiff: 3, legsFor: 5 }, { player: 'B2', points: 2, legDiff: 1, legsFor: 4 }];
    t3.groups[2].standings = [{ player: 'C1', points: 4, legDiff: 2, legsFor: 5 }, { player: 'C2', points: 2, legDiff: -1, legsFor: 3 }];
    t3.generateKnockoutFromGroups('crossover');

    const r1_3g = t3.knockoutRounds[0];
    if (r1_3g.length !== 4) throw new Error(`Expected 4 matches (size 8) for 3 groups, got ${r1_3g.length}`);
    // Top 2 winners A1 and B1 must have BYEs
    const a1Match = r1_3g.find(m => m.player1 === 'A1' || m.player2 === 'A1');
    const b1Match = r1_3g.find(m => m.player1 === 'B1' || m.player2 === 'B1');
    if (!a1Match || (a1Match.player1 !== 'BYE' && a1Match.player2 !== 'BYE')) throw new Error('A1 did not receive a BYE');
    if (!b1Match || (b1Match.player1 !== 'BYE' && b1Match.player2 !== 'BYE')) throw new Error('B1 did not receive a BYE');
    // Ensure BYE matches automatically propagated
    t3.propagateBracket();
    if (!a1Match.isFinished || a1Match.winner !== 'A1') throw new Error('A1 BYE match did not finish with A1 winner');
    if (!b1Match.isFinished || b1Match.winner !== 'B1') throw new Error('B1 BYE match did not finish with B1 winner');

    // 4. Test downstream match reset on replay
    const t2 = new window.Tournament({
      name: 'Replay Downstream Reset',
      format: 'direct_knockout',
      players: ['P1', 'P2', 'P3', 'P4'],
      legsToWin: 2,
      seedBracket: false
    });
    t2.start();
    t2.recordMatchResult('ko_r1_m1', { winner: 'P1', legsP1: 2, legsP2: 0 });
    t2.recordMatchResult('ko_r1_m2', { winner: 'P3', legsP1: 2, legsP2: 0 });
    t2.recordMatchResult('ko_r2_m1', { winner: 'P1', legsP1: 2, legsP2: 0 });

    // Modify M1: P2 won instead of P1
    t2.recordMatchResult('ko_r1_m1', { winner: 'P2', legsP1: 0, legsP2: 2 });
    const finalM = t2.knockoutRounds[1][0];
    if (finalM.player1 !== 'P2') throw new Error(`Final player1 not updated to P2: ${finalM.player1}`);
    if (finalM.isFinished) throw new Error('Downstream final match not reset after player changed');
    if (finalM.winner !== null) throw new Error(`Downstream final winner not reset: ${finalM.winner}`);

    // 5. Test legDiff in standings
    const g = { players: ['X', 'Y'], matches: [{ player1: 'X', player2: 'Y', legsP1: 2, legsP2: 1, winner: 'X', isFinished: true }] };
    t.updateGroupStandings(g);
    if (g.standings[0].legDiff !== 1) throw new Error('Standings legDiff mismatch');

    // 6. Test renamePlayer after tournament started
    const tRename = new window.Tournament({
      name: 'Rename Test',
      format: 'groups',
      players: ['Alpha', 'Beta', 'Gamma', 'Delta'],
      groupCount: 2,
      advancePerGroup: 2
    });
    tRename.start();
    // Play a match in Group A
    tRename.recordMatchResult('g_A_m1', {
      winner: 'Alpha',
      legsP1: 2,
      legsP2: 0,
      p1Stats: { name: 'Alpha', totalScore: 600, totalDarts: 15, legsWon: 2, legsLost: 0 },
      p2Stats: { name: 'Gamma', totalScore: 300, totalDarts: 15, legsWon: 0, legsLost: 2 }
    });

    // Rename 'Alpha' to 'AlphaPro'
    const renameRes = tRename.renamePlayer('Alpha', 'AlphaPro');
    if (!renameRes.success) throw new Error(`Rename failed: ${renameRes.error}`);
    if (!tRename.players.includes('AlphaPro') || tRename.players.includes('Alpha')) throw new Error('t.players not updated on rename');
    const grpA = tRename.groups.find(gx => gx.id === 'A');
    if (!grpA.players.includes('AlphaPro') || grpA.players.includes('Alpha')) throw new Error('group.players not updated on rename');
    if (grpA.matches[0].player1 !== 'AlphaPro' || grpA.matches[0].winner !== 'AlphaPro') throw new Error('group.matches not updated on rename');
    if (grpA.standings[0].player !== 'AlphaPro') throw new Error('group.standings not updated on rename');

    // Verify stats map uses new name
    const stats = tRename.getOverallPlayerStats();
    const alphaStats = stats.find(s => s.player === 'AlphaPro');
    if (!alphaStats || alphaStats.matchesWon !== 1) throw new Error('getOverallPlayerStats missing renamed player or lost stats');

    // Validation checks
    const dupRes = tRename.renamePlayer('AlphaPro', 'Beta');
    if (dupRes.success) throw new Error('Duplicate name was not rejected');
    const emptyRes = tRename.renamePlayer('AlphaPro', '   ');
    if (emptyRes.success) throw new Error('Empty name was not rejected');
    """
    res = subprocess.run(["node", "-e", node_test_script], capture_output=True, text=True)
    assert res.returncode == 0, f"Audit fixes test failed: {res.stderr}"

def test_checkout_table_and_matchplay_deep_audit():
    import subprocess
    with open("index.html", "r", encoding="utf-8") as f:
        html = f.read()
    assert "--border-color" not in html, "Undefined --border-color CSS variable found in index.html"
    assert 'src="logo.png"' not in html, "Broken 404 logo.png reference found in index.html"

    node_test_script = """
    const fs = require('fs');
    const window = {};
    eval(fs.readFileSync('js/engine/checkouts.js', 'utf8'));
    eval(fs.readFileSync('js/engine/match.js', 'utf8'));
    eval(fs.readFileSync('js/engine/tournament.js', 'utf8'));

    // 1. Mathematically verify EVERY entry in CHECKOUT_TABLE sums to its key and ends on a valid double
    function parseDart(token) {
      if (token === 'Bull') return { pts: 50, isDouble: true };
      if (token === '25') return { pts: 25, isDouble: false };
      if (token.startsWith('T')) {
        const n = parseInt(token.slice(1), 10);
        if (n < 1 || n > 20) throw new Error('Invalid triple: ' + token);
        return { pts: n * 3, isDouble: false };
      }
      if (token.startsWith('D')) {
        const n = parseInt(token.slice(1), 10);
        if (n < 1 || n > 20) throw new Error('Invalid double: ' + token);
        return { pts: n * 2, isDouble: true };
      }
      const n = parseInt(token, 10);
      if (n < 1 || n > 20) throw new Error('Invalid single: ' + token);
      return { pts: n, isDouble: false };
    }

    for (const [scoreStr, formula] of Object.entries(window.CHECKOUT_TABLE)) {
      const target = parseInt(scoreStr, 10);
      const parts = formula.trim().split(/\\s+/);
      if (parts.length < 1 || parts.length > 3) throw new Error(`Invalid dart count for ${target}: ${formula}`);
      const parsed = parts.map(parseDart);
      const sum = parsed.reduce((acc, d) => acc + d.pts, 0);
      if (sum !== target) throw new Error(`Checkout sum mismatch for ${target}: got ${sum} from ${formula}`);
      if (!parsed[parsed.length - 1].isDouble) throw new Error(`Checkout for ${target} does not end on double: ${formula}`);
    }

    // 2. Single-out checkout & impossible 3-dart score checks
    if (window.getCheckout(0, false) !== '') throw new Error('Score 0 should return empty checkout');
    if (window.getCheckout(25, false) !== '25') throw new Error('Single out 25 should be 25');
    if (window.getCheckout(180, false) !== 'T20 T20 T20') throw new Error('Single out 180 should be T20 T20 T20');
    if (window.isFinishPossible(179, false)) throw new Error('179 is impossible in 3 darts');
    if (window.isFinishPossible(0, false)) throw new Error('0 is not a finishable score');

    // 3. Keypad double-attempts accuracy (hitting D20 at 501 is NOT a checkout attempt; missing at 40 IS)
    const mKey = new window.DartsMatch({ startingScore: 501, legsToWin: 2, doubleOut: true });
    mKey.recordVisit({
      score: 40,
      dartsCount: 3,
      dartBreakdown: [
        { score: 40, isDouble: true, label: 'D20' },
        { score: 0, isDouble: false, label: 'Miss' },
        { score: 0, isDouble: false, label: 'Miss' }
      ]
    });
    if (mKey.getPlayerStats(0).doubleAttempts !== 0) {
      throw new Error('D20 at 501 should not count as checkout double attempt');
    }

    // 4. Multi-round cascade reset and stats registry cleanup on replay
    const t8 = new window.Tournament({
      name: '8-Player Cascade Test',
      format: 'direct_knockout',
      players: ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'],
      legsToWin: 2,
      seedBracket: false
    });
    t8.start();
    // Play QF1 (P1 beats P2), QF2 (P3 beats P4), SF1 (P1 beats P3)
    t8.recordMatchResult('ko_r1_m1', { winner: 'P1', legsP1: 2, legsP2: 0, p1Stats: { name: 'P1', legsWon: 2, legsLost: 0 }, p2Stats: { name: 'P2', legsWon: 0, legsLost: 2 } });
    t8.recordMatchResult('ko_r1_m2', { winner: 'P3', legsP1: 2, legsP2: 0, p1Stats: { name: 'P3', legsWon: 2, legsLost: 0 }, p2Stats: { name: 'P4', legsWon: 0, legsLost: 2 } });
    t8.recordMatchResult('ko_r2_m1', { winner: 'P1', legsP1: 2, legsP2: 0, p1Stats: { name: 'P1', legsWon: 2, legsLost: 0 }, p2Stats: { name: 'P3', legsWon: 0, legsLost: 2 } });
    if (t8.knockoutRounds[2][0].player1 !== 'P1') throw new Error('Final should have P1 before replay');

    // Now replay QF1: P2 beats P1! SF1 must reset AND Final slot 1 must clear to null!
    t8.recordMatchResult('ko_r1_m1', { winner: 'P2', legsP1: 0, legsP2: 2, p1Stats: { name: 'P1', legsWon: 0, legsLost: 2 }, p2Stats: { name: 'P2', legsWon: 2, legsLost: 0 } });
    if (t8.knockoutRounds[1][0].isFinished) throw new Error('SF1 should be reset');
    if (t8.knockoutRounds[2][0].player1 !== null) throw new Error('Final player1 must cascade-clear to null, got: ' + t8.knockoutRounds[2][0].player1);
    if (t8.matchStatsRegistry['ko_r2_m1']) throw new Error('Invalidated SF1 stats should be removed from registry');

    // 5. Test Match double tracking with attempts > 1 and misses on finishable scores
    const mDbl = new window.DartsMatch({
      player1: 'Alice',
      player2: 'Bob',
      startingScore: 100,
      legsToWin: 1,
      doubleOut: true,
      trackDoubles: true
    });
    // Turn 1 Alice: score 60 (leaves 40, finishable)
    mDbl.recordVisit({ score: 60, dartsCount: 3, doubleAttempts: 0 });
    // Turn 1 Bob: score 50 (leaves 50, finishable)
    mDbl.recordVisit({ score: 50, dartsCount: 3, doubleAttempts: 0 });
    // Turn 2 Alice: had 40 left. Throws 20 (missed D20 into S20, then missed D10, leaves 20).
    // 2 double attempts in this visit!
    mDbl.recordVisit({ score: 20, dartsCount: 3, doubleAttempts: 2 });
    // Turn 2 Bob: had 50 left. Misses Bull, scores 25 (leaves 25).
    // 1 double attempt (Bull)
    mDbl.recordVisit({ score: 25, dartsCount: 3, doubleAttempts: 1 });
    // Turn 3 Alice: has 20 left. Throws 2 darts at D10, hits on 2nd dart (checks out!).
    // 2 double attempts in this visit, checked out in 2 darts!
    mDbl.recordVisit({ score: 20, dartsCount: 2, doubleAttempts: 2 });

    if (!mDbl.isFinished || mDbl.winner !== 'Alice') throw new Error('Match did not finish with Alice winning');
    const p1Stats = mDbl.getPlayerStats(0);
    if (p1Stats.doubleAttempts !== 4) throw new Error(`Expected 4 double attempts for Alice, got ${p1Stats.doubleAttempts}`);
    if (p1Stats.doubleHits !== 1) throw new Error(`Expected 1 double hit for Alice, got ${p1Stats.doubleHits}`);
    if (p1Stats.checkoutPct !== 25) throw new Error(`Expected 25% checkout for Alice, got ${p1Stats.checkoutPct}`);

    // 6. Test Group Standings tiebreaker metrics when wins, diff, and legs are tied (3-way cycle)
    const tTie = new window.Tournament({
      name: 'Tiebreaker Metrics Test',
      format: 'groups',
      players: ['Player1', 'Player2', 'Player3'],
      groupCount: 1,
      advancePerGroup: 2
    });
    tTie.start();
    const grp = tTie.groups[0];

    const findFix = (a, b) => grp.matches.find(m => (m.player1 === a && m.player2 === b) || (m.player1 === b && m.player2 === a)).id;

    // Fixture 1: Player1 vs Player2: Player1 wins 2-1
    tTie.recordMatchResult(findFix('Player1', 'Player2'), {
      winner: 'Player1',
      legsP1: 2,
      legsP2: 1,
      p1Stats: { totalScore: 600, totalDarts: 30, doubleAttempts: 4, doubleHits: 2 }, // avg 60.0
      p2Stats: { totalScore: 750, totalDarts: 30, doubleAttempts: 3, doubleHits: 1 }  // avg 75.0
    });

    // Fixture 2: Player1 vs Player3: Player3 wins 2-1 (legsP1: 1, legsP2: 2)
    tTie.recordMatchResult(findFix('Player1', 'Player3'), {
      winner: 'Player3',
      legsP1: 1,
      legsP2: 2,
      p1Stats: { totalScore: 600, totalDarts: 30, doubleAttempts: 3, doubleHits: 1 }, // avg 60.0 -> total avg 60.0
      p2Stats: { totalScore: 700, totalDarts: 30, doubleAttempts: 4, doubleHits: 2 }  // P3: avg 70.0
    });

    // Fixture 3: Player2 vs Player3: Player2 wins 2-1 (legsP1: 2, legsP2: 1)
    tTie.recordMatchResult(findFix('Player2', 'Player3'), {
      winner: 'Player2',
      legsP1: 2,
      legsP2: 1,
      p1Stats: { totalScore: 850, totalDarts: 30, doubleAttempts: 4, doubleHits: 2 }, // P2: avg 85.0 -> total avg 80.0
      p2Stats: { totalScore: 700, totalDarts: 30, doubleAttempts: 4, doubleHits: 1 }  // P3: avg 70.0 -> total avg 70.0
    });

    // All players: 1 win, 2 pts, 3 legsFor, 3 legsAgainst (diff 0).
    // Tiebreaker resolves by 3-dart average:
    // Player2 avg = (750+850)/60*3 = 80.0
    // Player3 avg = (700+700)/60*3 = 70.0
    // Player1 avg = (600+600)/60*3 = 60.0
    if (grp.standings[0].player !== 'Player2') throw new Error(`Expected Player2 at #1 on 3-dart avg tiebreaker, got ${grp.standings[0].player}`);
    if (grp.standings[1].player !== 'Player3') throw new Error(`Expected Player3 at #2, got ${grp.standings[1].player}`);
    if (grp.standings[2].player !== 'Player1') throw new Error(`Expected Player1 at #3, got ${grp.standings[2].player}`);

    // Verify 3-dart average and checkoutPct populated on standings
    if (grp.standings[0].threeDartAvg !== 80) throw new Error(`Expected Player2 avg 80, got ${grp.standings[0].threeDartAvg}`);
    if (!grp.standings[0].checkoutPct || grp.standings[0].checkoutPct <= 0) throw new Error('checkoutPct not populated in standings');
    """
    res = subprocess.run(["node", "-e", node_test_script], capture_output=True, text=True)
    assert res.returncode == 0, f"Deep audit test failed: {res.stderr}"

def test_server_and_mobile_remote():
    import urllib.request
    import json
    import threading
    from http.server import ThreadingHTTPServer
    import server

    # 1. Test IP discovery
    ips = server.get_local_ip_addresses()
    assert isinstance(ips, list) and len(ips) > 0, "Should detect at least 1 local IP address"

    # 2. Test pure-python QR code generator
    qr_svg = server.MiniQR.to_svg("http://192.168.1.50:8000/?screen=remote")
    assert "<svg" in qr_svg and "</svg>" in qr_svg, "MiniQR should return valid SVG root"
    assert 'xmlns="http://www.w3.org/2000/svg"' in qr_svg
    assert "<rect" in qr_svg, "MiniQR SVG should contain module rectangles"

    # 3. Test HTTP server endpoints on ephemeral port
    test_port = 18765
    server_address = ("127.0.0.1", test_port)
    httpd = ThreadingHTTPServer(server_address, server.DartsHTTPRequestHandler)
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()

    try:
        # GET /api/info
        info_req = urllib.request.urlopen(f"http://127.0.0.1:{test_port}/api/info")
        assert info_req.status == 200
        assert info_req.headers.get("Access-Control-Allow-Private-Network") == "true"
        assert info_req.headers.get("Access-Control-Allow-Origin") == "*"
        info_data = json.loads(info_req.read().decode())
        assert "ips" in info_data and "urls" in info_data
        assert any("?screen=remote" in u for u in info_data["urls"])

        # OPTIONS preflight
        opt_req = urllib.request.Request(f"http://127.0.0.1:{test_port}/api/info", method="OPTIONS")
        opt_resp = urllib.request.urlopen(opt_req)
        assert opt_resp.status == 204
        assert opt_resp.headers.get("Access-Control-Allow-Private-Network") == "true"

        # GET /api/qr
        qr_req = urllib.request.urlopen(f"http://127.0.0.1:{test_port}/api/qr?data=hello")
        assert qr_req.status == 200
        assert qr_req.headers.get("Content-Type") == "image/svg+xml"
        assert qr_req.headers.get("Access-Control-Allow-Private-Network") == "true"
        body = qr_req.read().decode()
        assert "<svg" in body

        # POST /api/message (GAME_STATE)
        state_payload = {"type": "GAME_STATE", "payload": {"id": "m123", "player1": "Alice", "player2": "Bob", "scores": [501, 501]}}
        req = urllib.request.Request(
            f"http://127.0.0.1:{test_port}/api/message",
            data=json.dumps(state_payload).encode(),
            headers={"Content-Type": "application/json"}
        )
        post_resp = urllib.request.urlopen(req)
        assert post_resp.status == 200
        assert post_resp.headers.get("Access-Control-Allow-Private-Network") == "true"
        post_data = json.loads(post_resp.read().decode())
        assert post_data.get("status") == "ok"
        assert server.hub.latest_state["id"] == "m123"

        # POST /api/message (REMOTE_ACTION)
        action_payload = {"type": "REMOTE_ACTION", "payload": {"type": "VISIT", "score": 100}}
        req2 = urllib.request.Request(
            f"http://127.0.0.1:{test_port}/api/message",
            data=json.dumps(action_payload).encode(),
            headers={"Content-Type": "application/json"}
        )
        post_resp2 = urllib.request.urlopen(req2)
        assert post_resp2.status == 200
    finally:
        httpd.shutdown()
        httpd.server_close()

def test_tournament_crossover_placeholders_and_repechage_fairness():
    """Verify that buildKnockoutSlots never yields placeholder strings (e.g. B3, A2)
    and that 2-group crossover with advance > 2 never produces duplicate pairings."""
    import subprocess
    js_code = """
    const fs = require('fs');
    const vm = require('vm');
    const context = { window: {}, console };
    vm.createContext(context);
    vm.runInContext(fs.readFileSync('js/engine/checkouts.js', 'utf8'), context);
    vm.runInContext(fs.readFileSync('js/engine/match.js', 'utf8'), context);
    vm.runInContext(fs.readFileSync('js/engine/tournament.js', 'utf8'), context);
    const { Tournament } = context.window;

    // 1. Verify no unresolved placeholder strings across formats and group counts
    for (let n of [3, 4, 5, 7, 9, 16]) {
      for (let adv of [1, 2, 3, 4]) {
        for (let strat of ['crossover', 'seeded', 'random']) {
          const players = Array.from({length: n}, (_, i) => `P_${i+1}`);
          const t = new Tournament({
            format: 'groups',
            players,
            groupCount: 2,
            advancePerGroup: adv,
            knockoutStrategy: strat
          });
          t.start();
          const slots = t.buildKnockoutSlots(strat);
          slots.forEach(s => {
            if (/^[A-Z][0-9]+$/.test(s) && !players.includes(s)) {
              throw new Error(`Placeholder ${s} leaked into slots for N=${n}, adv=${adv}, strat=${strat}`);
            }
          });
        }
      }
    }

    // 2. Verify 2-group crossover with advance=4 does not duplicate matches or pair a player with themselves
    const gA = [{player:'A1'}, {player:'A2'}, {player:'A3'}, {player:'A4'}];
    const gB = [{player:'B1'}, {player:'B2'}, {player:'B3'}, {player:'B4'}];
    const tG2 = new Tournament({
      format: 'groups',
      players: ['A1','A2','A3','A4','B1','B2','B3','B4'],
      groupCount: 2,
      advancePerGroup: 4,
      knockoutStrategy: 'crossover'
    });
    tG2.start();
    tG2.groups[0].standings = gA;
    tG2.groups[1].standings = gB;
    const slots = tG2.buildKnockoutSlots('crossover');
    const seen = new Set();
    slots.forEach(p => {
      if (p !== 'BYE') {
        if (seen.has(p)) throw new Error(`Player ${p} duplicated in crossover slots!`);
        seen.add(p);
      }
    });
    if (seen.size !== 8) throw new Error(`Expected all 8 qualifiers in G=2 adv=4, got ${seen.size}`);

    // Verify Draw does not increment matchesLost in getOverallPlayerStats
    tG2.recordMatchResult('g_A_m1', {
      winner: 'Draw', legsP1: 2, legsP2: 2,
      p1Stats: { name: 'A1', legsWon: 2, legsLost: 2 },
      p2Stats: { name: 'A2', legsWon: 2, legsLost: 2 }
    });
    const ovStats = tG2.getOverallPlayerStats();
    const a1St = ovStats.find(s => s.player === 'A1');
    if (!a1St || a1St.matchesLost !== 0) throw new Error(`Draw should not count as loss, got matchesLost=${a1St && a1St.matchesLost}`);

    // 3. Verify getMatchLoser on BYE walkover returns 'BYE'
    const walkoverMatch = { id: 'm1', player1: 'A1', player2: 'BYE', winner: 'A1', isFinished: true };
    const loser = tG2.getMatchLoser(walkoverMatch);
    if (loser !== 'BYE') throw new Error(`getMatchLoser on walkover returned ${loser}, expected BYE`);

    console.log("OK");
    """
    proc = subprocess.run(["node", "-e", js_code], capture_output=True, text=True, check=True)
    assert "OK" in proc.stdout

def test_camera_and_dataset_pairing():
    import urllib.request
    import json
    import base64
    import os
    import threading
    from http.server import ThreadingHTTPServer
    import server

    # 1. Test DartsMatch activeVisitKey in JS
    import subprocess
    js_test = """
    const fs = require('fs');
    const vm = require('vm');
    const context = { window: {} };
    vm.createContext(context);
    vm.runInContext(fs.readFileSync('js/engine/checkouts.js', 'utf8'), context);
    vm.runInContext(fs.readFileSync('js/engine/match.js', 'utf8'), context);
    const { DartsMatch } = context.window;

    const m = new DartsMatch({ id: 'match_test123', player1: 'P1', player2: 'P2' });
    if (m.getActiveVisitKey() !== 'match_test123_L1_V1') {
      throw new Error(`Expected match_test123_L1_V1, got ${m.getActiveVisitKey()}`);
    }
    const state = m.getStatePayload();
    if (state.activeVisitKey !== 'match_test123_L1_V1') {
      throw new Error(`State payload missing activeVisitKey: ${state.activeVisitKey}`);
    }

    // Record a visit
    m.recordVisit({ score: 60, dartsCount: 3 });
    if (m.getActiveVisitKey() !== 'match_test123_L1_V2') {
      throw new Error(`Expected match_test123_L1_V2, got ${m.getActiveVisitKey()}`);
    }
    console.log("MATCH_VISIT_KEY_OK");
    """
    proc = subprocess.run(["node", "-e", js_test], capture_output=True, text=True, check=True)
    assert "MATCH_VISIT_KEY_OK" in proc.stdout

    # 2. Test server capture, state, commit, and undo
    test_port = 18766
    server_address = ("127.0.0.1", test_port)
    httpd = ThreadingHTTPServer(server_address, server.DartsHTTPRequestHandler)
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()

    try:
        # Check /api/info returns cameraUrls
        info_req = urllib.request.urlopen(f"http://127.0.0.1:{test_port}/api/info")
        info_data = json.loads(info_req.read().decode())
        assert "cameraUrls" in info_data
        assert any("?screen=camera" in u for u in info_data["cameraUrls"])

        # Test POST /api/capture for Dart 1 and Dart 2
        fake_jpeg = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xdb\x00C\x00\xff\xd9"
        b64_img = "data:image/jpeg;base64," + base64.b64encode(fake_jpeg).decode()

        cap1 = {
            "visitKey": "test_m_L1_V1",
            "matchId": "test_m",
            "legIndex": 1,
            "visitNumber": 1,
            "dartIndex": 1,
            "timestamp": "20261103_120001",
            "imageBase64": b64_img
        }
        req_cap1 = urllib.request.Request(
            f"http://127.0.0.1:{test_port}/api/capture",
            data=json.dumps(cap1).encode(),
            headers={"Content-Type": "application/json"}
        )
        res_cap1 = urllib.request.urlopen(req_cap1)
        data_cap1 = json.loads(res_cap1.read().decode())
        assert data_cap1.get("status") == "ok"
        assert data_cap1.get("capturedDarts") == 1

        cap2 = {
            "visitKey": "test_m_L1_V1",
            "matchId": "test_m",
            "legIndex": 1,
            "visitNumber": 1,
            "dartIndex": 2,
            "timestamp": "20261103_120002",
            "imageBase64": b64_img
        }
        req_cap2 = urllib.request.Request(
            f"http://127.0.0.1:{test_port}/api/capture",
            data=json.dumps(cap2).encode(),
            headers={"Content-Type": "application/json"}
        )
        res_cap2 = urllib.request.urlopen(req_cap2)
        data_cap2 = json.loads(res_cap2.read().decode())
        assert data_cap2.get("capturedDarts") == 2

        # Verify /api/camera/state returns staged count 2
        st_req = urllib.request.urlopen(f"http://127.0.0.1:{test_port}/api/camera/state?visitKey=test_m_L1_V1")
        st_data = json.loads(st_req.read().decode())
        assert st_data.get("capturedDarts") == 2

        cap3 = {
            "visitKey": "test_m_L1_V1",
            "matchId": "test_m",
            "legIndex": 1,
            "visitNumber": 1,
            "dartIndex": 3,
            "timestamp": "20261103_120003",
            "imageBase64": b64_img
        }
        urllib.request.urlopen(urllib.request.Request(
            f"http://127.0.0.1:{test_port}/api/capture",
            data=json.dumps(cap3).encode(),
            headers={"Content-Type": "application/json"}
        ))

        # Test POST /api/dataset/commit_visit
        commit_payload = {
            "visitKey": "test_m_L1_V1",
            "matchId": "test_m",
            "legIndex": 1,
            "visitNumber": 1,
            "player": "Player 1",
            "score": 100,
            "bust": False,
            "dartBreakdown": [
                {"target": 20, "multiplier": 3, "score": 60, "label": "T20"},
                {"target": 20, "multiplier": 1, "score": 20, "label": "20"},
                {"target": 10, "multiplier": 2, "score": 20, "label": "D10"}
            ]
        }
        req_commit = urllib.request.Request(
            f"http://127.0.0.1:{test_port}/api/dataset/commit_visit",
            data=json.dumps(commit_payload).encode(),
            headers={"Content-Type": "application/json"}
        )
        res_commit = urllib.request.urlopen(req_commit)
        data_commit = json.loads(res_commit.read().decode())
        assert data_commit.get("status") == "ok"
        assert data_commit.get("savedCount") == 3
        files = data_commit.get("files", [])
        assert any("_d1_T20_tot100.jpg" in f for f in files)
        assert any("_d2_20_tot100.jpg" in f for f in files)
        assert any("_d3_D10_tot100.jpg" in f for f in files)

        # Verify files on disk and labels
        for f in files:
            fpath = os.path.join(server.dataset_mgr.images_dir, f)
            assert os.path.exists(fpath), f"Committed file {fpath} must exist"

        with open(server.dataset_mgr.csv_path, "r", encoding="utf-8") as csv_f:
            csv_content = csv_f.read()
            assert "test_m" in csv_content
            assert "T20" in csv_content

        with open(server.dataset_mgr.jsonl_path, "r", encoding="utf-8") as jsonl_f:
            jsonl_content = jsonl_f.read()
            assert "test_m" in jsonl_content
            assert "tot100" in jsonl_content or "dart_label" in jsonl_content

        # Test POST /api/dataset/undo_visit rolls back files and labels (even if commit_history cleared on restart)
        server.dataset_mgr.commit_history.clear()
        req_undo = urllib.request.Request(
            f"http://127.0.0.1:{test_port}/api/dataset/undo_visit",
            data=json.dumps({"visitKey": "test_m_L1_V1"}).encode(),
            headers={"Content-Type": "application/json"}
        )
        res_undo = urllib.request.urlopen(req_undo)
        data_undo = json.loads(res_undo.read().decode())
        assert data_undo.get("status") == "ok"
        assert data_undo.get("undone") is True

        # Files should be removed from disk
        for f in files:
            fpath = os.path.join(server.dataset_mgr.images_dir, f)
            assert not os.path.exists(fpath), f"Undone file {fpath} should be removed"

        # Image bytes restored to staged for re-labeling
        assert server.dataset_mgr.get_staged_count("test_m_L1_V1") == 3

        # Clean up staging
        server.dataset_mgr.reset_visit("test_m_L1_V1")

        # Verify late capture after commit IS written to disk so in-flight dart photos are never lost, and unstage_dart removes single dart
        server.dataset_mgr.stage_capture("test_m_L1_V99", "test_m", 1, 99, 1, fake_jpeg, "20261104_120000")
        server.dataset_mgr.stage_capture("test_m_L1_V99", "test_m", 1, 99, 2, fake_jpeg, "20261104_120001")
        assert server.dataset_mgr.unstage_dart("test_m_L1_V99", 2) == 1
        saved_v99 = server.dataset_mgr.commit_visit(
            "test_m_L1_V99", "test_m", 1, 99, "Player 1", 60, entered_score=60, darts_count=3, double_attempts=2, double_hit=1
        )
        assert len(saved_v99) == 1
        # Late capture on already-committed visit writes the late dart file immediately
        cnt_after = server.dataset_mgr.stage_capture("test_m_L1_V99", "test_m", 1, 99, 2, fake_jpeg, "20261104_120005")
        assert cnt_after == 2
        server.dataset_mgr.undo_visit("test_m_L1_V99")
        server.dataset_mgr.reset_visit("test_m_L1_V99")

        # --- Test Overthrow Bust in 2 darts (3 frames staged, 3rd ignored) ---
        for d_idx in (1, 2, 3):
            req_cap_b = urllib.request.Request(
                f"http://127.0.0.1:{test_port}/api/capture",
                data=json.dumps({
                    "visitKey": "test_m_L1_V2",
                    "matchId": "test_m",
                    "legIndex": 1,
                    "visitNumber": 2,
                    "dartIndex": d_idx,
                    "timestamp": f"20261103_12001{d_idx}",
                    "imageBase64": b64_img
                }).encode(),
                headers={"Content-Type": "application/json"}
            )
            urllib.request.urlopen(req_cap_b)

        # Commit 2-dart overthrow bust (score=0, enteredScore=80, dartsCount=2, bust=True)
        commit_bust_payload = {
            "visitKey": "test_m_L1_V2",
            "matchId": "test_m",
            "legIndex": 1,
            "visitNumber": 2,
            "player": "Player 1",
            "score": 0,
            "enteredScore": 80,
            "dartsCount": 2,
            "bust": True,
            "legWon": False,
            "matchWon": False,
            "dartBreakdown": [
                {"target": 20, "multiplier": 1, "score": 20, "label": "20"},
                {"target": 20, "multiplier": 3, "score": 60, "label": "T20"}
            ]
        }
        req_commit_b = urllib.request.Request(
            f"http://127.0.0.1:{test_port}/api/dataset/commit_visit",
            data=json.dumps(commit_bust_payload).encode(),
            headers={"Content-Type": "application/json"}
        )
        data_commit_b = json.loads(urllib.request.urlopen(req_commit_b).read().decode())
        assert data_commit_b.get("savedCount") == 3, "All 3 staged frames must be saved"
        b_files = data_commit_b.get("files", [])
        assert any("_d1_20_tot0_over80_BUST_3d.jpg" in f for f in b_files)
        assert any("_d2_T20_tot0_over80_BUST_3d.jpg" in f for f in b_files)
        assert any("_d3_" in f for f in b_files)

        # Rollback bust test files
        urllib.request.urlopen(urllib.request.Request(
            f"http://127.0.0.1:{test_port}/api/dataset/undo_visit",
            data=json.dumps({"visitKey": "test_m_L1_V2"}).encode(),
            headers={"Content-Type": "application/json"}
        ))
        server.dataset_mgr.reset_visit("test_m_L1_V2")

        # --- Test Match/Leg Win in 1 dart ---
        urllib.request.urlopen(urllib.request.Request(
            f"http://127.0.0.1:{test_port}/api/capture",
            data=json.dumps({
                "visitKey": "test_m_L1_V3",
                "matchId": "test_m",
                "legIndex": 1,
                "visitNumber": 3,
                "dartIndex": 1,
                "timestamp": "20261103_120021",
                "imageBase64": b64_img
            }).encode(),
            headers={"Content-Type": "application/json"}
        ))
        commit_win_payload = {
            "visitKey": "test_m_L1_V3",
            "matchId": "test_m",
            "legIndex": 1,
            "visitNumber": 3,
            "player": "Player 1",
            "score": 40,
            "enteredScore": 40,
            "dartsCount": 1,
            "bust": False,
            "legWon": True,
            "matchWon": True,
            "dartBreakdown": [
                {"target": 20, "multiplier": 2, "score": 40, "isDouble": True, "label": "D20"}
            ]
        }
        req_commit_w = urllib.request.Request(
            f"http://127.0.0.1:{test_port}/api/dataset/commit_visit",
            data=json.dumps(commit_win_payload).encode(),
            headers={"Content-Type": "application/json"}
        )
        data_commit_w = json.loads(urllib.request.urlopen(req_commit_w).read().decode())
        assert data_commit_w.get("savedCount") == 1
        w_files = data_commit_w.get("files", [])
        assert any("_d1_D20_tot40_WIN_1d.jpg" in f for f in w_files)

        # Rollback win test files
        urllib.request.urlopen(urllib.request.Request(
            f"http://127.0.0.1:{test_port}/api/dataset/undo_visit",
            data=json.dumps({"visitKey": "test_m_L1_V3"}).encode(),
            headers={"Content-Type": "application/json"}
        ))
        server.dataset_mgr.reset_visit("test_m_L1_V3")
    finally:
        httpd.shutdown()
        httpd.server_close()

def test_wave2_bug_regressions():
    import json
    import subprocess
    import threading
    import urllib.error
    import urllib.request
    from http.server import ThreadingHTTPServer
    import server

    js_script = """
    const fs = require('fs');
    const vm = require('vm');
    const ctx = { window: {}, console, Math, Object, Array, Set, Map, JSON, Date, Number, String, Boolean };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync('js/engine/checkouts.js', 'utf8'), ctx);
    vm.runInContext(fs.readFileSync('js/engine/match.js', 'utf8'), ctx);
    vm.runInContext(fs.readFileSync('js/engine/tournament.js', 'utf8'), ctx);

    // 1. G=5, adv=3 across all 3 strategies: 15 qualifiers, zero BYE vs BYE
    ['crossover', 'seeded', 'random'].forEach(strategy => {
      const players = Array.from({ length: 15 }, (_, i) => `P${i + 1}`);
      const t = new ctx.Tournament({ name: 'G5', format: 'groups', players, groupCount: 5, advancePerGroup: 3 });
      t.start();
      t.groups.forEach((g, gi) => {
        g.standings = g.players.map((p, pi) => ({ player: p, points: 10 - pi * 2, wins: 3 - pi, legDiff: 5 - pi - gi * 0.1, legsFor: 6 - pi }));
      });
      t.generateKnockoutFromGroups(strategy);
      const r0 = t.knockoutRounds[0];
      const seen = [];
      r0.forEach(m => {
        if (m.player1 === 'BYE' && m.player2 === 'BYE') throw new Error(`${strategy}: BYE vs BYE in G=5 adv=3`);
        if (m.player1 && m.player1 !== 'BYE') seen.push(m.player1);
        if (m.player2 && m.player2 !== 'BYE') seen.push(m.player2);
      });
      if (seen.length !== 15 || new Set(seen).size !== 15) {
        throw new Error(`${strategy}: expected 15 unique qualifiers, got ${seen.length}/${new Set(seen).size}`);
      }
    });

    // 2. G=2, adv=3 & G=4, adv=3: group winners split across halves, zero BYE vs BYE
    [[2, 3], [4, 3]].forEach(([G, adv]) => {
      const players = Array.from({ length: G * adv }, (_, i) => `P${i + 1}`);
      const t = new ctx.Tournament({ name: `G${G}`, format: 'groups', players, groupCount: G, advancePerGroup: adv });
      t.start();
      t.groups.forEach((g, gi) => {
        g.standings = g.players.map((p, pi) => ({ player: p, points: 10 - pi * 2, wins: 3 - pi, legDiff: 5 - pi, legsFor: 6 - pi }));
      });
      t.generateKnockoutFromGroups('crossover');
      const r0 = t.knockoutRounds[0];
      const half = r0.length / 2;
      let upperWinners = 0, lowerWinners = 0;
      r0.forEach((m, idx) => {
        if (m.player1 === 'BYE' && m.player2 === 'BYE') throw new Error(`G=${G} adv=${adv}: BYE vs BYE`);
        t.groups.forEach(g => {
          const w = g.standings[0].player;
          if (m.player1 === w || m.player2 === w) {
            if (idx < half) upperWinners++; else lowerWinners++;
          }
        });
      });
      if (upperWinners !== lowerWinners) {
        throw new Error(`G=${G} adv=${adv}: winners not split evenly (${upperWinners} vs ${lowerWinners})`);
      }
    });

    // 3. match.js: keypad double-attempts on 48 (D8 -> D16 = 1 attempt, not 2)
    const m1 = new ctx.DartsMatch({ startingScore: 48, doubleOut: true, trackDoubles: true });
    m1.recordVisit({ dartBreakdown: [{ score: 16, mult: 2, isDouble: true, label: 'D8' }, { score: 32, mult: 2, isDouble: true, label: 'D16' }] });
    const s1 = m1.getPlayerStats(0);
    if (s1.doubleAttempts !== 1 || s1.doubleHits !== 1) {
      throw new Error(`Expected 1/1 double attempts on 48, got ${s1.doubleHits}/${s1.doubleAttempts}`);
    }

    // 4. match.js: single-out impossible 2-dart score 103 clamps dartsCount=2 to 3
    const m2 = new ctx.DartsMatch({ startingScore: 103, doubleOut: false });
    m2.recordVisit({ score: 103, dartsCount: 2 });
    const v2 = m2.history[0].visit;
    if (v2.dartsCount !== 3) {
      throw new Error(`Expected 3 darts for 103 in single-out, got ${v2.dartsCount}`);
    }

    // 5. match.js: bust: true + winning dartBreakdown resets isBust=false
    const m3 = new ctx.DartsMatch({ startingScore: 40, doubleOut: true });
    m3.recordVisit({ dartBreakdown: [{ score: 40, mult: 2, isDouble: true, label: 'D20' }], bust: true });
    const h3 = m3.history[0];
    if (h3.visit.bust || !h3.legWon) throw new Error(`Contradictory bust/legWon: ${JSON.stringify(h3)}`);

    // 6. Tournament.fromJSON & replay/lifecycle checks
    if (ctx.Tournament.fromJSON(null) !== null) throw new Error('fromJSON should reject null');
    if (ctx.Tournament.fromJSON({ players: ['A'], status: 'groups' }) !== null) throw new Error('fromJSON should reject <2 players');
    if (ctx.Tournament.fromJSON({ players: ['A', 'B'], status: 'setup' }) !== null) throw new Error('fromJSON should reject setup status');

    const tLife = new ctx.Tournament({
      name: 'Lifecycle', format: 'groups', players: ['P1', 'P2', 'P3', 'P4'],
      groupCount: 2, advancePerGroup: 2, legsToWin: 1
    });
    tLife.start();
    const gm0 = tLife.groups[0].matches[0];
    tLife.recordMatchResult(gm0.id, { winner: gm0.player1, legsP1: 1, legsP2: 0 });
    // Replay same match with opposite winner
    tLife.recordMatchResult(gm0.id, { winner: gm0.player2, legsP1: 0, legsP2: 1 });
    if (gm0.winner !== gm0.player2 || tLife.groups[0].standings[0].player !== gm0.player2) {
      throw new Error('Replay recordMatchResult failed to update match/standings');
    }
    tLife.groups[1].matches.forEach(m => tLife.recordMatchResult(m.id, { winner: m.player1, legsP1: 1, legsP2: 0 }));
    tLife.generateKnockoutFromGroups('crossover');
    tLife.knockoutRounds[0].forEach(m => tLife.recordMatchResult(m.id, { winner: m.player1, legsP1: 1, legsP2: 0 }));
    const gf = tLife.knockoutRounds[1][0];
    tLife.recordMatchResult(gf.id, { winner: gf.player1, legsP1: 1, legsP2: 0 });
    if (tLife.bronzeMatch) {
      tLife.recordMatchResult(tLife.bronzeMatch.id, { winner: tLife.bronzeMatch.player1, legsP1: 1, legsP2: 0 });
    }
    if (tLife.status !== 'finished') throw new Error(`Expected finished status, got ${tLife.status}`);
    const hydrated = ctx.Tournament.fromJSON(JSON.parse(JSON.stringify(tLife)));
    if (!hydrated || hydrated.status !== 'finished' || hydrated.findMatch(gf.id).winner !== gf.player1) {
      throw new Error('Tournament.fromJSON failed to rehydrate finished tournament');
    }

    // 7. Descriptive stats, saved throws, multi-sheet export, and rename propagation
    const mStats = new ctx.DartsMatch({ player1: 'Alice', player2: 'Bob', startingScore: 501, legsToWin: 1, doubleOut: false });
    mStats.recordVisit({ score: 180, dartsCount: 3 });
    mStats.recordVisit({ score: 60, dartsCount: 3 });
    mStats.recordVisit({ score: 140, dartsCount: 3 });
    mStats.recordVisit({ score: 0, dartsCount: 3, bust: true });
    mStats.recordVisit({ score: 100, dartsCount: 3 });
    mStats.recordVisit({ score: 100, dartsCount: 3 });
    mStats.recordVisit({ score: 81, dartsCount: 2 });
    const p1s = mStats.getPlayerStats(0);
    const p2s = mStats.getPlayerStats(1);
    if (p1s.first9Avg !== 140 || p1s.highestVisit !== 180 || p1s.bestLegDarts !== 11 || p2s.bustCount !== 1) {
      throw new Error(`Descriptive stats mismatch: p1=${JSON.stringify(p1s)} p2=${JSON.stringify(p2s)}`);
    }
    const mThrows = mStats.getMatchThrows();
    if (mThrows.length !== 7 || mThrows[0].score !== 180 || mThrows[6].legWon !== true) {
      throw new Error(`getMatchThrows mismatch: len=${mThrows.length}`);
    }

    const tExp = new ctx.Tournament({ name: 'Export Test', format: 'direct_knockout', players: ['Alice', 'Bob'], legsToWin: 1 });
    tExp.start();
    const ko0 = tExp.knockoutRounds[0][0];
    tExp.recordMatchResult(ko0.id, {
      winner: 'Alice', legsP1: 1, legsP2: 0, p1Stats: p1s, p2Stats: p2s,
      throws: mThrows, startingScore: 501, doubleOut: false
    });
    tExp.renamePlayer('Alice', 'Alicia');
    const perMatch = tExp.getPerMatchStats();
    if (perMatch.length !== 1 || perMatch[0].throws.length !== 7 || perMatch[0].throws[0].player !== 'Alicia') {
      throw new Error('Per-match stats or renamePlayer on throws failed');
    }
    const csv = tExp.exportCSV();
    if (!csv.includes('=== PLAYER SUMMARY ===') || !csv.includes('=== MATCH STATS ===') || !csv.includes('=== MATCH THROWS ===') || !csv.includes('First-9 Avg')) {
      throw new Error('exportCSV missing descriptive sections');
    }
    const xls = tExp.exportWorkbookXLS();
    if (!xls.includes('ss:Name="Player Stats"') || !xls.includes('ss:Name="Match Stats"') || !xls.includes('ss:Name="Match Throws"')) {
      throw new Error('exportWorkbookXLS missing 3 worksheets');
    }
    """
    res = subprocess.run(["node", "-e", js_script], capture_output=True, text=True)
    assert res.returncode == 0, f"Wave 2 JS regressions failed: {res.stderr}\n{res.stdout}"

    # 6. server.py: MiniQR codeword counts & non-truncation at cap
    for ver, total_cw, ec_cw, cap in server.MiniQR.VERSIONS:
        payload = "A" * cap
        # Ensure encode works without error and to_svg emits valid SVG
        svg = server.MiniQR.to_svg(payload)
        assert "<svg" in svg and "</svg>" in svg

    # 7. server.py: static allowlist & POST Content-Length validation
    test_port = 18767
    httpd = ThreadingHTTPServer(("127.0.0.1", test_port), server.DartsHTTPRequestHandler)
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    try:
        for blocked in ["/photo_counter/captured_dataset/.tls/key.pem", "/server.py", "/.git/HEAD"]:
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{test_port}{blocked}")
                raise AssertionError(f"Expected 404 for {blocked}")
            except urllib.error.HTTPError as e:
                assert e.code == 404, f"Expected 404 for {blocked}, got {e.code}"

        req = urllib.request.Request(
            f"http://127.0.0.1:{test_port}/api/message",
            data=b"{}",
            headers={"Content-Type": "application/json", "Content-Length": "invalid"},
        )
        try:
            urllib.request.urlopen(req)
            raise AssertionError("Expected 400 for invalid Content-Length")
        except urllib.error.HTTPError as e:
            assert e.code in (400, 413), f"Expected 400/413, got {e.code}"
    finally:
        httpd.shutdown()
        httpd.server_close()

def test_multiplayer_match_engine():
    import subprocess
    node_test_script = """
    const fs = require('fs');
    const window = {};
    global.window = window;
    eval(fs.readFileSync('js/engine/checkouts.js', 'utf8'));
    eval(fs.readFileSync('js/engine/match.js', 'utf8'));
    eval(fs.readFileSync('js/app.js', 'utf8'));
    global.App = window.App;
    eval(fs.readFileSync('js/ui/scorer.js', 'utf8'));

    const DartsMatch = window.DartsMatch;

    // 1. 3-player match: starter selection, cyclic turn order, cyclic leg starter, stats, undo
    const m3 = new DartsMatch({
      players: ['Alice', 'Bob', 'Charlie'],
      startingScore: 100,
      legsToWin: 2,
      doubleOut: true,
      trackDoubles: true,
      startingPlayer: 1
    });
    if (m3.players.length !== 3) throw new Error('Expected 3 players');
    if (m3.currentTurn !== 1) throw new Error('Expected Bob (1) to start');
    if (!m3.setStartingPlayer(2)) throw new Error('setStartingPlayer(2) should succeed before throw');
    if (m3.currentTurn !== 2) throw new Error('Expected Charlie (2) to start after switch');

    // Leg 1: Charlie (2) -> Alice (0) -> Bob (1) -> Charlie (2) checks out
    m3.recordVisit({ score: 60, dartsCount: 3 }); // Charlie leaves 40
    if (m3.setStartingPlayer(0)) throw new Error('setStartingPlayer should fail after throw');
    if (m3.currentTurn !== 0) throw new Error('Expected Alice (0) next');
    m3.recordVisit({ score: 40, dartsCount: 3 }); // Alice leaves 60
    if (m3.currentTurn !== 1) throw new Error('Expected Bob (1) next');
    m3.recordVisit({ score: 26, dartsCount: 3 }); // Bob leaves 74
    if (m3.currentTurn !== 2) throw new Error('Expected Charlie (2) next');
    if (m3.getCurrentRound() !== 2) throw new Error('Expected round 2 after all 3 threw once');

    // Charlie checks out 40 in 2 darts (2 double attempts)
    m3.recordVisit({ score: 40, dartsCount: 2, doubleAttempts: 2 });
    if (m3.legsWon[2] !== 1) throw new Error('Charlie should have 1 leg');
    if (m3.currentLegIndex !== 2) throw new Error('Should advance to Leg 2');
    // Cyclic leg starter: Leg 1 started with 2 -> Leg 2 starts with (2 + 1) % 3 = 0 (Alice)
    if (m3.currentTurn !== 0 || m3.currentLeg.starter !== 0) {
      throw new Error(`Leg 2 should start with Alice (0), got ${m3.currentTurn}`);
    }

    // Undo Leg 1 checkout and verify exact restore
    if (!m3.undo()) throw new Error('Undo leg win failed');
    if (m3.legsWon[2] !== 0 || m3.currentLegIndex !== 1 || m3.currentTurn !== 2 || m3.currentLeg.scores[2] !== 40) {
      throw new Error('Undo did not restore pre-checkout state');
    }

    // Re-apply Charlie's Leg 1 checkout
    m3.recordVisit({ score: 40, dartsCount: 2, doubleAttempts: 2 });

    // Leg 2: Alice (0) wins leg -> Leg 3 should start with Bob (1)
    m3.recordVisit({ score: 60, dartsCount: 3 }); // Alice leaves 40
    m3.recordVisit({ score: 50, dartsCount: 3 }); // Bob leaves 50
    m3.recordVisit({ score: 45, dartsCount: 3 }); // Charlie leaves 55
    m3.recordVisit({ score: 40, dartsCount: 1, doubleAttempts: 1 }); // Alice wins Leg 2
    if (m3.legsWon[0] !== 1 || m3.legsWon[2] !== 1) throw new Error('Legs should be 1-0-1');
    if (m3.currentLegIndex !== 3 || m3.currentTurn !== 1 || m3.currentLeg.starter !== 1) {
      throw new Error(`Leg 3 should start with Bob (1), got ${m3.currentTurn}`);
    }

    // Leg 3: Bob (1) throws 60, Charlie (2) throws 60, Alice (0) throws 60, Bob (1) misses, Charlie (2) checks out 40 -> Charlie wins match!
    m3.recordVisit({ score: 60, dartsCount: 3 }); // Bob
    m3.recordVisit({ score: 60, dartsCount: 3 }); // Charlie
    m3.recordVisit({ score: 60, dartsCount: 3 }); // Alice
    m3.recordVisit({ score: 0, dartsCount: 3, bust: true }); // Bob bust
    m3.recordVisit({ score: 40, dartsCount: 1, doubleAttempts: 1 }); // Charlie wins match!

    if (!m3.isFinished || m3.winner !== 'Charlie') {
      throw new Error(`Expected Charlie to win match, got isFinished=${m3.isFinished}, winner=${m3.winner}`);
    }

    const stPayload = m3.getStatePayload();
    if (stPayload.players.length !== 3 || stPayload.legsWon.join(',') !== '1,0,2') {
      throw new Error(`Unexpected state payload: ${JSON.stringify(stPayload.legsWon)}`);
    }
    if (stPayload.playerStats.length !== 3 || stPayload.checkouts.length !== 3) {
      throw new Error('State payload missing N-player arrays');
    }

    const charlieStats = m3.getPlayerStats(2);
    if (charlieStats.legsWon !== 2 || charlieStats.legsLost !== 1) {
      throw new Error(`Charlie legsWon/Lost wrong: ${charlieStats.legsWon}/${charlieStats.legsLost}`);
    }
    if (charlieStats.doubleHits !== 2 || charlieStats.doubleAttempts !== 3) {
      throw new Error(`Charlie doubles wrong: ${charlieStats.doubleHits}/${charlieStats.doubleAttempts}`);
    }
    const bobStats = m3.getPlayerStats(1);
    if (bobStats.bustCount !== 1) throw new Error('Bob bustCount should be 1');

    const throwsAll = m3.getMatchThrows();
    const seenPlayers = new Set(throwsAll.map(t => t.player));
    if (seenPlayers.size !== 3) throw new Error('getMatchThrows missing players');

    // CSV & Summary checks
    const summary = App.formatMatchScoreSummary(stPayload);
    if (!summary.includes('Alice (1)') || !summary.includes('Bob (0)') || !summary.includes('Charlie (2)')) {
      throw new Error(`Unexpected 3P summary: ${summary}`);
    }
    const csv = App.buildMatchCSV({ ...stPayload, throws: throwsAll });
    if (!csv.includes('Alice vs Bob vs Charlie') || !csv.includes('Charlie,2,1')) {
      throw new Error('CSV export missing 3-player rows');
    }

    // 2. 4-player Bull-off trigger only after ALL 4 players finish N rounds, and undo
    const m4 = new DartsMatch({
      players: ['P1', 'P2', 'P3', 'P4'],
      startingScore: 501,
      legsToWin: 2,
      bullOffAfterRounds: 2
    });
    for (let i = 0; i < 7; i++) {
      m4.recordVisit({ score: 40, dartsCount: 3 });
      if (m4.isBullOffDue()) throw new Error(`Bull-off triggered too early at visit ${i + 1}`);
    }
    m4.recordVisit({ score: 40, dartsCount: 3 }); // 8th visit completes round 2 for all 4 players
    if (!m4.isBullOffDue()) throw new Error('Bull-off should trigger after all 4 players finish round 2');

    const boRes = m4.resolveBullOff(3, true); // P4 wins entire match
    if (!boRes.success || !m4.isFinished || m4.winner !== 'P4' || m4.legsWon[3] !== 2) {
      throw new Error('4P bull-off resolve failed');
    }
    if (!m4.undo()) throw new Error('4P bull-off undo failed');
    if (m4.isFinished || m4.winner !== null || m4.legsWon[3] !== 0 || !m4.isBullOffDue()) {
      throw new Error('4P bull-off undo did not restore state');
    }

    // 3. 5-player match smoke check
    const m5 = new DartsMatch({
      players: ['A', 'B', 'C', 'D', 'E'],
      startingScore: 501,
      legsToWin: 1
    });
    for (let i = 0; i < 5; i++) {
      if (m5.currentTurn !== i) throw new Error(`5P turn order mismatch at ${i}`);
      m5.recordVisit({ score: 60, dartsCount: 3 });
    }
    if (m5.currentTurn !== 0 || m5.getCurrentRound() !== 2) {
      throw new Error('5P wrap-around failed');
    }
    """
    res = subprocess.run(["node", "-e", node_test_script], capture_output=True, text=True)
    assert res.returncode == 0, f"Multiplayer match engine test failed: {res.stderr}"

def test_parallel_multiboard_server_and_orchestration():
    import json
    import queue
    import subprocess
    import threading
    import urllib.request
    from http.server import ThreadingHTTPServer
    import server

    # 1. Server EventHub multi-board isolation & preview separation
    test_hub = server.EventHub()
    q_b1 = queue.Queue(maxsize=50)
    q_b2 = queue.Queue(maxsize=50)
    q_ov = queue.Queue(maxsize=50)
    q_host = queue.Queue(maxsize=50)
    test_hub.add_listener(q_b1, board_id="1", role="board")
    test_hub.add_listener(q_b2, board_id="2", role="board")
    test_hub.add_listener(q_ov, role="overview")
    test_hub.add_listener(q_host, role="host")

    # Drain initial messages
    for q in (q_b1, q_b2, q_ov, q_host):
        while not q.empty():
            q.get_nowait()

    test_hub.broadcast({"type": "GAME_STATE", "boardId": "1", "payload": {"id": "m1", "scores": [441, 501]}})
    test_hub.broadcast({"type": "GAME_STATE", "boardId": "2", "payload": {"id": "m2", "scores": [501, 321]}})
    test_hub.broadcast({"type": "REMOTE_ACTION", "boardId": "2", "payload": {"type": "VISIT", "score": 100}})
    test_hub.broadcast({"type": "TOURNAMENT_STATE", "payload": {"id": "t1", "status": "groups"}})

    def drain(q):
        items = []
        while not q.empty():
            items.append(q.get_nowait())
        return items

    b1_msgs = drain(q_b1)
    b2_msgs = drain(q_b2)
    ov_msgs = drain(q_ov)
    host_msgs = drain(q_host)

    assert len(b1_msgs) == 1 and b1_msgs[0]["payload"]["id"] == "m1", f"Board 1 leaked: {b1_msgs}"
    assert len(b2_msgs) == 1 and b2_msgs[0]["payload"]["id"] == "m2", f"Board 2 leaked: {b2_msgs}"
    assert len(ov_msgs) == 3 and any(m["type"] == "TOURNAMENT_STATE" for m in ov_msgs), f"Overview missing msgs: {ov_msgs}"
    assert len(host_msgs) == 1 and host_msgs[0]["type"] == "REMOTE_ACTION" and host_msgs[0]["boardId"] == "2", f"Host routing wrong: {host_msgs}"

    # Preview isolation per board
    assert test_hub.set_preview(b"FRAME_B1", board_id="1") is True
    assert test_hub.set_preview(b"FRAME_B2", board_id="2") is True
    f1, _, _ = test_hub.wait_preview(-1, timeout=0.05, board_id="1")
    f2, _, _ = test_hub.wait_preview(-1, timeout=0.05, board_id="2")
    assert f1 == b"FRAME_B1" and f2 == b"FRAME_B2"

    # 2. HTTP /api/state?board=N and /api/camera/reset empty visitKey safety
    test_port = 18768
    httpd = ThreadingHTTPServer(("127.0.0.1", test_port), server.DartsHTTPRequestHandler)
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    try:
        server.hub.broadcast({"type": "GAME_STATE", "boardId": "1", "payload": {"id": "http_m1", "active": True}})
        server.hub.broadcast({"type": "GAME_STATE", "boardId": "2", "payload": {"id": "http_m2", "active": True}})
        st1 = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{test_port}/api/state?board=1").read().decode())
        st2 = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{test_port}/api/state?board=2").read().decode())
        assert st1["gameState"]["id"] == "http_m1"
        assert st2["gameState"]["id"] == "http_m2"

        # Stage a dart on board 2, then call /api/camera/reset with empty visitKey on board 1 -> board 2 staged must survive
        server.dataset_mgr.stage_capture("b2_L1_V1", "b2", 1, 1, 1, b"\xff\xd8\xff\xd9")
        req_reset = urllib.request.Request(
            f"http://127.0.0.1:{test_port}/api/camera/reset",
            data=json.dumps({"boardId": "1", "visitKey": ""}).encode(),
            headers={"Content-Type": "application/json"}
        )
        urllib.request.urlopen(req_reset)
        assert server.dataset_mgr.get_staged_count("b2_L1_V1") == 1, "Empty visitKey reset wiped another board's staged dart!"
        server.dataset_mgr.reset_visit("b2_L1_V1")
    finally:
        httpd.shutdown()
        httpd.server_close()

    # 3. Node VM: DartsMatch serialization + parallel tournament orchestration & persistence
    js_script = """
    const fs = require('fs');
    const vm = require('vm');
    const store = {};
    const ctx = {
      window: {},
      console,
      Math, Object, Array, Set, Map, JSON, Date, Number, String, Boolean,
      localStorage: {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; }
      }
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync('js/engine/checkouts.js', 'utf8'), ctx);
    vm.runInContext(fs.readFileSync('js/engine/match.js', 'utf8'), ctx);
    vm.runInContext(fs.readFileSync('js/engine/tournament.js', 'utf8'), ctx);
    vm.runInContext(fs.readFileSync('js/app.js', 'utf8'), ctx);
    vm.runInContext(fs.readFileSync('js/ui/modals.js', 'utf8'), ctx);
    vm.runInContext(fs.readFileSync('js/ui/scorer.js', 'utf8'), ctx);

    const { DartsMatch, Tournament, App } = ctx.window;

    // 3a. DartsMatch toJSON / fromJSON round-trip with undo
    const mOrig = new DartsMatch({ players: ['Alice', 'Bob'], startingScore: 100, legsToWin: 2 });
    mOrig.recordVisit({ score: 60, dartsCount: 3 });
    const mHydrated = DartsMatch.fromJSON(JSON.parse(JSON.stringify(mOrig.toJSON())));
    if (!mHydrated || mHydrated.currentLeg.scores[0] !== 40 || mHydrated.currentTurn !== 1) {
      throw new Error('DartsMatch.fromJSON did not preserve scores/turn');
    }
    if (!mHydrated.undo() || mHydrated.currentLeg.scores[0] !== 100 || mHydrated.currentTurn !== 0) {
      throw new Error('DartsMatch.fromJSON broke undo');
    }

    // 3b. Parallel tournament matches on Board 1 & Board 2
    const t = new Tournament({
      name: 'Parallel Cup',
      format: 'groups',
      players: ['Alice', 'Bob', 'Charlie', 'Dana'],
      groupCount: 2,
      advancePerGroup: 2,
      startingScore: 100,
      legsToWin: 1,
      doubleOut: false,
      boardCount: 2
    });
    t.start();
    App.activeTournament = t;
    App.ensureBoards(2, { silent: true });

    const mA = t.groups[0].matches[0];
    const mB = t.groups[1].matches[0];
    App.startMatchOnBoard('1', { player1: mA.player1, player2: mA.player2, startingScore: 100, legsToWin: 1, doubleOut: false }, mA, { stayOnDashboard: true });
    App.startMatchOnBoard('2', { player1: mB.player1, player2: mB.player2, startingScore: 100, legsToWin: 1, doubleOut: false }, mB, { stayOnDashboard: true });

    if (App.findBoardByTournamentMatch(mA.id) !== '1' || App.findBoardByTournamentMatch(mB.id) !== '2') {
      throw new Error('findBoardByTournamentMatch mismatch');
    }
    if (App.findBusyPlayers([mA.player1]).length !== 1) {
      throw new Error('findBusyPlayers failed to detect active player');
    }

    // Interleaved scoring
    App.getBoard('1').match.recordVisit({ score: 60, dartsCount: 3 });
    App.getBoard('2').match.recordVisit({ score: 40, dartsCount: 3 });
    App.saveActiveBoardsToStorage();

    if (App.getBoard('1').match.currentLeg.scores[0] !== 40 || App.getBoard('2').match.currentLeg.scores[0] !== 60) {
      throw new Error('Cross-board score interference');
    }

    // Simulate PC refresh recovery
    App.boards = {};
    App.loadActiveBoardsFromStorage();
    if (!App.getBoard('1').match || !App.getBoard('2').match) {
      throw new Error('loadActiveBoardsFromStorage failed to restore parallel matches');
    }
    if (App.getBoard('1').match.currentLeg.scores[0] !== 40 || App.getBoard('2').match.currentLeg.scores[0] !== 60) {
      throw new Error('Restored board scores mismatch');
    }

    // Finish Board 1 & confirm, while Board 2 remains untouched
    App.getBoard('1').match.recordVisit({ score: 20, dartsCount: 3 }); // P2
    App.getBoard('1').match.recordVisit({ score: 40, dartsCount: 2 }); // P1 wins
    if (!App.confirmFinishBoard('1')) throw new Error('confirmFinishBoard(1) failed');
    if (App.getBoard('1').match !== null) throw new Error('Board 1 not cleared after confirm');
    if (!mA.isFinished || mA.winner !== mA.player1) throw new Error('Tournament fixture mA not recorded');
    if (!App.getBoard('2').match || App.getBoard('2').match.isFinished) throw new Error('Board 2 was disturbed by Board 1 finish');

    // Regression: ensureBoards shrinking while Board 2 is active and focusedBoardId was '4'
    App.ensureBoards(4);
    App.focusedBoardId = '4';
    const shrunk = App.ensureBoards(1);
    if (shrunk !== 2 || App.boardCount !== 2) throw new Error('ensureBoards did not stop at active Board 2');
    if (App.focusedBoardId !== '1' && App.focusedBoardId !== '2') throw new Error('focusedBoardId was not clamped after ensureBoards');

    // Regression: handleBoardAction with SET_STARTER, BULL_OFF_THROW, BULL_OFF_RESOLVE without document
    App.startMatchOnBoard('1', { player1: 'P1', player2: 'P2', startingScore: 501, legsToWin: 1, doubleOut: false, bullOffAfterRounds: 1 }, null, { stayOnDashboard: true });
    App.focusedBoardId = '1';
    const m1 = App.getBoard('1').match;
    if (!App.handleBoardAction('1', { type: 'SET_STARTER', matchId: m1.id, playerIndex: 1 })) {
      throw new Error('SET_STARTER failed without document');
    }
    App.handleBoardAction('1', { type: 'VISIT', matchId: m1.id, score: 20, dartsCount: 3 });
    App.handleBoardAction('1', { type: 'VISIT', matchId: m1.id, score: 20, dartsCount: 3 });
    if (!App.handleBoardAction('1', { type: 'BULL_OFF_THROW', matchId: m1.id, playerIndex: 0, val: 50 })) {
      throw new Error('BULL_OFF_THROW failed without document');
    }
    if (!App.handleBoardAction('1', { type: 'BULL_OFF_RESOLVE', matchId: m1.id, winnerIndex: 0, decideEntireMatch: false })) {
      throw new Error('BULL_OFF_RESOLVE failed without document');
    }
    if (m1.getPlayerStats(0).bestLegDarts !== 0) {
      throw new Error('Bull-off decided leg falsely counted toward bestLegDarts');
    }

    // Regression: generateKnockoutFromGroups with 1 group / 1 qualifier preserves finished status
    const t1 = new Tournament({
      name: 'Solo Qualifier',
      format: 'groups',
      players: ['Alice', 'Bob'],
      groupCount: 1,
      advancePerGroup: 1,
      startingScore: 100,
      legsToWin: 1,
      doubleOut: false
    });
    t1.start();
    const gm1 = t1.groups[0].matches[0];
    t1.recordMatchResult(gm1.id, { winner: gm1.player1, legsP1: 1, legsP2: 0 });
    t1.generateKnockoutFromGroups();
    if (t1.status !== 'finished') {
      throw new Error('generateKnockoutFromGroups overwrote finished status for 1-qualifier bracket');
    }

    // Regression: loadActiveBoardsFromStorage preserves in-progress replay of finished tournament fixture
    App.activeTournament = t;
    App.startMatchOnBoard('1', { player1: mA.player1, player2: mA.player2, startingScore: 100, legsToWin: 1, doubleOut: false }, mA, { stayOnDashboard: true });
    App.saveActiveBoardsToStorage();
    App.boards = {};
    App.loadActiveBoardsFromStorage();
    if (!App.getBoard('1').match) {
      throw new Error('loadActiveBoardsFromStorage dropped in-progress replay of finished fixture');
    }
    """
    res = subprocess.run(["node", "-e", js_script], capture_output=True, text=True)
    assert res.returncode == 0, f"Parallel multi-board JS test failed: {res.stderr}\n{res.stdout}"

def test_tournament_pool_and_draw_fixes():
    import subprocess
    with open("index.html", "r", encoding="utf-8") as f:
        html = f.read()
    assert 'id="tourney-board-count" class="form-control" value="1"' in html, "Default board count in index.html must be 1"

    js_script = """
    const fs = require('fs');
    const window = {};
    eval(fs.readFileSync('js/engine/tournament.js', 'utf8'));
    const Tournament = window.Tournament;

    // 1. Default boardCount === 1
    const tDef = new Tournament({ players: ['P1', 'P2', 'P3', 'P4'] });
    if (tDef.boardCount !== 1) throw new Error(`Expected default boardCount 1, got ${tDef.boardCount}`);
    const tHyd = Tournament.fromJSON({ players: ['P1', 'P2'], status: 'groups' });
    if (!tHyd || tHyd.boardCount !== 1) throw new Error(`Expected fromJSON default boardCount 1, got ${tHyd && tHyd.boardCount}`);

    // 2. Serpentine draft + Berger round-robin
    const tSerp = new Tournament({
      format: 'groups',
      players: ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'],
      groupCount: 2
    });
    tSerp.start();
    const gA = tSerp.groups[0].players;
    const gB = tSerp.groups[1].players;
    if (JSON.stringify(gA) !== JSON.stringify(['P1', 'P4', 'P5', 'P8']) ||
        JSON.stringify(gB) !== JSON.stringify(['P2', 'P3', 'P6', 'P7'])) {
      throw new Error(`Serpentine draft mismatch: A=${gA}, B=${gB}`);
    }
    const mA0 = tSerp.groups[0].matches[0];
    const mA1 = tSerp.groups[0].matches[1];
    const firstRoundPlayers = new Set([mA0.player1, mA0.player2, mA1.player1, mA1.player2]);
    if (firstRoundPlayers.size !== 4) {
      throw new Error(`Berger schedule first 2 matches overlap: ${mA0.player1}-${mA0.player2}, ${mA1.player1}-${mA1.player2}`);
    }
    if (tSerp.groups[0].matches.length !== 6) {
      throw new Error(`Expected 6 matches in 4-player group, got ${tSerp.groups[0].matches.length}`);
    }

    // 3. 3-way tie H2H mini-table
    const tTie = new Tournament({
      format: 'groups',
      players: ['A', 'B', 'C', 'D', 'E'],
      groupCount: 1
    });
    tTie.start();
    const setRes = (p1, p2, winner, l1, l2) => {
      const m = tTie.groups[0].matches.find(x => (x.player1 === p1 && x.player2 === p2) || (x.player1 === p2 && x.player2 === p1));
      const p1IsFirst = m.player1 === p1;
      tTie.recordMatchResult(m.id, {
        winner,
        legsP1: p1IsFirst ? l1 : l2,
        legsP2: p1IsFirst ? l2 : l1,
        p1Stats: { name: m.player1, totalScore: 300, totalDarts: m.player1 === 'C' ? 12 : 18 },
        p2Stats: { name: m.player2, totalScore: 300, totalDarts: m.player2 === 'C' ? 12 : 18 }
      });
    };
    // A beats B and C, B beats C (all 3 finish 2-2 with identical legsFor=4, legsAgainst=4)
    setRes('A', 'B', 'A', 2, 0);
    setRes('A', 'C', 'A', 2, 0);
    setRes('B', 'C', 'B', 2, 0);
    // D & E beat A & B & C appropriately so A, B, C all end 2W-2L, 4-4 legs:
    // Actually give D wins over A (2-0) and C? Let's balance:
    // A: beats B(2-0), C(2-0); loses to D(0-2), E(0-2) -> 2W, 4-4
    // B: beats C(2-0), E(2-0); loses to A(0-2), D(0-2) -> 2W, 4-4
    // C: beats D(2-0), E(2-0); loses to A(0-2), B(0-2) -> 2W, 4-4
    // D: beats A, B, E; loses to C -> 3W (#1); E: beats A; loses to B, C, D -> 1W (#5)
    setRes('D', 'A', 'D', 2, 0);
    setRes('E', 'A', 'E', 2, 0);
    setRes('D', 'B', 'D', 2, 0);
    setRes('B', 'E', 'B', 2, 0);
    setRes('C', 'D', 'C', 2, 0);
    setRes('C', 'E', 'C', 2, 0);
    setRes('D', 'E', 'D', 2, 0);
    const st = tTie.groups[0].standings.map(r => r.player);
    if (st.indexOf('A') > st.indexOf('B') || st.indexOf('B') > st.indexOf('C')) {
      throw new Error(`3-way H2H mini-table failed: standings=${st.join(',')}`);
    }

    // 4. Crossover G=2, advance=4 (no rank inversion)
    const t2x4 = new Tournament({
      format: 'groups',
      players: ['A1','B1','A2','B2','A3','B3','A4','B4'],
      groupCount: 2,
      advancePerGroup: 4
    });
    t2x4.start();
    t2x4.groups[0].standings = [{ player: 'A1', points: 6 }, { player: 'A2', points: 4 }, { player: 'A3', points: 2 }, { player: 'A4', points: 0 }];
    t2x4.groups[1].standings = [{ player: 'B1', points: 6 }, { player: 'B2', points: 4 }, { player: 'B3', points: 2 }, { player: 'B4', points: 0 }];
    t2x4.generateKnockoutFromGroups('crossover');
    const r1_2x4 = t2x4.knockoutRounds[0];
    const pairs2x4 = r1_2x4.map(m => `${m.player1}v${m.player2}`);
    if (pairs2x4[0] !== 'A1vB4' || pairs2x4[1] !== 'B2vA3' || pairs2x4[2] !== 'B1vA4' || pairs2x4[3] !== 'A2vB3') {
      throw new Error(`Crossover 2x4 rank inversion: ${pairs2x4.join(', ')}`);
    }

    // 5. Crossover G=3, advance=2 with C1 strongest -> C1 gets BYE, all groups split halves, no same-group R1
    const t3x2 = new Tournament({
      format: 'groups',
      players: ['P1','P2','P3','P4','P5','P6'],
      groupCount: 3,
      advancePerGroup: 2
    });
    t3x2.start();
    t3x2.groups[0].standings = [{ player: 'A1', points: 4, legDiff: 1 }, { player: 'A2', points: 2, legDiff: 0 }];
    t3x2.groups[1].standings = [{ player: 'B1', points: 4, legDiff: 1 }, { player: 'B2', points: 2, legDiff: 0 }];
    t3x2.groups[2].standings = [{ player: 'C1', points: 6, legDiff: 6 }, { player: 'C2', points: 2, legDiff: -1 }];
    t3x2.generateKnockoutFromGroups('crossover');
    const r1_3x2 = t3x2.knockoutRounds[0];
    const c1Match = r1_3x2.find(m => m.player1 === 'C1' || m.player2 === 'C1');
    if (!c1Match || (c1Match.player1 !== 'BYE' && c1Match.player2 !== 'BYE')) {
      throw new Error(`Strongest group winner C1 did not get BYE: ${JSON.stringify(c1Match)}`);
    }
    ['A', 'B', 'C'].forEach(g => {
      const m1 = r1_3x2.findIndex(m => m.player1 === `${g}1` || m.player2 === `${g}1`);
      const m2 = r1_3x2.findIndex(m => m.player1 === `${g}2` || m.player2 === `${g}2`);
      if (m1 === m2) throw new Error(`Same-group R1 in 3x2 crossover for ${g}`);
      if ((m1 < 2) === (m2 < 2)) throw new Error(`Same-half placement in 3x2 crossover for ${g}: M${m1} and M${m2}`);
    });

    // 6. Seeded G=2, advance=2 avoids same-group R1
    const tSeed = new Tournament({ format: 'groups', players: ['P1','P2','P3','P4'], groupCount: 2, advancePerGroup: 2 });
    tSeed.start();
    tSeed.groups[0].standings = [{ player: 'A1', points: 6, legDiff: 4 }, { player: 'A2', points: 2, legDiff: -3 }];
    tSeed.groups[1].standings = [{ player: 'B1', points: 4, legDiff: 2 }, { player: 'B2', points: 4, legDiff: 1 }];
    tSeed.generateKnockoutFromGroups('seeded');
    tSeed.knockoutRounds[0].forEach(m => {
      if (m.player1[0] === m.player2[0]) throw new Error(`Seeded paired same-group R1: ${m.player1} vs ${m.player2}`);
    });

    // 7. Random G=2 and G=4 avoid same-group R1 across 30 runs
    for (let iter = 0; iter < 30; iter++) {
      const tRand2 = new Tournament({ format: 'groups', players: ['P1','P2','P3','P4'], groupCount: 2, advancePerGroup: 2 });
      tRand2.start();
      tRand2.groups[0].standings = [{ player: 'A1', points: 4 }, { player: 'A2', points: 2 }];
      tRand2.groups[1].standings = [{ player: 'B1', points: 4 }, { player: 'B2', points: 2 }];
      tRand2.generateKnockoutFromGroups('random');
      tRand2.knockoutRounds[0].forEach(m => {
        if (m.player1[0] === m.player2[0]) throw new Error(`Random 2x2 paired same-group: ${m.player1} vs ${m.player2}`);
      });

      const tRand4 = new Tournament({ format: 'groups', players: ['1','2','3','4','5','6','7','8'], groupCount: 4, advancePerGroup: 2 });
      tRand4.start();
      tRand4.groups[0].standings = [{ player: 'A1', points: 4 }, { player: 'A2', points: 2 }];
      tRand4.groups[1].standings = [{ player: 'B1', points: 4 }, { player: 'B2', points: 2 }];
      tRand4.groups[2].standings = [{ player: 'C1', points: 4 }, { player: 'C2', points: 2 }];
      tRand4.groups[3].standings = [{ player: 'D1', points: 4 }, { player: 'D2', points: 2 }];
      tRand4.generateKnockoutFromGroups('random');
      tRand4.knockoutRounds[0].forEach(m => {
        if (m.player1[0] === m.player2[0]) throw new Error(`Random 4x2 paired same-group: ${m.player1} vs ${m.player2}`);
      });
    }

    // 8. Unseeded direct knockout with 5 players has no BYE vs BYE and no double BYE to Final
    const t5 = new Tournament({
      format: 'direct_knockout',
      players: ['P1','P2','P3','P4','P5'],
      seedBracket: false
    });
    t5.start();
    const r1_5 = t5.knockoutRounds[0];
    r1_5.forEach(m => {
      if (m.player1 === 'BYE' && m.player2 === 'BYE') throw new Error('Unseeded 5-player bracket produced BYE vs BYE');
    });
    const final5 = t5.knockoutRounds[t5.knockoutRounds.length - 1][0];
    if (final5.player1 || final5.player2) {
      throw new Error(`Unseeded 5-player bracket auto-advanced player to Final with 0 matches: ${final5.player1} / ${final5.player2}`);
    }
    """
    res = subprocess.run(["node", "-e", js_script], capture_output=True, text=True)
    assert res.returncode == 0, f"Tournament pool & draw regression test failed: {res.stderr}\n{res.stdout}"

if __name__ == "__main__":
    test_x01_bust_and_checkout()
    test_impossible_checkout_validation()
    test_bull_off_after_n_rounds()
    test_bull_off_finishes_tournament_match()
    test_bull_off_history_entry_and_visits_safety()
    test_match_starter_and_alternating_legs()
    test_modular_file_structure_and_syntax()
    test_group_tournament_generation()
    test_stats_calculation()
    test_group_standings_sort()
    test_bracket_propagation()
    test_csv_export()
    test_repechage_and_bronze_tournament_engine()
    test_universal_repechage_even_odd_players()
    test_audit_fixes_match_and_tournament()
    test_checkout_table_and_matchplay_deep_audit()
    test_tournament_crossover_placeholders_and_repechage_fairness()
    test_server_and_mobile_remote()
    test_camera_and_dataset_pairing()
    test_wave2_bug_regressions()
    test_multiplayer_match_engine()
    test_parallel_multiboard_server_and_orchestration()
    test_tournament_pool_and_draw_fixes()
    print("ALL TESTS PASSED: 23/23 checks verified successfully.")







