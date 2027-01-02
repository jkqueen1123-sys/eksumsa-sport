import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
const secretKey = secretKeysRaw
  ? JSON.parse(secretKeysRaw)["default"]
  : (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
const publishableKeysRaw = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
const publishableKey = publishableKeysRaw
  ? JSON.parse(publishableKeysRaw)["default"]
  : (Deno.env.get("SUPABASE_ANON_KEY") ?? "");

const headers = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Origin": "*",
  "Content-Type": "application/json",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers });

const clean = (value: unknown, max = 120) =>
  String(value ?? "").trim().replace(/\s+/g, " ").slice(0, max);

const allowedSports = new Set([
  "football", "basketball", "volleyball", "badminton", "lawn_tennis",
  "table_tennis", "swimming", "chess", "scrabble", "ludo",
  "console_games", "handball", "athletics", "other",
]);

function normalizeWhatsapp(value: unknown): string {
  const raw = clean(value, 40);
  let digits = raw.replace(/[^0-9+]/g, "");
  if (digits.startsWith("00")) digits = "+" + digits.slice(2);
  if (digits.startsWith("0")) digits = "+234" + digits.slice(1);
  else if (digits.startsWith("234")) digits = "+" + digits;
  if (!digits.startsWith("+") && /^\d{10,15}$/.test(digits)) digits = "+" + digits;
  if (!/^\+[1-9]\d{9,14}$/.test(digits)) {
    throw new Error("Enter a valid WhatsApp number, including the country code if it is not a Nigerian number.");
  }
  return digits;
}

function isAllowedOrigin(origin: string): boolean {
  return origin === "https://eksumsa-sport.vercel.app"
    || origin === "http://localhost:3000"
    || /^https:\/\/eksumsa-sport(?:-[a-z0-9-]+)?-jkqueen1123-9163s-projects\.vercel\.app$/.test(origin);
}

async function sha256(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function requireSportsAdmin(req: Request, admin: any, anon: any) {
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token || token === authHeader) {
    return { error: json({ error: "Sign in with an authorised Sports Directorate account." }, 401) };
  }
  const userResult = await anon.auth.getUser(token);
  const user = userResult.data?.user;
  if (userResult.error || !user?.email) {
    return { error: json({ error: "Your session has expired. Sign in again." }, 401) };
  }
  const adminResult = await admin.from("admin_users")
    .select("role,is_active")
    .eq("email", String(user.email).trim().toLowerCase())
    .maybeSingle();
  if (adminResult.error) throw adminResult.error;
  if (!adminResult.data || !adminResult.data.is_active
      || !["super_admin", "admin"].includes(adminResult.data.role)) {
    return { error: json({ error: "Only Sports administrators can review athlete registrations." }, 403) };
  }
  return { user, role: adminResult.data.role };
}


