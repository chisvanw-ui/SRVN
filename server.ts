import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import { GoogleGenAI } from '@google/genai';

import { connectStore } from './server/connectStore.ts';
import { canUserAccessThread, sanitizeChatText } from './src/domain/connectEngine.ts';
import { compactPricingMessage, normalizePortCode, validateAndNormalizeLane } from './src/domain/portNormalizer.ts';
import { buildReferenceScheduleFallback } from './src/domain/sailingScheduleReference.ts';
import type { ChatMessage, ChatThreadMeta, UserAccount } from './src/domain/types.ts';
import { authenticateFirebaseToken, bearerToken, identityToUser, requireAdmin, requireAnyPermission, requireFirebaseAuth } from './server/firebaseAuth.ts';
import { ApiError, createRateLimiter, requestCancellation, sendApiError, SharedRequestCache, withAbortableTimeout } from './server/requestControl.ts';
import { formatCooldownMessage, formatGeminiUserError, getQuotaCooldownUntil, isQuotaExceededError, isQuotaInCooldown, runGroundedSearchWithFallback } from './server/groundedSearch.ts';
import { handleDeliveryStatus, handleInviteEmail, handleWorkspaceEmail, smtpConfigured } from './server/mailService.ts';
import { loadCloudThreadContext } from './server/cloudChatContext.ts';
import { createCrmRouter } from './server/crmRoutes.ts';
import { createFrontendFiles } from './server/frontendFiles.ts';
import { createPrivateFilesRouter } from './server/privateFilesRoutes.ts';
import { HttpLifecycle, installProcessShutdown } from './server/httpLifecycle.ts';
import { assertProductionEnvironment } from './scripts/check-production-env.mjs';

let sharedGeminiClient: GoogleGenAI | null = null;
let sharedGeminiKey = '';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY || '';
  if (!sharedGeminiClient || sharedGeminiKey !== apiKey) {
    sharedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    sharedGeminiKey = apiKey;
  }
  return sharedGeminiClient;
}

const scheduleSearchRequests = new SharedRequestCache<Record<string, unknown>>({ ttlMs: 20 * 60_000, maxEntries: 200 });

const PORT = Number(process.env.PORT || 3000);
const LISTEN_HOST = process.env.SRVN_LISTEN_HOST || '0.0.0.0';
const isProduction = process.env.NODE_ENV === 'production';
const qaEnabled = !isProduction && process.env.ENABLE_QA_LOGIN === 'true' && Boolean(process.env.QA_DEMO_PASSWORD);

// Ephemeral in-memory HMAC key fallback when SESSION_SECRET is not configured
const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

// QA access is opt-in for development and has no default password.
const QA_SALT = crypto.randomBytes(16).toString('hex');
const QA_DEFAULT_PASS_HASH = qaEnabled
  ? crypto.scryptSync(process.env.QA_DEMO_PASSWORD!, QA_SALT, 32)
  : null;

function verifyQaPassword(input: string): boolean {
  if (!qaEnabled || !QA_DEFAULT_PASS_HASH || input.length > 256) return false;
  const derived = crypto.scryptSync(input, QA_SALT, 32);
  return crypto.timingSafeEqual(derived, QA_DEFAULT_PASS_HASH);
}

function signSessionToken(email: string): string {
  const payload = Buffer.from(
    JSON.stringify({ sub: email, iat: Date.now(), exp: Date.now() + 8 * 3600_000 })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (!parsed.sub || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) {
      return null;
    }
    return parsed.sub.toLowerCase();
  } catch {
    return null;
  }
}

interface AuthedRequest extends express.Request {
  authUser?: UserAccount;
}

async function requireConnectAuth(
  req: AuthedRequest,
  res: express.Response,
  next: express.NextFunction,
): Promise<void> {
  try {
    const token = bearerToken(req);
    if (qaEnabled && token.split('.').length === 2) {
      const email = verifySessionToken(token);
      const user = email ? connectStore.findUserByEmail(email) : undefined;
      if (!user || user.status !== 'ACTIVE') throw new ApiError(401, 'AUTH_INVALID', 'Invalid QA session.');
      req.authUser = user;
    } else {
      const identity = await authenticateFirebaseToken(token);
      req.apiIdentity = identity;
      req.authUser = identityToUser(identity);
      connectStore.upsertUser(req.authUser);
    }
    if (!res.destroyed && !res.writableEnded) next();
  } catch (error) { sendApiError(res, error); }
}

async function runAiRequest<T>(req: express.Request, res: express.Response, run: (signal: AbortSignal) => Promise<T>, timeoutMs = 45_000): Promise<T> {
  const cancellation = requestCancellation(req, res);
  try { return await withAbortableTimeout(run, timeoutMs, 'Gemini AI request', cancellation.signal); }
  finally { cancellation.dispose(); }
}

const KNOWN_QA_EMAILS = new Set([
  'quan.nguyen@sunriselogistics.vn',
  'linh.tran@sunriselogistics.vn',
  'nam.le@sunriselogistics.vn',
  'bao.pham@sunriselogistics.vn',
  'anh.dang@sunriselogistics.vn',
  'huy.vu@sunriselogistics.vn',
]);

