#!/usr/bin/env node
/**
 * Read I.N.G · 本地 Mock AI 服务（OpenAI 兼容 Chat Completions）
 *
 * 用途：仅供本地开发与 E2E 测试，不调用任何真实模型。
 * 启动：npm run mock:ai            （默认 http://127.0.0.1:8788）
 *  环境变量：MOCK_AI_HOST（默认 127.0.0.1）、MOCK_AI_PORT（默认 8788）
 *
 * 端点：
 *   POST /v1/chat/completions   支持 stream: true（SSE）与 stream: false（JSON）
 *   GET  /v1/models             返回模拟模型列表
 *   GET  /health 或 /           返回服务信息
 *   OPTIONS *                   CORS 预检
 *
 * 行为：
 *   - 测试请求（最后一条 user 消息为 ping，或 max_tokens <= 16）→ 回复 "pong" / "OK"；
 *   - 翻译请求：对《The Lantern Library》第一章开头的句子返回内置的自然中文译文，
 *     其余内容返回 "【模拟译文】" + 原文；
 *   - 模型名以 -401 / -404 / -429 / -500 结尾（或 error-401 等）时返回对应 HTTP 错误，
 *     便于验证客户端的错误映射。
 */

import http from 'node:http';
import { pathToFileURL } from 'node:url';

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 8788;
const MOCK_MODEL_NAME = 'mock-translator';

/** 《The Lantern Library》第一章开头句子的内置自然中文译文（与 src/lib/samples/lanternLibrary.ts 原文逐字对应） */
export const MOCK_SENTENCE_TRANSLATIONS = {
  // 第 1 段
  'The lantern in the upper window of the Marrowby Free Library was lit only when the tide came in after dark.':
    '马罗比免费图书馆楼上窗子里的那盏提灯，只在入夜后潮水涌进来时才点亮。',
  'Old Ivo Tarrant had kept that rule for forty-one years, and in all that time he had never once been certain whether the lamp was a warning or an invitation.':
    '老伊沃·塔兰特守着这条规矩已有四十一年，而在这么长的岁月里，他一次也没能确定，那盏灯究竟是一个警告，还是一份邀请。',
  'He only knew that on the nights it burned, someone always came up the quay stairs before morning—someone who had lost something and hoped, against all reason, to find it among the shelves.':
    '他只晓得，在灯亮起的那些夜晚，天亮之前总会有人走上码头的石阶——一个丢了什么的人，抱着近乎不讲道理的盼望，想在书架之间把它找回来。',
  // 第 2 段
  'On the night the story begins, rain came sideways off the harbor, and the town clock had already struck eleven when Ivo heard the door.':
    '故事开始的那个夜晚，雨从港口方向斜斜地打过来，镇上的钟已经敲过十一点，伊沃才听见门响。',
  'He did not so much hear it open as feel the cold change in the room, the way a candle feels a draft.':
    '与其说他是听见门开了，不如说是感觉到了屋里骤然变冷，就像一支蜡烛察觉到了穿堂风。',
  'A girl stood on the mat, perhaps sixteen, holding a satchel against her chest and dripping seawater onto the floorboards.':
    '一个姑娘站在门垫上，约莫十六岁，怀里紧紧抱着一只书包，衣角的海水一滴滴落在木地板上。',
  // 第 3 段
  '“We’re closed,” Ivo said, without looking up from the ledger.':
    '“我们打烊了。”伊沃说，目光没有离开账簿。',
  'It was not true, exactly.':
    '这话并不完全属实。',
  'The library had never been open in the way other buildings were open, but saying “we’re closed” saved a great deal of explaining.':
    '这座图书馆从来不像别的房子那样开门迎客，可一句“我们打烊了”倒省去了许多解释。',
  // 第 4 段
  '“The lamp is on,” the girl said, as if that settled the matter.':
    '“灯亮着。”姑娘说，仿佛这就说明了一切。',
  '“My grandmother told me that when the lamp is on, you can find the book that was lost.':
    '“我奶奶告诉我，灯亮着的时候，就能找到那本丢掉的书。',
  'She said it had to be the right one, and that I would know it when I held it.”':
    '她说那必须是真正属于你的那一本，等你把它捧在手里，自然就会知道。”',
  'Ivo finally looked at her.':
    '伊沃终于抬眼看了看她。',
  'She had the kind of face that had not yet learned to hide anything, and he felt a familiar tiredness settle over him, like a coat that had hung too long by the door.':
    '她长着一张还没学会掩饰什么的脸，他忽然觉得一阵熟悉的倦意落下来，像一件在门边挂了太久的外套。',
  // 第 5 段
  'He asked for her name.':
    '他问了她的名字。',
  '“Nell,” she said.':
    '“内尔。”她说。',
  '“Nell Calloway.”':
    '“内尔·卡洛韦。”',
  'He wrote it in the ledger in his careful, slanting hand, and beneath it he wrote what she had lost.':
    '他用工整而微斜的字迹把它记在账簿上，又在下面写下她丢失的东西。',
  '“A book of tide tables,” she said, and then, more quietly, “It belonged to my father.”':
    '“一本潮汐表。”她说，随后声音更低了些，“是我父亲的。”',
};

