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
      if (saved.data?.status === "already_registered") {
        return json({ error: "This student number is already registered for the selected sport or sports." }, 409);
      }
      return json({
        success: true,
        message: "Your registration has been received. The Sports Directorate will review it before it appears on the official athlete roster.",
        linked_to_football: Boolean(saved.data?.linked_to_football),
      }, 201);
    }

    if (action === "admin-list" || action === "review") {
      const auth = await requireSportsAdmin(req, admin, anon);
      if (auth.error) return auth.error;

      if (action === "admin-list") {
        const result = await admin.from("sports_athletes")
          .select("id,full_name,student_number,whatsapp_number,email,class_name,registration_status,source,football_player_id,created_at,sports_athlete_sports(sport_key,status,other_sport_detail)")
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
          || !["approve", "reject"].includes(decision)) {
        return json({ error: "Choose a valid athlete registration and review decision." }, 400);
      }

      const athleteResult = await admin.from("sports_athletes")
        .select("id,football_player_id,registration_status")
        .eq("id", athleteId)
        .maybeSingle();
      if (athleteResult.error) throw athleteResult.error;
      if (!athleteResult.data) return json({ error: "Athlete registration not found." }, 404);

      const now = new Date().toISOString();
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

      return json({ success: true, message: decision === "approve" ? "Athlete registration approved." : "Pending sport registrations rejected." });
    }

    return json({ error: "Unsupported athlete registration action." }, 400);
  } catch (error) {
    console.error("athlete-registry error:", error);
    return json({ error: "We could not complete that request. Please try again or contact the Sports Directorate." }, 500);
  }
});