export async function createApp(options: { serveFrontend?: boolean; lifecycle?: HttpLifecycle } = {}) {
  const app = express();
  app.disable('x-powered-by');

  // Basic security headers (avoid X-Frame-Options to remain compatible with preview iframe)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (_req.path === '/api' || _req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
    next();
  });
  if (options.lifecycle) app.use(options.lifecycle.middleware);

  // Source handoffs are private even when their build files live under dist.
  // Production static responses use an exact file manifest, so Windows aliases
  // cannot fall through to an unprotected filesystem lookup.
  const frontendFiles = await createFrontendFiles({
    root: path.resolve(process.cwd(), isProduction ? 'dist' : 'public'),
    production: isProduction,
    authenticateQa: qaEnabled ? (token) => {
      const email = verifySessionToken(token);
      return email ? connectStore.findUserByEmail(email) || null : null;
    } : undefined,
  });
  app.use(frontendFiles.downloads);

  // Authenticate before buffering file bodies. Originals are never mounted as static assets.
  app.use('/api/files', requireFirebaseAuth, requireAnyPermission('documents:view'),
    createRateLimiter({ maxRequests: 90, windowMs: 60_000 }), createPrivateFilesRouter());
  app.use(express.json({ limit: '15mb' }));

  // Firebase identity and current membership are verified for every sensitive
  // API request. Firestore client-side rules do not protect Express routes.
  const aiLimiter = createRateLimiter({ maxRequests: 30, windowMs: 60_000 });
  const mailLimiter = createRateLimiter({ maxRequests: 10, windowMs: 60_000 });
  const inviteLimiter = createRateLimiter({ maxRequests: 5, windowMs: 60_000 });
  const qaLimiter = createRateLimiter({ maxRequests: 10, windowMs: 60_000 });
  const crmLimiter = createRateLimiter({ maxRequests: 90, windowMs: 60_000 });
  app.use('/api/ai', requireFirebaseAuth, requireAnyPermission('ai:use'), aiLimiter);
  app.use('/api/schedules', requireFirebaseAuth, requireAnyPermission('pricing:view', 'shipment:view'), aiLimiter);
  app.use('/api/tracking', requireFirebaseAuth, requireAnyPermission('shipment:view'), aiLimiter);
  app.use('/api/email', requireFirebaseAuth, requireAnyPermission('crm:view', 'pricing:view', 'finance:view'));
  app.use('/api/invites', requireFirebaseAuth, requireAdmin);
  app.use('/api/crm', requireFirebaseAuth, requireAnyPermission('crm:view'), crmLimiter, createCrmRouter());

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'sunrise-business-os',
      timestamp: new Date().toISOString(),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  app.post('/api/auth/login', qaLimiter, (req, res) => {
    if (!qaEnabled) {
      res.status(403).json({ error: 'QA login is disabled. Use Firebase Sign-In.' });
      return;
    }
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    if (!KNOWN_QA_EMAILS.has(email) || !verifyQaPassword(password)) {
      res.status(401).json({ error: 'Invalid corporate email or password.' });
      return;
    }

    const token = signSessionToken(email);
    const user = connectStore.findUserByEmail(email);
    res.json({ ok: true, token, email, user });
  });

  // Preview/dev-only token issuer for QA persona switching (explicitly disabled in production)
  app.post('/api/auth/preview-token', qaLimiter, (req, res) => {
    if (!qaEnabled) {
      res.status(403).json({ error: 'Preview persona tokens require explicit development QA configuration.' });
      return;
    }
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!email || !KNOWN_QA_EMAILS.has(email)) {
      res.status(400).json({ error: 'Unknown QA corporate email.' });
      return;
    }
    const user = connectStore.findUserByEmail(email);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const token = signSessionToken(email);
    res.json({ ok: true, token, email, userId: user.id });
  });

  // =========================================================================
  // SUNRISE CONNECT — AUTHORITATIVE INTERNAL CHAT APIs
  // =========================================================================

  app.get('/api/connect/state', requireConnectAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    res.json({ ok: true, ...connectStore.getStateForUser(user) });
  });

  app.get('/api/connect/stream', requireConnectAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const subId = `sub-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const subscriber = { id: subId, user, res };
    connectStore.addSubscriber(subscriber);
    const token = req.apiIdentity ? bearerToken(req) : '';
    const recheck = req.apiIdentity ? setInterval(() => {
      void authenticateFirebaseToken(token).then((identity) => {
        subscriber.user = identityToUser(identity);
        connectStore.upsertUser(subscriber.user);
      }).catch(() => res.end());
    }, 60_000) : undefined;
    const expiry = req.apiIdentity ? setTimeout(() => res.end(), Math.max(1, req.apiIdentity.tokenExpiresAt - Date.now())) : undefined;

    res.write(
      `event: ready\ndata: ${JSON.stringify({
        userId: user.id,
        onlineUserIds: connectStore.getOnlineUserIds(),
      })}\n\n`
    );

    const heartbeat = setInterval(() => {
      try {
        res.write(`event: ping\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
      } catch {
        clearInterval(heartbeat);
      }
    }, 25_000);

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      clearInterval(heartbeat);
      if (recheck) clearInterval(recheck);
      if (expiry) clearTimeout(expiry);
      connectStore.removeSubscriber(subId);
    };
    req.once('close', cleanup);
    res.once('close', cleanup);
    res.once('finish', cleanup);
    options.lifecycle?.trackEventStream(res, cleanup);
  });

  app.post('/api/connect/channels', requireConnectAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const result = connectStore.createChannel(user, {
      name: typeof req.body?.name === 'string' ? req.body.name : '',
      description: typeof req.body?.description === 'string' ? req.body.description : undefined,
      channelKind: req.body?.channelKind,
      visibility: req.body?.visibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC',
      departmentId: typeof req.body?.departmentId === 'string' ? req.body.departmentId : undefined,
      participantIds: Array.isArray(req.body?.participantIds) ? req.body.participantIds : undefined,
      linkedEntityType: req.body?.linkedEntityType,
      linkedEntityId: typeof req.body?.linkedEntityId === 'string' ? req.body.linkedEntityId : undefined,
      linkedCode: typeof req.body?.linkedCode === 'string' ? req.body.linkedCode : undefined,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, thread: result.thread });
  });

  app.patch('/api/connect/channels/:threadId/members', requireConnectAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const result = connectStore.updateThreadMembership(user, String(req.params.threadId || ''), {
      participantIds: Array.isArray(req.body?.participantIds) ? req.body.participantIds : undefined,
      adminIds: Array.isArray(req.body?.adminIds) ? req.body.adminIds : undefined,
      visibility:
        req.body?.visibility === 'PRIVATE' || req.body?.visibility === 'PUBLIC'
          ? req.body.visibility
          : undefined,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, thread: result.thread });
  });

  app.post('/api/connect/messages', requireConnectAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const channel = typeof req.body?.channel === 'string' ? req.body.channel.trim() : '';
    if (!channel) {
      res.status(400).json({ error: 'channel is required.' });
      return;
    }
    const result = connectStore.sendMessage(user, {
      channel,
      text: typeof req.body?.text === 'string' ? req.body.text : '',
      clientMessageId: typeof req.body?.clientMessageId === 'string' ? req.body.clientMessageId : undefined,
      parentMessageId: typeof req.body?.parentMessageId === 'string' ? req.body.parentMessageId : undefined,
      replyToId: typeof req.body?.replyToId === 'string' ? req.body.replyToId : undefined,
      important: Boolean(req.body?.important),
      linkedRef: req.body?.linkedRef,
      attachments: Array.isArray(req.body?.attachments) ? req.body.attachments : undefined,
    });
    if (!result.ok) {
      if (result.retryAfterMs) {
        res.setHeader('Retry-After', String(Math.ceil(result.retryAfterMs / 1000)));
      }
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, message: result.message, duplicate: result.duplicate });
  });

  app.patch('/api/connect/messages/:messageId', requireConnectAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const newText = typeof req.body?.text === 'string' ? req.body.text : '';
    const result = connectStore.editMessage(user, String(req.params.messageId || ''), newText);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, message: result.message });
  });

  app.delete('/api/connect/messages/:messageId', requireConnectAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const result = connectStore.deleteMessage(user, String(req.params.messageId || ''));
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, message: result.message });
  });

  app.post('/api/connect/messages/:messageId/reactions', requireConnectAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji : '';
    if (!emoji) {
      res.status(400).json({ error: 'emoji is required.' });
      return;
    }
    const result = connectStore.toggleReaction(user, String(req.params.messageId || ''), emoji);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, message: result.message });
  });

  app.post('/api/connect/messages/:messageId/flag', requireConnectAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const flag = req.body?.flag === 'important' ? 'important' : 'pinned';
    const result = connectStore.toggleFlag(user, String(req.params.messageId || ''), flag);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, message: result.message });
  });

  app.post('/api/connect/typing', requireConnectAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const threadId = typeof req.body?.threadId === 'string' ? req.body.threadId : '';
    if (!threadId) {
      res.status(400).json({ error: 'threadId is required.' });
      return;
    }
    connectStore.setTyping(user, threadId, Boolean(req.body?.isTyping));
    res.json({ ok: true });
  });

  app.post('/api/connect/read', requireConnectAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const threadId = typeof req.body?.threadId === 'string' ? req.body.threadId : '';
    if (!threadId) {
      res.status(400).json({ error: 'threadId is required.' });
      return;
    }
    const readReceiptsEnabled = req.body?.readReceiptsEnabled !== false;
    connectStore.markRead(user, threadId, readReceiptsEnabled);
    res.json({ ok: true });
  });

  app.get('/api/connect/attachments/:attachmentId', requireConnectAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const result = connectStore.getPrivateAttachment(user, String(req.params.attachmentId || ''));
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    const { attachment, contentBase64 } = result.file;
    const safeFilename = attachment.fileName.replace(/["\\\r\n]/g, '_');
    res.setHeader('Content-Type', attachment.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(Buffer.from(contentBase64, 'base64'));
  });

  app.post('/api/connect/retention/purge', requireConnectAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const retentionDays = Number(req.body?.retentionDays) || 365;
    const result = connectStore.purgeRetentionExpired(user, retentionDays);
    if (!result.ok) {
      res.status(403).json({ error: result.error || 'Forbidden' });
      return;
    }
    res.json({ ok: true, purgedCount: result.purgedCount });
  });

  app.get('/api/connect/audit', requireConnectAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    res.json({ ok: true, logs: connectStore.getAuditLogs(user) });
  });

  app.post('/api/connect/ai', requireConnectAuth, aiLimiter, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const threadId = typeof req.body?.threadId === 'string' ? req.body.threadId.trim() : '';
    const mode = typeof req.body?.mode === 'string' ? req.body.mode : 'SUMMARIZE_THREAD';
    const lang = req.body?.lang === 'en' ? 'en' : 'vi';
    const customPrompt = typeof req.body?.prompt === 'string' ? sanitizeChatText(req.body.prompt) : '';
    let linkedRecordSnapshot = req.body?.linkedRecordSnapshot ?? null;
    let tasksSnapshot = Array.isArray(req.body?.tasksSnapshot) ? req.body.tasksSnapshot.slice(0, 20) : [];

    if (!threadId) {
      res.status(400).json({ error: 'threadId is required.' });
      return;
    }

    let thread: ChatThreadMeta;
    let authorizedMessages: ChatMessage[];
    try {
      if (req.apiIdentity) {
        const context = await loadCloudThreadContext(req.apiIdentity, threadId,
          tasksSnapshot.map((task: { id?: unknown }) => typeof task?.id === 'string' ? task.id : '').filter(Boolean));
        thread = context.thread;
        authorizedMessages = context.messages;
        linkedRecordSnapshot = context.linkedRecord;
        tasksSnapshot = context.tasks;
      } else {
        const localThread = connectStore.getThread(threadId);
        if (!localThread || !canUserAccessThread(user, localThread)) throw new ApiError(403, 'THREAD_FORBIDDEN', 'RBAC policy denies AI access to this thread.');
        thread = localThread;
        authorizedMessages = connectStore.getStateForUser(user).messages.filter((message) => message.channel === thread.id);
      }
    } catch (error) { sendApiError(res, error); return; }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in Settings > Secrets to enable Sunrise Connect AI Copilot.',
      });
      return;
    }

    try {
      // Collect ONLY messages inside the authorized thread
      const threadMsgs = authorizedMessages
        .filter((m) => m.channel === thread.id && !m.deletedAt)
        .slice(-40)
        .map((m) => ({
          id: m.id,
          sender: m.senderName,
          role: m.senderRole,
          timestamp: m.timestamp,
          text: m.text,
          important: Boolean(m.important),
          pinned: Boolean(m.pinned),
          linkedRef: m.linkedRef?.label,
        }));

      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const systemInstruction = [
        'You are Sunrise Connect AI Copilot inside an enterprise logistics forwarding internal chat.',
        'STRICT GOVERNANCE & SECURITY RULES:',
        '1. Only analyze the messages, linked record summary, and tasks provided in this RBAC-scoped thread payload.',
        '2. NEVER invent figures, container numbers, margins, or approval decisions.',
        '3. You CANNOT send chat messages, create bookings, or approve shipment profits automatically. For DRAFT_REPLY, provide only clean draft text for the employee to review and insert.',
        `4. Respond in ${lang === 'vi' ? 'Vietnamese' : 'English'} (unless the user explicitly requested VI/EN translation).`,
        '5. Format cleanly without clutter, highlighting record codes, blockers, assignees, and next steps.',
      ].join('\n');

      const modeInstructions: Record<string, string> = {
        SUMMARIZE_THREAD: 'Summarize the discussion concisely: key decisions, numbers mentioned, blockers, and immediate next actions.',
        EXTRACT_TASKS: 'Extract concrete actionable tasks from this thread with recommended assignee, priority (URGENT/HIGH/MEDIUM/LOW), and linked record code.',
        SHIFT_HANDOVER: 'Write a structured shift handover brief covering open shipment/quote risks, pending documents/approvals, and urgent follow-ups.',
        TRANSLATE: 'Translate the latest key messages and business instructions accurately between Vietnamese and English for partner/internal alignment.',
        DRAFT_REPLY: 'Draft a polite, concise, professional reply message ready to paste into the chat composer (do not add preamble).',
        INCOMPLETE_TASKS: 'Identify unfinished tasks, missing documents, overdue obligations, or unapproved Maker-Checker prerequisites blocking handover.',
        RECORD_SUMMARY: 'Explain the current commercial & operational status of the linked business record and what needs to happen next.',
      };

      const contextJson = JSON.stringify({
        actor: { name: user.name, role: user.role },
        thread: {
          id: thread.id,
          name: thread.name,
          kind: thread.channelKind,
          linkedCode: thread.linkedCode,
        },
        linkedRecord: linkedRecordSnapshot,
        linkedTasks: tasksSnapshot,
        messages: threadMsgs,
      }).slice(0, 20000);

      const interaction = await runAiRequest(req, res, (signal) => ai.interactions.create({
        model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
        system_instruction: systemInstruction,
        input: `TASK MODE: ${mode}\nINSTRUCTIONS: ${modeInstructions[mode] || modeInstructions.SUMMARIZE_THREAD}\n${
          customPrompt ? `USER NOTE: ${customPrompt}\n` : ''
        }\nSCOPED THREAD CONTEXT:\n${contextJson}`,
        generation_config: { thinking_level: 'low' },
        store: false,
      }, { signal, timeout: 45_000, maxRetries: 0 }));

      res.json({
        ok: true,
        mode,
        text: interaction.output_text ?? 'No response returned by Gemini model.',
      });
    } catch (err: unknown) {
      if (req.aborted || res.destroyed) return;
      const message = formatGeminiUserError(err, req.body?.lang === 'en' ? 'en' : 'vi');
      res.status(502).json({ error: `Gemini AI service error: ${message}` });
    }
  });

  app.post('/api/ai/assist', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const context = req.body?.context;

    if (!prompt) {
      res.status(400).json({ error: 'Prompt cannot be empty.' });
      return;
    }
    if (prompt.length > 4000) {
      res.status(400).json({ error: 'Prompt exceeds maximum length (4000 chars).' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in Settings > Secrets to enable live AI advisory.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const systemInstruction = [
        'You are the enterprise logistics forwarding advisor for Sunrise Business OS.',
        'STRICT GOVERNANCE RULES:',
        '1. Base ALL numbers, rates, margins, quotes, shipments, and invoices STRICTLY on the JSON workspace context provided.',
        '2. NEVER invent, estimate, or hallucinate missing financial figures, rates, container numbers, or customer records. If a detail is absent from the context, state clearly that it is not in the current record.',
        '3. You are strictly READ-ONLY advisory. NEVER claim to have approved a quotation, approved shipment profit, posted a payment, or modified database state.',
        '4. Reply in the same language as the user prompt (Vietnamese or English), using crisp executive formatting with bullet points and exact numbers.',
      ].join('\n');

      const contextJson = JSON.stringify(context ?? {}).slice(0, 18000);
      const interaction = await runAiRequest(req, res, (signal) => ai.interactions.create({
        model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
        system_instruction: systemInstruction,
        input: `WORKSPACE CONTEXT (USER-SUPPLIED READ-ONLY SNAPSHOT):\n${contextJson}\n\nUSER REQUEST:\n${prompt}`,
        generation_config: { thinking_level: 'low' },
        store: false,
      }, { signal, timeout: 45_000, maxRetries: 0 }));

      res.json({
        ok: true,
        text: interaction.output_text ?? 'No textual output returned by model.',
      });
    } catch (err: unknown) {
      if (req.aborted || res.destroyed) return;
      const message = formatGeminiUserError(err, req.body?.lang === 'en' ? 'en' : 'vi');
      res.status(502).json({
        error: `Gemini AI service error: ${message}`,
      });
    }
  });

  app.post('/api/ai/parse-pricing-message', async (req, res) => {
    const startedAt = Date.now();
    const messageText = typeof req.body?.messageText === 'string' ? req.body.messageText.trim() : '';
    const target = req.body?.target === 'RATE' || req.body?.target === 'RFQ' ? req.body.target : 'AUTO';
    const lang: 'vi' | 'en' = req.body?.lang === 'en' ? 'en' : 'vi';
    const carriers = Array.isArray(req.body?.carriers)
      ? req.body.carriers.filter((c: unknown): c is string => typeof c === 'string').slice(0, 40)
      : [];
    const customers = Array.isArray(req.body?.customers)
      ? req.body.customers.filter((c: unknown): c is string => typeof c === 'string').slice(0, 40)
      : [];

    if (!messageText) {
      res.status(400).json({ error: lang === 'vi' ? 'Vui lòng dán nội dung tin nhắn báo giá hoặc RFQ.' : 'Please paste a quote or RFQ message.' });
      return;
    }
    if (messageText.length > 30000) {
      res.status(400).json({
        error:
          lang === 'vi'
            ? 'Tin nhắn vượt quá giới hạn 30.000 ký tự. Vui lòng chia thành 2 lần dán hoặc tải file.'
            : 'Message exceeds maximum length (30,000 chars). Please split into batches or upload a file.',
      });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error:
          lang === 'vi'
            ? 'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Vui lòng thêm khóa API trong Settings > Secrets để bật phân tích AI.'
            : 'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in Settings > Secrets to enable AI parsing.',
      });
      return;
    }

    try {
      const ai = getGeminiClient();
      const compactedText = compactPricingMessage(messageText);
      const isLongMessage = compactedText.length > 6000;
      const today = new Date().toISOString().slice(0, 10);

      const systemInstruction = [
        'You are a high-speed freight forwarding pricing & RFQ extraction engine for Sunrise Business OS.',
        `Today is ${today}.`,
        'Extract ALL structured logistics COST rate rows (carrier quotes) or customer RFQ lanes from WhatsApp, Zalo, WeChat, Skype, Excel-paste, or long forwarded Email messages.',
        'STRICT ACCURACY & SPEED RULES:',
        '1. Return ONLY valid JSON matching the schema. Keep summary, confidenceNote, and notes ultra-concise (1 short sentence max).',
        '2. SCAN EVERY LINE from start to finish — NEVER skip rows near the bottom of long messages.',
        '3. MULTI-LANE EXPANSION: Emit one separate item in `rates` for EVERY distinct (carrierName, pol, pod, containerType) combination. Examples:',
        '   - One POL with 5 PODs -> 5 separate rate objects.',
        '   - One lane with 20DC $1,200 / 40HC $2,150 -> 2 separate rate objects (one 20DC, one 40HC).',
        '   - Same lane quoted by 3 carriers -> 3 separate rate objects.',
        '   - Attach shared header/footer validity dates, free time, surcharges, and localCharges to EVERY matching rate row.',
        '4. POL vs POD CLASSIFICATION (CRITICAL):',
        '   - POL = Port of Loading / Origin / Cảng đi / Cảng xếp / FROM / EX / TỪ / ĐI TỪ / ORIGIN.',
        '   - POD = Port of Discharge / Destination / Final Dest / Cảng đến / Cảng dỡ / TO / DEST / ĐI / ĐẾN / VỀ.',
        '   - Reverse phrasing: "to Hamburg from Cat Lai" or "về Cát Lái từ Shanghai" or "import ex Ningbo to Hai Phong" -> put origin in POL and destination in POD.',
        '   - Transshipment ports ("via SGSIN", "T/S Busan", "chuyển tải qua Singapore") are NEVER POL or POD.',
        '   - Always fill `polRaw` and `podRaw` verbatim as written in the message, and normalize `pol` and `pod` to UN/LOCODE (e.g. Cat Lai/HCM -> VNSGN, Cai Mep -> VNCLI, Hai Phong/HPH -> VNHPH, Da Nang -> VNDAD, Los Angeles -> USLAX, Long Beach -> USLGB, Rotterdam -> NLRTM, Hamburg -> DEHAM, Singapore -> SGSIN, Port Klang -> MYPKG, Bintulu -> MYBTU, Chittagong/Chattogram -> BDCGP, Shanghai -> CNSHA, Ningbo -> CNNGB, Shenzhen/Yantian/Shekou -> CNSZX, Qingdao -> CNQIN, Tokyo -> JPTYO, Busan -> KRPUS).',
        '5. COST-ONLY DATABASE: NEVER invent sell prices or missing numbers — use 0 if a numeric value is not explicitly stated. Parse "4.6tr"/"4.6m" VND as 4600000, "1.050" USD thousands separator as 1050, "8.500.000" VND as 8500000.',
        '6. Match `carrierName` against knownCarriers (e.g. MSK->Maersk Line, YM->Yang Ming Marine Transport, WH->Wan Hai Lines, COSCO->COSCO Shipping Lines, ONE->ONE, HPL->Hapag-Lloyd, EMC->Evergreen Line) and `customerName` against knownCustomers when clear.',
        '7. Currency codes uppercase ISO: USD, VND, EUR, CNY, SGD, JPY. Convert DD/MM/YYYY dates to YYYY-MM-DD.',
        '8. Separate carrier surcharges (PSS, BAF, EBS, LSS, AMS, ENS, CIC, CAF, GRI, FUEL, TOLL, WAIT) into `surcharges`, and local/origin/trucking charges (THC, DOC, B/L, BILL, SEAL, TLX, TELEX, LOLO, LIFT, INFRA, CHAS, CLN, INSP, HDL, CFS, CUS) into `localCharges`.',
        '9. `detectedType`: "RATE" for carrier/coloader/agent quoting buy cost; "RFQ" for customer/sales requesting a quote. Respect targetHint when explicitly "RATE" or "RFQ".',
        `10. Write summary and confidenceNote in ${lang === 'vi' ? 'Vietnamese' : 'English'}.`,
      ].join('\n');

      const chargeSchema = {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            code: { type: 'string' },
            name: { type: 'string' },
            basis: { type: 'string' },
            currency: { type: 'string' },
            buyAmount: { type: 'number' },
          },
          required: ['code', 'name', 'basis', 'currency', 'buyAmount'],
        },
      };

      const rateItemSchema = {
        type: 'object',
        properties: {
          mode: { type: 'string' },
          carrierName: { type: 'string' },
          pol: { type: 'string' },
          polRaw: { type: 'string' },
          pod: { type: 'string' },
          podRaw: { type: 'string' },
          containerType: { type: 'string' },
          transitDays: { type: 'number' },
          frequency: { type: 'string' },
          currency: { type: 'string' },
          baseBuyRate: { type: 'number' },
          surcharges: chargeSchema,
          localCharges: chargeSchema,
          validFrom: { type: 'string' },
          validTo: { type: 'string' },
          freeTimeDemDet: { type: 'string' },
          notes: { type: 'string' },
        },
        required: [
          'mode',
          'carrierName',
          'pol',
          'polRaw',
          'pod',
          'podRaw',
          'containerType',
          'transitDays',
          'frequency',
          'currency',
          'baseBuyRate',
          'surcharges',
          'localCharges',
          'validFrom',
          'validTo',
          'freeTimeDemDet',
          'notes',
        ],
      };

      const rfqItemSchema = {
        type: 'object',
        properties: {
          customerName: { type: 'string' },
          mode: { type: 'string' },
          pol: { type: 'string' },
          polRaw: { type: 'string' },
          pod: { type: 'string' },
          podRaw: { type: 'string' },
          volumeSummary: { type: 'string' },
          targetPriceUsd: { type: 'number' },
          deadline: { type: 'string' },
          notes: { type: 'string' },
        },
        required: [
          'customerName',
          'mode',
          'pol',
          'polRaw',
          'pod',
          'podRaw',
          'volumeSummary',
          'targetPriceUsd',
          'deadline',
          'notes',
        ],
      };

      // Lean target-scoped schema cuts output tokens and speeds up extraction significantly
      const schemaProperties: Record<string, unknown> = {
        detectedType: { type: 'string' },
        summary: { type: 'string' },
        confidenceNote: { type: 'string' },
      };
      const requiredFields: string[] = ['detectedType', 'summary', 'confidenceNote'];

      if (target !== 'RFQ') {
        schemaProperties.rates = { type: 'array', items: rateItemSchema };
        requiredFields.push('rates');
      }
      if (target !== 'RATE') {
        schemaProperties.rfqs = { type: 'array', items: rfqItemSchema };
        requiredFields.push('rfqs');
      }

      const interaction = await runAiRequest(req, res, (signal) =>
        ai.interactions.create({
          model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
          system_instruction: systemInstruction,
          input: JSON.stringify({
            targetHint: target,
            knownCarriers: target === 'RFQ' ? [] : carriers,
            knownCustomers: target === 'RATE' ? [] : customers,
            message: compactedText,
          }),
          generation_config: {
            thinking_level: isLongMessage ? 'low' : 'minimal',
          },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: schemaProperties,
              required: requiredFields,
            },
          },
        }, { signal, timeout: 60_000, maxRetries: 1 }), 60_000
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: lang === 'vi' ? 'AI không trả về dữ liệu.' : 'AI returned an empty response.' });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        detectedType?: string;
        summary?: string;
        confidenceNote?: string;
        rates?: Array<Record<string, unknown>>;
        rfqs?: Array<Record<string, unknown>>;
      };

      const normalizeEntryLane = (entry: Record<string, unknown>) => {
        const polCandidate = String(entry.polRaw || entry.pol || '');
        const podCandidate = String(entry.podRaw || entry.pod || '');
        const check = validateAndNormalizeLane(polCandidate, podCandidate, compactedText, lang);
        const polFallback = !check.pol.matched && entry.pol ? validateAndNormalizeLane(String(entry.pol), podCandidate, compactedText, lang) : check;
        const finalCheck =
          !polFallback.pod.matched && entry.pod
            ? validateAndNormalizeLane(polFallback.pol.code, String(entry.pod), compactedText, lang)
            : polFallback;

        return {
          ...entry,
          pol: finalCheck.pol.code || String(entry.pol || '').toUpperCase(),
          pod: finalCheck.pod.code || String(entry.pod || '').toUpperCase(),
          polRaw: String(entry.polRaw || entry.pol || ''),
          podRaw: String(entry.podRaw || entry.pod || ''),
          polLabel: finalCheck.pol.label,
          podLabel: finalCheck.pod.label,
          polMatched: finalCheck.pol.matched,
          podMatched: finalCheck.pod.matched,
          swappedApplied: finalCheck.swappedApplied,
          laneWarning: finalCheck.warning || '',
        };
      };

      const normalizedRates = Array.isArray(parsed.rates)
        ? parsed.rates.map((r) => normalizeEntryLane(r))
        : [];
      const normalizedRfqs = Array.isArray(parsed.rfqs)
        ? parsed.rfqs.map((r) => normalizeEntryLane(r))
        : [];

      const detectedType =
        target !== 'AUTO'
          ? target
          : parsed.detectedType === 'RFQ' || (normalizedRates.length === 0 && normalizedRfqs.length > 0)
          ? 'RFQ'
          : 'RATE';

      res.json({
        ok: true,
        detectedType,
        summary: parsed.summary || '',
        confidenceNote: parsed.confidenceNote || '',
        rates: normalizedRates,
        rfqs: normalizedRfqs,
        // Backward-compatible single item fields
        rate: normalizedRates[0] ?? null,
        rfq: normalizedRfqs[0] ?? null,
        elapsedMs: Date.now() - startedAt,
        inputChars: messageText.length,
        compactedChars: compactedText.length,
      });
    } catch (err: unknown) {
      if (req.aborted || res.destroyed) return;
      const message = formatGeminiUserError(err, lang);
      res.status(502).json({
        error: `Gemini AI service error: ${message}`,
      });
    }
  });

  app.post('/api/ai/parse-quote-file', async (req, res) => {
    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : 'quotation-file';
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : 'application/octet-stream';
    const fileDataBase64 = typeof req.body?.fileDataBase64 === 'string' ? req.body.fileDataBase64.trim() : '';
    const textContent = typeof req.body?.textContent === 'string' ? req.body.textContent.trim() : '';
    const lang = req.body?.lang === 'en' ? 'en' : 'vi';
    const carriers = Array.isArray(req.body?.carriers)
      ? req.body.carriers.filter((c: unknown): c is string => typeof c === 'string').slice(0, 40)
      : [];

    if (!fileDataBase64 && !textContent) {
      res.status(400).json({
        error:
          lang === 'vi'
            ? 'Vui lòng chọn file báo giá (PDF, PNG, JPG, CSV/TXT) hoặc nội dung văn bản.'
            : 'Please upload a quotation file (PDF, PNG, JPG, CSV/TXT) or provide text content.',
      });
      return;
    }

    if (fileDataBase64.length > 14_000_000) {
      res.status(400).json({
        error: lang === 'vi' ? 'Dung lượng file vượt quá giới hạn 10MB.' : 'File exceeds 10MB limit.',
      });
      return;
    }

    const allowedBinaryMime = new Set([
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/jpg',
      'image/webp',
    ]);

    if (fileDataBase64 && !allowedBinaryMime.has(mimeType.toLowerCase())) {
      res.status(400).json({
        error:
          lang === 'vi'
            ? `Định dạng ${mimeType} chưa hỗ trợ đọc trực tiếp. Vui lòng dùng PDF, PNG, JPG, WEBP, CSV hoặc TXT.`
            : `Unsupported binary MIME type: ${mimeType}. Please use PDF, PNG, JPG, WEBP, CSV, or TXT.`,
      });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error:
          lang === 'vi'
            ? 'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Vui lòng thêm khóa API trong Settings > Secrets để bật AI đọc file báo giá.'
            : 'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in Settings > Secrets to enable AI file parsing.',
      });
      return;
    }

    const startedAt = Date.now();
    try {
      const ai = getGeminiClient();
      const compactedDocText = textContent ? compactPricingMessage(textContent).slice(0, 40000) : '';
      const today = new Date().toISOString().slice(0, 10);
      const systemInstruction = [
        'You are a high-speed expert freight forwarding document extraction engine for Sunrise Business OS.',
        `Today is ${today}.`,
        'Analyze the attached historical/carrier quotation document (PDF, image, or CSV/text) and extract ALL freight rate options into structured JSON for the Rate Repository (Kho giá).',
        'STRICT RULES:',
        '1. Extract EVERY distinct carrier / POL / POD / containerType option row from start to finish as a separate entry inside `rates`. Attach shared Origin, Destination, Cont type, validity, and shared `localCharges` to every row.',
        '2. POL vs POD CLASSIFICATION: POL = Port of Loading / Origin / Cảng xếp / FROM / EX. POD = Port of Discharge / Final Dest / Cảng dỡ / TO / DEST. Transshipment ports ("via", "T/S") are NEVER POL or POD. Always preserve `polRaw` and `podRaw` verbatim alongside normalized UN/LOCODE `pol` and `pod`.',
        '3. NEVER invent missing numbers. Use 0 only if a numeric field is truly absent or unreadable.',
        '4. Normalize common port names to UN/LOCODE (e.g., HPH/Hai Phong -> VNHPH, HCM/Cat Lai/Sai Gon -> VNSGN, Cai Mep -> VNCLI, Da Nang -> VNDAD, Noi Bai/Ha Noi -> VNHAN, Bintulu -> MYBTU, Chittagong/Chattogram -> BDCGP, Onahama -> JPONA, Tokyo -> JPTYO, Yokohama -> JPYOK, Osaka -> JPOSA, Los Angeles -> USLAX, Long Beach -> USLGB, Rotterdam -> NLRTM, Hamburg -> DEHAM, Singapore -> SGSIN, Port Klang -> MYPKG, Shanghai -> CNSHA, Busan -> KRPUS).',
        '5. Match `carrierName` to knownCarriers when clearly equivalent (e.g., YM -> Yang Ming Marine Transport, WH -> Wan Hai Lines, MSK -> Maersk Line, COSCO -> COSCO Shipping Lines).',
        '6. Separate freight surcharges (PSS, BAF, EBS, LSS, AMS, ENS, CIC, CAF, GRI) into `surcharges`, and local charges / trucking / customs (THC, Bill, DOC, Seal, Telex release, Lift on/off, Infrastructure fee, Trucking, Chassis, Customs) into `localCharges`.',
        '7. Convert currencies to uppercase ISO codes: USD, VND, EUR, CNY, SGD, JPY. Convert dotted VND formats like "8.500.000" to 8500000 and "1.050" USD thousands separator to 1050 when clearly representing thousands.',
        '8. Determine `priceTypeDetected`: "BUY_COST" (carrier tariff), "SELL_HISTORICAL" (old customer quotation), or "UNKNOWN". Convert DD/MM/YYYY to YYYY-MM-DD.',
        '9. Keep `documentSummary` and `warningNote` concise in ' + (lang === 'vi' ? 'Vietnamese.' : 'English.'),
        '10. Return ONLY valid JSON matching the required schema.',
      ].join('\n');

      const chargeSchema = {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            code: { type: 'string' },
            name: { type: 'string' },
            basis: { type: 'string' },
            currency: { type: 'string' },
            buyAmount: { type: 'number' },
          },
          required: ['code', 'name', 'basis', 'currency', 'buyAmount'],
        },
      };

      const promptInstructions = JSON.stringify({
        fileName,
        knownCarriers: carriers,
        instructions:
          'Extract all freight rate rows (with polRaw/podRaw), shared local charges, commodity, customer, quoteDate, validUntil, and priceTypeDetected.',
      });

      const contentBlocks: Array<
        | { type: 'document'; mime_type: string; data: string }
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'text'; text: string }
      > = [];

      if (fileDataBase64) {
        if (mimeType.toLowerCase() === 'application/pdf') {
          contentBlocks.push({
            type: 'document',
            mime_type: 'application/pdf',
            data: fileDataBase64,
          });
        } else {
          contentBlocks.push({
            type: 'image',
            mime_type: mimeType.toLowerCase() === 'image/jpg' ? 'image/jpeg' : mimeType.toLowerCase(),
            data: fileDataBase64,
          });
        }
        contentBlocks.push({ type: 'text', text: promptInstructions });
      } else {
        contentBlocks.push({
          type: 'text',
          text: `${promptInstructions}\n\nDOCUMENT TEXT:\n${compactedDocText}`,
        });
      }

      const interaction = await runAiRequest(req, res, (signal) =>
        ai.interactions.create({
          model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
          system_instruction: systemInstruction,
          input: contentBlocks,
          generation_config: {
            thinking_level: compactedDocText.length > 10000 ? 'low' : 'minimal',
          },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                documentSummary: { type: 'string' },
                sourceCustomer: { type: 'string' },
                commodity: { type: 'string' },
                quoteDate: { type: 'string' },
                validUntil: { type: 'string' },
                priceTypeDetected: { type: 'string' },
                warningNote: { type: 'string' },
                rates: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      mode: { type: 'string' },
                      carrierName: { type: 'string' },
                      pol: { type: 'string' },
                      polRaw: { type: 'string' },
                      pod: { type: 'string' },
                      podRaw: { type: 'string' },
                      containerType: { type: 'string' },
                      transitDays: { type: 'number' },
                      frequency: { type: 'string' },
                      currency: { type: 'string' },
                      baseBuyRate: { type: 'number' },
                      surcharges: chargeSchema,
                      localCharges: chargeSchema,
                      validFrom: { type: 'string' },
                      validTo: { type: 'string' },
                      freeTimeDemDet: { type: 'string' },
                      notes: { type: 'string' },
                    },
                    required: [
                      'mode',
                      'carrierName',
                      'pol',
                      'polRaw',
                      'pod',
                      'podRaw',
                      'containerType',
                      'transitDays',
                      'frequency',
                      'currency',
                      'baseBuyRate',
                      'surcharges',
                      'localCharges',
                      'validFrom',
                      'validTo',
                      'freeTimeDemDet',
                      'notes',
                    ],
                  },
                },
              },
              required: [
                'documentSummary',
                'sourceCustomer',
                'commodity',
                'quoteDate',
                'validUntil',
                'priceTypeDetected',
                'warningNote',
                'rates',
              ],
            },
          },
        }, { signal, timeout: 60_000, maxRetries: 1 }), 60_000
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({
          error: lang === 'vi' ? 'AI không trích xuất được dữ liệu từ file.' : 'AI returned empty extraction.',
        });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        rates?: Array<Record<string, unknown>>;
        [key: string]: unknown;
      };

      const normalizedRates = Array.isArray(parsed.rates)
        ? parsed.rates.map((entry) => {
            const polCandidate = String(entry.polRaw || entry.pol || '');
            const podCandidate = String(entry.podRaw || entry.pod || '');
            const check = validateAndNormalizeLane(polCandidate, podCandidate, compactedDocText, lang);
            const polFallback = !check.pol.matched && entry.pol ? validateAndNormalizeLane(String(entry.pol), podCandidate, compactedDocText, lang) : check;
            const finalCheck =
              !polFallback.pod.matched && entry.pod
                ? validateAndNormalizeLane(polFallback.pol.code, String(entry.pod), compactedDocText, lang)
                : polFallback;

            return {
              ...entry,
              pol: finalCheck.pol.code || String(entry.pol || '').toUpperCase(),
              pod: finalCheck.pod.code || String(entry.pod || '').toUpperCase(),
              polRaw: String(entry.polRaw || entry.pol || ''),
              podRaw: String(entry.podRaw || entry.pod || ''),
              polLabel: finalCheck.pol.label,
              podLabel: finalCheck.pod.label,
              polMatched: finalCheck.pol.matched,
              podMatched: finalCheck.pod.matched,
              swappedApplied: finalCheck.swappedApplied,
              laneWarning: finalCheck.warning || '',
            };
          })
        : [];

      res.json({
        ok: true,
        ...parsed,
        rates: normalizedRates,
        elapsedMs: Date.now() - startedAt,
      });
    } catch (err: unknown) {
      if (req.aborted || res.destroyed) return;
      const message = formatGeminiUserError(err, lang);
      res.status(502).json({
        error: `Gemini AI file parser error: ${message}`,
      });
    }
  });

  // =========================================================================
  // LIVE OCEAN SAILING SCHEDULE SEARCH (Google Search Grounding)
  // =========================================================================

  app.get('/api/schedules/status', (_req, res) => {
    const inCooldown = isQuotaInCooldown();
    res.json({
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      inCooldown,
      quotaCooldownUntil: inCooldown ? getQuotaCooldownUntil() : 0,
    });
  });

  app.post('/api/schedules/search', async (req, res) => {
    const startedAt = Date.now();
    const rawPol = typeof req.body?.pol === 'string' ? req.body.pol.trim() : '';
    const rawPod = typeof req.body?.pod === 'string' ? req.body.pod.trim() : '';
    const carrier = typeof req.body?.carrier === 'string' ? req.body.carrier.trim() : '';
    let dateFrom = typeof req.body?.dateFrom === 'string' ? req.body.dateFrom.trim() : '';
    let dateTo = typeof req.body?.dateTo === 'string' ? req.body.dateTo.trim() : '';
    const forceRefresh = Boolean(req.body?.forceRefresh);
    const mode: 'FAST' | 'LIVE' = req.body?.mode === 'FAST' ? 'FAST' : 'LIVE';
    const serviceType =
      req.body?.serviceType === 'DIRECT' || req.body?.serviceType === 'TS'
        ? req.body.serviceType
        : 'ALL';
    const lang: 'vi' | 'en' = req.body?.lang === 'en' ? 'en' : 'vi';

    if (!rawPol || !rawPod) {
      res.status(400).json({
        error:
          lang === 'vi'
            ? 'Vui lòng nhập đầy đủ cảng đi (POL) và cảng đến (POD).'
            : 'Please provide both POL and POD.',
      });
      return;
    }

    const validDate = (value: string) => !value || (/^\d{4}-\d{2}-\d{2}$/.test(value)
      && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
      && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value);
    if (rawPol.length > 120 || rawPod.length > 120 || carrier.length > 100 || !validDate(dateFrom) || !validDate(dateTo)) {
      res.status(400).json({ error: lang === 'vi' ? 'Cảng, hãng tàu hoặc ngày tra cứu không hợp lệ.' : 'Invalid port, carrier or date filter.' });
      return;
    }

    if (dateFrom && dateTo && dateFrom > dateTo) {
      const tmp = dateFrom;
      dateFrom = dateTo;
      dateTo = tmp;
    }

    const polInfo = normalizePortCode(rawPol);
    const podInfo = normalizePortCode(rawPod);

    if (polInfo.code && podInfo.code && polInfo.code === podInfo.code) {
      res.status(400).json({
        error:
          lang === 'vi'
            ? `Cảng đi và cảng đến đang trùng nhau (${polInfo.code}).`
            : `POL and POD cannot be identical (${polInfo.code}).`,
      });
      return;
    }

    const cacheKey = JSON.stringify([
      polInfo.code || rawPol.toUpperCase(),
      podInfo.code || rawPod.toUpperCase(),
      (carrier || 'ALL').toUpperCase(),
      serviceType,
      dateFrom,
      dateTo,
      lang,
    ]);

    const buildFallbackResponse = (reason: string, extra?: { fastMode?: boolean; inCooldown?: boolean }) => {
      const fallback = buildReferenceScheduleFallback({
        polCode: polInfo.code || rawPol.toUpperCase(),
        polLabel: polInfo.label || rawPol,
        polCountry: polInfo.countryCode || '',
        podCode: podInfo.code || rawPod.toUpperCase(),
        podLabel: podInfo.label || rawPod,
        podCountry: podInfo.countryCode || '',
        carrier: carrier || 'ALL',
        serviceType,
        lang,
      });
      const inCooldown = extra?.inCooldown ?? isQuotaInCooldown();
      return {
        ok: true,
        pol: polInfo,
        pod: podInfo,
        carrier: carrier || 'ALL',
        serviceType,
        sourceMode: 'CARRIER_REF',
        fastMode: Boolean(extra?.fastMode),
        inCooldown,
        quotaCooldownUntil: inCooldown ? getQuotaCooldownUntil() : 0,
        fallbackReason: reason,
        schedules: fallback.schedules,
        summaryText: fallback.summaryText,
        sources: [],
        elapsedMs: Date.now() - startedAt,
        searchedAt: new Date().toISOString(),
      };
    };

    if (mode === 'FAST') {
      res.json(
        buildFallbackResponse(
          lang === 'vi'
            ? 'Đang chạy chế độ Nhanh (không tốn quota AI) — ưu tiên Lịch nội bộ đã nhập, Kho giá và tuyến chuẩn tham khảo.'
            : 'Fast offline-first mode active (zero AI quota used) — prioritizing your local schedules, rate bank, and lane reference.',
          { fastMode: true }
        )
      );
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.json(
        buildFallbackResponse(
          lang === 'vi'
            ? 'Chưa cấu hình GEMINI_API_KEY trên máy chủ — đang hiển thị dữ liệu tuyến chuẩn tham khảo.'
            : 'GEMINI_API_KEY is not configured — showing verified lane reference data.'
        )
      );
      return;
    }

    const cancellation = requestCancellation(req, res);
    try {
      const result = await scheduleSearchRequests.get(cacheKey, async (signal) => {
        const ai = getGeminiClient();
        const today = new Date().toISOString().slice(0, 10);
        const serviceFilterLabel =
          serviceType === 'DIRECT'
            ? 'Direct services only'
            : serviceType === 'TS'
            ? 'Transshipment (T/S) services'
            : 'Both Direct and Transshipment (T/S)';

        const systemInstruction = [
          'You are an ocean container sailing schedule specialist inside Sunrise Business OS (a Vietnamese freight forwarder).',
          `Today is ${today}.`,
          'Use Google Search to retrieve real, publicly available ocean carrier sailing schedules, service loops, transit times, sailing frequencies, transshipment hubs, and cut-off guidance for the requested POL -> POD lane.',
          'STRICT ACCURACY RULES:',
          '1. NEVER invent, guess, or fabricate vessel names, voyage numbers, ETD, ETA, or SI/CY cut-off dates.',
          '2. Only write specific vessel/voyage/ETD/ETA dates when explicitly present in grounded search results; otherwise write "Theo lịch tuần" (or "Weekly") / "Xác nhận khi booking".',
          '3. Always distinguish Direct vs Transshipment (T/S) and name the T/S hub port(s) when applicable (e.g. "T/S via SGSIN").',
          '4. Do NOT instruct the user to leave the app or visit external websites.',
          `5. Respond concisely in ${lang === 'vi' ? 'Vietnamese' : 'English'} using this EXACT Markdown structure:`,
          '   ## Tổng quan tuyến',
          '   (2-3 crisp bullets: Direct vs T/S, Transit Time range, Frequency per week)',
          '   ## Danh sách tuyến & lịch tàu',
          '   A single Markdown table with EXACTLY these 8 columns (1 row per carrier/service):',
          '   | Hãng tàu | Tuyến / Service | Tàu / Chuyến | ETD (POL) | ETA (POD) | Transit (ngày) | Loại tuyến | Ghi chú / Cut-off |',
          '   | --- | --- | --- | --- | --- | --- | --- | --- |',
          '   ## Lưu ý khai thác',
          '   (2-3 crisp bullets on CY/SI cut-off guidance, peak space, or routing notes)',
        ].join('\n');

        const queryPrompt = [
          `Search live container ocean sailing schedules for:`,
          `- POL (Port of Loading): ${polInfo.label} (${polInfo.code})`,
          `- POD (Port of Discharge): ${podInfo.label} (${podInfo.code})`,
          carrier && carrier !== 'ALL' ? `- Preferred Carrier: ${carrier}` : '- Preferred Carrier: Any major ocean carriers serving this lane (Maersk, MSC, CMA CGM, COSCO, ONE, Hapag-Lloyd, Evergreen, Yang Ming, Wan Hai, OOCL, SITC, KMTC, HMM, ZIM, PIL)',
          dateFrom || dateTo ? `- Target Departure Window: ${dateFrom || today} to ${dateTo || 'next 30 days'}` : `- Target Departure Window: From ${today} (next 2-4 weeks)`,
          `- Routing Preference: ${serviceFilterLabel}`,
        ].join('\n');

        const { interaction, model } = await runGroundedSearchWithFallback(ai, {
          systemInstruction,
          input: queryPrompt,
          signal,
        });

        const sourcesMap = new Map<string, { url: string; title: string }>();
        for (const step of interaction.steps ?? []) {
          if (step.type === 'model_output') {
            for (const block of step.content ?? []) {
              if (block.type === 'text') {
                for (const ann of block.annotations ?? []) {
                  if (ann.type === 'url_citation' && ann.url && !sourcesMap.has(ann.url)) {
                    let title = ann.title || '';
                    if (!title) {
                      try {
                        title = new URL(ann.url).hostname.replace(/^www\./, '');
                      } catch {
                        title = ann.url;
                      }
                    }
                    sourcesMap.set(ann.url, { url: ann.url, title });
                  }
                }
              }
            }
          }
        }

        const payload = {
          ok: true,
          pol: polInfo,
          pod: podInfo,
          carrier: carrier || 'ALL',
          serviceType,
          sourceMode: 'LIVE_SEARCH',
          modelUsed: model,
          summaryText: interaction.output_text?.trim() || '',
          sources: Array.from(sourcesMap.values()).slice(0, 8),
          elapsedMs: Date.now() - startedAt,
          searchedAt: new Date().toISOString(),
        };

        return payload;
      }, { bypassCache: forceRefresh, signal: cancellation.signal });
      if (!cancellation.signal.aborted) res.json({
        ...result.value,
        ...(result.cached ? { sourceMode: 'CACHE' } : {}),
        coalesced: result.coalesced,
        elapsedMs: Date.now() - startedAt,
      });
    } catch (err: unknown) {
      if (cancellation.signal.aborted) return;
      if (err instanceof ApiError) { sendApiError(res, err); return; }
      const reason = isQuotaExceededError(err) ? formatCooldownMessage(lang) : formatGeminiUserError(err, lang);
      res.json(buildFallbackResponse(reason, { inCooldown: isQuotaInCooldown() }));
    } finally { cancellation.dispose(); }
  });

  // =========================================================================
  // IN-APP VESSEL TRACKING & CARGO TRACKING (Google Search Grounding)
  // =========================================================================

  const extractGroundingSources = (interaction: {
    steps?: Array<{
      type?: string;
      content?: Array<{
        type?: string;
        annotations?: Array<{ type?: string; url?: string; title?: string }>;
      }>;
    }>;
  }): Array<{ url: string; title: string }> => {
    const sourcesMap = new Map<string, { url: string; title: string }>();
    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url && !sourcesMap.has(ann.url)) {
                let title = ann.title || '';
                if (!title) {
                  try {
                    title = new URL(ann.url).hostname.replace(/^www\./, '');
                  } catch {
                    title = ann.url;
                  }
                }
                sourcesMap.set(ann.url, { url: ann.url, title });
              }
            }
          }
        }
      }
    }
    return Array.from(sourcesMap.values()).slice(0, 8);
  };

  app.post('/api/tracking/vessel', async (req, res) => {
    const startedAt = Date.now();
    const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 120) : '';
    const carrier = typeof req.body?.carrier === 'string' ? req.body.carrier.trim().slice(0, 80) : '';
    const lang: 'vi' | 'en' = req.body?.lang === 'en' ? 'en' : 'vi';

    if (!query) {
      res.status(400).json({
        error:
          lang === 'vi'
            ? 'Vui lòng nhập tên tàu, số IMO hoặc MMSI để tracking.'
            : 'Please enter a vessel name, IMO, or MMSI.',
      });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error:
          lang === 'vi'
            ? 'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Bạn vẫn có thể theo dõi các lô hàng nội bộ gắn trên tàu này bên dưới.'
            : 'GEMINI_API_KEY is not configured on the server. Internal shipments on this vessel are still displayed below.',
      });
      return;
    }

    const cancellation = requestCancellation(req, res);
    try {
      const ai = getGeminiClient();
      const today = new Date().toISOString().slice(0, 10);

      const systemInstruction = [
        'You are a maritime AIS vessel tracking analyst inside Sunrise Business OS.',
        `Today is ${today}.`,
        'Use Google Search to retrieve real, publicly available AIS/marine vessel details, last known position, ports, status, and ETA for the requested vessel.',
        'STRICT ACCURACY RULES:',
        '1. NEVER invent, guess, or fabricate coordinates, IMO/MMSI numbers, speeds, headings, port calls, or ETA dates.',
        '2. If a field is not explicitly present in grounded search results, write "Chưa có dữ liệu công khai" (or "Not publicly reported").',
        '3. Do NOT instruct the user to leave the app or open external websites.',
        `4. Respond concisely in ${lang === 'vi' ? 'Vietnamese' : 'English'} using this EXACT Markdown structure:`,
        '   ## Thông số tàu & vị trí',
        '   | Thông tin | Giá trị |',
        '   | --- | --- |',
        '   Include rows for: Tên tàu, IMO, MMSI, Loại tàu, Quốc tịch / Cờ, Trạng thái, Vị trí gần nhất, Tọa độ, Tốc độ / Hướng, Cảng rời gần nhất, Cảng đến (Destination), ETA dự kiến, Cập nhật gần nhất.',
        '   ## Lịch sử cảng gần đây',
        '   | Cảng | Thời gian | Trạng thái |',
        '   | --- | --- | --- |',
        '   (List only grounded port calls found; write 1 row stating "Chưa có dữ liệu công khai" if none found.)',
        '   ## Ghi chú khai thác',
        '   (2 concise bullets summarizing vessel status or voyage notes.)',
      ].join('\n');

      const input = [
        `Track vessel via public AIS / maritime records:`,
        `- Query (Vessel Name / IMO / MMSI): ${query}`,
        carrier && carrier !== 'ALL' ? `- Associated Carrier: ${carrier}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const { interaction } = await runGroundedSearchWithFallback(ai, {
        systemInstruction,
        input,
        signal: cancellation.signal,
      });

      const summaryText = interaction.output_text?.trim() || '';
      const sources = extractGroundingSources(interaction);

      // Extract grounded decimal coordinates only when explicitly present in output
      let coordinates: { lat: number; lon: number } | null = null;
      const coordMatch = summaryText.match(/(-?\d{1,2}\.\d{2,6})\s*[,;/°\s]+\s*(?:N|S)?\s*[,;/\s]*(-?\d{1,3}\.\d{2,6})\s*(?:E|W)?/i);
      if (coordMatch) {
        const lat = Number(coordMatch[1]);
        const lon = Number(coordMatch[2]);
        if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
          coordinates = { lat, lon };
        }
      }

      res.json({
        ok: true,
        query,
        summaryText,
        coordinates,
        sources,
        elapsedMs: Date.now() - startedAt,
        searchedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      if (cancellation.signal.aborted) return;
      res.status(isQuotaExceededError(err) ? 429 : 502).json({
        error: formatGeminiUserError(err, lang),
      });
    } finally { cancellation.dispose(); }
  });

  app.post('/api/tracking/cargo', async (req, res) => {
    const startedAt = Date.now();
    const refNo = typeof req.body?.refNo === 'string' ? req.body.refNo.trim().toUpperCase().slice(0, 60) : '';
    const refType =
      req.body?.refType === 'CONTAINER' || req.body?.refType === 'BL' || req.body?.refType === 'BOOKING'
        ? req.body.refType
        : 'AUTO';
    const carrier = typeof req.body?.carrier === 'string' ? req.body.carrier.trim().slice(0, 80) : '';
    const pol = typeof req.body?.pol === 'string' ? req.body.pol.trim().slice(0, 40) : '';
    const pod = typeof req.body?.pod === 'string' ? req.body.pod.trim().slice(0, 40) : '';
    const lang: 'vi' | 'en' = req.body?.lang === 'en' ? 'en' : 'vi';

    if (!refNo) {
      res.status(400).json({
        error:
          lang === 'vi'
            ? 'Vui lòng nhập số Container, số B/L hoặc Booking No.'
            : 'Please enter a Container No., B/L No., or Booking No.',
      });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error:
          lang === 'vi'
            ? 'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Dữ liệu lô hàng & container nội bộ vẫn được hiển thị ngay bên trên.'
            : 'GEMINI_API_KEY is not configured on the server. Internal shipment & container milestones are still shown above.',
      });
      return;
    }

    const cancellation = requestCancellation(req, res);
    try {
      const ai = getGeminiClient();
      const today = new Date().toISOString().slice(0, 10);

      const systemInstruction = [
        'You are a container & cargo tracking specialist inside Sunrise Business OS.',
        `Today is ${today}.`,
        'Use Google Search to check any publicly available tracking status, BIC container owner prefix, vessel/voyage assignment, or shipment milestone events for the provided Container / B/L / Booking number.',
        'STRICT ACCURACY RULES:',
        '1. NEVER invent, guess, or fabricate container moves, gate-in dates, seal numbers, vessel names, or ETAs.',
        '2. Most private carrier B/L and container tracking pages require direct carrier EDI/login; if live events for this exact number are not publicly indexed, state that clearly and accurately instead of guessing.',
        '3. Do NOT instruct the user to leave the app or visit external websites.',
        `4. Respond concisely in ${lang === 'vi' ? 'Vietnamese' : 'English'} using this EXACT Markdown structure:`,
        '   ## Tổng quan vận đơn / container',
        '   | Thông tin | Giá trị |',
        '   | --- | --- |',
        '   Include rows for: Mã tra cứu, Loại mã, Hãng tàu / Chủ vỏ, POL, POD, Tàu / Chuyến, Trạng thái công khai, ETA dự kiến.',
        '   ## Các mốc hành trình tìm thấy',
        '   | Thời gian | Địa điểm / Cảng | Sự kiện / Trạng thái | Ghi chú |',
        '   | --- | --- | --- | --- |',
        '   (Include only grounded events from search results; if none are publicly indexed, include 1 row explaining that live EDI/private carrier events are not publicly indexed.)',
        '   ## Ghi chú khai thác',
        '   (1-2 concise bullets on BIC prefix verification or next internal Ops step.)',
      ].join('\n');

      const input = [
        `Check publicly available cargo / container tracking details:`,
        `- Reference No: ${refNo}`,
        `- Reference Type Hint: ${refType}`,
        carrier && carrier !== 'ALL' ? `- Carrier: ${carrier}` : '',
        pol ? `- POL: ${pol}` : '',
        pod ? `- POD: ${pod}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const { interaction } = await runGroundedSearchWithFallback(ai, {
        systemInstruction,
        input,
        signal: cancellation.signal,
      });

      res.json({
        ok: true,
        refNo,
        refType,
        summaryText: interaction.output_text?.trim() || '',
        sources: extractGroundingSources(interaction),
        elapsedMs: Date.now() - startedAt,
        searchedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      if (cancellation.signal.aborted) return;
      res.status(isQuotaExceededError(err) ? 429 : 502).json({
        error: formatGeminiUserError(err, lang),
      });
    } finally { cancellation.dispose(); }
  });

  app.get('/api/email/status', (_req, res) => {
    const configured = smtpConfigured();
    res.json({
      configured,
      fromAddress: configured ? String(process.env.SMTP_FROM || process.env.SMTP_USER || '').replace(/[\r\n]/g, '').trim() : '',
      hostLabel: configured ? String(process.env.SMTP_HOST || '').replace(/[\r\n]/g, '').trim() : '',
    });
  });
  app.get('/api/email/deliveries/:key', handleDeliveryStatus);
  app.post('/api/email/send', mailLimiter, handleWorkspaceEmail);
  app.post('/api/invites/:inviteId/send', inviteLimiter, handleInviteEmail);
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (options.serveFrontend !== false && !isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      plugins: [
        {
          name: 'disable-vite-hmr-websocket',
          enforce: 'post',
          transform(code, id) {
            if (
              id.endsWith('/dist/client/client.mjs') ||
              id.includes('vite/dist/client/client.mjs')
            ) {
              const updated = code
                .replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* HMR disabled in middleware mode: skip WebSocket connection */'
                )
                .replace(
                  'send(data) {\n\t\t\twsTransport.send(data);\n\t\t}',
                  'send() {}'
                );
              if (updated !== code) {
                return { code: updated, map: null };
              }
            }
            return null;
          },
        },
      ],
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (options.serveFrontend !== false) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(frontendFiles.assets);
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API endpoint not found.' });
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

export async function startServer() {
  // Direct `node server.ts` deployments must enforce the same checks as npm prestart.
  assertProductionEnvironment();
  const lifecycle = new HttpLifecycle();
  const uninstallShutdown = installProcessShutdown(lifecycle);
  try {
    const app = await createApp({ lifecycle });
    const server = app.listen(PORT, LISTEN_HOST, () => {
      console.log(`Sunrise Business OS running on http://${LISTEN_HOST}:${PORT}`);
    });
    lifecycle.attach(server);
    return server;
  } catch (error) {
    uninstallShutdown();
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  void startServer().catch(() => {
    console.error('Sunrise server failed to start. Check runtime configuration.');
    process.exitCode = 1;
  });
}