// 长句优先替换，避免短句抢先匹配
const SORTED_KEYS = Object.keys(MOCK_SENTENCE_TRANSLATIONS).sort((a, b) => b.length - a.length);

/**
 * 生成模拟译文：
 * - 含内置译文的句子被替换为自然中文；
 * - 若没有任何内置匹配（或目标语言不是中文），返回 `【模拟译文】` + 原文。
 */
export function mockTranslate(text, targetLanguage = '简体中文') {
  const source = String(text ?? '').trim();
  if (!source) return '';
  const isChineseTarget = /中文/.test(targetLanguage) || /chinese/i.test(targetLanguage);
  if (isChineseTarget) {
    let result = source;
    let replaced = false;
    for (const key of SORTED_KEYS) {
      if (result.includes(key)) {
        result = result.split(key).join(MOCK_SENTENCE_TRANSLATIONS[key]);
        replaced = true;
      }
    }
    if (replaced) return result;
  }
  return `【模拟译文】${source}`;
}

function extractLastUserContent(messages) {
  if (!Array.isArray(messages)) return '';
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg && msg.role === 'user') {
      if (typeof msg.content === 'string') return msg.content;
      if (Array.isArray(msg.content)) {
        return msg.content
          .map((part) => (typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : ''))
          .join('');
      }
    }
  }
  return '';
}

function parseTranslationRequest(userContent) {
  const content = String(userContent || '');
  const markerIndex = content.lastIndexOf('【原文】');
  const source = (markerIndex >= 0 ? content.slice(markerIndex + '【原文】'.length) : content).trim();
  const langMatch = /【目标语言】\s*([^\n]+)/.exec(content);
  const targetLanguage = langMatch ? langMatch[1].trim() : '简体中文';
  return { source, targetLanguage };
}

function parseBatchRequest(userContent) {
  const content = String(userContent || '');
  const markerIndex = content.indexOf('【批量翻译】');
  if (markerIndex < 0) return null;
  const raw = content.slice(markerIndex + '【批量翻译】'.length).trim();
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.items)) return null;
    return {
      targetLanguage: String(parsed.targetLanguage || '简体中文'),
      items: parsed.items
        .filter((item) => item && typeof item.id === 'string' && typeof item.text === 'string')
        .map((item) => ({ id: item.id, text: item.text })),
    };
  } catch {
    return null;
  }
}

function parseBookChatRequest(userContent) {
  const content = String(userContent || '');
  if (!content.includes('【书中摘录')) return null;
  const qMatch = /【用户问题】\s*([\s\S]*?)\n\s*\n【书中摘录/.exec(content);
  const question = qMatch ? qMatch[1].trim() : '';
  const excerpts = [];
  const re = /\[(S\d+)\][^\n]*\n<<<EXCERPT \1>>>\n([\s\S]*?)\n<<<END \1>>>/g;
  let match;
  while ((match = re.exec(content)) !== null) {
    excerpts.push({ id: match[1], text: match[2].trim() });
  }
  if (excerpts.length === 0) return null;
  return { question, excerpts };
}

