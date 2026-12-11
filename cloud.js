/* cloud.js — Supabase auth + deck & note sync. Exposes window.Cloud. */
(function () {
  const cfg = { url: window.SUPABASE_URL, key: window.SUPABASE_ANON_KEY };
  let client = null, user = null;
  const listeners = [];
  const errorListeners = [];
  let authError = null, authRevision = 0, identityRevision = 0, authAttempt = 0;
  function publishUser(next) {
    if ((user && user.id) !== (next && next.id)) identityRevision++;
    user = next;
    listeners.forEach(cb => { try { cb(user); } catch (e) {} });
  }
  function reportAuthError(message) {
    authError = new Error(message);
    errorListeners.forEach(cb => { try { cb(authError); } catch (e) {} });
  }
  function onAuthError(cb) { errorListeners.push(cb); if (authError) cb(authError); }
  function callbackFailed() {
    if (typeof location === "undefined") return false;
    return [location.search, location.hash].some(part => part &&
      ["error", "error_code", "error_description"].some(key =>
        new URLSearchParams(part.slice(1)).has(key)));
  }

  const configured = () =>
    typeof window.supabase !== "undefined" &&
    cfg.url && cfg.key &&
    !cfg.url.includes("PASTE-YOUR") &&
    !cfg.key.includes("PASTE-YOUR");

  function init() {
    if (!configured()) return false;
    const failedCallback = callbackFailed();
    client = window.supabase.createClient(cfg.url, cfg.key, {
      auth: {
        storage: window.sessionStorage,
        storageKey: "fc-auth",
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });
    const activeClient = client;
    client.auth.onAuthStateChange((_ev, session) => {
      if (client !== activeClient) return;
      authRevision++;
      publishUser((session && session.user) || null);
    });
    const revision = authRevision;
    if (failedCallback) reportAuthError("Sign-in callback failed. Request a new email code or try Google again.");
    // The SDK caches its initialization promise. Observe its callback error;
    // do not parse tokens, exchange codes, or initialize a second Auth client.
    const initialIdentity = identityRevision, initialAttempt = authAttempt;
    if (typeof activeClient.auth.initialize === "function") {
      Promise.resolve().then(() => activeClient.auth.initialize()).then(result => {
        if (!result || result.error) throw new Error("Auth initialization failed");
      }).catch(() => {
        if (client !== activeClient || initialIdentity !== identityRevision || initialAttempt !== authAttempt) return;
        reportAuthError("Sign-in callback or session initialization failed. Please try signing in again.");
      });
    }
    Promise.resolve().then(() => activeClient.auth.getSession()).then(result => {
      if (client !== activeClient || revision !== authRevision) return;
      if (!result || result.error || !result.data || !("session" in result.data)) {
        throw new Error("Session unavailable");
      }
      publishUser((result.data.session && result.data.session.user) || null);
    }).catch(() => {
      if (client !== activeClient || revision !== authRevision) return;
      reportAuthError(failedCallback
        ? "Sign-in callback failed. Request a new email code or try Google again."
        : "Could not restore your session. Please try signing in again.");
    });
    return true;
  }

  function onAuth(cb) { listeners.push(cb); cb(user); }
  const current = () => user;
  const isConfigured = configured;

  /* ---------- auth ---------- */
  async function signInEmail(email) {
    authAttempt++;
    authError = null;
    return client.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: location.origin + location.pathname }
    });
  }
  async function verifyOtp(email, token) {
    if (!validOtp(token)) throw new Error("Enter the " + otpLength() + "-digit code from the email.");
    authAttempt++;
    authError = null;
    return client.auth.verifyOtp({ email, token, type: "email" });
  }
  async function signInGoogle() {
    authAttempt++;
    authError = null;
    return client.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: location.origin + location.pathname }
    });
  }
  function otpLength() {
    const length = window.SUPABASE_EMAIL_OTP_LENGTH;
    return Number.isInteger(length) && length >= 6 && length <= 10 ? length : 8;
  }
  function validOtp(token) { return typeof token === "string" && new RegExp("^[0-9]{" + otpLength() + "}$").test(token); }
  async function signOut() {
    const activeClient = client, identity = identityRevision;
    const result = await activeClient.auth.signOut();
    if (!result || result.error !== null) throw (result && result.error) || new Error("Sign-out was not confirmed.");
    if (client === activeClient && identity === identityRevision) {
      authRevision++;
      publishUser(null);
    }
    return result;
  }

  /* ---------- decks ---------- */
  function rowToDeck(row) {
    return {
      _revision: row.updated_at,
      id: row.id,
      name: row.name,
      color: row.color,
      cards: Array.isArray(row.cards) ? row.cards : [],
      created: new Date(row.created_at).getTime(),
      isPublic: !!row.is_public,
      slug: row.public_slug || null
    };
  }
  function deckToRow(deck) {
    return {
      id: deck.id,
      user_id: user.id,
      name: deck.name,
      color: deck.color || null,
      cards: deck.cards || [],
      is_public: !!deck.isPublic,
      public_slug: deck.slug || null,
      created_at: new Date(deck.created || Date.now()).toISOString()
    };
  }

  async function listMyDecks() {
    if (!user) return [];
    const { data, error } = await client
      .from("decks").select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data || []).map(rowToDeck);
  }
  async function upsertDeck(deck) {
    if (!user) return null;
    const row = deckToRow(deck);
    const { data, error } = await client
      .from("decks").upsert(row, { onConflict: "id" })
      .select().single();
    if (error) throw error;
    return rowToDeck(data);
  }
  async function deleteDeck(id) {
    if (!user) return;
    const { error } = await client.from("decks").delete().eq("id", id);
    if (error) throw error;
  }
  async function bulkUpsert(deckList) {
    if (!user || !deckList.length) return [];
    const rows = deckList.map(deckToRow);
    const { data, error } = await client
      .from("decks").upsert(rows, { onConflict: "id" }).select();
    if (error) throw error;
    return (data || []).map(rowToDeck);
  }
  async function publishDeck(id) {
    if (!user) throw new Error("Sign in first.");
    const slug = makeSlug();
    const { data, error } = await client
      .from("decks")
      .update({ is_public: true, public_slug: slug })
      .eq("id", id).select().single();
    if (error) throw error;
    return rowToDeck(data);
  }
  async function unpublishDeck(id) {
    if (!user) throw new Error("Sign in first.");
    const { data, error } = await client
      .from("decks")
      .update({ is_public: false, public_slug: null })
      .eq("id", id).select().single();
    if (error) throw error;
    return rowToDeck(data);
  }
  async function getPublicDeck(slug) {
    if (!client) {
      if (!configured()) throw new Error("Cloud not configured.");
      client = window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: false } });
    }
    if (typeof slug !== "string" || !slug) throw new Error("Invalid public deck link.");
    const { data, error } = await client.rpc("get_public_deck", { p_slug: slug });
    if (error) throw error;
    if (!data) return null;
    return {
      name: data.name, cards: data.cards || [],
      created: new Date(data.created_at).getTime(), slug
    };
  }

  /* ---------- notes ---------- */
  function rowToNote(row) {
    return {
      _revision: row.updated_at,
      id: row.id,
      title: row.title,
      md: row.md,
      created: new Date(row.created_at).getTime()
    };
  }
  function noteToRow(note) {
    return {
      id: note.id,
      user_id: user.id,
      title: note.title,
      md: note.md,
      created_at: new Date(note.created || Date.now()).toISOString()
    };
  }
  async function listMyNotes() {
    if (!user) return [];
    const { data, error } = await client
      .from("notes").select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data || []).map(rowToNote);
  }
  async function upsertNote(note) {
    if (!user) return null;
    const row = noteToRow(note);
    const { data, error } = await client
      .from("notes").upsert(row, { onConflict: "id" })
      .select().single();
    if (error) throw error;
    return rowToNote(data);
  }
  async function deleteNote(id) {
    if (!user) return;
    const { error } = await client.from("notes").delete().eq("id", id);
    if (error) throw error;
  }
  async function bulkUpsertNotes(noteList) {
    if (!user || !noteList.length) return [];
    const rows = noteList.map(noteToRow);
    const { data, error } = await client
      .from("notes").upsert(rows, { onConflict: "id" }).select();
    if (error) throw error;
    return (data || []).map(rowToNote);
  }

  async function resolveVersion(entity, value, revision, expectedUserId) {
    if (!user || user.id !== expectedUserId) throw new Error("Account changed.");
    if (!["decks", "notes"].includes(entity) || typeof revision !== "string") throw new Error("Invalid conflict resolution.");
    const row = entity === "decks" ? deckToRow(value) : noteToRow(value);
    const { data, error } = await client.from(entity).update(row)
      .eq("id", value.id).eq("user_id", expectedUserId).eq("updated_at", revision)
      .select().maybeSingle();
    if (error) throw error;
    return data ? (entity === "decks" ? rowToDeck(data) : rowToNote(data)) : null;
  }
  /* ---------- per-device study history ---------- */
  async function listMyStudyHistoryDevices(expectedUserId) {
    if (!user || user.id !== expectedUserId) throw new Error("Account changed.");
    const { data, error } = await client.from("study_history_devices")
      .select("device_id, history, updated_at")
      .eq("user_id", expectedUserId)
      .order("updated_at", { ascending: true });
    if (error) throw error;
    if (!user || user.id !== expectedUserId) throw new Error("Account changed.");
    return data || [];
  }
  async function upsertMyStudyHistoryDevice(deviceId, history, expectedUserId) {
    if (!user || user.id !== expectedUserId) throw new Error("Account changed.");
    const row = {
      user_id: expectedUserId,
      device_id: deviceId,
      history,
      updated_at: new Date().toISOString()
    };
    const { data, error } = await client.from("study_history_devices")
      .upsert(row, { onConflict: "user_id,device_id" })
      .select("device_id, history, updated_at")
      .single();
    if (error) throw error;
    if (!user || user.id !== expectedUserId) throw new Error("Account changed.");
    return data;
  }

  async function agentRequest(method, query, body) {
    if (!client || !user || !user.id) throw new Error("Sign in to use Flush agents.");
    const expectedUserId = user.id;
    const sessionResult = await client.auth.getSession();
    const session = sessionResult && sessionResult.data && sessionResult.data.session;
    if (sessionResult?.error || !session?.access_token || session.user?.id !== expectedUserId) {
      throw new Error("Your session is unavailable. Please sign in again.");
    }
    const suffix = query ? "?" + new URLSearchParams(query).toString() : "";
    const response = await fetch("/api/agents" + suffix, {
      method,
      cache: "no-store",
      headers: {
        authorization: "Bearer " + session.access_token,
        ...(body ? { "content-type": "application/json" } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    let payload = null;
    try { payload = await response.json(); } catch {}
    if (!response.ok) throw new Error(payload?.error || "Agent request failed.");
    if (!user || user.id !== expectedUserId) throw new Error("Account changed. The response was not applied.");
    return payload;
  }
  function listAgentConversations() { return agentRequest("GET"); }
  function getAgentUsage() { return agentRequest("GET", { usage: "1" }); }
  function getAgentConversation(conversationId) {
    return agentRequest("GET", { conversation_id: conversationId });
  }
  function createAgentConversation(agentId, title, contextType, contextId) {
    return agentRequest("POST", null, {
      action: "create", agentId, title,
      ...(contextType && contextId ? { contextType, contextId } : {})
    });
  }
  function handoffAgentConversation(conversationId, targetAgentId) {
    return agentRequest("POST", null, { action: "handoff", conversationId, targetAgentId });
  }
  function generateAgentCards(conversationId, text, count) {
    return agentRequest("POST", null, {
      action: "generate_cards", conversationId, text, count
    });
  }
  function sendAgentMessage(conversationId, text, studyData) {
    return agentRequest("POST", null, {
      action: "message", conversationId, text,
      ...(studyData ? { studyData } : {})
    });
  }
  function deleteAgentConversation(conversationId) {
    return agentRequest("POST", null, { action: "delete", conversationId });
  }

  function makeSlug() {
    const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
    if (!globalThis.crypto || typeof globalThis.crypto.getRandomValues !== "function") {
      throw new Error("Secure random number generation is unavailable in this browser.");
    }
    const bytes = new Uint8Array(10);
    globalThis.crypto.getRandomValues(bytes);
    let slug = "";
    for (let i = 0; i < bytes.length; i++) slug += alphabet[bytes[i] & 31];
    return slug;
  }
  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0;
      const v = c === "x" ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  window.Cloud = {
    init, onAuth, onAuthError, current, isConfigured, otpLength, validOtp,
    signInEmail, verifyOtp, signInGoogle, signOut,
    listMyDecks, upsertDeck, deleteDeck, bulkUpsert,
    publishDeck, unpublishDeck, getPublicDeck,
    listMyNotes, upsertNote, deleteNote, bulkUpsertNotes,
    listMyStudyHistoryDevices, upsertMyStudyHistoryDevice,
    listAgentConversations, getAgentConversation, createAgentConversation, sendAgentMessage, deleteAgentConversation,
    uuid, resolveVersion
  };
})();



