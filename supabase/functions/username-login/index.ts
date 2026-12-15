// Allow your website to call this function.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

Deno.serve(async (req) => {
  // Handle browser preflight requests.
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  try {
    const { username, password } = await req.json();

    // Validate the submitted information.
    if (
      typeof username !== "string" ||
      typeof password !== "string" ||
      !/^[a-zA-Z0-9_]{3,24}$/.test(username) ||
      password.length === 0 ||
      password.length > 256
    ) {
      return jsonResponse(
        { error: "Invalid username or password." },
        400
      );
    }

    // Read the keys securely from Supabase's environment.
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const secretKeys = JSON.parse(
      Deno.env.get("SUPABASE_SECRET_KEYS")!
    );
    const publishableKeys = JSON.parse(
      Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")!
    );

    const secretKey = secretKeys["default"];
    const publishableKey = publishableKeys["default"];

    if (!supabaseUrl || !secretKey || !publishableKey) {
      throw new Error("Supabase environment configuration is missing.");
    }

    // Look up the email associated with this username.
    const profileResponse = await fetch(
      `${supabaseUrl}/rest/v1/profiles?select=email&username=ilike.${encodeURIComponent(username)}&limit=1`,
      {
        headers: {
          apikey: secretKey,
          Accept: "application/json",
        },
      }
    );

    if (!profileResponse.ok) {
      throw new Error("Could not look up the account.");
    }

    const profiles = await profileResponse.json();
    const email = profiles[0]?.email;

    // Use the same message for unknown usernames and incorrect passwords.
    if (!email) {
      return jsonResponse(
        { error: "Invalid username or password." },
        401
      );
    }

    // Verify the password using Supabase Auth.
    const loginResponse = await fetch(
      `${supabaseUrl}/auth/v1/token?grant_type=password`,
      {
        method: "POST",
        headers: {
          apikey: publishableKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email,
          password,
        }),
      }
    );

    const session = await loginResponse.json();

    if (!loginResponse.ok) {
      return jsonResponse(
        { error: "Invalid username or password." },
        401
      );
    }

    // Return the session, not the account's email address.
    return jsonResponse({ session });

  } catch (error) {
    console.error("Username login error:", error);

    return jsonResponse(
      { error: "Something went wrong. Please try again." },
      500
    );
  }
});
