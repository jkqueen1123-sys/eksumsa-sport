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
  let currentRole = null;
  let roleRecord = null;
  let workspaceReady = false;
  let lastTemporaryPassword = "";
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
    if ($("authGate")) $("authGate").hidden = false;
    ["workspace", "staffWorkspace", "playerWorkspace"].forEach(function (id) {
      if ($(id)) $(id).hidden = true;
    });
    if (message) setAuthMessage(message);
  }

  function showPasswordUpdate(message) {
    showAuthGate(message || "Set a new private password to finish activating your account.");
    $("signInForm").hidden = true;
    $("forgotPasswordButton").hidden = true;
    $("passwordUpdatePanel").hidden = false;
    $("newPassword").value = "";
    $("confirmNewPassword").value = "";
  }

  function resetAuthGateControls() {
    $("signInForm").hidden = false;
    $("forgotPasswordButton").hidden = false;
    $("passwordUpdatePanel").hidden = true;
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

  async function invokeUserAdmin(payload) {
    const response = await db.functions.invoke("manage-sports-users", { body: payload });
    if (response.error) throw response.error;
    if (response.data && response.data.error) throw new Error(response.data.error);
    return response.data;
  }

  function displayTemporaryPassword(password) {
    lastTemporaryPassword = String(password || "");
    $("temporaryPasswordValue").textContent = lastTemporaryPassword;
    $("temporaryPasswordPanel").hidden = !lastTemporaryPassword;
    if (lastTemporaryPassword) $("temporaryPasswordPanel").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function populateAccountPlayerSelect() {
    const select = $("newUserPlayer");
    if (!select) return;
    const selected = select.value;
    select.innerHTML = '<option value="">Select registered player</option>' + data.players
      .slice().sort(function (a, b) { return a.name.localeCompare(b.name); })
      .map(function (player) {
        return '<option value="' + esc(player.id) + '">' + esc(player.name + " · " + player.className) + "</option>";
      }).join("");
    if (data.players.some(function (player) { return player.id === selected; })) select.value = selected;
  }

  async function loadManagedUsers() {
    $("userAccessStatus").textContent = "Loading managed accounts…";
    try {
      const result = await invokeUserAdmin({ action: "list" });
      const users = result.users || [];
      $("userAccountsEmpty").hidden = users.length > 0;
      $("userAccountsWrap").hidden = users.length === 0;
      $("userAccountsBody").innerHTML = users.map(function (user) {
        const lastSignIn = user.last_sign_in_at ? new Date(user.last_sign_in_at).toLocaleString() : "Never";
        const status = user.is_active ? "Active" : "Disabled";
        const toggleLabel = user.is_active ? "Disable" : "Activate";
        return "<tr>" +
          "<td><strong>" + esc(user.email) + "</strong></td>" +
          "<td>" + esc(user.role) + (user.player_id ? '<div class="subtle">Linked player profile</div>' : "") + "</td>" +
          '<td><span class="tag ' + (user.is_active ? "good" : "pending") + '">' + status + "</span></td>" +
          "<td>" + esc(lastSignIn) + "</td>" +
          '<td><div class="toolbar">' +
          '<button class="btn secondary small" type="button" data-reset-user="' + esc(user.user_id) + '">Reset password</button>' +
          '<button class="btn secondary small" type="button" data-toggle-user="' + esc(user.user_id) + '" data-active="' + String(user.is_active) + '">' + toggleLabel + "</button>" +
          "</div></td></tr>";
      }).join("");
      $("userAccessStatus").textContent = "Accounts are provisioned by the super administrator. Temporary passwords are shown only when created or reset.";
    } catch (error) {
      $("userAccessStatus").textContent = "Could not load accounts: " + (error.message || "Try again.");
    }
  }

  async function loadStaffWorkspace(email) {
    const [playersResult, matchesResult] = await Promise.all([
      db.from("ballon_dor_players").select("id,name,class_name,position").order("name"),
      db.from("ballon_dor_matches").select("id,player_id,competition,match_date,fixture,minutes,goals,assists,verified").order("match_date", { ascending: false }).limit(40)
    ]);
    if (playersResult.error) throw playersResult.error;
    if (matchesResult.error) throw matchesResult.error;
    const players = playersResult.data || [];
    const playerMap = new Map(players.map(function (player) { return [player.id, player]; }));
    $("staffSessionEmail").textContent = "Signed in as " + email + " · Staff";
    $("staffMatchPlayer").innerHTML = '<option value="">Select player</option>' + players.map(function (player) {
      return '<option value="' + esc(player.id) + '">' + esc(player.name + " · " + player.class_name) + "</option>";
    }).join("");
    const matches = matchesResult.data || [];
    $("staffMatchesEmpty").hidden = matches.length > 0;
    $("staffMatchesWrap").hidden = matches.length === 0;
    $("staffMatchesBody").innerHTML = matches.map(function (match) {
      const player = playerMap.get(match.player_id);
      return "<tr><td><strong>" + esc(match.match_date) + "</strong><div class='subtle'>" + esc(match.fixture) + "</div></td>" +
        "<td>" + esc(player ? player.name : "Registered player") + "</td><td>" + esc(match.competition) + "</td>" +
        "<td>" + match.minutes + "</td><td>" + match.goals + "</td><td>" + match.assists + "</td>" +
        "<td>" + (match.verified ? '<span class="tag good">Verified</span>' : '<span class="tag pending">Pending review</span>') + "</td></tr>";
    }).join("");
  }

  async function loadPlayerWorkspace(email, playerId) {
    if (!playerId) throw new Error("This player account has not been linked to a registered player profile. Ask the super administrator to correct the account link.");
    const [playerResult, matchesResult, teamsResult, honoursResult] = await Promise.all([
      db.from("ballon_dor_players").select("*").eq("id", playerId).single(),
      db.from("ballon_dor_matches").select("*").eq("player_id", playerId).order("match_date", { ascending: false }),
      db.from("ballon_dor_team_achievements").select("*").eq("player_id", playerId),
      db.from("ballon_dor_honours").select("*").eq("player_id", playerId)
    ]);
    const failed = [playerResult, matchesResult, teamsResult, honoursResult].find(function (result) { return result.error; });
    if (failed) throw failed.error;
    const playerRow = playerResult.data;
    const player = { id: playerRow.id, name: playerRow.name, className: playerRow.class_name, position: playerRow.position };
    const matches = matchesResult.data || [];
    const teamAchievements = (teamsResult.data || []).map(function (row) {
      return { id: row.id, playerId: row.player_id, competition: row.competition, type: row.achievement_type,
        finish: ["1","2","3","4","5"].includes(row.finish) ? Number(row.finish) : row.finish,
        teamMatchesPlayed: row.team_matches_played, playerMinutes: row.player_minutes, verified: row.verified };
    });
    const honours = (honoursResult.data || []).map(function (row) {
      return { id: row.id, playerId: row.player_id, competition: row.competition, award: row.award, verified: row.verified };
    });
    const score = E.calculatePlayer(player, {
      matches: matches.map(function (row) {
        return { id: row.id, playerId: row.player_id, competition: row.competition, date: row.match_date,
          fixture: row.fixture, minutes: row.minutes, goals: row.goals, assists: row.assists,
          manOfTheMatch: row.man_of_the_match, cleanSheet: row.clean_sheet,
          penaltySaves: row.penalty_saves, goalkeeperSaves: row.goalkeeper_saves,
          yellowCards: row.yellow_cards, redCards: row.red_cards, ownGoals: row.own_goals, verified: row.verified };
      }),
      teamAchievements: teamAchievements,
      honours: honours
    });
    $("playerSessionEmail").textContent = "Signed in as " + email + " · Player";
    $("playerProfileName").textContent = player.name;
    $("playerProfilePosition").textContent = player.position;
    $("playerProfileClass").textContent = player.className;
    $("playerStatApps").textContent = score.appearances;
    $("playerStatGoals").textContent = score.goals;
    $("playerStatAssists").textContent = score.assists;
    $("playerStatPoints").textContent = fmt(score.totalPoints, 1);
    const verifiedMatches = matches.filter(function (row) { return row.verified; });
    $("playerMatchesEmpty").hidden = matches.length > 0;
    $("playerMatchesWrap").hidden = matches.length === 0;
    $("playerMatchesBody").innerHTML = matches.map(function (row) {
      return "<tr><td><strong>" + esc(row.match_date) + "</strong><div class='subtle'>" + esc(row.fixture) + "</div></td>" +
        "<td>" + esc(row.competition) + "</td><td>" + row.minutes + "</td><td>" + row.goals + "</td><td>" + row.assists + "</td>" +
        "<td>" + (row.verified ? '<span class="tag good">Verified</span>' : '<span class="tag pending">Pending review</span>') + "</td></tr>";
    }).join("");
  }

  async function activateSession(session) {
    if (!session || !session.user || activationInProgress) return;
    if (currentUser && currentUser.id === session.user.id && workspaceReady) return;
    if (session.user.user_metadata && session.user.user_metadata.must_change_password) {
      currentUser = session.user;
      showPasswordUpdate("Your account is ready. Set a private password before entering the workspace.");
      return;
    }
    activationInProgress = true;
    try {
      const email = String(session.user.email || "").trim().toLowerCase();
      const adminAccess = await db.from("admin_users").select("email,role,is_active").eq("email", email).maybeSingle();
      if (adminAccess.error) throw adminAccess.error;

      currentUser = session.user;
      if (adminAccess.data && adminAccess.data.is_active && ["super_admin", "admin"].includes(adminAccess.data.role)) {
        currentRole = adminAccess.data.role;
        roleRecord = null;
        await loadSharedData();
        workspaceReady = true;
        $("authGate").hidden = true;
        $("workspace").hidden = false;
        $("staffWorkspace").hidden = true;
        $("playerWorkspace").hidden = true;
        $("userAccessTab").hidden = currentRole !== "super_admin";
        $("sessionEmail").textContent = "Signed in as " + email + " · " + currentRole.replace("_", " ");
        $("saveStatus").textContent = "Connected to the shared EKSUMSA database.";
        populateAccountPlayerSelect();
        render();
        return;
      }

      const roleResult = await db.from("sports_user_roles")
        .select("role,is_active,player_id")
        .eq("user_id", session.user.id)
        .maybeSingle();
      if (roleResult.error) throw roleResult.error;
      if (!roleResult.data || !roleResult.data.is_active) {
        currentUser = null;
        currentRole = null;
        roleRecord = null;
        showAuthGate("This account is not active. Contact the EKSUMSA Sports super administrator.");
        await db.auth.signOut();
        return;
      }

      roleRecord = roleResult.data;
      currentRole = roleRecord.role;
      if (currentRole === "staff") {
        currentUser = null;
        currentRole = null;
        roleRecord = null;
        showAuthGate("Staff accounts now use the Match Centre Staff Desk. Open /match-center-admin.html to manage live fixtures, scores, statistics and commentary. Staff accounts do not have access to the Ballon d’Or workspace.");
        await db.auth.signOut();
        return;
      }
      $("authGate").hidden = true;
      $("workspace").hidden = true;
      if (currentRole === "staff") {
        $("staffWorkspace").hidden = false;
        $("playerWorkspace").hidden = true;
        await loadStaffWorkspace(email);
        workspaceReady = true;
      } else if (currentRole === "player") {
        $("staffWorkspace").hidden = true;
        $("playerWorkspace").hidden = false;
        await loadPlayerWorkspace(email, roleRecord.player_id);
        workspaceReady = true;
      } else {
        throw new Error("This account role is not enabled for the current sports workspace.");
      }
    } catch (error) {
      console.error("Could not open the EKSUMSA Sports workspace:", error);
      currentUser = null;
      currentRole = null;
      roleRecord = null;
      workspaceReady = false;
      showAuthGate("Could not open your workspace: " + (error.message || "Please sign in again."));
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
      if (event === "PASSWORD_RECOVERY") {
        showPasswordUpdate("Choose a new password to finish resetting your EKSUMSA Sports account.");
      } else if ((event === "SIGNED_IN" || event === "TOKEN_REFRESHED") && session) {
        Promise.resolve().then(function () { return activateSession(session); });
      } else if (event === "SIGNED_OUT") {
        currentUser = null;
        currentRole = null;
        roleRecord = null;
        workspaceReady = false;
        showAuthGate("Sign in with the email and password issued by EKSUMSA Sports.");
        resetAuthGateControls();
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
          ? "This account still needs email confirmation. Contact the super administrator."
          : "Sign-in failed: " + message);
      } finally {
        button.disabled = false;
      }
    });

    $("forgotPasswordButton").addEventListener("click", async function () {
      const email = $("loginEmail").value.trim().toLowerCase();
      if (!email) {
        setAuthMessage("Enter your email address first, then select Forgot password.");
        $("loginEmail").focus();
        return;
      }
      const button = $("forgotPasswordButton");
      button.disabled = true;
      setAuthMessage("Requesting a password reset…");
      try {
        const response = await db.auth.resetPasswordForEmail(email, { redirectTo: authRedirectUrl() });
        if (response.error) throw response.error;
        setAuthMessage("If this account exists, a password-reset email has been sent. Check your inbox and Spam folder.");
      } catch (error) {
        setAuthMessage("Could not request a password reset: " + (error.message || "Please try again later."));
      } finally {
        button.disabled = false;
      }
    });

    $("passwordUpdateForm").addEventListener("submit", async function (event) {
      event.preventDefault();
      const password = $("newPassword").value;
      const confirmPassword = $("confirmNewPassword").value;
      if (password.length < 10) {
        setAuthMessage("Use at least 10 characters for your new password.");
        return;
      }
      if (password !== confirmPassword) {
        setAuthMessage("The passwords do not match.");
        return;
      }
      const button = $("saveNewPasswordButton");
      button.disabled = true;
      setAuthMessage("Saving your new password…");
      try {
        const sessionBeforeUpdate = await db.auth.getSession();
        if (sessionBeforeUpdate.error) throw sessionBeforeUpdate.error;
        const signedInUser = sessionBeforeUpdate.data.session && sessionBeforeUpdate.data.session.user
          ? sessionBeforeUpdate.data.session.user
          : currentUser;
        const metadata = Object.assign({}, signedInUser && signedInUser.user_metadata || {}, { must_change_password: false });
        const response = await db.auth.updateUser({ password: password, data: metadata });
        if (response.error) throw response.error;
        $("passwordUpdatePanel").hidden = true;
        resetAuthGateControls();
        setAuthMessage("Password updated. Opening your workspace…");
        const sessionResponse = await db.auth.getSession();
        if (sessionResponse.error) throw sessionResponse.error;
        if (sessionResponse.data.session) await activateSession(sessionResponse.data.session);
      } catch (error) {
        setAuthMessage("Could not update password: " + (error.message || "Try again."));
      } finally {
        button.disabled = false;
      }
    });

    $("createUserForm").addEventListener("submit", async function (event) {
      event.preventDefault();
      if (currentRole !== "super_admin") {
        $("userAccessStatus").textContent = "Only the super administrator can create accounts.";
        return;
      }
      const email = $("newUserEmail").value.trim().toLowerCase();
      const role = $("newUserRole").value;
      const playerId = $("newUserPlayer").value;
      if (role === "player" && !playerId) {
        $("userAccessStatus").textContent = "Select the registered player profile for this account.";
        return;
      }
      const button = $("createUserButton");
      button.disabled = true;
      displayTemporaryPassword("");
      $("userAccessStatus").textContent = "Creating the account…";
      try {
        const result = await invokeUserAdmin({
          action: "create",
          email: email,
          full_name: $("newUserName").value.trim(),
          role: role,
          player_id: role === "player" ? playerId : null
        });
        displayTemporaryPassword(result.temporary_password);
        $("userAccessStatus").textContent = "Account created for " + result.user.email + ". Copy the temporary password and share it privately.";
        $("createUserForm").reset();
        $("newUserPlayerWrap").hidden = true;
        populateAccountPlayerSelect();
        await loadManagedUsers();
      } catch (error) {
        $("userAccessStatus").textContent = "Account creation failed: " + (error.message || "Try again.");
      } finally {
        button.disabled = false;
      }
    });

    $("newUserRole").addEventListener("change", function () {
      $("newUserPlayerWrap").hidden = $("newUserRole").value !== "player";
    });
    $("copyTemporaryPassword").addEventListener("click", async function () {
      if (!lastTemporaryPassword) return;
      try {
        await navigator.clipboard.writeText(lastTemporaryPassword);
        $("copyTemporaryPassword").textContent = "Copied";
      } catch (error) {
        $("userAccessStatus").textContent = "Select and copy the temporary password manually.";
      }
    });
    $("refreshUserAccounts").addEventListener("click", loadManagedUsers);
    $("userAccessTab").addEventListener("click", loadManagedUsers);

    document.addEventListener("click", async function (event) {
      const resetButton = event.target.closest("[data-reset-user]");
      if (resetButton) {
        resetButton.disabled = true;
        try {
          const result = await invokeUserAdmin({ action: "reset-password", user_id: resetButton.dataset.resetUser });
          displayTemporaryPassword(result.temporary_password);
          $("userAccessStatus").textContent = "A new temporary password was created. Share it privately with the account holder.";
          await loadManagedUsers();
        } catch (error) {
          $("userAccessStatus").textContent = "Password reset failed: " + (error.message || "Try again.");
        } finally {
          resetButton.disabled = false;
        }
        return;
      }

      const toggleButton = event.target.closest("[data-toggle-user]");
      if (toggleButton) {
        toggleButton.disabled = true;
        try {
          const isActive = toggleButton.dataset.active !== "true";
          await invokeUserAdmin({ action: "set-active", user_id: toggleButton.dataset.toggleUser, is_active: isActive });
          $("userAccessStatus").textContent = isActive ? "Account activated." : "Account disabled. Workspace access is blocked by the database role check.";
          await loadManagedUsers();
        } catch (error) {
          $("userAccessStatus").textContent = "Account status could not be changed: " + (error.message || "Try again.");
        } finally {
          toggleButton.disabled = false;
        }
      }
    });

    $("staffMatchForm").addEventListener("submit", async function (event) {
      event.preventDefault();
      if (currentRole !== "staff") return;
      const playerId = $("staffMatchPlayer").value;
      if (!playerId) {
        $("staffMatchStatus").textContent = "Select a registered player.";
        return;
      }
      const button = $("staffSubmitMatchButton");
      button.disabled = true;
      $("staffMatchStatus").textContent = "Submitting the record for verification…";
      try {
        const response = await db.from("ballon_dor_matches").insert({
          id: uid(),
          player_id: playerId,
          competition: $("staffMatchCompetition").value.trim(),
          match_date: $("staffMatchDate").value,
          fixture: $("staffMatchFixture").value.trim(),
          minutes: Number($("staffMatchMinutes").value),
          goals: Number($("staffMatchGoals").value || 0),
          assists: Number($("staffMatchAssists").value || 0),
          man_of_the_match: $("staffMatchMotm").checked,
          clean_sheet: $("staffMatchClean").checked,
          penalty_saves: Number($("staffMatchPenaltySaves").value || 0),
          goalkeeper_saves: Number($("staffMatchKeeperSaves").value || 0),
          yellow_cards: Number($("staffMatchYellow").value || 0),
          red_cards: Number($("staffMatchRed").value || 0),
          own_goals: Number($("staffMatchOwnGoals").value || 0),
          verified: false
        });
        if (response.error) throw response.error;
        $("staffMatchStatus").textContent = "Match record submitted. It is pending administrator verification and does not affect the score yet.";
        $("staffMatchForm").reset();
        $("staffMatchMinutes").value = "60";
        await loadStaffWorkspace(currentUser.email);
      } catch (error) {
        $("staffMatchStatus").textContent = "Record could not be submitted: " + (error.message || "Check the details and try again.");
      } finally {
        button.disabled = false;
      }
    });

    ["signOutButton", "staffSignOutButton", "playerSignOutButton"].forEach(function (id) {
      if ($(id)) $(id).addEventListener("click", async function () {
        const response = await db.auth.signOut();
        if (response.error) alert("Sign-out failed: " + response.error.message);
      });
    });

    db.auth.getSession().then(function (response) {
      if (response.error) {
        showAuthGate("Authentication could not be checked: " + response.error.message);
      } else if (response.data.session) {
        return activateSession(response.data.session);
      } else {
        showAuthGate("Sign in with the email and password issued by EKSUMSA Sports.");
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
    populateAccountPlayerSelect();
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