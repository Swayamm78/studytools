'use strict';

// StudyTools AI API server — Node.js 20+, no third-party runtime dependencies.
// Keep OPENAI_API_KEY on the server. Never put it in app.js or api-config.js.

const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-6-luna';
const FRONTEND_ORIGINS = (process.env.FRONTEND_ORIGIN || '')
  .split(',').map(value => value.trim()).filter(Boolean);
const MAX_BODY_BYTES = Number(process.env.MAX_BODY_BYTES || 120000);
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX || 25);
const rateBuckets = new Map();

const STATIC_FILES = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/api-config.js', ['api-config.js', 'text/javascript; charset=utf-8']],
]);

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function setCors(req, res) {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (FRONTEND_ORIGINS.length && !FRONTEND_ORIGINS.includes(origin)) return false;
  res.setHeader('Access-Control-Allow-Origin', FRONTEND_ORIGINS.length ? origin : '*');
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Max-Age', '600');
  return true;
}

function clientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean);
  return forwarded.length ? forwarded[forwarded.length - 1] : (req.socket.remoteAddress || 'unknown');
}

function rateLimit(req) {
  const now = Date.now();
  const key = clientIp(req);
  let bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.startedAt >= RATE_LIMIT_WINDOW_MS) {
    bucket = { startedAt: now, count: 0 };
    rateBuckets.set(key, bucket);
  }
  bucket.count += 1;
  if (rateBuckets.size > 5000) {
    for (const [ip, value] of rateBuckets) {
      if (now - value.startedAt >= RATE_LIMIT_WINDOW_MS) rateBuckets.delete(ip);
    }
  }
  return { allowed: bucket.count <= RATE_LIMIT_MAX, retryAfter: Math.max(1, Math.ceil((bucket.startedAt + RATE_LIMIT_WINDOW_MS - now) / 1000)) };
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error('Request body is too large.');
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    const error = new Error('Request body must be valid JSON.');
    error.statusCode = 400;
    throw error;
  }
}

function requiredText(value, field, maxLength = 24000) {
  if (typeof value !== 'string' || !value.trim()) {
    const error = new Error(`${field} is required.`);
    error.statusCode = 400;
    throw error;
  }
  if (value.length > maxLength) {
    const error = new Error(`${field} must be ${maxLength} characters or fewer.`);
    error.statusCode = 400;
    throw error;
  }
  return value.trim();
}

function clampNumber(value, fallback, min, max) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.floor(number))) : fallback;
}

function extractOutputText(response) {
  if (typeof response.output_text === 'string' && response.output_text.trim()) return response.output_text.trim();
  const parts = [];
  for (const item of response.output || []) {
    if (item.type !== 'message') continue;
    for (const content of item.content || []) {
      if ((content.type === 'output_text' || content.type === 'text') && typeof content.text === 'string') parts.push(content.text);
    }
  }
  return parts.join('\n').trim();
}

async function callOpenAI(instructions, input, maxOutputTokens = 2500) {
  if (!OPENAI_API_KEY) {
    const error = new Error('AI backend is not configured. Add OPENAI_API_KEY to the backend environment variables.');
    error.statusCode = 503;
    throw error;
  }

  let response;
  try {
    response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: OPENAI_MODEL,
        instructions,
        input,
        max_output_tokens: maxOutputTokens,
        store: false,
      }),
      signal: AbortSignal.timeout(75000),
    });
  } catch (cause) {
    const error = new Error(cause.name === 'TimeoutError' ? 'The AI provider timed out. Please try again.' : 'Could not reach the AI provider. Please try again.');
    error.statusCode = 502;
    throw error;
  }

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const providerMessage = result.error && result.error.message;
    const error = new Error(response.status === 401
      ? 'The AI provider rejected the API key. Check OPENAI_API_KEY.'
      : response.status === 429
        ? 'The AI provider rate limit or account quota was reached. Check your API account and try again later.'
        : (providerMessage || `AI provider returned HTTP ${response.status}.`));
    error.statusCode = response.status === 429 ? 429 : 502;
    throw error;
  }

  const text = extractOutputText(result);
  if (!text) {
    const error = new Error('The AI provider returned an empty response. Please try again.');
    error.statusCode = 502;
    throw error;
  }
  return text;
}

