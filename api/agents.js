'use strict';

const {
  AGENTS, getAgent, validateMessage, validateUuid, makeTitle, isRecord
} = require('../lib/agents');
const { originMatches, applySecurityHeaders } = require('../lib/notes-security');

const MAX_BODY_BYTES = 12_000;
const HISTORY_LIMIT = 20;
const GEMINI_MODEL = 'gemini-2.5-flash-lite';


function json(res, status, payload) {
  return res.status(status).json(payload);
}
function config() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  return url && key && process.env.GEMINI_API_KEY
    ? { url: url.replace(/\/+$/, ''), key }
    : null;
}
function bearer(req) {
  const value = req.headers && req.headers.authorization;
  const match = typeof value === 'string' && value.match(/^Bearer\s+([^\s]+)$/i);
  return match ? match[1] : null;
}
function parseBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    if (!isRecord(req.body)) return null;
    try {
      if (Buffer.byteLength(JSON.stringify(req.body), 'utf8') > MAX_BODY_BYTES) return null;
    } catch { return null; }
    return req.body;
  }
  if (typeof req.body !== 'string') return null;
  if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) return null;
  try {
    const value = JSON.parse(req.body);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}
async function reserveAgentRequest(cfg, token) {
  const result = await supabaseRequest(cfg, token, '/rpc/consume_agent_request', {
    method: 'POST',
    body: {}
  });
  if (!result.response.ok) {
    const error = new Error('Shared AI usage limits are temporarily unavailable. Please try again shortly.');
    error.status = 503;
    throw error;
  }
  const row = Array.isArray(result.data) ? result.data[0] : result.data;
  if (!row || typeof row.allowed !== 'boolean') {
    const error = new Error('Shared AI usage limits returned an invalid response.');
    error.status = 503;
    throw error;
  }
  return {
    allowed: row.allowed,
    retryAfter: Number.isInteger(row.retry_after) ? Math.max(1, row.retry_after) : 60
  };
}

async function releaseAgentRequest(cfg, token) {
  try {
    const result = await supabaseRequest(cfg, token, '/rpc/release_agent_request', {
      method: 'POST',
      body: {}
    });
    if (!result.response.ok) {
      // Reservation expires automatically after two minutes if release cannot reach Supabase.
      return false;
    }
    return true;
  } catch {
    // Do not mask a completed AI response; the database reservation has a bounded expiry.
    return false;
  }
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    signal: options.signal || AbortSignal.timeout(12000)
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch {}
  return { response, data, text };
}
async function supabaseRequest(cfg, token, path, options = {}) {
  return requestJson(cfg.url + '/rest/v1' + path, {
    method: options.method || 'GET',
    headers: {
      apikey: cfg.key,
      authorization: 'Bearer ' + token,
      'content-type': 'application/json',
      ...(options.prefer ? { prefer: options.prefer } : {})
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {})
  });
}
async function verifyUser(cfg, token) {
  const result = await requestJson(cfg.url + '/auth/v1/user', {
    headers: { apikey: cfg.key, authorization: 'Bearer ' + token }
  });
  if (!result.response.ok || !result.data || typeof result.data.id !== 'string') return null;
  return result.data;
}
function extractSourceText(source) {
  return String(source || '')
    .replace(/^Source title:.*$/m, '')
    .replace(/^Source type:.*$/m, '')
    .replace(/^Source content:\s*/m, '')
    .replace(/^\d+\.\s*Front:\s*/gm, '')
    .replace(/^Back:\s*/gm, '')
    .split(/\n+/)
    .flatMap(line => line.match(/[^.!?]+[.!?]?/g) || [])
    .map(sentence => sentence.trim())
    .filter(sentence => sentence.length >= 18 && sentence.length <= 500)
    .slice(0, 100);
}

function extractSourceFacts(source) {
  const facts = [];
  const seen = new Set();
  for (const sentence of extractSourceText(source)) {
    const normalized = sentence.replace(/\s+/g, ' ').trim();
    const key = normalized.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const match = normalized.match(/^(.{2,100}?)\s+(is|are|means|refers to|produces|produce|stores|store|contains|contain|consists of|includes|include)\s+(.{3,300})$/i);
    if (match) {
      facts.push({
        front: 'According to the study material, what ' + match[2].toLowerCase() + ' ' + match[1].trim() + '?',
        back: normalized,
        topic: match[1].trim().split(/\s+/).slice(0, 3).join(' ')
      });
    } else {
      facts.push({
        front: 'What is an important point about: ' + normalized.slice(0, 100) + '?',
        back: normalized,
        topic: normalized.split(/\s+/).slice(0, 3).join(' ')
      });
    }
  }
  return facts;
}

