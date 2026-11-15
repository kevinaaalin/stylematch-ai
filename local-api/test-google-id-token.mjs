import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createSign, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { OAuth2Client } from "google-auth-library";
import {
  createGoogleIdTokenVerifier,
  resolveGoogleSignIn,
  bindGoogleIdentity,
  GoogleIdTokenError,
} from "./google-id-token.mjs";

const CLIENT_ID = "test-client.apps.googleusercontent.com";
const KID = "test-kid";
const trusted = generateKeyPairSync("rsa", { modulusLength: 2048 });
const attacker = generateKeyPairSync("rsa", { modulusLength: 2048 });

const b64url = (value) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");

function signToken(claims, { key = trusted.privateKey, kid = KID } = {}) {
  const header = b64url({ alg: "RS256", kid, typ: "JWT" });
  const body = b64url(claims);
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${body}`);
  return `${header}.${body}.${signer.sign(key).toString("base64url")}`;
}

function baseClaims(overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: "https://accounts.google.com",
    aud: CLIENT_ID,
    sub: "google-sub-001",
    email: "Owner@Example.com",
    email_verified: true,
    name: "Owner",
    iat: now - 10,
    exp: now + 3600,
    ...overrides,
  };
}

// Mocked verifier: the real OAuth2Client verification path with fixed test certificates.
function mockedClient() {
  const client = new OAuth2Client({ clientId: CLIENT_ID });
  client.getFederatedSignonCertsAsync = async () => ({
    certs: { [KID]: trusted.publicKey.export({ type: "spki", format: "pem" }) },
    format: "PEM",
  });
  return client;
}

const verify = createGoogleIdTokenVerifier({ clientId: CLIENT_ID, client: mockedClient() });

async function expectRejected(token, code, status) {
  await assert.rejects(verify(token), (error) => {
    assert.ok(error instanceof GoogleIdTokenError);
    assert.equal(error.code, code);
    assert.equal(error.status, status);
    return true;
  });
}

test("verifier is disabled when GOOGLE_CLIENT_ID is unset", () => {
  assert.equal(createGoogleIdTokenVerifier({ clientId: "" }), null);
});

test("valid token returns normalized claims", async () => {
  const claims = await verify(signToken(baseClaims()));
  assert.equal(claims.sub, "google-sub-001");
  assert.equal(claims.email, "owner@example.com");
  assert.equal(claims.email_verified, true);
});

test("wrong audience is rejected", async () => {
  await expectRejected(signToken(baseClaims({ aud: "other-client.apps.googleusercontent.com" })), "GOOGLE_VERIFY_FAILED", 401);
});

test("expired token is rejected", async () => {
  const now = Math.floor(Date.now() / 1000);
  await expectRejected(signToken(baseClaims({ iat: now - 7200, exp: now - 3600 })), "GOOGLE_VERIFY_FAILED", 401);
});

test("wrong issuer is rejected", async () => {
  await expectRejected(signToken(baseClaims({ iss: "https://evil.example.com" })), "GOOGLE_VERIFY_FAILED", 401);
});

test("unverified email is rejected", async () => {
  await expectRejected(signToken(baseClaims({ email_verified: false })), "GOOGLE_EMAIL_UNVERIFIED", 403);
});

test("forged signature is rejected", async () => {
  await expectRejected(signToken(baseClaims(), { key: attacker.privateKey }), "GOOGLE_VERIFY_FAILED", 401);
});

test("unsigned alg=none token is rejected", async () => {
  const token = `${b64url({ alg: "none", kid: KID })}.${b64url(baseClaims())}.`;
  await expectRejected(token, "GOOGLE_VERIFY_FAILED", 401);
});

test("legacy mock_google_ credential is rejected", async () => {
  await expectRejected("mock_google_owner@example.com", "INVALID_GOOGLE_CREDENTIAL", 400);
});

function freshDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE users (user_id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, email_verified INTEGER NOT NULL DEFAULT 0,
      name TEXT, avatar_url TEXT, tier TEXT, role TEXT, token_version INTEGER NOT NULL DEFAULT 1, created_at TEXT, updated_at TEXT);
    CREATE TABLE user_identities (identity_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, provider TEXT NOT NULL, provider_uid TEXT NOT NULL,
      credential TEXT, identity_data TEXT, created_at TEXT, updated_at TEXT, UNIQUE(provider, provider_uid));
  `);
  return db;
}
const deps = { uid: (prefix) => `${prefix}_${randomUUID()}`, now: () => new Date().toISOString() };
const claims = { sub: "google-sub-001", email: "owner@example.com", email_verified: true, name: "Owner", picture: "" };

function addUser(db, email, withPassword) {
  const userId = deps.uid("usr");
  db.prepare("INSERT INTO users (user_id, email, created_at, updated_at) VALUES (?, ?, ?, ?)").run(userId, email, deps.now(), deps.now());
  if (withPassword) {
    db.prepare("INSERT INTO user_identities (identity_id, user_id, provider, provider_uid) VALUES (?, ?, 'password', ?)").run(deps.uid("ident"), userId, email);
  }
  return userId;
}

test("sign-in creates a new account keyed by Google sub", () => {
  const db = freshDb();
  const first = resolveGoogleSignIn(db, claims, deps);
  assert.equal(first.outcome, "created");
  const again = resolveGoogleSignIn(db, { ...claims, email: "changed@example.com" }, deps);
  assert.equal(again.outcome, "existing_identity");
  assert.equal(again.user.user_id, first.user.user_id);
});

test("sign-in does not take over an existing account that has a password", () => {
  const db = freshDb();
  addUser(db, "owner@example.com", true);
  assert.throws(() => resolveGoogleSignIn(db, claims, deps), (error) => error.code === "GOOGLE_LINK_REQUIRES_LOGIN" && error.status === 409);
  assert.equal(db.prepare("SELECT count(*) c FROM user_identities WHERE provider = 'google'").get().c, 0);
});

test("sign-in links a verified Google identity to a credentialless account", () => {
  const db = freshDb();
  const userId = addUser(db, "owner@example.com", false);
  const result = resolveGoogleSignIn(db, claims, deps);
  assert.equal(result.outcome, "linked_credentialless_account");
  assert.equal(result.user.user_id, userId);
});

test("binding requires a free Google identity", () => {
  const db = freshDb();
  const owner = addUser(db, "owner@example.com", true);
  const other = addUser(db, "other@example.com", true);
  assert.equal(bindGoogleIdentity(db, owner, claims, deps).status, "bound");
  assert.equal(bindGoogleIdentity(db, owner, claims, deps).status, "already_bound");
  assert.throws(() => bindGoogleIdentity(db, other, claims, deps), (error) => error.code === "GOOGLE_ALREADY_BOUND");
  assert.throws(() => bindGoogleIdentity(db, owner, { ...claims, sub: "google-sub-002" }, deps), (error) => error.code === "GOOGLE_ALREADY_LINKED");
});
