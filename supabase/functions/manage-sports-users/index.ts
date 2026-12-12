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

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Origin": "*",
  "Content-Type": "application/json",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function temporaryPassword() {
  // UUID entropy plus a small complexity suffix; returned once to the super admin.
  return crypto.randomUUID().replaceAll("-", "") + "aA7!";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!supabaseUrl || !secretKey || !publishableKey) {
    console.error("Supabase function is missing a required platform key.");
    return json({ error: "Account service is not configured." }, 500);
  }

  try {
    const origin = req.headers.get("origin") ?? "";
    const allowedOrigin = origin === "https://eksumsa-sport.vercel.app"
      || origin === "http://localhost:3000"
      || /^https:\/\/eksumsa-sport(?:-[a-z0-9-]+)?-jkqueen1123-9163s-projects\.vercel\.app$/.test(origin);
    if (origin && !allowedOrigin) return json({ error: "This website is not allowed to manage accounts." }, 403);

    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token || token === authHeader) return json({ error: "Sign in as the super administrator first." }, 401);

    const callerClient = createClient(supabaseUrl, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authHeader } },
    });
    const { data: callerData, error: callerError } = await callerClient.auth.getUser(token);
    if (callerError || !callerData.user?.email) {
      return json({ error: "Your session is invalid or has expired. Sign in again." }, 401);
    }

    const admin = createClient(supabaseUrl, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const callerEmail = callerData.user.email.trim().toLowerCase();
    const { data: adminRow, error: adminError } = await admin
      .from("admin_users")
      .select("role,is_active")
      .eq("email", callerEmail)
      .maybeSingle();

    if (adminError) throw adminError;
    if (!adminRow || adminRow.role !== "super_admin" || !adminRow.is_active) {
      return json({ error: "Only the active super administrator can manage accounts." }, 403);
    }

    const body = await req.json();
    const action = String(body.action ?? "");

    if (action === "list") {
      const { data: rows, error } = await admin
        .from("sports_user_roles")
        .select("user_id,email,role,is_active,player_id,created_at")
        .in("role", ["staff", "player"])
        .order("created_at", { ascending: false });
      if (error) throw error;

      const { data: authUsers, error: usersError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      if (usersError) throw usersError;
      const authById = new Map(authUsers.users.map((u) => [u.id, u]));
      const users = (rows ?? []).map((row) => {
        const authUser = authById.get(row.user_id);
        return {
          user_id: row.user_id,
          email: row.email,
          role: row.role,
          is_active: row.is_active,
          player_id: row.player_id,
          created_at: row.created_at,
          last_sign_in_at: authUser?.last_sign_in_at ?? null,
        };
      });
      return json({ users });
    }

    if (action === "create") {
      const email = String(body.email ?? "").trim().toLowerCase();
      const role = String(body.role ?? "");
      const playerId = role === "player" ? String(body.player_id ?? "") : null;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Enter a valid email address." }, 400);
      if (!["staff", "player"].includes(role)) return json({ error: "Choose Staff or Player." }, 400);
      if (role === "player" && !playerId) return json({ error: "Select the registered player profile to link." }, 400);

      if (role === "player") {
        const { data: player, error: playerError } = await admin
          .from("ballon_dor_players")
          .select("id")
          .eq("id", playerId)
          .maybeSingle();
        if (playerError) throw playerError;
        if (!player) return json({ error: "The selected player profile was not found." }, 404);
        const { data: linked, error: linkedError } = await admin
          .from("sports_user_roles")
          .select("user_id")
          .eq("player_id", playerId)
          .eq("is_active", true)
          .maybeSingle();
        if (linkedError) throw linkedError;
        if (linked) return json({ error: "This player already has an active login." }, 409);
      }

      const password = temporaryPassword();
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: String(body.full_name ?? "").trim(), must_change_password: true },
      });
      if (createError || !created.user) {
        return json({ error: createError?.message ?? "Could not create the account." }, 400);
      }

      const { error: roleError } = await admin.from("sports_user_roles").insert({
        user_id: created.user.id,
        email,
        role,
        player_id: playerId,
        is_active: true,
      });
      if (roleError) {
        await admin.auth.admin.deleteUser(created.user.id);
        throw roleError;
      }

      return json({
        user: { user_id: created.user.id, email, role, is_active: true, player_id: playerId },
        temporary_password: password,
      }, 201);
    }

    if (action === "reset-password") {
      const userId = String(body.user_id ?? "");
      const { data: roleRow, error: roleError } = await admin
        .from("sports_user_roles")
        .select("user_id,role")
        .eq("user_id", userId)
        .in("role", ["staff", "player"])
        .maybeSingle();
      if (roleError) throw roleError;
      if (!roleRow) return json({ error: "Managed account not found." }, 404);

      const password = temporaryPassword();
      const { data: authUser, error } = await admin.auth.admin.getUserById(userId);
      if (error || !authUser.user) return json({ error: "The authentication account was not found." }, 404);
      const metadata = { ...(authUser.user.user_metadata ?? {}), must_change_password: true };
      const { error: updateError } = await admin.auth.admin.updateUserById(userId, {
        password,
        user_metadata: metadata,
      });
      if (updateError) throw updateError;
      return json({ user_id: userId, temporary_password: password });
    }

    if (action === "set-active") {
      const userId = String(body.user_id ?? "");
      const isActive = Boolean(body.is_active);
      const { data: roleRow, error: roleError } = await admin
        .from("sports_user_roles")
        .select("user_id,role")
        .eq("user_id", userId)
        .in("role", ["staff", "player"])
        .maybeSingle();
      if (roleError) throw roleError;
      if (!roleRow) return json({ error: "Managed account not found." }, 404);
      const { error } = await admin
        .from("sports_user_roles")
        .update({ is_active: isActive, updated_at: new Date().toISOString() })
        .eq("user_id", userId);
      if (error) throw error;
      return json({ user_id: userId, is_active: isActive });
    }

    return json({ error: "Unsupported account-management action." }, 400);
  } catch (error) {
    console.error("manage-sports-users failed:", error);
    return json({ error: error instanceof Error ? error.message : "Account operation failed." }, 500);
  }
});