async function provisionAthleteAccount(admin: any, athleteId: string, redirectTo: string) {
  const athleteResult = await admin.from("sports_athletes")
    .select("id,email,registration_status,football_player_id")
    .eq("id", athleteId)
    .single();
  if (athleteResult.error) throw athleteResult.error;
  const athlete = athleteResult.data;
  if (athlete.registration_status !== "approved") throw new Error("Approve the athlete registration before granting dashboard access.");
  const email = String(athlete.email ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("A valid email address is required before dashboard access can be issued.");

  const existingAccount = await admin.from("sports_athlete_accounts")
    .select("athlete_id,user_id,status")
    .eq("athlete_id", athleteId)
    .maybeSingle();
  if (existingAccount.error) throw existingAccount.error;
  if (existingAccount.data?.status === "active") return { invited: false, already_active: true };
  if (existingAccount.data?.status === "revoked") {
    const update = await admin.from("sports_athlete_accounts")
      .update({ status: "active", updated_at: new Date().toISOString() })
      .eq("athlete_id", athleteId);
    if (update.error) throw update.error;
    return { invited: false, reactivated: true };
  }

  const adminEmail = await admin.from("admin_users")
    .select("email").ilike("email", email).maybeSingle();
  if (adminEmail.error) throw adminEmail.error;
  if (adminEmail.data) throw new Error("This email is already assigned to a Sports administrator. Use a separate athlete email address.");

  const usersResult = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (usersResult.error) throw usersResult.error;
  let authUser = (usersResult.data?.users ?? []).find((u: any) =>
    String(u.email ?? "").trim().toLowerCase() === email
  );

  if (authUser) {
    const existingAccountForUser = await admin.from("sports_athlete_accounts")
      .select("athlete_id").eq("user_id", authUser.id).maybeSingle();
    if (existingAccountForUser.error) throw existingAccountForUser.error;
    if (existingAccountForUser.data && existingAccountForUser.data.athlete_id !== athleteId) {
      throw new Error("This email is already linked to another athlete account.");
    }

    const sportsRole = await admin.from("sports_user_roles")
      .select("role,player_id,is_active")
      .eq("user_id", authUser.id)
      .maybeSingle();
    if (sportsRole.error) throw sportsRole.error;
    if (sportsRole.data && sportsRole.data.role !== "player") {
      throw new Error("This email is already used for a staff or administrator account. Use a separate athlete email address.");
    }
    if (sportsRole.data && athlete.football_player_id && sportsRole.data.player_id !== athlete.football_player_id) {
      throw new Error("This email is already linked to a different football player profile.");
    }
    if (!authUser.email_confirmed_at) {
      const metadata = authUser.user_metadata ?? {};
      const wasInvitedForThisAthlete = metadata.athlete_portal === true && metadata.athlete_id === athleteId;
      if (!wasInvitedForThisAthlete) {
        throw new Error("An account already exists for this email but its address has not been verified. Contact the Sports Directorate to resolve it.");
      }
    }
  } else {
    const invite = await admin.auth.admin.inviteUserByEmail(email, {
      data: { athlete_portal: true, athlete_id: athleteId },
      redirectTo,
    });
    if (invite.error || !invite.data.user) {
      const msg = invite.error?.message ?? "Could not send the athlete access invitation.";
      throw new Error(/already|registered|exists/i.test(msg)
        ? "An account already exists for this email. Contact the Sports Directorate to link it safely."
        : msg);
    }
    authUser = invite.data.user;
  }

  const link = await admin.from("sports_athlete_accounts").insert({
    athlete_id: athleteId,
    user_id: authUser.id,
    email,
    status: "active",
    invited_at: new Date().toISOString(),
    activated_at: authUser.email_confirmed_at ? new Date().toISOString() : null,
  });
  if (link.error) throw link.error;
  return { invited: !authUser.email_confirmed_at, already_active: false };
}

async function requireAthleteAccount(req: Request, admin: any, anon: any) {
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token || token === authHeader) return { error: json({ error: "Sign in to open your athlete dashboard." }, 401) };
  const userResult = await anon.auth.getUser(token);
  const user = userResult.data?.user;
  if (userResult.error || !user?.email) return { error: json({ error: "Your session has expired. Sign in again." }, 401) };
  const account = await admin.from("sports_athlete_accounts")
    .select("athlete_id,email,status")
    .eq("user_id", user.id)
    .maybeSingle();
  if (account.error) throw account.error;
  if (!account.data || account.data.status !== "active") {
    return { error: json({ error: "Athlete dashboard access has not been activated for this account. Your registration may still be under review." }, 403) };
  }
  const athlete = await admin.from("sports_athletes")
    .select("id,full_name,student_number,class_name,registration_status,football_player_id")
    .eq("id", account.data.athlete_id)
    .maybeSingle();
  if (athlete.error) throw athlete.error;
  if (!athlete.data || athlete.data.registration_status !== "approved") {
    return { error: json({ error: "Your athlete registration is not currently approved." }, 403) };
  }
  return { user, account: account.data, athlete: athlete.data };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!supabaseUrl || !secretKey || !publishableKey) {
    return json({ error: "Athlete registration is temporarily unavailable." }, 500);
  }

  try {
    const origin = req.headers.get("origin") ?? "";
    if (origin && !isAllowedOrigin(origin)) {
      return json({ error: "This website is not allowed to submit athlete registrations." }, 403);
    }

    const body = await req.json();
    const action = String(body.action ?? "");
    const admin = createClient(supabaseUrl, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const anon = createClient(supabaseUrl, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    if (action === "register") {
      // Quiet honeypot for basic bot filtering.
      if (clean(body.website, 200)) return json({ success: true, message: "Registration received." }, 201);

      const fullName = clean(body.full_name, 100);
      const nickname = clean(body.nickname, 60);
      const studentNumber = clean(body.student_number, 40).toUpperCase();
      const whatsapp = normalizeWhatsapp(body.whatsapp_number);
      const email = clean(body.email, 254).toLowerCase();
      const className = clean(body.class_name, 60);
      const sports = Array.isArray(body.sports)
        ? Array.from(new Set(body.sports.map((s: unknown) => clean(s, 40))))
        : [];
      const otherDetail = clean(body.other_sport_detail, 80);

      if (fullName.length < 2 || studentNumber.length < 3 || className.length < 2
          || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return json({ error: "Check your name, student number, class and email, then try again." }, 400);
      }
      if (!sports.length || sports.length > allowedSports.size
          || sports.some((sport: string) => !allowedSports.has(sport))) {
        return json({ error: "Select at least one sport from the list." }, 400);
      }
      if (sports.includes("other") && otherDetail.length < 2) {
        return json({ error: "Please name the additional sport you want to register for." }, 400);
      }

      const ip = req.headers.get("cf-connecting-ip")
        || req.headers.get("x-real-ip")
        || (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim()
        || "unknown";
      const ipHash = await sha256(ip + "|" + supabaseUrl);
      const rate = await admin.rpc("consume_sports_athlete_registration_limit", { p_ip_hash: ipHash });
      if (rate.error) throw rate.error;
      if (rate.data !== true) {
        return json({ error: "Too many registration attempts from this connection. Please try again in a few minutes." }, 429);
      }

      const saved = await admin.rpc("register_sports_athlete", {
        p_full_name: fullName,
        p_student_number: studentNumber,
        p_whatsapp_number: whatsapp,
        p_email: email,
        p_class_name: className,
        p_sports: sports,
        p_other_sport_detail: sports.includes("other") ? otherDetail : null,
      });
      if (saved.error) {
        const message = String(saved.error.message ?? "");
        if (/duplicate key|sports_athletes_student_number_unique/i.test(message)) {
          return json({ error: "A registration already exists for this student number. Contact the Sports Directorate if you need to update it." }, 409);
        }
        throw saved.error;
      }
      if (saved.data?.status === "needs_review") {
        return json({ error: "We found a possible existing football record with the same name and class. Please contact the Sports Directorate so your profiles can be linked correctly." }, 409);
      }
      if (saved.data?.status === "matric_already_registered") {
        return json({ error: "This matric number has already been used for an athlete registration. Each student can register only once. Contact the Sports Directorate if you need a correction." }, 409);
      }
      if (saved.data?.status === "already_registered") {
        return json({ error: "This student number is already registered for the selected sport or sports." }, 409);
      }
      if (saved.data?.athlete_id) {
        const identityUpdate = await admin.from("sports_athletes")
          .update({ nickname: nickname || null, updated_at: new Date().toISOString() })
          .eq("id", saved.data.athlete_id);
        if (identityUpdate.error) throw identityUpdate.error;
      }
      return json({
        success: true,
        message: "Your registration has been received. The Sports Directorate will review it before it appears on the official athlete roster.",
        linked_to_football: Boolean(saved.data?.linked_to_football),
      }, 201);
    }

    if (action === "dashboard") {
      const auth = await requireAthleteAccount(req, admin, anon);
      if (auth.error) return auth.error;
      const athleteId = auth.athlete.id;
      const sportsResult = await admin.from("sports_athlete_sports")
        .select("sport_key,status,other_sport_detail")
        .eq("athlete_id", athleteId)
        .order("sport_key");
      if (sportsResult.error) throw sportsResult.error;
      const approvedSports = (sportsResult.data ?? []).filter((s: any) => s.status === "approved").map((s: any) => s.sport_key);
      const [training, competitions, suggestions] = await Promise.all([
        approvedSports.length ? admin.from("sports_training_sessions")
          .select("id,sport_key,title,description,venue,starts_at,ends_at,status")
          .in("sport_key", approvedSports)
          .eq("status", "scheduled")
          .gte("starts_at", new Date(Date.now() - 86400000).toISOString())
          .order("starts_at").limit(100) : Promise.resolve({data:[],error:null}),
        approvedSports.length ? admin.from("sports_upcoming_competitions")
          .select("id,sport_key,name,description,venue,starts_at,registration_deadline,registration_url,status")
          .in("sport_key", approvedSports)
          .in("status", ["upcoming","registration_open","confirmed"])
          .gte("starts_at", new Date(Date.now() - 86400000).toISOString())
          .order("starts_at").limit(100) : Promise.resolve({data:[],error:null}),
        admin.from("sports_athlete_suggestions")
          .select("id,category,subject,message,status,created_at,admin_note")
          .eq("athlete_id", athleteId).order("created_at",{ascending:false}).limit(10)
      ]);
      if (training.error) throw training.error;
      if (competitions.error) throw competitions.error;
      if (suggestions.error) throw suggestions.error;
      await admin.from("sports_athlete_accounts")
        .update({activated_at: new Date().toISOString(),updated_at:new Date().toISOString()})
        .eq("athlete_id", athleteId).is("activated_at",null);
      return json({
        athlete: auth.athlete,
        sports: sportsResult.data ?? [],
        training: training.data ?? [],
        competitions: competitions.data ?? [],
        suggestions: suggestions.data ?? [],
      });
    }

    if (action === "suggestion-create") {
      const auth = await requireAthleteAccount(req, admin, anon);
      if (auth.error) return auth.error;
      const category = clean(body.category, 30);
      const subject = clean(body.subject, 120);
      const message = String(body.message ?? "").trim().slice(0, 2000);
      if (!["training","competitions","facilities","welfare","other"].includes(category)
          || subject.length < 3 || message.length < 10) {
        return json({ error: "Choose a suggestion category and provide a subject and message of at least 10 characters." }, 400);
      }
      const saved = await admin.from("sports_athlete_suggestions").insert({
        athlete_id: auth.athlete.id, category, subject, message,
      }).select("id,category,subject,message,status,created_at").single();
      if (saved.error) throw saved.error;
      return json({ success: true, suggestion: saved.data });
    }

    if (action === "admin-list" || action === "review" || action === "admin-programming-list" || action === "save-training" || action === "save-competition" || action === "update-suggestion" || action === "update-sport-details") {
      const auth = await requireSportsAdmin(req, admin, anon);
      if (auth.error) return auth.error;

      if (action === "admin-programming-list") {
        const [training, competitions, suggestions] = await Promise.all([
          admin.from("sports_training_sessions").select("*").order("starts_at",{ascending:true}).limit(300),
          admin.from("sports_upcoming_competitions").select("*").order("starts_at",{ascending:true}).limit(300),
          admin.from("sports_athlete_suggestions")
            .select("id,category,subject,message,status,admin_note,created_at,sports_athletes(full_name,class_name,student_number)")
            .order("created_at",{ascending:false}).limit(300),
        ]);
        if (training.error) throw training.error;
        if (competitions.error) throw competitions.error;
        if (suggestions.error) throw suggestions.error;
        return json({training:training.data??[],competitions:competitions.data??[],suggestions:suggestions.data??[]});
      }

      if (action === "save-training" || action === "save-competition") {
        const sportKey = clean(body.sport_key,40);
        const title = clean(body.title ?? body.name,140);
        const startsAt = clean(body.starts_at,50);
        const venue = clean(body.venue,160);
        const description = clean(body.description,1200);
        const endsAt = clean(body.ends_at,50);
        const deadline = clean(body.registration_deadline,50);
        if (!allowedSports.has(sportKey) || title.length < 2 || !Number.isFinite(Date.parse(startsAt))) {
          return json({error:"Choose a sport, enter a title and provide a valid date and time."},400);
        }
        const common = {sport_key:sportKey,description:description||null,venue:venue||null,starts_at:new Date(startsAt).toISOString(),updated_at:new Date().toISOString()};
        if(action==="save-training"){
          const payload = {...common,title,ends_at:endsAt&&Number.isFinite(Date.parse(endsAt))?new Date(endsAt).toISOString():null,status:"scheduled",created_by:auth.user.id};
          const saved = body.id
            ? await admin.from("sports_training_sessions").update(payload).eq("id",clean(body.id,50)).select().single()
            : await admin.from("sports_training_sessions").insert(payload).select().single();
          if(saved.error)throw saved.error;
          return json({success:true,record:saved.data});
        }
        const registrationUrl = clean(body.registration_url,500);
        if(registrationUrl && !/^https:\/\//i.test(registrationUrl)) return json({error:"Competition registration links must use https."},400);
        const payload = {...common,name:title,registration_deadline:deadline&&Number.isFinite(Date.parse(deadline))?new Date(deadline).toISOString():null,registration_url:registrationUrl||null,status:clean(body.status,30)||"upcoming",created_by:auth.user.id};
        const saved = body.id
          ? await admin.from("sports_upcoming_competitions").update(payload).eq("id",clean(body.id,50)).select().single()
          : await admin.from("sports_upcoming_competitions").insert(payload).select().single();
        if(saved.error)throw saved.error;
        return json({success:true,record:saved.data});
      }

      if (action === "update-suggestion") {
        const id = clean(body.id,50), status = clean(body.status,30), note = clean(body.admin_note,1000);
        if(!["new","reviewing","resolved","closed"].includes(status)) return json({error:"Choose a valid suggestion status."},400);
        const saved=await admin.from("sports_athlete_suggestions").update({
          status,admin_note:note||null,reviewed_by:auth.user.id,reviewed_at:new Date().toISOString()
        }).eq("id",id).select("id,status,admin_note").single();
        if(saved.error)throw saved.error;
        return json({success:true,suggestion:saved.data});
      }

      if (action === "update-sport-details") {
        const athleteId = clean(body.athlete_id, 50);
        const sportKey = clean(body.sport_key, 40);
        const teamName = clean(body.team_name, 80);
        const playingPosition = clean(body.playing_position, 80);
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(athleteId)
            || !allowedSports.has(sportKey)) {
          return json({error:"Choose a valid athlete and sport."},400);
        }
        const saved = await admin.from("sports_athlete_sports").update({
          team_name: teamName || null,
          playing_position: playingPosition || null,
        }).eq("athlete_id",athleteId).eq("sport_key",sportKey)
          .select("athlete_id,sport_key,team_name,playing_position").maybeSingle();
        if(saved.error)throw saved.error;
        if(!saved.data)return json({error:"That athlete is not registered for the selected sport."},404);
        return json({success:true,record:saved.data,message:"Athlete team and position details saved."});
      }

      if (action === "admin-list") {
        const result = await admin.from("sports_athletes")
          .select("id,full_name,nickname,student_number,whatsapp_number,email,class_name,registration_status,source,football_player_id,created_at,sports_athlete_sports(sport_key,status,other_sport_detail,team_name,playing_position),sports_athlete_accounts(status,invited_at,activated_at)")
          .order("created_at", { ascending: false })
          .limit(500);
        if (result.error) throw result.error;
        const athletes = (result.data ?? []).sort((a: any, b: any) => {
          const aPending = a.registration_status === "pending" || (a.sports_athlete_sports ?? []).some((s: any) => s.status === "pending");
          const bPending = b.registration_status === "pending" || (b.sports_athlete_sports ?? []).some((s: any) => s.status === "pending");
          return Number(bPending) - Number(aPending)
            || new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        });
        return json({ athletes });
      }

      const athleteId = clean(body.athlete_id, 50);
      const decision = clean(body.decision, 20);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(athleteId)
          || !["approve", "reject", "grant"].includes(decision)) {
        return json({ error: "Choose a valid athlete registration and review decision." }, 400);
      }

      const athleteResult = await admin.from("sports_athletes")
        .select("id,football_player_id,registration_status,email")
        .eq("id", athleteId)
        .maybeSingle();
      if (athleteResult.error) throw athleteResult.error;
      if (!athleteResult.data) return json({ error: "Athlete registration not found." }, 404);

      const now = new Date().toISOString();
      if (decision === "grant") {
        const account = await provisionAthleteAccount(admin, athleteId, "https://eksumsa-sport.vercel.app/athlete-dashboard.html");
        return json({success:true,account_invited:Boolean(account.invited),message:account.invited?"Athlete dashboard invitation sent.":"Athlete dashboard access is active."});
      }
      const sportUpdate = await admin.from("sports_athlete_sports")
        .update({
          status: decision === "approve" ? "approved" : "rejected",
          reviewed_at: now,
          reviewed_by: auth.user.id,
        })
        .eq("athlete_id", athleteId)
        .eq("status", "pending");
      if (sportUpdate.error) throw sportUpdate.error;

      if (decision === "approve") {
        const update = await admin.from("sports_athletes").update({
          registration_status: "approved",
          reviewed_at: now,
          reviewed_by: auth.user.id,
          updated_at: now,
        }).eq("id", athleteId);
        if (update.error) throw update.error;
      } else {
        const existingApproved = await admin.from("sports_athlete_sports")
          .select("sport_key")
          .eq("athlete_id", athleteId)
          .eq("status", "approved");
        if (existingApproved.error) throw existingApproved.error;
        if (!athleteResult.data.football_player_id && !(existingApproved.data ?? []).length) {
          const update = await admin.from("sports_athletes").update({
            registration_status: "rejected",
            reviewed_at: now,
            reviewed_by: auth.user.id,
            updated_at: now,
          }).eq("id", athleteId);
          if (update.error) throw update.error;
        }
      }

      if (decision === "approve") {
        const account = await provisionAthleteAccount(admin, athleteId, "https://eksumsa-sport.vercel.app/athlete-dashboard.html");
        return json({
          success: true,
          account_invited: Boolean(account.invited),
          message: account.invited
            ? "Athlete approved. A dashboard invitation has been sent to the registered email address."
            : account.already_active
              ? "Athlete registration is approved and dashboard access is already active."
              : "Athlete approved and dashboard access is active."
        });
      }
      return json({ success: true, message: "Pending sport registrations rejected." });
    }

    return json({ error: "Unsupported athlete registration action." }, 400);
  } catch (error) {
    console.error("athlete-registry error:", error);
    return json({ error: "We could not complete that request. Please try again or contact the Sports Directorate." }, 500);
  }
});