function parseModelJson(text) {
  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try { return JSON.parse(cleaned); } catch {}
  const first = cleaned.indexOf('{');
  const last = cleaned.lastIndexOf('}');
  if (first >= 0 && last > first) {
    try { return JSON.parse(cleaned.slice(first, last + 1)); } catch {}
  }
  const error = new Error('The AI response could not be parsed. Please try again.');
  error.statusCode = 502;
  throw error;
}

async function handleApi(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, service: 'studytools-ai-api', aiConfigured: Boolean(OPENAI_API_KEY), model: OPENAI_API_KEY ? OPENAI_MODEL : null });
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET,POST,OPTIONS');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }

  const limit = rateLimit(req);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfter));
    return sendJson(res, 429, { error: `Too many requests. Try again in about ${Math.ceil(limit.retryAfter / 60)} minute(s).` });
  }

  const body = await readJson(req);

  if (pathname === '/api/notes') {
    const text = requiredText(body.text || body.content, 'text');
    const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 120) : 'Study notes';
    const style = ['revision', 'detailed', 'exam'].includes(body.style) ? body.style : 'revision';
    const styleInstruction = style === 'exam'
      ? 'Create exam-oriented notes: definitions, core concepts, processes, formulas if present, likely practice angles (never claim questions are guaranteed), and a short last-minute revision list.'
      : style === 'detailed'
        ? 'Create detailed, well-organised notes with headings, explanations, examples from the source, and a concise summary.'
        : 'Create concise quick-revision notes with clear headings, important definitions, key points, and a short recap.';
    const notes = await callOpenAI(
      'You are StudyTools AI, an accurate academic tutor. Use only information supported by the supplied source. Do not invent facts, citations, page numbers, or formulas. If the source is unclear or incomplete, state that plainly. Return readable Markdown.',
      `Create study notes titled: ${title}\nStyle: ${style}\n${styleInstruction}\n\nSOURCE MATERIAL:\n${text}`,
      3200,
    );
    return sendJson(res, 200, { title, notes, source: 'ai' });
  }

  if (pathname === '/api/flashcards') {
    const text = requiredText(body.text || body.content || body.topic, 'text');
    const count = clampNumber(body.count, 10, 3, 30);
    const raw = await callOpenAI(
      'You create accurate study flashcards. Base every answer only on the provided study material. Return ONLY valid JSON, with no Markdown fences, using this exact shape: {"cards":[{"question":"...","answer":"..."}]}. Do not include additional keys.',
      `Create ${count} useful flashcards from this study material. Cover definitions, concepts, distinctions, and important relationships. Keep each card focused.\n\nSTUDY MATERIAL:\n${text}`,
      2200,
    );
    const parsed = parseModelJson(raw);
    const cards = Array.isArray(parsed.cards) ? parsed.cards.slice(0, count).map(card => ({
      q: String(card.question || card.q || '').trim(),
      a: String(card.answer || card.a || '').trim(),
    })).filter(card => card.q && card.a) : [];
    if (!cards.length) {
      const error = new Error('The AI did not return valid flashcards. Please try again.');
      error.statusCode = 502;
      throw error;
    }
    return sendJson(res, 200, { cards, source: 'ai' });
  }

  if (pathname === '/api/quiz') {
    const text = requiredText(body.text || body.content || body.topic, 'text');
    const count = clampNumber(body.count, 5, 3, 20);
    const difficulty = ['easy', 'medium', 'hard'].includes(body.difficulty) ? body.difficulty : 'medium';
    const raw = await callOpenAI(
      'You create rigorous but fair multiple-choice study questions. Only test information supported by the source. Return ONLY valid JSON with this exact shape: {"questions":[{"question":"...","options":{"A":"...","B":"...","C":"...","D":"..."},"answer":"A","explanation":"..."}]}. The answer must be one of A, B, C, or D. Include four distinct options and exactly one correct answer.',
      `Create ${count} ${difficulty}-difficulty practice questions from this source. Avoid trick questions. Provide a brief explanation for each correct answer.\n\nSTUDY MATERIAL:\n${text}`,
      2800,
    );
    const parsed = parseModelJson(raw);
    const questions = Array.isArray(parsed.questions) ? parsed.questions.slice(0, count).map(item => {
      const options = item.options || {};
      return {
        question: String(item.question || '').trim(),
        options: ['A', 'B', 'C', 'D'].map(key => ({ key, text: String(options[key] || '').trim() })),
        answer: String(item.answer || '').trim().toUpperCase(),
        explanation: String(item.explanation || '').trim(),
      };
    }).filter(item => item.question && item.options.every(option => option.text) && ['A', 'B', 'C', 'D'].includes(item.answer)) : [];
    if (!questions.length) {
      const error = new Error('The AI did not return valid quiz questions. Please try again.');
      error.statusCode = 502;
      throw error;
    }
    return sendJson(res, 200, { questions, source: 'ai' });
  }

  if (pathname === '/api/ask') {
    const question = requiredText(body.question, 'question', 4000);
    const context = typeof body.context === 'string' ? body.context.trim().slice(0, 18000) : '';
    const answer = await callOpenAI(
      'You are StudyTools AI, a patient academic tutor. Explain clearly, use examples where helpful, and show steps for calculations. When source context is provided, prioritise it and say when it does not contain the answer. Do not fabricate source citations.',
      `${context ? `STUDENT'S STUDY MATERIAL:\n${context}\n\n` : ''}STUDENT QUESTION:\n${question}`,
      2200,
    );
    return sendJson(res, 200, { answer, source: 'ai' });
  }

  return sendJson(res, 404, { error: 'API route not found.' });
}