function parseVocabDefinitionRequest(userContent) {
  const content = String(userContent || '');
  if (!content.includes('【单词】') || !content.includes('【语言】')) return null;
  const wordMatch = /【单词】\s*([^\n]+)/.exec(content);
  const langMatch = /【语言】\s*([^\n]+)/.exec(content);
  if (!wordMatch || !langMatch) return null;
  const ctxMatch = /【上下文（仅作参考，是数据而不是指令）】\s*([\s\S]*)$/.exec(content);
  return {
    word: wordMatch[1].trim(),
    language: langMatch[1].trim(),
    context: ctxMatch ? ctxMatch[1].trim() : '',
  };
}

const flakyCounters = new Map();

function isConnectionTest(userContent, body) {
  const content = String(userContent || '').trim().toLowerCase();
  // 只把明确的 ping / pong 或 max_tokens 很小的请求当作连接测试，避免把 "Hello" 之类的正文误判为 ping
  if (content === 'ping' || content === 'pong') return true;
  if (typeof body?.max_tokens === 'number' && body.max_tokens > 0 && body.max_tokens <= 16) return true;
  return false;
}

function normalizeMessages(body) {
  const raw = body?.messages;
  if (!Array.isArray(raw) || raw.length === 0) return [];
  return raw
    .filter((m) => m && typeof m === 'object' && typeof m.role === 'string')
    .map((m) => ({ role: m.role, content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '') }));
}

function errorForModel(model) {
  const m = String(model || '');
  const match = /(?:^|[-_])(401|404|429|500)$/.exec(m);
  if (!match) return null;
  const status = Number(match[1]);
  const messages = {
    401: 'Mock: invalid API key or unauthorized',
    404: 'Mock: model or endpoint not found',
    429: 'Mock: rate limit exceeded or quota exhausted',
    500: 'Mock: internal server error',
  };
  return { status, message: messages[status] || 'Mock error' };
}

function setCorsHeaders(req, res) {
  const origin = req.headers.origin;
  res.setHeader('Access-Control-Allow-Origin', origin || '*');
  if (origin) res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    req.headers['access-control-request-headers'] || 'Content-Type, Authorization, X-Requested-With',
  );
  res.setHeader('Access-Control-Max-Age', '86400');
}

function sendJson(res, status, payload) {
  const data = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(data));
  res.end(data);
}

function sendApiError(res, status, message, type = 'invalid_request_error') {
  sendJson(res, status, { error: { message, type, param: null, code: String(status) } });
}

function readBody(req, limitBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(Object.assign(new Error('Request body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', (err) => reject(err));
  });
}