function parseProgressSnapshot(progressContext) {
  if (!progressContext) return null;
  const split = progressContext.indexOf('\n');
  if (split < 0) return null;
  try { return JSON.parse(progressContext.slice(split + 1)); } catch { return null; }
}

function generateLocalReply(agent, messages, studyContext, progressContext, handoffContext) {
  const latest = messages.filter(item => item.role === 'user').slice(-1)[0]?.content || '';
  const sourceTitle = (String(studyContext || '').match(/^Source title:\s*(.+)$/m) || [])[1] || 'your saved study material';
  const facts = extractSourceFacts(studyContext);
  const lower = latest.toLocaleLowerCase();

  if (agent.id === 'personal_tutor') {
    if (!studyContext) return 'I am running in free local mode, so I do not use a paid AI service. Attach a saved note or deck and ask about a specific concept. I can help you locate relevant material and turn it into a step-by-step study prompt, but I will not invent an explanation that is not in your source.';
    const terms = lower.split(/[^a-z0-9]+/).filter(word => word.length > 3);
    const ranked = extractSourceText(studyContext).map(text => ({
      text,
      score: terms.reduce((sum, term) => sum + (text.toLocaleLowerCase().includes(term) ? 1 : 0), 0)
    })).sort((a,b) => b.score-a.score);
    const selected = ranked.filter(item => item.score > 0).slice(0, 3);
    const excerpts = (selected.length ? selected : extractSourceText(studyContext).slice(0, 3)).map(item => typeof item === 'string' ? item : item.text);
    return 'Free local tutor — using "' + sourceTitle + '".\n\n' +
      (selected.length ? 'These parts best match your question:\n' : 'Here are key points from your source to work from:\n') +
      excerpts.map((text,index) => (index+1)+'. '+text).join('\n') +
      '\n\nTry explaining one of these points in your own words. I can help you compare your explanation with the saved source.';
  }

  if (agent.id === 'quiz_coach') {
    const pool = facts.length ? facts : extractSourceFacts(handoffContext);
    if (!pool.length) return 'Free local Quiz Coach: attach a saved note or deck so I can make source-based practice questions. I will not invent quiz facts without study material.';
    const selected = pool[(messages.filter(item => item.role === 'user').length - 1) % pool.length];
    return 'Free local Quiz Coach — practice question:\n\n' + selected.front +
      '\n\nAnswer in your own words. I will compare it with this source answer:\n' + selected.back;
  }

  const snapshot = parseProgressSnapshot(progressContext);
  if (agent.id === 'progress_analyst') {
    if (!snapshot) return 'Free local Progress Analyst: choose “Include my study progress with messages” to share your current study summary. Without that snapshot, I cannot report your progress.';
    const t = snapshot.totals;
    const weakest = (snapshot.decks || []).filter(d => d.recallRate !== null).sort((a,b) => a.recallRate-b.recallRate).slice(0,3);
    return 'Your local study summary:\n' +
      '- Reviews recorded: ' + t.reviews + '\n' +
      '- Recall rate: ' + (t.recallRate === null ? 'not available yet' : t.recallRate + '%') + '\n' +
      '- Current study streak: ' + t.currentStreak + ' days\n' +
      '- Cards due: ' + t.dueCards + '\n' +
      '- Active study days: ' + t.activeDays + '\n' +
      (weakest.length ? '\nDecks to revisit:\n' + weakest.map(d => '- ' + d.name + ': ' + d.recallRate + '% recall').join('\n') : '\nThere is not enough deck-level recall data to rank decks yet.') +
      '\n\nThis is a summary of the statistics you chose to share, not a prediction of future results.';
  }

  if (agent.id === 'study_planner') {
    if (!snapshot) return 'Free local Study Planner: share your study progress using the opt-in checkbox and tell me how many minutes you have. I can then arrange due cards and revision priorities using local rules.';
    const due = (snapshot.dueDecks || []).filter(d => d.due > 0).sort((a,b) => b.due-a.due).slice(0,5);
    const available = Number((latest.match(/\b(\d{1,3})\s*(?:minutes|min)\b/i) || [])[1]) || 30;
    const blocks = Math.max(1, Math.floor(available / 15));
    const plan = due.slice(0, blocks).map((d,i) => (i+1)+'. '+d.name+': review '+d.due+' due cards (about 10–15 minutes).');
    if (!plan.length) plan.push('1. Review a small selection of cards from your next upcoming deck.');
    return 'Free local study plan ('+available+' minutes):\n\n'+plan.join('\n')+
      '\n\nFinish with a short recall check. Take a 5-minute break between longer blocks. This plan uses your shared due-card summary and does not create calendar events.';
  }

  if (agent.id === 'deck_builder') {
    if (!studyContext) return 'Free local Deck Builder: attach a saved note or deck, then use Generate draft. I can create simple source-based question-and-answer cards locally without a paid AI service.';
    return 'Your source "'+sourceTitle+'" is attached. Use Generate draft to extract distinct study points into editable flashcards. Nothing is saved until you approve the draft.';
  }
  return 'Flush is using free local study tools. Choose a specific task or attach your saved study material to continue.';
}

