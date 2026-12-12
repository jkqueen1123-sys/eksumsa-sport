(function () {
  "use strict";
  const E = window.BallonDorEngine;
  const STORAGE_KEY = "eksumsa-ballon-dor-v1";
  const $ = function (id) { return document.getElementById(id); };
  let data = loadData();

  function uid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    return "rec-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
  }

  function loadData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return E.createEmptyData();
      return E.validateData(JSON.parse(raw));
    } catch (error) {
      console.warn("Ballon d'Or local data could not be loaded:", error);
      return E.createEmptyData();
    }
  }

  function saveData() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      const status = $("saveStatus");
      if (status) status.textContent = "Saved in this browser · " + new Date().toLocaleString();
      return true;
    } catch (error) {
      alert("The browser could not save this data. Export a backup and check available browser storage.");
      return false;
    }
  }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function n(value) {
    const v = Number(value);
    return Number.isFinite(v) ? v : 0;
  }

  function fmt(value, digits) {
    return n(value).toFixed(digits == null ? 1 : digits).replace(/\.0$/, "");
  }

  function playerById(id) {
    return data.players.find(function (player) { return player.id === id; });
  }

  function playerName(id) {
    const player = playerById(id);
    return player ? player.name : "Unknown player";
  }

  function playerLabel(player) {
    return player.name + " · " + player.className;
  }

  function playerOptions(selectId) {
    const select = $(selectId);
    if (!select) return;
    const current = select.value;
    const options = data.players.slice().sort(function (a, b) {
      return a.name.localeCompare(b.name);
    }).map(function (player) {
      return '<option value="' + esc(player.id) + '">' + esc(playerLabel(player)) + "</option>";
    }).join("");
    select.innerHTML = '<option value="">Select player</option>' + options;
    if (data.players.some(function (player) { return player.id === current; })) select.value = current;
  }

  function setVisibility(emptyId, wrapId, hasRows) {
    $(emptyId).hidden = hasRows;
    $(wrapId).hidden = !hasRows;
  }

  function statusTag(verified) {
    return verified
      ? '<span class="tag good">Verified</span>'
      : '<span class="tag pending">Pending</span>';
  }

  function finishLabel(item) {
    if (item.type === "league") {
      const labels = { 1: "1st", 2: "2nd", 3: "3rd", 4: "4th", 5: "5th" };
      return (labels[item.finish] || String(item.finish)) + " · League";
    }
    return item.finish === "winner" ? "Winner · Cup" : "Runner-up · Cup";
  }

  function renderStats() {
    const ranked = E.rankPlayers(data);
    const finalAward = E.calculateFinalAward(data);
    $("statPlayers").textContent = data.players.length;
    $("statMatches").textContent = data.matches.filter(function (item) { return item.verified !== false; }).length;
    $("statFinalists").textContent = finalAward.finalists.length + " / 15";
    $("statVoting").textContent = finalAward.votingComplete ? "Complete" : "Pending";
  }

  function renderLeaderboard() {
    const ranked = E.rankPlayers(data);
    setVisibility("leaderboardEmpty", "leaderboardWrap", ranked.length > 0);
    $("leaderboardBody").innerHTML = ranked.map(function (score, index) {
      return "<tr>" +
        '<td class="rank">' + (index + 1) + "</td>" +
        "<td><strong>" + esc(score.player.name) + '</strong><div class="subtle">' + esc(score.player.position) + "</div></td>" +
        "<td>" + esc(score.player.className) + "</td>" +
        "<td>" + esc(score.player.position) + "</td>" +
        '<td class="num">' + score.appearances + "</td>" +
        '<td class="num">' + score.goals + "</td>" +
        '<td class="num">' + score.assists + "</td>" +
        '<td class="num">' + score.motm + "</td>" +
        '<td class="num">' + fmt(score.individualPoints, 1) + "</td>" +
        '<td class="num">' + fmt(score.teamPoints, 1) + "</td>" +
        '<td class="num points">' + fmt(score.totalPoints, 1) + "</td></tr>";
    }).join("");
  }

  function renderFinalAward() {
    const result = E.calculateFinalAward(data);
    const hasFinalists = result.finalists.length > 0;
    setVisibility("finalAwardEmpty", "finalAwardWrap", hasFinalists);
    const message = result.votingComplete
      ? "All voting pools contain valid votes. The final weighted score is calculated below."
      : "Voting incomplete. Record at least one valid vote in the captains, coaches, sports directors and public columns. Until then, the table remains ordered by statistical points.";
    $("finalAwardStatus").textContent = message;
    $("finalAwardStatus").classList.toggle("incomplete", !result.votingComplete);
    $("finalAwardBody").innerHTML = result.finalists.map(function (finalist, index) {
      const stat = finalist.statisticalIndex * 0.50;
      const stakeholder = finalist.stakeholderIndex * 0.35;
      const publicPart = finalist.voteShares.public * 0.15;
      return "<tr>" +
        '<td class="rank">' + (index + 1) + "</td>" +
        "<td><strong>" + esc(finalist.player.name) + '</strong><div class="subtle">' + esc(finalist.player.className) + " · " + esc(finalist.player.position) + "</div></td>" +
        '<td class="num">' + fmt(stat, 2) + "</td>" +
        '<td class="num">' + (result.votingComplete ? fmt(stakeholder, 2) : "—") + "</td>" +
        '<td class="num">' + (result.votingComplete ? fmt(publicPart, 2) : "—") + "</td>" +
        '<td class="num points">' + (result.votingComplete ? fmt(finalist.finalScore, 2) : "—") + "</td></tr>";
    }).join("");
    if (!hasFinalists) $("finalAwardStatus").textContent = "No statistical finalists are available yet.";
  }

  function renderPlayers() {
    const players = data.players.slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
    const rankedMap = new Map(E.rankPlayers(data).map(function (score) { return [score.player.id, score]; }));
    $("playerCount").textContent = players.length + (players.length === 1 ? " player" : " players");
    setVisibility("playersEmpty", "playersWrap", players.length > 0);
    $("playersBody").innerHTML = players.map(function (player) {
      const score = rankedMap.get(player.id);
      return "<tr><td><strong>" + esc(player.name) + "</strong></td>" +
        "<td>" + esc(player.className) + "</td><td>" + esc(player.position) + "</td>" +
        '<td class="num points">' + fmt(score ? score.totalPoints : 0, 1) + "</td>" +
        '<td class="num"><button class="btn danger small" data-delete-player="' + esc(player.id) + '">Remove</button></td></tr>';
    }).join("");
    ["matchPlayer", "teamPlayer", "honourPlayer"].forEach(function (id) { playerOptions(id); });
  }

  function renderMatches() {
    const rows = data.matches.slice().sort(function (a, b) {
      return String(b.date).localeCompare(String(a.date));
    });
    setVisibility("matchesEmpty", "matchesWrap", rows.length > 0);
    $("matchesBody").innerHTML = rows.map(function (record) {
      const player = playerById(record.playerId);
      const score = record.verified === false || !player ? null : E.scoreMatch(record, player).points;
      return "<tr><td><strong>" + esc(record.date) + "</strong><div class=\"subtle\">" + esc(record.fixture) + "</div></td>" +
        "<td>" + esc(playerName(record.playerId)) + "</td><td>" + esc(record.competition) + "</td>" +
        '<td class="num">' + n(record.minutes) + "</td><td class=\"num\">" + n(record.goals) + "</td><td class=\"num\">" + n(record.assists) + "</td>" +
        '<td class="num">' + (score == null ? "—" : fmt(score, 1)) + "</td><td>" + statusTag(record.verified !== false) + "</td>" +
        '<td><div class="action-row"><button class="btn secondary small" data-toggle="match|' + esc(record.id) + '">' + (record.verified === false ? "Verify" : "Unverify") + '</button><button class="btn danger small" data-delete="match|' + esc(record.id) + '">Remove</button></div></td></tr>';
    }).join("");
  }

  function renderTeams() {
    const rows = data.teamAchievements.slice();
    setVisibility("teamsEmpty", "teamsWrap", rows.length > 0);
    $("teamsBody").innerHTML = rows.map(function (achievement) {
      const player = playerById(achievement.playerId);
      const score = player ? E.calculatePlayer(player, data) : null;
      const detail = score && score.teamAchievements.find(function (item) { return item.achievement.id === achievement.id; });
      const allocationScale = score && score.rawTeamPoints > 0 ? score.teamPoints / score.rawTeamPoints : 0;
      const credited = detail ? detail.points * allocationScale : 0;
      return "<tr><td>" + esc(playerName(achievement.playerId)) + "</td><td>" + esc(achievement.competition) + "</td>" +
        "<td>" + esc(finishLabel(achievement)) + "</td>" +
        '<td class="num">' + (detail ? fmt(detail.participationPercent, 1) + "%" : "—") + "</td>" +
        '<td class="num">' + (achievement.verified === false ? "—" : fmt(credited, 2)) + "</td>" +
        "<td>" + statusTag(achievement.verified !== false) + '</td><td><div class="action-row"><button class="btn secondary small" data-toggle="team|' + esc(achievement.id) + '">' + (achievement.verified === false ? "Verify" : "Unverify") + '</button><button class="btn danger small" data-delete="team|' + esc(achievement.id) + '">Remove</button></div></td></tr>';
    }).join("");
  }

  function renderHonours() {
    setVisibility("honoursEmpty", "honoursWrap", data.honours.length > 0);
    $("honoursBody").innerHTML = data.honours.map(function (honour) {
      return "<tr><td>" + esc(playerName(honour.playerId)) + "</td><td>" + esc(honour.competition) + "</td>" +
        "<td>" + esc(E.HONOURS[honour.award] || honour.award) + "</td>" +
        '<td class="num">+' + (honour.verified === false ? "—" : "5") + "</td><td>" + statusTag(honour.verified !== false) + "</td>" +
        '<td><div class="action-row"><button class="btn secondary small" data-toggle="honour|' + esc(honour.id) + '">' + (honour.verified === false ? "Verify" : "Unverify") + '</button><button class="btn danger small" data-delete="honour|' + esc(honour.id) + '">Remove</button></div></td></tr>';
    }).join("");
  }

  function renderVoting() {
    const result = E.calculateFinalAward(data);
    setVisibility("votingEmpty", "votingWrap", result.finalists.length > 0);
    $("votingBody").innerHTML = result.finalists.map(function (finalist) {
      const entry = data.votes[finalist.player.id] || {};
      return "<tr><td><strong>" + esc(finalist.player.name) + "</strong><div class=\"subtle\">" + esc(finalist.player.className) + " · " + fmt(finalist.totalPoints, 1) + " statistical pts</div></td>" +
        voteCell(finalist.player.id, "captains", entry.captains) +
        voteCell(finalist.player.id, "coaches", entry.coaches) +
        voteCell(finalist.player.id, "sportsDirectors", entry.sportsDirectors) +
        voteCell(finalist.player.id, "public", entry.public) + "</tr>";
    }).join("");

    if (!result.finalists.length) {
      $("votingStatus").textContent = "No finalists are available. Enter verified statistical records first.";
      $("votingStatus").classList.add("incomplete");
    } else if (result.votingComplete) {
      $("votingStatus").textContent = "All four voting pools have votes. The final award table is now calculated using the agreed 50% / 35% / 15% weights.";
      $("votingStatus").classList.remove("incomplete");
    } else {
      const totals = result.totals;
      $("votingStatus").textContent = "Voting is incomplete. Recorded votes — Captains: " + totals.captains + ", Coaches: " + totals.coaches + ", Sports directors: " + totals.sportsDirectors + ", Public: " + totals.public + ". Every pool must have at least one valid vote.";
      $("votingStatus").classList.add("incomplete");
    }
  }

  function voteCell(playerId, group, value) {
    return '<td class="num"><input class="vote-input" type="number" min="0" max="1000000" step="1" inputmode="numeric" aria-label="' + group + ' votes for ' + esc(playerName(playerId)) + '" data-vote-player="' + esc(playerId) + '" data-vote-group="' + group + '" value="' + Math.max(0, Math.floor(n(value))) + '"></td>';
  }

  function render() {
    renderStats();
    renderLeaderboard();
    renderFinalAward();
    renderPlayers();
    renderMatches();
    renderTeams();
    renderHonours();
    renderVoting();
  }

  function switchView(view) {
    document.querySelectorAll(".tab[data-view]").forEach(function (button) {
      const active = button.dataset.view === view;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll(".view").forEach(function (section) {
      section.classList.toggle("active", section.id === "view-" + view);
    });
  }

  function value(id) { return $(id).value.trim(); }
  function numeric(id) { return Math.max(0, Math.floor(n($(id).value))); }

  $("playerForm").addEventListener("submit", function (event) {
    event.preventDefault();
    const name = value("playerName");
    const className = value("playerClass");
    const position = value("playerPosition");
    if (data.players.some(function (player) { return player.name.toLowerCase() === name.toLowerCase() && player.className.toLowerCase() === className.toLowerCase(); })) {
      alert("This player is already registered for that class or team.");
      return;
    }
    data.players.push({ id: uid(), name, className, position });
    saveData();
    this.reset();
    render();
  });

  $("matchForm").addEventListener("submit", function (event) {
    event.preventDefault();
    const player = playerById(value("matchPlayer"));
    if (!player) { alert("Register and select a player first."); return; }
    const match = {
      id: uid(),
      playerId: player.id,
      competition: value("matchCompetition"),
      date: value("matchDate"),
      fixture: value("matchFixture"),
      minutes: numeric("matchMinutes"),
      goals: numeric("matchGoals"),
      assists: numeric("matchAssists"),
      manOfTheMatch: $("matchMotm").checked,
      cleanSheet: $("matchClean").checked,
      penaltySaves: numeric("matchPenaltySaves"),
      goalkeeperSaves: numeric("matchKeeperSaves"),
      yellowCards: numeric("matchYellow"),
      redCards: numeric("matchRed"),
      ownGoals: numeric("matchOwnGoals"),
      verified: $("matchVerified").checked
    };
    if (match.minutes > 60) { alert("A match is 60 minutes. Minutes played cannot exceed 60."); return; }
    if (player.position !== "goalkeeper" && (match.penaltySaves || match.goalkeeperSaves)) {
      alert("Penalty saves and goalkeeper saves can only be entered for a registered goalkeeper.");
      return;
    }
    const duplicate = data.matches.some(function (item) {
      return item.playerId === player.id && item.date === match.date &&
        item.competition.toLowerCase() === match.competition.toLowerCase() &&
        item.fixture.toLowerCase() === match.fixture.toLowerCase();
    });
    if (duplicate) { alert("A record already exists for this player in this fixture. Remove or correct the existing record before adding another."); return; }
    data.matches.push(match);
    saveData();
    this.reset();
    $("matchMinutes").value = "60";
    $("matchVerified").checked = true;
    render();
  });

  $("teamForm").addEventListener("submit", function (event) {
    event.preventDefault();
    const player = playerById(value("teamPlayer"));
    if (!player) { alert("Register and select a player first."); return; }
    const type = value("teamType");
    const finish = value("teamFinish");
    const teamMatchesPlayed = numeric("teamMatches");
    const playerMinutes = numeric("teamMinutes");
    if (type === "league" && !["1", "2", "3", "4", "5"].includes(finish)) { alert("Choose a league finishing position from 1st to 5th."); return; }
    if (type === "cup" && !["winner", "runnerup"].includes(finish)) { alert("For a knockout cup, choose Winner or Runner-up."); return; }
    if (!teamMatchesPlayed || playerMinutes > teamMatchesPlayed * 60) { alert("Player minutes must be between 0 and the team's available minutes (team matches × 60)."); return; }
    const competition = value("teamCompetition");
    const duplicate = data.teamAchievements.some(function (item) {
      return item.playerId === player.id && item.type === type &&
        item.competition.toLowerCase() === competition.toLowerCase();
    });
    if (duplicate) { alert("A team achievement for this player and competition already exists."); return; }
    data.teamAchievements.push({
      id: uid(), playerId: player.id, competition, type,
      finish: type === "league" ? Number(finish) : finish,
      teamMatchesPlayed, playerMinutes, verified: $("teamVerified").checked
    });
    saveData();
    this.reset();
    $("teamVerified").checked = true;
    render();
  });

  $("honourForm").addEventListener("submit", function (event) {
    event.preventDefault();
    const player = playerById(value("honourPlayer"));
    if (!player) { alert("Register and select a player first."); return; }
    const competition = value("honourCompetition");
    const award = value("honourType");
    const duplicate = data.honours.some(function (item) {
      return item.playerId === player.id && item.award === award &&
        item.competition.toLowerCase() === competition.toLowerCase();
    });
    if (duplicate) { alert("This player already has this award recorded for that competition."); return; }
    data.honours.push({ id: uid(), playerId: player.id, competition, award, verified: $("honourVerified").checked });
    saveData();
    this.reset();
    $("honourVerified").checked = true;
    render();
  });

  document.addEventListener("click", function (event) {
    const tab = event.target.closest(".tab[data-view]");
    if (tab) switchView(tab.dataset.view);

    const delPlayer = event.target.closest("[data-delete-player]");
    if (delPlayer) {
      const id = delPlayer.dataset.deletePlayer;
      if (!confirm("Remove this player and all of their match records, honours, team achievements and votes?")) return;
      data.players = data.players.filter(function (item) { return item.id !== id; });
      data.matches = data.matches.filter(function (item) { return item.playerId !== id; });
      data.teamAchievements = data.teamAchievements.filter(function (item) { return item.playerId !== id; });
      data.honours = data.honours.filter(function (item) { return item.playerId !== id; });
      delete data.votes[id];
      saveData(); render(); return;
    }

    const del = event.target.closest("[data-delete]");
    if (del) {
      const parts = del.dataset.delete.split("|");
      const key = { match: "matches", team: "teamAchievements", honour: "honours" }[parts[0]];
      if (!key) return;
      if (!confirm("Remove this record? The score will be recalculated.")) return;
      data[key] = data[key].filter(function (item) { return item.id !== parts[1]; });
      saveData(); render(); return;
    }

    const toggle = event.target.closest("[data-toggle]");
    if (toggle) {
      const parts = toggle.dataset.toggle.split("|");
      const key = { match: "matches", team: "teamAchievements", honour: "honours" }[parts[0]];
      const record = key && data[key].find(function (item) { return item.id === parts[1]; });
      if (record) {
        record.verified = record.verified === false;
        saveData(); render();
      }
    }

    if (event.target.id === "goVoting") switchView("voting");
    if (event.target.id === "exportTop") exportBackup();
    if (event.target.id === "exportData") exportBackup();
    if (event.target.id === "importData") $("importFile").click();
    if (event.target.id === "resetData") {
      if (!confirm("Clear all local Ballon d'Or data in this browser? Export a backup first if you need to keep it.")) return;
      data = E.createEmptyData();
      saveData(); render();
    }
  });

  $("votingBody").addEventListener("change", function (event) {
    const input = event.target.closest(".vote-input");
    if (!input) return;
    const playerId = input.dataset.votePlayer;
    const group = input.dataset.voteGroup;
    if (!data.votes[playerId]) data.votes[playerId] = {};
    data.votes[playerId][group] = Math.max(0, Math.min(1000000, Math.floor(n(input.value))));
    input.value = String(data.votes[playerId][group]);
    saveData();
    renderStats();
    renderFinalAward();
    renderVotingStatusOnly();
  });

  function renderVotingStatusOnly() {
    const result = E.calculateFinalAward(data);
    if (!result.finalists.length) {
      $("votingStatus").textContent = "No finalists are available. Enter verified statistical records first.";
    } else if (result.votingComplete) {
      $("votingStatus").textContent = "All four voting pools have votes. The final award table is calculated using the agreed 50% / 35% / 15% weights.";
    } else {
      $("votingStatus").textContent = "Voting is incomplete. Captains: " + result.totals.captains + ", Coaches: " + result.totals.coaches + ", Sports directors: " + result.totals.sportsDirectors + ", Public: " + result.totals.public + ". Every pool must have at least one valid vote.";
    }
    $("votingStatus").classList.toggle("incomplete", !result.votingComplete);
  }

  function exportBackup() {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "eksumsa-ballon-dor-backup-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  $("importFile").addEventListener("change", function () {
    const file = this.files && this.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const imported = E.validateData(JSON.parse(String(reader.result)));
        if (!confirm("Import this backup and replace all records currently stored in this browser?")) return;
        data = imported;
        saveData();
        render();
        alert("Backup imported successfully.");
      } catch (error) {
        alert("Backup could not be imported: " + error.message);
      } finally {
        $("importFile").value = "";
      }
    };
    reader.onerror = function () { alert("The selected backup file could not be read."); };
    reader.readAsText(file);
  });

  render();
  try {
    $("saveStatus").textContent = localStorage.getItem(STORAGE_KEY) ? "Loaded from this browser · " + new Date().toLocaleString() : "New local workspace · no records stored yet.";
  } catch (error) {
    $("saveStatus").textContent = "Browser storage unavailable. This workspace cannot retain records in this session.";
  }
})();