
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const authHeader = req.headers.get("Authorization");

    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Authentication required." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Server configuration is incomplete.");
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    const token = authHeader.slice("Bearer ".length);

    const { data: authData, error: authError } = await admin.auth.getUser(token);

    if (authError || !authData.user) {
      return new Response(JSON.stringify({
        error: "Your session is invalid. Please log in again.",
      }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));

    if (body.confirmation !== "DELETE") {
      return new Response(JSON.stringify({
        error: "Deletion confirmation is required.",
      }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Always use the authenticated user's ID.
    const userId = authData.user.id;

    // 1. Remove share records owned by this account.
    const { error: sharesError } = await admin
      .from("tactic_shares")
      .delete()
      .eq("owner_id", userId);

    if (sharesError) throw sharesError;

    // 2. Find this user's tactics and associated preview files.
    const { data: tactics, error: tacticsReadError } = await admin
      .from("tactics")
      .select("id, data")
      .eq("user_id", userId);

    if (tacticsReadError) throw tacticsReadError;

    const previewPaths = (tactics || [])
      .map((tactic: any) => tactic.data?.previewPath)
      .filter((path: unknown): path is string =>
        typeof path === "string" &&
        path.startsWith(`${userId}/`) &&
        !/^https?:\/\//i.test(path)
      );

    // 3. Remove this user's stored preview files.
    if (previewPaths.length > 0) {
      const { error: storageError } = await admin.storage
        .from("tactic-previews")
        .remove(previewPaths);

      if (storageError) throw storageError;
    }

    // 4. Delete this user's tactics.
    const { error: tacticsDeleteError } = await admin
      .from("tactics")
      .delete()
      .eq("user_id", userId);

    if (tacticsDeleteError) throw tacticsDeleteError;

    // 5. Delete this user's profile.
    const { error: profileDeleteError } = await admin
      .from("profiles")
      .delete()
      .eq("id", userId);

    if (profileDeleteError) throw profileDeleteError;

    // 6. Delete the Supabase authentication account.
    const { error: deleteUserError } = await admin.auth.admin.deleteUser(userId);

    if (deleteUserError) throw deleteUserError;

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (error) {
    console.error("delete-account failed:", error);

    return new Response(JSON.stringify({
      error: "Account deletion could not be completed. Please contact support.",
    }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