function generateReply(agent, messages, studyContext = '', progressContext = '', handoffContext = '') {
  const text = generateLocalReply(agent, messages, studyContext, progressContext, handoffContext);
  if (!text || text.length > 12000) {
    const error = new Error('The local study helper could not prepare a response.');
    error.status = 422;
    throw error;
  }
  return { text, usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 }, costUsdMicros: 0 };
}
async function recordAgentUsage(cfg, token, agentId, requestKind, usage) {
  const result = await supabaseRequest(cfg, token, '/rpc/record_agent_usage', {
    method: 'POST',
    body: {
      p_agent_id: agentId,
      p_request_kind: requestKind,
      p_model: GEMINI_MODEL,
      p_input_tokens: usage.inputTokens,
      p_output_tokens: usage.outputTokens,
      p_total_tokens: usage.totalTokens
    }
  });
  if (!result.response.ok) {
    const error = new Error('The AI response was generated, but usage could not be recorded. Please retry later.');
    error.status = 503;
    throw error;
  }
  const row = Array.isArray(result.data) ? result.data[0] : result.data;
  if (!row || !Number.isSafeInteger(row.cost_usd_micros) || row.cost_usd_micros < 0) {
    const error = new Error('The AI usage ledger returned an invalid cost record.');
    error.status = 503;
    throw error;
  }
  return row;
}
function validateProgressContext(value, agentId) {
  if (value === undefined || value === null) return '';
  if (!['study_planner', 'progress_analyst'].includes(agentId) || !isRecord(value)) {
    const error = new Error('Study summaries are only supported by Study Planner and Progress Analyst.');
    error.status = 400;
    throw error;
  }
  let serialized;
  try { serialized = JSON.stringify(value); } catch {
    const error = new Error('Study summary is invalid.');
    error.status = 400;
    throw error;
  }
  if (Buffer.byteLength(serialized, 'utf8') > 5000) {
    const error = new Error('Study summary is too large.');
    error.status = 413;
    throw error;
  }
  const allowed = ['generatedAt', 'totals', 'weekly', 'decks', 'dueDecks'];
  if (Object.keys(value).some(key => !allowed.includes(key))) {
    const error = new Error('Study summary contains unsupported fields.');
    error.status = 400;
    throw error;
  }
  const number = input => Number.isSafeInteger(input) && input >= 0;
  const totals = value.totals;
  if (!isRecord(totals) ||
      !['reviews','sessions','sessionCards','completedCards','activeDays','dueCards','totalCards','learnedCards'].every(key => number(totals[key])) ||
      !Array.isArray(totals.ratings) || totals.ratings.length !== 4 || !totals.ratings.every(number) ||
      !(totals.recallRate === null || (number(totals.recallRate) && totals.recallRate <= 100)) ||
      !number(totals.currentStreak) || !number(totals.longestStreak)) {
    const error = new Error('Study summary totals are invalid.');
    error.status = 400;
    throw error;
  }
  if (!Array.isArray(value.weekly) || value.weekly.length > 7 ||
      !value.weekly.every(day => isRecord(day) && typeof day.date === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(day.date) && typeof day.label === 'string' &&
        day.label.length <= 3 && number(day.reviews))) {
    const error = new Error('Weekly study activity is invalid.');
    error.status = 400;
    throw error;
  }
  if (!Array.isArray(value.decks) || value.decks.length > 30 ||
      !value.decks.every(deck => isRecord(deck) && typeof deck.name === 'string' &&
        deck.name.length <= 100 && number(deck.reviews) &&
        (deck.recallRate === null || (number(deck.recallRate) && deck.recallRate <= 100)))) {
    const error = new Error('Deck progress summaries are invalid.');
    error.status = 400;
    throw error;
  }
  if (!Array.isArray(value.dueDecks) || value.dueDecks.length > 30 ||
      !value.dueDecks.every(deck => isRecord(deck) && typeof deck.name === 'string' &&
        deck.name.length <= 100 && number(deck.total) && number(deck.due) &&
        number(deck.learned) && deck.due <= deck.total && deck.learned <= deck.total)) {
    const error = new Error('Due-card summaries are invalid.');
    error.status = 400;
    throw error;
  }
  return 'Snapshot generated at: ' + String(value.generatedAt || 'unknown') +
    '\n' + serialized;
}