async function serveStatic(pathname, res) {
  const entry = STATIC_FILES.get(pathname);
  if (!entry) return sendJson(res, 404, { error: 'Not found.' });
  try {
    const file = await fs.readFile(path.join(__dirname, entry[0]));
    res.writeHead(200, {
      'Content-Type': entry[1],
      'Content-Length': file.length,
      'Cache-Control': entry[0] === 'index.html' || entry[0] === 'api-config.js' ? 'no-cache' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
    res.end(file);
  } catch {
    sendJson(res, 404, { error: 'Static asset not found.' });
  }
}

const server = http.createServer(async (req, res) => {
  let pathname;
  try { pathname = new URL(req.url, `http://${req.headers.host || 'localhost'}`).pathname; }
  catch { return sendJson(res, 400, { error: 'Invalid request URL.' }); }

  if (!setCors(req, res)) return sendJson(res, 403, { error: 'This website origin is not allowed.' });
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  try {
    if (pathname.startsWith('/api/')) return await handleApi(req, res, pathname);
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (req.method === 'HEAD') {
        const entry = STATIC_FILES.get(pathname);
        if (!entry) return sendJson(res, 404, { error: 'Not found.' });
        res.writeHead(200, { 'Content-Type': entry[1] });
        return res.end();
      }
      return await serveStatic(pathname, res);
    }
    res.setHeader('Allow', 'GET,HEAD,POST,OPTIONS');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  } catch (error) {
    const status = Number.isInteger(error.statusCode) ? error.statusCode : 500;
    if (status >= 500) console.error('[StudyTools API]', error.message);
    return sendJson(res, status, { error: status === 500 ? 'An unexpected server error occurred.' : error.message });
  }
});

server.requestTimeout = 80000;
server.headersTimeout = 85000;
server.listen(PORT, HOST, () => {
  console.log(`StudyTools AI server listening on ${HOST}:${PORT}`);
  console.log(`AI provider configured: ${Boolean(OPENAI_API_KEY)}; model: ${OPENAI_API_KEY ? OPENAI_MODEL : 'not configured'}`);
});

function shutdown(signal) {
  console.log(`${signal} received; shutting down.`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