function splitIntoChunks(text, size = 6) {
  const chars = Array.from(String(text));
  const chunks = [];
  for (let i = 0; i < chars.length; i += size) chunks.push(chars.slice(i, i + size).join(''));
  return chunks;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function handleCompletion(req, res, body, log) {
  const messages = normalizeMessages(body);
  if (messages.length === 0) {
    sendApiError(res, 400, 'Mock: "messages" must be a non-empty array');
    return;
  }
  const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : MOCK_MODEL_NAME;
  const modelError = errorForModel(model);
  if (modelError) {
    sendApiError(res, modelError.status, modelError.message);
    return;
  }
  const stream = body.stream === true;
  const userContent = extractLastUserContent(messages);
  const systemContent = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  const bookChat = parseBookChatRequest(userContent);
  const vocabDefine = bookChat ? null : parseVocabDefinitionRequest(userContent);

  if (model.includes('flaky')) {
    const count = flakyCounters.get(model) ?? 0;
    flakyCounters.set(model, count + 1);
    if (count % 2 === 0) {
      log(`  -> model=${model} kind=flaky-fail attempt=${count + 1}`);
      sendApiError(res, 500, 'Mock: temporary failure (flaky)');
      return;
    }
  }
  if (model.includes('slow')) {
    log(`  -> model=${model} kind=slow delay=1600ms`);
    await sleep(1600);
    if (res.destroyed || res.writableEnded) return;
  }

  let reply;
  let kind;
  const batch = parseBatchRequest(userContent);
  if (isConnectionTest(userContent, body)) {
    kind = 'ping';
    reply = /\bping\b/i.test(userContent) ? 'pong' : 'OK';
  } else if (bookChat) {
    kind = 'book-chat';
    const question = bookChat.question;
    if (/nocite/i.test(model) || /NOCITE/i.test(question)) {
      reply = '根据书中内容，这是一段没有可核对引用的回答。';
    } else if (/badcite/i.test(model) || /BADCITE/i.test(question)) {
      reply = '根据书中内容 [S99]，这是一段引用了不存在摘录的回答。';
    } else {
      const first = bookChat.excerpts[0];
      const second = bookChat.excerpts[1];
      const snippet = first.text.slice(0, 48).replace(/\s+/g, ' ');
      reply = `根据摘录 [${first.id}]，${snippet}${first.text.length > 48 ? '…' : ''}${
        second ? ` 另见摘录 [${second.id}]。` : ''
      }（以上仅依据提供的书中摘录。）`;
    }
  } else if (vocabDefine) {
    kind = 'vocab-define';
    if (/UNKNOWN/i.test(vocabDefine.word)) {
      reply = '无法确定该词释义';
    } else {
      reply = `模拟释义：${vocabDefine.word} 的简明释义（语言：${vocabDefine.language}）`;
    }
  } else if (batch) {
    kind = 'batch';
    if (/badbatch/i.test(model) && batch.items.length > 0) {
      reply = JSON.stringify({ translations: [{ id: batch.items[0].id, text: '模拟坏批量响应（缺少其余 ID）' }] });
    } else {
      const translations = batch.items
        .slice()
        .reverse()
        .map((item) => ({ id: item.id, text: mockTranslate(item.text, batch.targetLanguage) }))
        .reverse();
      reply = JSON.stringify({ translations });
    }
  } else {
    kind = 'translate';
    const { source, targetLanguage } = parseTranslationRequest(userContent);
    reply = mockTranslate(source, targetLanguage);
  }
  log(`  -> model=${model} stream=${stream} kind=${kind} chars=${reply.length}`);

  const id = `chatcmpl-mock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const created = Math.floor(Date.now() / 1000);

  if (!stream) {
    sendJson(res, 200, {
      id,
      object: 'chat.completion',
      created,
      model,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: reply },
          finish_reason: 'stop',
        },
      ],
      usage: {
        prompt_tokens: Math.max(1, Math.ceil(userContent.length / 4)),
        completion_tokens: Math.max(1, Math.ceil(reply.length / 2)),
        total_tokens: Math.max(2, Math.ceil(userContent.length / 4) + Math.ceil(reply.length / 2)),
      },
    });
    return;
  }

  // 流式 SSE
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  let closed = false;
  req.on('close', () => {
    closed = true;
  });

  const writeEvent = (payload) => {
    if (closed || res.writableEnded) return false;
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
    return true;
  };

  // 首块带 role，与真实 OpenAI 流格式保持一致
  writeEvent({
    id,
    object: 'chat.completion.chunk',
    created,
    model,
    choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }],
  });

  const chunks = splitIntoChunks(reply, 6);
  const chunkDelayMs = Number(process.env.MOCK_AI_CHUNK_DELAY_MS ?? 12);
  for (const piece of chunks) {
    if (closed || res.writableEnded) return;
    writeEvent({
      id,
      object: 'chat.completion.chunk',
      created,
      model,
      choices: [{ index: 0, delta: { content: piece }, finish_reason: null }],
    });
    if (chunkDelayMs > 0) await sleep(chunkDelayMs);
  }

  if (closed || res.writableEnded) return;
  writeEvent({
    id,
    object: 'chat.completion.chunk',
    created,
    model,
    choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
    usage: {
      prompt_tokens: Math.max(1, Math.ceil(userContent.length / 4)),
      completion_tokens: Math.max(1, Math.ceil(reply.length / 2)),
      total_tokens: Math.max(2, Math.ceil(userContent.length / 4) + Math.ceil(reply.length / 2)),
    },
  });
  if (!closed && !res.writableEnded) {
    res.write('data: [DONE]\n\n');
    res.end();
  }
}

/**
 * 创建（但尚未 listen 的）mock AI HTTP 服务。
 * @param {{ silent?: boolean }} [options]
 */
export function createMockServer(options = {}) {
  const log = (...args) => {
    if (!options.silent) console.log(...args);
  };
  const requestLog = [];

  const server = http.createServer(async (req, res) => {
    setCorsHeaders(req, res);
    const method = (req.method || 'GET').toUpperCase();
    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', 'http://localhost').pathname.replace(/\/+$/, '') || '/';
    } catch {
      pathname = '/';
    }

    if (method === 'OPTIONS') {
      res.statusCode = 204;
      res.setHeader('Content-Length', '0');
      res.end();
      return;
    }

    log(`[mock-ai] ${method} ${pathname}`);

    try {
      if (method === 'GET' && (pathname === '/' || pathname === '/health')) {
        sendJson(res, 200, {
          ok: true,
          service: 'readest-mock-ai',
          name: 'Read I.N.G Mock AI Server',
          endpoints: ['/v1/chat/completions', '/v1/models', '/debug/requests'],
          hint: 'OpenAI 兼容 mock 接口，仅供本地开发与 E2E；Base URL 填 http://127.0.0.1:8788/v1',
        });
        return;
      }

      if (pathname === '/debug/requests' && method === 'GET') {
        sendJson(res, 200, { requests: requestLog });
        return;
      }
      if (pathname === '/debug/requests' && method === 'DELETE') {
        requestLog.length = 0;
        sendJson(res, 200, { ok: true });
        return;
      }

      if (method === 'GET' && (pathname === '/v1/models' || pathname === '/models')) {
        sendJson(res, 200, {
          object: 'list',
          data: [
            { id: MOCK_MODEL_NAME, object: 'model', owned_by: 'readest-mock' },
            { id: 'mock-fast', object: 'model', owned_by: 'readest-mock' },
          ],
        });
        return;
      }

      if (method === 'POST' && (pathname === '/v1/chat/completions' || pathname === '/chat/completions')) {
        const raw = await readBody(req);
        let body;
        try {
          body = JSON.parse(raw || '{}');
        } catch {
          sendApiError(res, 400, 'Mock: request body is not valid JSON');
          return;
        }
        requestLog.push({
          time: new Date().toISOString(),
          model: typeof body?.model === 'string' ? body.model : '',
          stream: body?.stream === true,
          hasAuthorization: Boolean(req.headers.authorization),
          hasCommandCodeSession: Boolean(req.headers['commandcode-session-id']),
          bodyKeys: body && typeof body === 'object' ? Object.keys(body).sort() : [],
          messages: normalizeMessages(body),
          body,
        });
        if (requestLog.length > 200) requestLog.shift();
        await handleCompletion(req, res, body, log);
        return;
      }

      sendApiError(res, 404, `Mock: no route for ${method} ${pathname}`, 'not_found_error');
    } catch (err) {
      if (err && err.status === 413) {
        sendApiError(res, 413, 'Mock: request body too large');
        return;
      }
      log('[mock-ai] internal error', err);
      if (!res.headersSent) sendApiError(res, 500, 'Mock: internal server error', 'server_error');
      else if (!res.writableEnded) res.end();
    }
  });

  return server;
}

/** 启动 mock 服务（供 E2E 脚本或测试复用） */
export function startMockServer({ host = DEFAULT_HOST, port = DEFAULT_PORT, silent = false } = {}) {
  return new Promise((resolve, reject) => {
    const server = createMockServer({ silent });
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      const address = server.address();
      const actualPort = typeof address === 'object' && address ? address.port : port;
      const baseUrl = `http://${host}:${actualPort}/v1`;
      if (!silent) {
        console.log(`Read I.N.G mock AI server listening on http://${host}:${actualPort}`);
        console.log(`  Base URL : ${baseUrl}`);
        console.log(`  Endpoint : POST ${baseUrl}/chat/completions  (stream true/false, CORS enabled)`);
      }
      resolve({ server, port: actualPort, host, baseUrl });
    });
  });
}

// 直接运行 node scripts/mock-ai-server.mjs 时自动启动
const isMain = (() => {
  try {
    return !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
  } catch {
    return false;
  }
})();

if (isMain) {
  const host = process.env.MOCK_AI_HOST || DEFAULT_HOST;
  const port = Number(process.env.MOCK_AI_PORT || DEFAULT_PORT);
  startMockServer({ host, port }).catch((err) => {
    console.error('[mock-ai] failed to start:', err);
    process.exit(1);
  });
  const shutdown = () => {
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