async function loadStudyContext(cfg, token, user, contextType, contextId) {
  if (!contextType && !contextId) return '';
  if (!['note', 'deck'].includes(contextType) || !validateUuid(contextId)) {
    const error = new Error('This conversation has an invalid study-source reference.');
    error.status = 409;
    throw error;
  }
  const table = contextType === 'note' ? 'notes' : 'decks';
  const columns = contextType === 'note' ? 'id,title,md' : 'id,name,cards';
  const result = await supabaseRequest(cfg, token, query(table, {
    select: columns, id: 'eq.' + contextId, user_id: 'eq.' + user.id, limit: '1'
  }));
  if (!result.response.ok) {
    const error = new Error('Could not load the attached study source.');
    error.status = 502;
    throw error;
  }
  const row = Array.isArray(result.data) ? result.data[0] : null;
  if (!row) {
    const error = new Error('The attached study source is no longer available in your account.');
    error.status = 404;
    throw error;
  }
  let content;
  if (contextType === 'note') {
    content = typeof row.md === 'string' ? row.md : '';
  } else {
    const cards = Array.isArray(row.cards) ? row.cards : [];
    content = cards.slice(0, 150).map((card, index) => {
      if (!card || typeof card !== 'object') return '';
      return (index + 1) + '. Front: ' + String(card.front || '').slice(0, 500) +
        '\nBack: ' + String(card.back || '').slice(0, 1000);
    }).filter(Boolean).join('\n');
  }
  content = content.slice(0, 20000);
  if (!content.trim()) {
    const error = new Error('The attached study source is empty.');
    error.status = 422;
    throw error;
  }
  const title = contextType === 'note' ? row.title : row.name;
  return 'Source title: ' + String(title || 'Untitled').slice(0, 120) +
    '\nSource type: ' + contextType + '\nSource content:\n' + content;
}

function query(table, params) {
  return '/' + table + '?' + new URLSearchParams(params).toString();
}

async function handleGet(req, res, cfg, token, user) {
  if (req.query?.usage === '1') {
    const result = await supabaseRequest(cfg, token, '/rpc/get_my_agent_usage', { method: 'POST', body: {} });
    if (!result.response.ok) return json(res, 503, { error: 'AI usage reporting is temporarily unavailable.' });
    const usage = Array.isArray(result.data) ? result.data[0] : result.data;
    if (!usage) return json(res, 503, { error: 'AI usage reporting returned no data.' });
    return json(res, 200, { usage });
  }

  const conversationId = req.query?.conversation_id;
  if (conversationId !== undefined) {
    if (!validateUuid(conversationId)) return json(res, 400, { error: 'Invalid conversation ID.' });
    const conversation = await supabaseRequest(
      cfg, token,
      query('agent_conversations', {
        select: 'id,agent_id,title,context_type,context_id,handoff_context,created_at,updated_at',
        id: 'eq.' + conversationId,
        user_id: 'eq.' + user.id,
        limit: '1'
      })
    );
    if (!conversation.response.ok) return json(res, 502, { error: 'Could not load this conversation.' });
    const row = Array.isArray(conversation.data) ? conversation.data[0] : null;
    if (!row) return json(res, 404, { error: 'Conversation not found.' });
    const messages = await supabaseRequest(
      cfg, token,
      query('agent_messages', {
        select: 'id,role,content,created_at',
        conversation_id: 'eq.' + conversationId,
        user_id: 'eq.' + user.id,
        order: 'created_at.asc',
        limit: '100'
      })
    );
    if (!messages.response.ok) return json(res, 502, { error: 'Could not load conversation messages.' });
    return json(res, 200, { conversation: row, messages: Array.isArray(messages.data) ? messages.data : [] });
  }

  const result = await supabaseRequest(
    cfg, token,
    query('agent_conversations', {
      select: 'id,agent_id,title,context_type,context_id,created_at,updated_at',
      user_id: 'eq.' + user.id,
      order: 'updated_at.desc',
      limit: '50'
    })
  );
  if (!result.response.ok) return json(res, 502, { error: 'Could not load your agent conversations.' });
  return json(res, 200, {
    agents: Object.values(AGENTS).map(({ id, name, description }) => ({ id, name, description })),
    conversations: Array.isArray(result.data) ? result.data : []
  });
}

