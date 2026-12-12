(function (root) {
  "use strict";

  const RULES = {
    appearanceMinutes: 30,
    cleanSheetMinutes: 45,
    appearance: 1, goal: 4, assist: 3, manOfTheMatch: 3, hatTrick: 2,
    goalkeeperCleanSheet: 3, defenderCleanSheet: 2, penaltySave: 3,
    threeGoalkeeperSaves: 1, yellowCard: -1, redCard: -3, ownGoal: -2,
    individualHonour: 5, teamBonusCap: 0.20,
    leaguePlaces: { 1: 8, 2: 5, 3: 3, 4: 2, 5: 1 },
    cupPlaces: { winner: 6, runnerup: 3 },
    finalWeights: { statistics: 0.50, stakeholders: 0.35, public: 0.15 },
    shortlistSize: 15
  };

  const HONOURS = {
    golden_boot: "Golden Boot",
    golden_glove: "Golden Glove",
    competition_mvp: "Competition MVP"
  };

  function number(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function contributionMultiplier(minutesPlayed, teamMatchesPlayed) {
    const possibleMinutes = Math.max(0, number(teamMatchesPlayed) * 60);
    if (!possibleMinutes) return 0;
    const share = Math.min(100, Math.max(0, number(minutesPlayed) / possibleMinutes * 100));
    if (share >= 70) return 1;
    if (share >= 50) return 0.75;
    if (share >= 30) return 0.50;
    if (share >= 15) return 0.25;
    return 0;
  }

  function scoreMatch(record, player) {
    const minutes = number(record.minutes);
    const goals = number(record.goals);
    const isGoalkeeper = player.position === "goalkeeper";
    const isDefender = player.position === "defender";
    let points = 0;
    const breakdown = [];

    function add(label, count, unit) {
      if (!count || !unit) return;
      const value = count * unit;
      points += value;
      breakdown.push({ label, count, unit, points: value });
    }

    if (minutes >= RULES.appearanceMinutes) add("Appearance (30+ minutes)", 1, RULES.appearance);
    add("Goals", goals, RULES.goal);
    add("Assists", number(record.assists), RULES.assist);
    if (record.manOfTheMatch) add("Man of the Match", 1, RULES.manOfTheMatch);
    if (goals >= 3) add("Hat-trick bonus", 1, RULES.hatTrick);

    if (record.cleanSheet && minutes >= RULES.cleanSheetMinutes) {
      if (isGoalkeeper) add("Goalkeeper clean sheet", 1, RULES.goalkeeperCleanSheet);
      else if (isDefender) add("Defender clean sheet", 1, RULES.defenderCleanSheet);
    }

    if (isGoalkeeper) {
      add("Penalty saves", number(record.penaltySaves), RULES.penaltySave);
      if (number(record.goalkeeperSaves) >= 3) add("3+ goalkeeper saves (match bonus)", 1, RULES.threeGoalkeeperSaves);
    }
    add("Yellow cards", number(record.yellowCards), RULES.yellowCard);
    add("Red cards", number(record.redCards), RULES.redCard);
    add("Own goals", number(record.ownGoals), RULES.ownGoal);

    return { points, breakdown, minutes };
  }

  function teamAchievementBase(achievement) {
    if (achievement.type === "league") return number(RULES.leaguePlaces[achievement.finish] || 0);
    if (achievement.type === "cup") return number(RULES.cupPlaces[achievement.finish] || 0);
    return 0;
  }

  function calculatePlayer(player, data) {
    const records = data.matches.filter(function (item) { return item.playerId === player.id && item.verified !== false; });
    const honours = data.honours.filter(function (item) { return item.playerId === player.id && item.verified !== false; });
    const achievements = data.teamAchievements.filter(function (item) { return item.playerId === player.id && item.verified !== false; });

    let individualPoints = 0;
    let totalMinutes = 0;
    let appearances = 0;
    let goals = 0;
    let assists = 0;
    let motm = 0;
    let cleanSheets = 0;
    let goalkeeperSaves = 0;
    const matchBreakdown = [];

    records.forEach(function (record) {
      const result = scoreMatch(record, player);
      individualPoints += result.points;
      totalMinutes += result.minutes;
      if (result.minutes >= RULES.appearanceMinutes) appearances += 1;
      goals += number(record.goals);
      assists += number(record.assists);
      if (record.manOfTheMatch) motm += 1;
      if (record.cleanSheet && result.minutes >= RULES.cleanSheetMinutes && (player.position === "goalkeeper" || player.position === "defender")) cleanSheets += 1;
      if (player.position === "goalkeeper") goalkeeperSaves += number(record.goalkeeperSaves);
      matchBreakdown.push({ record, points: result.points, breakdown: result.breakdown });
    });

    honours.forEach(function () { individualPoints += RULES.individualHonour; });

    let rawTeamPoints = 0;
    const teamBreakdown = achievements.map(function (achievement) {
      const base = teamAchievementBase(achievement);
      const multiplier = contributionMultiplier(achievement.playerMinutes, achievement.teamMatchesPlayed);
      const points = base * multiplier;
      rawTeamPoints += points;
      const possible = number(achievement.teamMatchesPlayed) * 60;
      const share = possible > 0 ? Math.min(100, number(achievement.playerMinutes) / possible * 100) : 0;
      return { achievement, basePoints: base, participationPercent: share, multiplier, points };
    });

    const teamBonusCap = Math.max(0, individualPoints * RULES.teamBonusCap);
    const teamPoints = Math.min(rawTeamPoints, teamBonusCap);
    const totalPoints = individualPoints + teamPoints;

    return {
      player, individualPoints, rawTeamPoints, teamBonusCap, teamPoints, totalPoints,
      appearances, totalMinutes, goals, assists, motm, cleanSheets, goalkeeperSaves,
      honoursCount: honours.length, teamAchievements: teamBreakdown, matchBreakdown
    };
  }

  function rankPlayers(data) {
    return data.players.map(function (player) {
      return calculatePlayer(player, data);
    }).filter(function (score) {
      return score.totalPoints > 0;
    }).sort(function (a, b) {
      return b.totalPoints - a.totalPoints ||
        b.individualPoints - a.individualPoints ||
        b.motm - a.motm ||
        b.goals - a.goals ||
        a.player.name.localeCompare(b.player.name);
    }).map(function (score, index) {
      return Object.assign({}, score, { statisticalRank: index + 1 });
    });
  }

  function shortlist(data) {
    return rankPlayers(data).slice(0, RULES.shortlistSize);
  }

  function voteTotals(finalists, votes) {
    const groups = ["captains", "coaches", "sportsDirectors", "public"];
    const totals = {};
    groups.forEach(function (group) {
      totals[group] = finalists.reduce(function (sum, finalist) {
        const entry = votes[finalist.player.id] || {};
        return sum + Math.max(0, Math.floor(number(entry[group])));
      }, 0);
    });
    return totals;
  }

  function calculateFinalAward(data) {
    const finalists = shortlist(data);
    const votes = data.votes || {};
    const totals = voteTotals(finalists, votes);
    const votingComplete = ["captains", "coaches", "sportsDirectors", "public"].every(function (group) {
      return totals[group] > 0;
    });
    const highestStat = finalists.length ? Math.max(0, finalists[0].totalPoints) : 0;

    const ranked = finalists.map(function (finalist) {
      const entry = votes[finalist.player.id] || {};
      const statisticalIndex = highestStat > 0 ? Math.max(0, finalist.totalPoints) / highestStat * 100 : 0;
      const shares = {
        captains: totals.captains ? Math.max(0, number(entry.captains)) / totals.captains * 100 : 0,
        coaches: totals.coaches ? Math.max(0, number(entry.coaches)) / totals.coaches * 100 : 0,
        sportsDirectors: totals.sportsDirectors ? Math.max(0, number(entry.sportsDirectors)) / totals.sportsDirectors * 100 : 0,
        public: totals.public ? Math.max(0, number(entry.public)) / totals.public * 100 : 0
      };
      const stakeholderIndex = (shares.captains + shares.coaches + shares.sportsDirectors) / 3;
      const finalScore = votingComplete
        ? statisticalIndex * RULES.finalWeights.statistics +
          stakeholderIndex * RULES.finalWeights.stakeholders +
          shares.public * RULES.finalWeights.public
        : null;
      return Object.assign({}, finalist, { statisticalIndex, voteShares: shares, stakeholderIndex, finalScore });
    });

    ranked.sort(function (a, b) {
      if (votingComplete && a.finalScore !== b.finalScore) return b.finalScore - a.finalScore;
      return b.totalPoints - a.totalPoints ||
        b.individualPoints - a.individualPoints ||
        b.motm - a.motm ||
        b.goals - a.goals ||
        a.player.name.localeCompare(b.player.name);
    });

    return { finalists: ranked, totals, votingComplete };
  }

  function createEmptyData() {
    return { version: 1, players: [], matches: [], teamAchievements: [], honours: [], votes: {} };
  }

  function validateData(candidate) {
    if (!candidate || typeof candidate !== "object") throw new Error("The backup file is not a valid data object.");
    ["players", "matches", "teamAchievements", "honours"].forEach(function (key) {
      if (!Array.isArray(candidate[key])) throw new Error("The backup file is missing a valid " + key + " list.");
    });
    if (!candidate.votes || typeof candidate.votes !== "object") candidate.votes = {};
    const ids = new Set();
    candidate.players.forEach(function (player) {
      if (!player.id || !player.name || ids.has(player.id)) throw new Error("Player records must have unique IDs and names.");
      ids.add(player.id);
    });
    ["matches", "teamAchievements", "honours"].forEach(function (key) {
      candidate[key].forEach(function (item) {
        if (!item.id || !ids.has(item.playerId)) throw new Error("A " + key + " record refers to a missing player or has no ID.");
      });
    });
    candidate.version = 1;
    return candidate;
  }

  root.BallonDorEngine = {
    RULES, HONOURS, contributionMultiplier, scoreMatch, calculatePlayer,
    rankPlayers, shortlist, calculateFinalAward, createEmptyData, validateData
  };
})(window);