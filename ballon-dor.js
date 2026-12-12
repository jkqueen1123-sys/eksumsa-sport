(function () {
  "use strict";
  const E = window.BallonDorEngine;
  const CONFIG = window.EKSUMSA_SUPABASE_CONFIG || {};
  const SUPABASE_URL = CONFIG.url || "";
  const SUPABASE_PUBLISHABLE_KEY = CONFIG.publishableKey || "";
  const db = window.supabase && window.supabase.createClient && SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      })
    : null;
  const STORAGE_KEY = "eksumsa-ballon-dor-v1";
  const MIGRATION_FLAG = "eksumsa-ballon-dor-cloud-migration-v1";
  const $ = function (id) { return document.getElementById(id); };
  let data = E.createEmptyData();
  let dataRevision = 0;
  let currentUser = null;
  let workspaceReady = false;
  let saveQueue = Promise.resolve();
  let activationInProgress = false;

  function uid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    return "rec-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
  }

  // Return confirmation links to this exact deployed page, not Supabase's localhost default.
  function authRedirectUrl() { return window.location.origin + window.location.pathname; }

  function setAuthMessage(message) {
    const status = $("loginStatus");
    if (status) status.textContent = message;
  }

  function showAuthGate(message) {
    const gate = $("authGate");
    const workspace = $("workspace");
    if (gate) gate.hidden = false;
    if (workspace) workspace.hidden = true;
    if (message) setAuthMessage(message);
  }

  function hasWorkspaceRecords(candidate) {
    return candidate.players.length || candidate.matches.length ||
      candidate.teamAchievements.length || candidate.honours.length ||
      Object.keys(candidate.votes || {}).length;
  }

  async function loadSharedData() {
    const results = await Promise.all([
      db.from("ballon_dor_workspace_meta").select("revision").eq("id", 1).single(),
      db.from("ballon_dor_players").select("*").order("name"),
      db.from("ballon_dor_matches").select("*").order("match_date", { ascending: false }),
      db.from("ballon_dor_team_achievements").select("*"),
      db.from("ballon_dor_honours").select("*"),
      db.from("ballon_dor_votes").select("*")
    ]);
    const failed = results.find(function (result) { return result.error; });
    if (failed) throw failed.error;

    dataRevision = Number(results[0].data.revision || 0);
    const players = results[1].data || [];
    const matches = results[2].data || [];
    const teams = results[3].data || [];
    const honours = results[4].data || [];
    const votes = results[5].data || [];
    const voteMap = {};

    votes.forEach(function (row) {
      voteMap[row.player_id] = {
        captains: row.captains,
        coaches: row.coaches,
        sportsDirectors: row.sports_directors,
        public: row.public
      };
    });

    data = {
      version: 1,
      players: players.map(function (row) {
        return { id: row.id, name: row.name, className: row.class_name, position: row.position };
      }),
      matches: matches.map(function (row) {
        return {
          id: row.id, playerId: row.player_id, competition: row.competition,
          date: row.match_date, fixture: row.fixture, minutes: row.minutes,
          goals: row.goals, assists: row.assists, manOfTheMatch: row.man_of_the_match,
          cleanSheet: row.clean_sheet, penaltySaves: row.penalty_saves,
          goalkeeperSaves: row.goalkeeper_saves, yellowCards: row.yellow_cards,
          redCards: row.red_cards, ownGoals: row.own_goals, verified: row.verified
        };
      }),
      teamAchievements: teams.map(function (row) {
        const finish = ["1","2","3","4","5"].includes(row.finish) ? Number(row.finish) : row.finish;
        return {
          id: row.id, playerId: row.player_id, competition: row.competition,
          type: row.achievement_type, finish: finish,
          teamMatchesPlayed: row.team_matches_played, playerMinutes: row.player_minutes,
          verified: row.verified
        };
      }),
      honours: honours.map(function (row) {
        return {
          id: row.id, playerId: row.player_id, competition: row.competition,
          award: row.award, verified: row.verified
        };
      }),
      votes: voteMap
    };
    E.validateData(data);

    // Preserve earlier browser-only records, but never overwrite existing cloud data.
    let migrationChecked = false;
    try { migrationChecked = localStorage.getItem(MIGRATION_FLAG) === "checked"; }
    catch (error) { migrationChecked = true; }
    if (!migrationChecked) {
      let legacy = null;
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) legacy = E.validateData(JSON.parse(raw));
      } catch (error) {
        console.warn("Legacy local Ballon d'Or data could not be read:", error);
      }
      if (!hasWorkspaceRecords(data) && legacy && hasWorkspaceRecords(legacy)) {
        if (confirm("Records from the old browser-only workspace were found. Import them into the shared EKSUMSA database now?")) {
          data = legacy;
          await saveData();
        }
      }
      try { localStorage.setItem(MIGRATION_FLAG, "checked"); } catch (error) {}
    }
  }

  function saveData() {
    if (!db || !currentUser || !workspaceReady) {
      return Promise.reject(new Error("Sign in with an authorised sports administrator account before saving."));
    }
    const snapshot = JSON.parse(JSON.stringify(data));
    const runSave = async function () {
      const status = $("saveStatus");
      if (status) status.textContent = "Saving to the shared EKSUMSA database…";
      const result = await db.rpc("save_ballon_dor_workspace", {
        p_players: snapshot.players,
        p_matches: snapshot.matches,
        p_team_achievements: snapshot.teamAchievements,
        p_honours: snapshot.honours,
        p_votes: snapshot.votes || {},
        p_expected_revision: dataRevision
      });
      if (result.error) throw result.error;
      dataRevision = Number(result.data);
      if (status) status.textContent = "Saved to the shared database · " + new Date().toLocaleString();
      return true;
    };

    saveQueue = saveQueue.then(runSave, runSave);
    return saveQueue.catch(function (error) {
      console.error("Shared Ballon d'Or save failed:", error);
      const status = $("saveStatus");
      if (status) status.textContent = "Save failed · " + (error.message || "Check your connection and try again.");
      const guidance = error.code === "40001"
        ? " Reload this page to receive the latest records, then re-enter your change."
        : " Export a JSON backup and retry.";
      alert("The shared workspace could not be saved. " + (error.message || "") + guidance);
      return false;
    });
  }

  async function activateSession(session) {
    if (!session || !session.user || activationInProgress) return;
    if (currentUser && currentUser.id === session.user.id && workspaceReady) return;
    activationInProgress = true;
    try {
      const email = String(session.user.email || "").trim().toLowerCase();
      const access = await db.from("admin_users").select("email,role,is_active").eq("email", email).maybeSingle();
      if (access.error) throw access.error;
      if (!access.data || !access.data.is_active) {
        showAuthGate("This email is not on the EKSUMSA Sports administrator list. Ask the project owner to authorise it.");
        await db.auth.signOut();
        return;
      }
      currentUser = session.user;
      await loadSharedData();
      workspaceReady = true;
      $("workspace").hidden = false;
      $("authGate").hidden = true;
      const emailLabel = $("sessionEmail");
      if (emailLabel) emailLabel.textContent = "Signed in as " + email;
      $("saveStatus").textContent = "Connected to the shared EKSUMSA database.";
      render();
    } catch (error) {
      console.error("Could not open the shared Ballon d'Or workspace:", error);
      currentUser = null;
      workspaceReady = false;
      showAuthGate("Could not load the shared workspace: " + (error.message || "Unknown error"));
    } finally {
      activationInProgress = false;
    }
  }

  function initializeAuth() {
    if (!db) {
      showAuthGate("The Supabase client could not be initialised. Check the project configuration and reload this page.");
      return;
    }
    db.auth.onAuthStateChange(function (event, session) {
      if (event === "SIGNED_IN" && session) {
        Promise.resolve().then(function () { return activateSession(session); });
      } else if (event === "SIGNED_OUT") {
        currentUser = null;
        workspaceReady = false;
        $("workspace").hidden = true;
        $("authGate").hidden = false;
      }
    });

    $("signInForm").addEventListener("submit", async function (event) {
      event.preventDefault();
      const email = $("loginEmail").value.trim().toLowerCase();
      const password = $("loginPassword").value;
      if (!email || !password) return;
      const button = $("signInButton");
      button.disabled = true;
      setAuthMessage("Signing in…");
      try {
        const response = await db.auth.signInWithPassword({ email: email, password: password });
        if (response.error) throw response.error;
        setAuthMessage("Signed in. Loading your workspace…");
      } catch (error) {
        const message = String(error.message || "Check your email and password.");
        setAuthMessage(/email not confirmed/i.test(message)
          ? "Your account exists but its email is not confirmed. Use Resend confirmation email below, then open the newest link in your inbox."
          : "Sign-in failed: " + message);
      } finally {
        button.disabled = false;
      }
    });

    $("resendConfirmationButton").addEventListener("click", async function () {
      const email = $("loginEmail").value.trim().toLowerCase();
      if (email !== "ayamolowoboluwatife@gmail.com") {
        setAuthMessage("Enter the approved super administrator email address to request its confirmation link.");
        return;
      }
      const button = $("resendConfirmationButton");
      button.disabled = true;
      setAuthMessage("Requesting a new confirmation email…");
      try {
        const response = await db.auth.resend({
          type: "signup",
          email: email,
          options: { emailRedirectTo: authRedirectUrl() }
        });
        if (response.error) throw response.error;
        setAuthMessage("Confirmation email requested. Check your inbox and Spam folder. Use the newest link; older links may have expired.");
      } catch (error) {
        const message = String(error.message || "Please try again later.");
        setAuthMessage(/rate limit|after \d+ seconds/i.test(message)
          ? "Supabase is temporarily limiting confirmation emails. Wait for the cooldown to pass, then try once."
          : "Could not resend confirmation email: " + message);
      } finally {
        button.disabled = false;
      }
    });

    $("signOutButton").addEventListener("click", async function () {
      const response = await db.auth.signOut();
      if (response.error) alert("Sign-out failed: " + response.error.message);
    });

    db.auth.getSession().then(function (response) {
      if (response.error) {
        showAuthGate("Authentication could not be checked: " + response.error.message);
      } else if (response.data.session) {
        return activateSession(response.data.session);
      } else {
        showAuthGate("Sign in with an authorised EKSUMSA Sports administrator email to open the shared workspace.");
      }
    });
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
      if (!confirm("Clear the shared EKSUMSA Ballon d'Or workspace for all administrators? Export a backup first if you need to keep it.")) return;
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

  initializeAuth();
})();