async function createConversation(req, res, cfg, token, user, body) {
  const agent = getAgent(body.agentId);
  if (!agent) return json(res, 400, { error: 'Choose a supported Flush agent.' });
  const contextType = body.contextType === undefined ? null : body.contextType;
  const contextId = body.contextId === undefined ? null : body.contextId;
  if ((contextType === null) !== (contextId === null) ||
      (contextType !== null && (!['note', 'deck'].includes(contextType) || !validateUuid(contextId)))) {
    return json(res, 400, { error: 'Choose a valid saved note or deck as study material.' });
  }
  if (contextType && !['deck_builder', 'personal_tutor', 'quiz_coach'].includes(agent.id)) {
    return json(res, 400, { error: 'Study-source attachments are currently available for Deck Builder, Personal Tutor and Quiz Coach.' });
  }
  if (contextType) {
    const table = contextType === 'note' ? 'notes' : 'decks';
    const source = await supabaseRequest(cfg, token, query(table, {
      select: 'id',
      id: 'eq.' + contextId,
      user_id: 'eq.' + user.id,
      limit: '1'
    }));
    if (!source.response.ok) return json(res, 502, { error: 'Could not verify that study source.' });
    if (!Array.isArray(source.data) || !source.data[0]) return json(res, 404, { error: 'That saved study source was not found in your account.' });
  }
  const title = makeTitle(body.title);
  const result = await supabaseRequest(cfg, token, '/agent_conversations', {
    method: 'POST',
    prefer: 'return=representation',
    body: [{
      user_id: user.id, agent_id: agent.id, title,
      context_type: contextType, context_id: contextId
    }]
  });
  if (!result.response.ok || !Array.isArray(result.data) || !result.data[0]) {
    return json(res, 502, { error: 'Could not create this conversation.' });
  }
  return json(res, 201, { conversation: result.data[0] });
}

