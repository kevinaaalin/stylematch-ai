import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

test("Identity Auth & User Space Endpoints", async (t) => {
  // Start server on a test port
  const testPort = 14199;
  const testDbPath = join(__dirname, "data", `test_auth_${Date.now()}.db`);
  const env = {
    ...process.env,
    ISAFE_API_PORT: String(testPort),
    ISAFE_DB_PATH: testDbPath,
    AUTH_SECRET: "test-auth-secret-key-12345",
    STYLEMATCH_ALLOW_TEST_GOOGLE: "true",
    SMTP_HOST: "",
  };

  const proc = spawn("node", ["server.mjs"], { cwd: __dirname, env });
  let serverReady = false;
  proc.stdout.on("data", (data) => {
    if (data.toString().includes("listening on")) serverReady = true;
  });
  proc.stderr.on("data", (data) => {
    // console.error(data.toString());
  });

  // Wait for server ready
  for (let i = 0; i < 30; i++) {
    if (serverReady) break;
    await new Promise((r) => setTimeout(r, 200));
  }

  const baseUrl = `http://127.0.0.1:${testPort}`;

  let userToken = "";
  let userEmail = `designer_${Date.now()}@example.com`;
  let testCode = "";

  await t.test("Register user with scrypt password and token generation", async () => {
    const res = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: userEmail,
        password: "securePassword123",
        name: "測試設計師",
      }),
    });
    const data = await res.json();
    assert.equal(res.status, 201);
    assert.equal(data.status, "ok");
    assert.ok(data.token);
    assert.equal(data.user.email, userEmail);
    assert.equal(data.user.email_verified, false);
    assert.ok(data.dev_code, "dev_code should be returned when SMTP is unconfigured");
    testCode = data.dev_code;
    userToken = data.token;
  });

  await t.test("Login with valid password", async () => {
    const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: userEmail,
        password: "securePassword123",
      }),
    });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.status, "ok");
    assert.ok(data.token);
    userToken = data.token;
  });

  await t.test("Login with invalid password fails with 401", async () => {
    const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: userEmail,
        password: "wrongPassword",
      }),
    });
    assert.equal(res.status, 401);
  });

  await t.test("Verify email with 6-digit code", async () => {
    const res = await fetch(`${baseUrl}/api/v1/auth/verify-email`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        code: testCode,
      }),
    });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.user.email_verified, true);
  });

  await t.test("Get and update user profile", async () => {
    const getRes = await fetch(`${baseUrl}/api/v1/user/profile`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    const profile = await getRes.json();
    assert.equal(getRes.status, 200);
    assert.equal(profile.user.email, userEmail);
    assert.equal(profile.identities.length, 1);
    assert.equal(profile.identities[0].provider, "password");

    const putRes = await fetch(`${baseUrl}/api/v1/user/profile`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        name: "進階總監設計師",
        avatar_url: "https://example.com/avatar.png",
      }),
    });
    const updated = await putRes.json();
    assert.equal(putRes.status, 200);
    assert.equal(updated.user.name, "進階總監設計師");
    assert.equal(updated.user.avatar_url, "https://example.com/avatar.png");
  });

  await t.test("Google binding is unavailable without GOOGLE_CLIENT_ID and rejects legacy credentials", async () => {
    const bindRes = await fetch(`${baseUrl}/api/v1/user/bind/google`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        credential: `mock_google_${userEmail}`,
      }),
    });
    const bindData = await bindRes.json();
    assert.equal(bindRes.status, 503);
    assert.equal(bindData.code, "GOOGLE_SIGNIN_UNAVAILABLE");

    const loginRes = await fetch(`${baseUrl}/api/v1/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credential: `mock_google_${userEmail}` }),
    });
    assert.equal(loginRes.status, 503);

    const getRes = await fetch(`${baseUrl}/api/v1/user/profile`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    const profile = await getRes.json();
    assert.equal(profile.identities.length, 1);
    assert.equal(profile.identities[0].provider, "password");
  });

  await t.test("Change password and verify session revocation", async () => {
    const changeRes = await fetch(`${baseUrl}/api/v1/user/change-password`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        old_password: "securePassword123",
        new_password: "newStrongPassword456",
      }),
    });
    const changeData = await changeRes.json();
    assert.equal(changeRes.status, 200);
    assert.ok(changeData.token);
    const newToken = changeData.token;

    // Old token should now be revoked (token_version mismatch)
    const oldRes = await fetch(`${baseUrl}/api/v1/user/profile`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    assert.equal(oldRes.status, 401);

    // New token works
    const newRes = await fetch(`${baseUrl}/api/v1/user/profile`, {
      headers: { Authorization: `Bearer ${newToken}` },
    });
    assert.equal(newRes.status, 200);
    userToken = newToken;
  });

  await t.test("Per-user isolated space: sync local projects and query isolated space", async () => {
    const syncRes = await fetch(`${baseUrl}/api/v1/user/projects/sync`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        projects: [
          {
            stylematch_project_id: `proj_test_${Date.now()}`,
            case_code: `CC-${Date.now()}`,
            house_type: "公寓",
            room_layout: "3房2廳",
            square_footage: 35,
          },
        ],
        styleTests: [
          {
            style_test_id: `st_${Date.now()}`,
            primary_style: "現代簡約",
            secondary_style: "日式無印",
          },
        ],
      }),
    });
    const syncData = await syncRes.json();
    assert.equal(syncRes.status, 200);
    assert.equal(syncData.imported.projects, 1);

    const getProjectsRes = await fetch(`${baseUrl}/api/v1/user/projects`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    const projectsData = await getProjectsRes.json();
    assert.equal(getProjectsRes.status, 200);
    assert.ok(projectsData.projects.length >= 1);
  });

  const post = (path, body, token) => fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });

  await t.test("Login errors do not reveal whether an account exists", async () => {
    const unknown = await post("/api/v1/auth/login", { email: `nobody_${Date.now()}@example.com`, password: "whateverPass1" });
    const wrong = await post("/api/v1/auth/login", { email: userEmail, password: "wrongPassword9" });
    assert.equal(unknown.status, 401);
    assert.equal(wrong.status, 401);
    assert.equal((await unknown.json()).message, (await wrong.json()).message);
    const resendUnknown = await post("/api/v1/auth/resend-code", { email: `nobody2_${Date.now()}@example.com` });
    assert.equal(resendUnknown.status, 200);
    const forgotUnknown = await post("/api/v1/auth/forgot-password", { email: `nobody3_${Date.now()}@example.com` });
    assert.equal(forgotUnknown.status, 200);
    assert.equal((await forgotUnknown.json()).dev_code, undefined);
  });

  await t.test("Registration enforces the 8-character password policy", async () => {
    const res = await post("/api/v1/auth/register", { email: `short_${Date.now()}@example.com`, password: "abc123" });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, "INVALID_PASSWORD");
  });

  await t.test("Password reset is single-use and revokes existing sessions", async () => {
    const forgot = await post("/api/v1/auth/forgot-password", { email: userEmail });
    assert.equal(forgot.status, 200);
    const { dev_code: resetCode } = await forgot.json();
    assert.match(resetCode, /^\d{6}$/);

    const wrongCode = await post("/api/v1/auth/reset-password", { email: userEmail, code: "000000", new_password: "resetPassword789" });
    assert.equal(wrongCode.status, 400);

    const reset = await post("/api/v1/auth/reset-password", { email: userEmail, code: resetCode, new_password: "resetPassword789" });
    assert.equal(reset.status, 200);
    const reuse = await post("/api/v1/auth/reset-password", { email: userEmail, code: resetCode, new_password: "anotherPassword1" });
    assert.equal(reuse.status, 400);

    const oldSession = await fetch(`${baseUrl}/api/v1/user/profile`, { headers: { Authorization: `Bearer ${userToken}` } });
    assert.equal(oldSession.status, 401);
    const oldPassword = await post("/api/v1/auth/login", { email: userEmail, password: "newStrongPassword456" });
    assert.equal(oldPassword.status, 401);
    const login = await post("/api/v1/auth/login", { email: userEmail, password: "resetPassword789" });
    assert.equal(login.status, 200);
    userToken = (await login.json()).token;
  });

  await t.test("A newer reset code invalidates the previous one", async () => {
    const first = await (await post("/api/v1/auth/forgot-password", { email: userEmail })).json();
    const second = await (await post("/api/v1/auth/forgot-password", { email: userEmail })).json();
    const stale = await post("/api/v1/auth/reset-password", { email: userEmail, code: first.dev_code, new_password: "stalePassword12" });
    if (first.dev_code !== second.dev_code) assert.equal(stale.status, 400);
  });

  await t.test("Logout revokes the server-side session", async () => {
    const logout = await post("/api/v1/auth/logout", {}, userToken);
    assert.equal(logout.status, 200);
    const after = await fetch(`${baseUrl}/api/v1/user/profile`, { headers: { Authorization: `Bearer ${userToken}` } });
    assert.equal(after.status, 401);
  });

  await t.test("Repeated failed logins are rate limited per account", async () => {
    const statuses = [];
    for (let i = 0; i < 11; i++) {
      statuses.push((await post("/api/v1/auth/login", { email: userEmail, password: `badPassword${i}` })).status);
    }
    assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
    assert.equal(statuses[10], 429);
    const blockedCorrect = await post("/api/v1/auth/login", { email: userEmail, password: "resetPassword789" });
    assert.equal(blockedCorrect.status, 429);
  });

  proc.kill();
});