async function sendMessage(req, res, cfg, token, user, body) {
  if (!validateUuid(body.conversationId)) return json(res, 400, { error: 'Invalid conversation ID.' });
  const checked = validateMessage(body.text);
  if (checked.error) return json(res, 400, { error: checked.error });

  const conversationResult = await supabaseRequest(
    cfg, token,
    query('agent_conversations', {
      select: 'id,agent_id,title,context_type,context_id,handoff_context',
      id: 'eq.' + body.conversationId,
      user_id: 'eq.' + user.id,
      limit: '1'
    })
  );
  if (!conversationResult.response.ok) return json(res, 502, { error: 'Could not load this conversation.' });
  const conversation = Array.isArray(conversationResult.data) ? conversationResult.data[0] : null;
  if (!conversation) return json(res, 404, { error: 'Conversation not found.' });
  const agent = getAgent(conversation.agent_id);
  if (!agent) return json(res, 409, { error: 'This conversation uses an unavailable agent.' });

  // Verify and load the saved source before writing the user's message.
  let studyContext;
  try {
    studyContext = await loadStudyContext(
      cfg, token, user, conversation.context_type, conversation.context_id
    );
  } catch (error) {
    return json(res, Number.isInteger(error.status) ? error.status : 502,
      { error: error.message || 'Could not load the attached study source.' });
  }

  // Validate client-supplied study statistics before any message write.
  let progressContext;
  try { progressContext = validateProgressContext(body.studyData, agent.id); }
  catch (error) {
    return json(res, Number.isInteger(error.status) ? error.status : 400, { error: error.message });
  }

  // Reserve quota before any message write so rejected requests cannot fill the database.
  let reservation;
  try {
    reservation = await reserveAgentRequest(cfg, token);
  } catch (error) {
    return json(res, 503, { error: error.message });
  }
  if (!reservation.allowed) {
    res.setHeader('Retry-After', String(reservation.retryAfter));
    return json(res, 429, { error: 'AI is paused or your account usage/concurrency budget has been reached. Please try again later.' });
  }

  try {
    const inserted = await supabaseRequest(cfg, token, '/agent_messages', {
      method: 'POST',
      prefer: 'return=representation',
      body: [{ conversation_id: conversation.id, user_id: user.id, role: 'user', content: checked.value }]
    });
    if (!inserted.response.ok || !Array.isArray(inserted.data) || !inserted.data[0]) {
      return json(res, 502, { error: 'Could not save your message.' });
    }

    const historyResult = await supabaseRequest(
      cfg, token,
      query('agent_messages', {
        select: 'role,content',
        conversation_id: 'eq.' + conversation.id,
        user_id: 'eq.' + user.id,
        order: 'created_at.desc',
        limit: String(HISTORY_LIMIT)
      })
    );
    if (!historyResult.response.ok) {
      return json(res, 502, { error: 'Your message was saved, but conversation history could not be loaded.' });
    }

    const messages = (Array.isArray(historyResult.data) ? historyResult.data : [])
      .reverse()
      .filter(item => item && (item.role === 'user' || item.role === 'assistant') && typeof item.content === 'string');
    const generated = await generateReply(agent, messages, studyContext, progressContext, conversation.handoff_context || '');
    const savedReply = await supabaseRequest(cfg, token, '/agent_messages', {
      method: 'POST',
      prefer: 'return=representation',
      body: [{ conversation_id: conversation.id, user_id: user.id, role: 'assistant', content: generated.text }]
    });
    if (!savedReply.response.ok || !Array.isArray(savedReply.data) || !savedReply.data[0]) {
      return json(res, 502, { error: 'The reply was generated but could not be saved. Your original message is safe.' });
    }

    const title = conversation.title === 'New conversation' ? makeTitle(checked.value) : conversation.title;
    await supabaseRequest(cfg, token, query('agent_conversations', {
      id: 'eq.' + conversation.id,
      user_id: 'eq.' + user.id
    }), {
      method: 'PATCH',
      body: { title, updated_at: new Date().toISOString() }
    });
    return json(res, 200, { message: savedReply.data[0], usage: { mode: 'local', inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 } });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 502;
    return json(res, status, { error: error.message || 'The agent could not respond. Please try again.', saved: true });
  } finally {
    await releaseAgentRequest(cfg, token);
  }
}


function normalizeGeneratedCards(value, requested) {
  if (!isRecord(value) || !Array.isArray(value.cards)) return null;
  const cards = [];
  const seenFronts = new Set();
  const seenPairs = new Set();
  for (const item of value.cards) {
    if (!isRecord(item) || Object.keys(item).some(key => !['front', 'back', 'topic'].includes(key))) continue;
    if (typeof item.front !== 'string' || typeof item.back !== 'string') continue;
    const front = item.front.trim().replace(/\s+/g, ' ');
    const back = item.back.trim().replace(/\s+/g, ' ');
    const topic = typeof item.topic === 'string' ? item.topic.trim().replace(/\s+/g, ' ').slice(0, 80) : '';
    if (front.length < 8 || front.length > 400 || back.length < 2 || back.length > 1200) continue;
    const frontKey = front.toLocaleLowerCase();
    const pairKey = frontKey + '\u0000' + back.toLocaleLowerCase();
    if (seenFronts.has(frontKey) || seenPairs.has(pairKey)) continue;
    seenFronts.add(frontKey);
    seenPairs.add(pairKey);
    cards.push({ front, back, ...(topic ? { topic } : {}) });
    if (cards.length >= requested) break;
  }
  return cards.length >= 3 ? cards : null;
}

function generateDeckCards(source, requestText, requested) {
  const cards = extractSourceFacts(source)
    .filter(card => card.front.length >= 8 && card.back.length >= 2)
    .slice(0, requested);
  if (cards.length < 3) {
    const error = new Error('The saved source needs at least three distinct study points for a local flashcard draft.');
    error.status = 422;
    throw error;
  }
  return {
    cards,
    usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
    costUsdMicros: 0
  };
}

async function handoffConversation(res, cfg, token, user, body) {
  if (!validateUuid(body.conversationId)) return json(res, 400, { error: 'Invalid conversation ID.' });
  const target = getAgent(body.targetAgentId);
  if (!target) return json(res, 400, { error: 'Choose one of the five Flush agents.' });
  const sourceResult = await supabaseRequest(cfg, token, query('agent_conversations', {
    select: 'id,agent_id,title,context_type,context_id,handoff_context',
    id: 'eq.' + body.conversationId, user_id: 'eq.' + user.id, limit: '1'
  }));
  if (!sourceResult.response.ok) return json(res, 502, { error: 'Could not load the current conversation.' });
  const source = Array.isArray(sourceResult.data) ? sourceResult.data[0] : null;
  if (!source) return json(res, 404, { error: 'Conversation not found.' });
  if (source.agent_id === target.id) return json(res, 400, { error: 'Choose a different agent for the handoff.' });

  const history = await supabaseRequest(cfg, token, query('agent_messages', {
    select: 'role,content', conversation_id: 'eq.' + source.id,
    user_id: 'eq.' + user.id, order: 'created_at.desc', limit: '8'
  }));
  if (!history.response.ok) return json(res, 502, { error: 'Could not load conversation context for handoff.' });
  const transcript = (Array.isArray(history.data) ? history.data : []).reverse()
    .filter(item => item && ['user','assistant'].includes(item.role) && typeof item.content === 'string')
    .map(item => (item.role === 'user' ? 'Learner: ' : 'Agent: ') + item.content.slice(0, 700))
    .join('\n').slice(0, 3500);
  if (!transcript.trim()) return json(res, 422, { error: 'Send at least one message before handing off.' });

  const sourceAgent = getAgent(source.agent_id);
  const carrySource = ['deck_builder','personal_tutor','quiz_coach'].includes(target.id) &&
    ['deck_builder','personal_tutor','quiz_coach'].includes(source.agent_id) &&
    source.context_type && source.context_id;
  const created = await supabaseRequest(cfg, token, '/agent_conversations', {
    method: 'POST', prefer: 'return=representation',
    body: [{
      user_id: user.id, agent_id: target.id,
      title: makeTitle('From ' + (sourceAgent?.name || 'Flush agent') + ': ' + source.title),
      context_type: carrySource ? source.context_type : null,
      context_id: carrySource ? source.context_id : null,
      handoff_context: transcript
    }]
  });
  if (!created.response.ok || !Array.isArray(created.data) || !created.data[0]) {
    return json(res, 502, { error: 'Could not create the handoff conversation.' });
  }
  return json(res, 201, { conversation: created.data[0], carriedStudySource: !!carrySource });
}

async function generateCardsForConversation(res, cfg, token, user, body) {
  if (!validateUuid(body.conversationId)) return json(res, 400, { error: 'Invalid conversation ID.' });
  const prompt = validateMessage(body.text || 'Create flashcards from the attached study material.');
  if (prompt.error) return json(res, 400, { error: prompt.error });
  const requested = Number.isInteger(body.count) ? Math.max(3, Math.min(30, body.count)) : 12;
  const lookup = await supabaseRequest(cfg, token, query('agent_conversations', {
    select: 'id,agent_id,title,context_type,context_id,handoff_context',
    id: 'eq.' + body.conversationId,
    user_id: 'eq.' + user.id,
    limit: '1'
  }));
  if (!lookup.response.ok) return json(res, 502, { error: 'Could not load this conversation.' });
  const conversation = Array.isArray(lookup.data) ? lookup.data[0] : null;
  if (!conversation) return json(res, 404, { error: 'Conversation not found.' });
  if (conversation.agent_id !== 'deck_builder') return json(res, 400, { error: 'Only Deck Builder can generate flashcard drafts.' });
  if (!conversation.context_type || !conversation.context_id) {
    return json(res, 400, { error: 'Attach one of your saved notes or decks before generating flashcards.' });
  }
  let source;
  try { source = await loadStudyContext(cfg, token, user, conversation.context_type, conversation.context_id); }
  catch (error) { return json(res, Number.isInteger(error.status) ? error.status : 502, { error: error.message }); }

  let reservation;
  try {
    reservation = await reserveAgentRequest(cfg, token);
  } catch (error) {
    return json(res, 503, { error: error.message });
  }
  if (!reservation.allowed) {
    res.setHeader('Retry-After', String(reservation.retryAfter));
    return json(res, 429, { error: 'You have reached the shared AI request or concurrency limit. Please try again later.' });
  }
  try {
    const generated = await generateDeckCards(source, prompt.value, requested);
    const cards = generated.cards;
    const savedUser = await supabaseRequest(cfg, token, '/agent_messages', {
      method: 'POST', prefer: 'return=minimal',
      body: [{ conversation_id: conversation.id, user_id: user.id, role: 'user', content: 'Generate flashcards: ' + prompt.value }]
    });
    if (!savedUser.response.ok) return json(res, 502, { error: 'The flashcards were generated but the request could not be saved.' });
    const topicCount = new Set(cards.map(card => card.topic).filter(Boolean)).size;
    const summary = 'Prepared ' + cards.length + ' flashcards' +
      (topicCount ? ' across ' + topicCount + ' topics' : '') +
      '. Review and edit the draft before saving it as a deck.';
    const savedAssistant = await supabaseRequest(cfg, token, '/agent_messages', {
      method: 'POST', prefer: 'return=minimal',
      body: [{ conversation_id: conversation.id, user_id: user.id, role: 'assistant', content: summary }]
    });
    if (!savedAssistant.response.ok) return json(res, 502, { error: 'The draft was generated, but its conversation record could not be saved.' });
    await supabaseRequest(cfg, token, query('agent_conversations', {
      id: 'eq.' + conversation.id, user_id: 'eq.' + user.id
    }), { method: 'PATCH', body: { title: conversation.title === 'New conversation' ? makeTitle(prompt.value) : conversation.title, updated_at: new Date().toISOString() } });
    return json(res, 200, { cards, summary, usage: { mode: 'local', inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 } });
  } catch (error) {
    return json(res, Number.isInteger(error.status) ? error.status : 502, { error: error.message || 'Could not generate flashcards.' });
  } finally {
    await releaseAgentRequest(cfg, token);
  }
}

async function deleteConversation(req, res, cfg, token, user, body) {
  if (!validateUuid(body.conversationId)) return json(res, 400, { error: 'Invalid conversation ID.' });
  const result = await supabaseRequest(
    cfg, token,
    query('agent_conversations', {
      id: 'eq.' + body.conversationId,
      user_id: 'eq.' + user.id
    }),
    { method: 'DELETE', prefer: 'return=minimal' }
  );
  if (!result.response.ok) return json(res, 502, { error: 'Could not delete this conversation.' });
  return json(res, 200, { deleted: true });
}

module.exports = async function agentsHandler(req, res) {
  applySecurityHeaders(req, res);
  if (!originMatches(req)) return json(res, 403, { error: 'Cross-site agent requests are not allowed.' });
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (!['GET', 'POST'].includes(req.method)) return json(res, 405, { error: 'Use GET or POST.' });

  const cfg = config();
  if (!cfg) return json(res, 503, { error: 'Agent service is not configured.' });
  const token = bearer(req);
  if (!token) return json(res, 401, { error: 'Sign in to use Flush agents.' });

  try {
    const user = await verifyUser(cfg, token);
    if (!user) return json(res, 401, { error: 'Your session is invalid or expired. Please sign in again.' });
    if (req.method === 'GET') return await handleGet(req, res, cfg, token, user);

    const rawLength = Number(req.headers?.['content-length']);
    if (Number.isFinite(rawLength) && rawLength > MAX_BODY_BYTES) return json(res, 413, { error: 'Agent request is too large.' });
    const body = parseBody(req);
    if (!body) return json(res, 400, { error: 'Invalid agent request.' });
    if (body.action === 'create') return await createConversation(req, res, cfg, token, user, body);
    if (body.action === 'message') return await sendMessage(req, res, cfg, token, user, body);
    if (body.action === 'generate_cards') return await generateCardsForConversation(res, cfg, token, user, body);
    if (body.action === 'handoff') return await handoffConversation(res, cfg, token, user, body);
    if (body.action === 'delete') return await deleteConversation(req, res, cfg, token, user, body);
    return json(res, 400, { error: 'Unsupported agent action.' });
  } catch {
    return json(res, 503, { error: 'The agent service is temporarily unavailable.' });
  }
};
