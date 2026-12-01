import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { getDb } from './server/db';
import { generateSessionToken, hashPassword, hashSessionToken, verifyPassword } from './server/auth';
import {
  reclassifyExistingCandidates,
  recomputeAllCandidateScores,
  runLiveIngestion,
} from './server/ingestion';
import {
  computeXWebhookCrcResponse,
  processXActivityFollowEvent,
  verifyXWebhookSignature,
  type XActivityFollowEvent,
} from './server/xApiConnector';
import {
  getOpsConfig,
  runAutonomousHealthCheck,
  sendTransactionalEmail,
  setSetting,
  triageInquiryWithGemini,
} from './server/opsAgent';
import { isValidEmail, sanitizeEmailHeader } from './server/opsRules';
import { computeThesisFit, sanitizeExternalUrl } from './src/lib/signalEngine';
import type {
  ConnectorStatus,
  EntityCategory,
  FundingStatus,
  InvestmentThesis,
  InvestorTier,
  NotificationFrequency,
  PipelineStage,
  PlanTier,
  SourcePlatform,
  UserProfile,
} from './src/types';

interface AuthedRequest extends Request {
  user?: UserProfile;
}

const DEMO_EMAIL = 'analyst@demo-seed.vc';

const VALID_STAGES: Set<PipelineStage> = new Set([
  'to_research',
  'outreach_prep',
  'meeting_set',
  'in_review',
  'passed',
]);

const VALID_PLATFORMS: Set<SourcePlatform> = new Set([
  'x_api_v2',
  'bluesky',
  'note',
  'prtimes',
  'github',
]);

const VALID_CATEGORIES: Set<EntityCategory> = new Set([
  'startup',
  'founder_candidate',
  'growth_company',
  'enterprise',
  'investor_vc',
  'media',
  'individual',
  'unclassified',
]);

const VALID_FUNDING_STATUSES: Set<FundingStatus> = new Set([
  'funding_announced',
  'funding_unconfirmed',
  'funding_unknown',
  'founding_signal',
  'product_announced',
  'lead_detected',
]);

const VALID_PLANS: Set<PlanTier> = new Set(['free', 'seed_pro', 'fund_team']);
const VALID_TIERS: Set<InvestorTier> = new Set(['tier1_vc', 'seed_vc', 'angel', 'ecosystem']);
const VALID_FREQ: Set<NotificationFrequency> = new Set(['daily', 'weekly', 'off']);

let lastCustomerSyncAtMs = 0;
const CUSTOMER_SYNC_COOLDOWN_MS = 3 * 60 * 1000; // 3 minutes server-side rate limit

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  try {
    return typeof raw === 'string' && raw.trim() ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function writeAuditLog(
  actor: { id?: number | null; email: string },
  action: string,
  targetType: string,
  targetId: string | number,
  detail: Record<string, unknown> = {}
): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO audit_logs (actor_user_id, actor_email, action, target_type, target_id, detail_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    actor.id ?? null,
    actor.email,
    action,
    targetType,
    String(targetId),
    JSON.stringify(detail),
    new Date().toISOString()
  );
}

function createSessionForUser(userId: number): string {
  const db = getDb();
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const now = new Date();
  const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, expires.toISOString(), now.toISOString());
  return token;
}

function buildUserProfile(row: Record<string, unknown>): UserProfile {
  const focusSectors = safeJsonParse<string[]>(row.focus_sectors_json, []);
  const thesis: InvestmentThesis = {
    focus_sectors: focusSectors,
    regions: safeJsonParse<string[]>(row.thesis_regions_json, ['東京都', '全国・海外含む']),
    stages: safeJsonParse<string[]>(row.thesis_stages_json, ['プレシード', 'シード']),
    include_keywords: safeJsonParse<string[]>(row.thesis_keywords_json, []),
    exclude_keywords: safeJsonParse<string[]>(row.thesis_exclude_keywords_json, []),
    min_signal_strength: Number(row.thesis_min_signal_strength || 0),
    investor_tiers: safeJsonParse<InvestorTier[]>(row.thesis_investor_tiers_json, [
      'tier1_vc',
      'seed_vc',
      'angel',
    ]),
    notification_frequency: (VALID_FREQ.has(String(row.notification_frequency) as NotificationFrequency)
      ? String(row.notification_frequency)
      : 'weekly') as NotificationFrequency,
  };

  const email = String(row.email);
  return {
    id: Number(row.id),
    email,
    name: String(row.name),
    organization: String(row.organization || ''),
    role: email === DEMO_EMAIL ? 'investor' : (String(row.role) === 'admin' ? 'admin' : 'investor'),
    is_demo: email === DEMO_EMAIL,
    plan_tier: (VALID_PLANS.has(String(row.plan_tier) as PlanTier) ? String(row.plan_tier) : 'free') as PlanTier,
    onboarding_completed: Number(row.onboarding_completed) === 1,
    focus_sectors: focusSectors,
    thesis,
    created_at: String(row.created_at),
  };
}

function parseSessionCookie(req: Request): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === 'kizashi_sid') {
      return decodeURIComponent(v.join('='));
    }
  }
  return null;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `kizashi_sid=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'Max-Age=604800',
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    'kizashi_sid=',
    'HttpOnly',
    'Path=/',
    'Max-Age=0',
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function getUserFromRequest(req: Request): UserProfile | null {
  const header = req.headers.authorization || '';
  const rawToken = header.startsWith('Bearer ')
    ? header.slice(7).trim()
    : parseSessionCookie(req) || '';
  if (!rawToken) return null;

  const db = getDb();
  const tokenHash = hashSessionToken(rawToken);
  const row = db
    .prepare(
      `SELECT u.*, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row) return null;
  if (Date.parse(String(row.expires_at)) < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  return buildUserProfile(row);
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const user = getUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'ログインが必要です。' });
    return;
  }
  req.user = user;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const user = getUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'ログインが必要です。' });
    return;
  }
  if (user.role !== 'admin' || user.is_demo) {
    res.status(403).json({ error: '運営管理者権限が必要です。一般アカウントからはアクセスできません。' });
    return;
  }
  req.user = user;
  next();
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function formatCandidateRow(
  row: Record<string, unknown>,
  userThesis?: InvestmentThesis | null
) {
  const sectors = safeJsonParse<string[]>(row.sectors_json, []);
  const founderNames = safeJsonParse<string[]>(row.founder_names_json, []);
  const breakdown = safeJsonParse<Record<string, unknown>>(row.score_breakdown_json, {});
  const entityCategory = (VALID_CATEGORIES.has(String(row.entity_category) as EntityCategory)
    ? String(row.entity_category)
    : 'unclassified') as EntityCategory;
  const fundingStatus = (VALID_FUNDING_STATUSES.has(String(row.funding_status) as FundingStatus)
    ? String(row.funding_status)
    : 'funding_unknown') as FundingStatus;

  const investorTiers = row.investor_tiers_raw
    ? (String(row.investor_tiers_raw).split(',').filter(Boolean) as InvestorTier[])
    : [];

  const liveThesis = computeThesisFit(
    {
      name: String(row.name || ''),
      summary: String(row.summary || ''),
      sectors,
      location: row.location ? String(row.location) : null,
      fundingStatus,
      investorTiers,
    },
    userThesis
  );

  const signalStrength =
    row.signal_strength === null || row.signal_strength === undefined
      ? null
      : Number(row.signal_strength);

  const sourcePlatformsRaw = row.source_platforms_raw
    ? Array.from(new Set(String(row.source_platforms_raw).split(',').filter(Boolean)))
    : [String(row.source_platform)];

  return {
    id: Number(row.id),
    canonical_key: String(row.canonical_key),
    name: String(row.name),
    organization_name: row.organization_name ? String(row.organization_name) : null,
    founder_names: founderNames,
    website_url: row.website_url ? sanitizeExternalUrl(String(row.website_url)) : null,
    location: row.location ? String(row.location) : null,
    handle: String(row.handle),
    entity_category: entityCategory,
    entity_type: entityCategory,
    source_platform: String(row.source_platform) as SourcePlatform,
    source_platforms: sourcePlatformsRaw as SourcePlatform[],
    source_url: sanitizeExternalUrl(String(row.source_url || '')),
    data_origin: String(row.data_origin || 'live_api'),
    summary: String(row.summary || ''),
    sectors,
    follower_count:
      row.follower_count === null || row.follower_count === undefined ? null : Number(row.follower_count),
    funding_status: fundingStatus,
    pr_announced: Number(row.pr_announced) === 1,
    pr_reference_url: row.pr_reference_url ? sanitizeExternalUrl(String(row.pr_reference_url)) : null,
    signal_strength: signalStrength,
    thesis_fit: liveThesis.score,
    info_confidence: Number(row.info_confidence || 25),
    freshness_score: Number(row.freshness_score || 50),
    signal_score: signalStrength ?? 0,
    score_breakdown: {
      ...breakdown,
      signalStrength,
      thesisFit: liveThesis.score,
      infoConfidence: Number(row.info_confidence || 25),
      freshnessScore: Number(row.freshness_score || 50),
      uniqueInvestorCount: Number(row.unique_investor_count || 0),
      independentOrgCount: Number(row.independent_org_count || 0),
      deltaFollowCount: Number(row.delta_follow_count || 0),
      baselineFollowCount: Number(row.baseline_follow_count || 0),
      rationale: Array.from(
        new Set([...(Array.isArray(breakdown.rationale) ? (breakdown.rationale as string[]) : []), ...liveThesis.matchedReasons])
      ),
      limitations: Array.isArray(breakdown.limitations) ? (breakdown.limitations as string[]) : [],
    },
    confidence_level: String(row.confidence_level || 'low'),
    uncertainty_note: String(row.uncertainty_note || ''),
    classification_rationale: String(row.classification_rationale || ''),
    first_observed_at: String(row.first_observed_at),
    last_observed_at: String(row.last_observed_at),
    is_excluded: Number(row.is_excluded) === 1,
    exclusion_reason: row.exclusion_reason ? String(row.exclusion_reason) : null,
    unique_investor_count: Number(row.unique_investor_count || 0),
    independent_org_count: Number(row.independent_org_count || 0),
    delta_follow_count: Number(row.delta_follow_count || 0),
    baseline_follow_count: Number(row.baseline_follow_count || 0),
    signal_count: Number(row.signal_count || 0),
    investor_names: row.investor_names_raw
      ? Array.from(new Set(String(row.investor_names_raw).split('||').filter(Boolean)))
      : [],
    investor_orgs: row.investor_orgs_raw
      ? Array.from(new Set(String(row.investor_orgs_raw).split('||').filter(Boolean)))
      : [],
    _excludedByThesisKeyword: liveThesis.excludedByKeyword,
  };
}

function buildConnectorStatuses(): ConnectorStatus[] {
  const db = getDb();
  const runs = db.prepare('SELECT * FROM ingestion_runs ORDER BY id DESC LIMIT 40').all() as Array<
    Record<string, unknown>
  >;
  const latestByPlatform = new Map<string, Record<string, unknown>>();
  for (const r of runs) {
    const p = String(r.source_platform);
    if (!latestByPlatform.has(p)) latestByPlatform.set(p, r);
  }

  const signalCounts = db
    .prepare('SELECT source_platform, COUNT(*) as cnt FROM signal_events GROUP BY source_platform')
    .all() as Array<{ source_platform: string; cnt: number }>;
  const countMap = new Map(signalCounts.map((s) => [s.source_platform, Number(s.cnt)]));

  const xConfigured = Boolean((process.env.X_BEARER_TOKEN || '').trim());
  const xWebhookConfigured = Boolean((process.env.X_WEBHOOK_SECRET || '').trim());
  const xBudget = Number(process.env.X_API_MONTHLY_BUDGET_USD || '50');
  const xPollMode = process.env.X_POLL_MODE === 'top_n' ? 'Top-N（未検証仮説）' : '全件差分（順序非依存）';

  return [
    {
      platform: 'x_api_v2',
      label: 'X 公式フォローグラフ（中核ソース）',
      roleType: 'primary',
      status: xConfigured ? 'active' : 'unconnected',
      updateCadence: xWebhookConfigured ? 'イベント即時（Activity API）＋定期照合' : '接続承認後に定期実行',
      scopeNote: xConfigured
        ? `取得方式: ${xPollMode}。国内監視投資家の公開フォロー関係を取得。`
        : '未接続（X API契約・Bearerトークン承認待ち）。未接続のためX由来のフォロー検知件数は現在0件です。',
      legalBasis: 'X Developer Policy（商用利用許諾・24時間削除対応の確認が前提）',
      pricingModel: `従量課金 $0.010 / ユーザー読取 または $0.010 / followイベント（月次上限: $${xBudget}）`,
      detail: xConfigured
        ? `X_BEARER_TOKEN設定済み（方式: ${xPollMode}）。予算ガードおよびレート制限保護が有効です。`
        : '取得アダプターおよびActivity API Webhook受信口は実装済みです。実データ取得には発注者によるAPI契約・認証情報設定が必要です。',
      lastRunAt: latestByPlatform.get('x_api_v2')?.finished_at
        ? String(latestByPlatform.get('x_api_v2')?.finished_at)
        : null,
      lastRunStatus: latestByPlatform.get('x_api_v2')?.status
        ? String(latestByPlatform.get('x_api_v2')?.status)
        : null,
      totalSignals: countMap.get('x_api_v2') || 0,
    },
    {
      platform: 'bluesky',
      label: 'Bluesky 公開フォローグラフ（補助・検証ソース）',
      roleType: 'auxiliary',
      status: 'active',
      updateCadence: '6時間ごとの自動更新＋手動更新（3分間隔制限）',
      scopeNote: 'Bluesky上に公開アカウントを持つ一部国内VC・エンジェル投資家が対象。Xの代替ではなく補助ソースとして分離表示。',
      legalBasis: 'Bluesky AT Protocol 公開 AppView API（無認証・非スクレイピング）',
      pricingModel: '無料（$0/月）',
      detail: 'ベースライン保護付き差分検知および部分取得ガードを実行。一般個人・メディアは分類フィルタで除外。',
      lastRunAt: latestByPlatform.get('bluesky')?.finished_at
        ? String(latestByPlatform.get('bluesky')?.finished_at)
        : null,
      lastRunStatus: latestByPlatform.get('bluesky')?.status
        ? String(latestByPlatform.get('bluesky')?.status)
        : null,
      totalSignals: countMap.get('bluesky') || 0,
    },
    {
      platform: 'prtimes',
      label: 'PR TIMES 公開リリース（調達発表照合・企業情報補完）',
      roleType: 'verification',
      status: 'active',
      updateCadence: '6時間ごとの自動照合',
      scopeNote: 'プレスリリースから企業名・製品発表・資金調達発表を抽出し、発表済み／未確認を照合。記事見出しではなく企業単位へ正規化。',
      legalBasis: '公式公開RDFフィード（出典URL明示・事実照合用途）',
      pricingModel: '無料（$0/月）',
      detail: '調達発表日時と初回シグナル観測日時を比較できる場合のみ「先行検知実績」を付与。',
      lastRunAt: latestByPlatform.get('prtimes')?.finished_at
        ? String(latestByPlatform.get('prtimes')?.finished_at)
        : null,
      lastRunStatus: latestByPlatform.get('prtimes')?.status
        ? String(latestByPlatform.get('prtimes')?.status)
        : null,
      totalSignals: countMap.get('prtimes') || 0,
    },
    {
      platform: 'note',
      label: 'note.com 起業家一次発信（補助根拠ソース）',
      roleType: 'auxiliary',
      status: 'active',
      updateCadence: '6時間ごとの自動更新',
      scopeNote: '創業記・自社プロダクト立ち上げの一次根拠がある投稿のみを創業者候補の証拠として紐づけ。解説・転職・相談記事は除外。',
      legalBasis: '公式公開RSSフィード（出典URL明示）',
      pricingModel: '無料（$0/月）',
      detail: '記事タイトルを投資候補名として使用せず、抽出された創業者・法人エンティティの証拠として管理。',
      lastRunAt: latestByPlatform.get('note')?.finished_at
        ? String(latestByPlatform.get('note')?.finished_at)
        : null,
      lastRunStatus: latestByPlatform.get('note')?.status
        ? String(latestByPlatform.get('note')?.status)
        : null,
      totalSignals: countMap.get('note') || 0,
    },
  ];
}

async function startServer(): Promise<void> {
  const db = getDb();
  const app = express();

  // Preserve raw body for X Activity API HMAC-SHA256 signature verification
  app.use(
    express.json({
      limit: '512kb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  // Immediately reclassify legacy records once on v2 upgrade without losing data
  const v2ReclassMarker = db
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get('v2_entity_reclassified_v2');
  if (!v2ReclassMarker) {
    reclassifyExistingCandidates(db);
    recomputeAllCandidateScores(db);
    db.prepare(
      'INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)'
    ).run('v2_entity_reclassified_v2', 'done', new Date().toISOString());
  }

  // Initial live ingestion bootstrap if DB has no candidates yet
  const initialCount = db.prepare('SELECT COUNT(*) as cnt FROM candidates').get() as { cnt: number };
  if (initialCount.cnt === 0) {
    runLiveIngestion(db).catch((err) => {
      console.error('[KIZASHI] Initial live sync error:', err instanceof Error ? err.message : err);
    });
  }

  // Periodic live sync every 6 hours
  setInterval(() => {
    runLiveIngestion(db).catch((err) => {
      console.error('[KIZASHI] Scheduled sync error:', err instanceof Error ? err.message : err);
    });
  }, 6 * 60 * 60 * 1000);

  // --- Health ---
  app.get('/api/health', (_req, res) => {
    const count = db
      .prepare("SELECT COUNT(*) as cnt FROM candidates WHERE is_excluded = 0 AND entity_category IN ('startup', 'founder_candidate')")
      .get() as { cnt: number };
    res.json({
      ok: true,
      eligibleCandidates: count.cnt,
      xConnected: Boolean((process.env.X_BEARER_TOKEN || '').trim()),
      serverTime: new Date().toISOString(),
    });
  });

  // --- X Activity API Webhook Endpoints (CRC + HMAC-SHA256) ---
  app.get('/api/webhooks/x-activity', (req, res) => {
    const crcToken = typeof req.query.crc_token === 'string' ? req.query.crc_token : '';
    const secret = (process.env.X_WEBHOOK_SECRET || '').trim();
    if (!crcToken || !secret) {
      res.status(400).json({ error: 'X_WEBHOOK_SECRET未設定またはcrc_token不足です。' });
      return;
    }
    res.json({ response_token: computeXWebhookCrcResponse(crcToken, secret) });
  });

  app.post('/api/webhooks/x-activity', (req, res) => {
    const secret = (process.env.X_WEBHOOK_SECRET || '').trim();
    if (!secret) {
      res.status(503).json({ error: 'X Activity Webhookは未有効化です（X_WEBHOOK_SECRET未設定）。' });
      return;
    }
    const rawBody = (req as Request & { rawBody?: string }).rawBody || '';
    const sig = req.header('x-twitter-webhooks-signature');
    if (!verifyXWebhookSignature(rawBody, sig, secret)) {
      res.status(401).json({ error: 'Webhook署名検証に失敗しました。' });
      return;
    }

    const events: XActivityFollowEvent[] = Array.isArray(req.body?.events)
      ? req.body.events
      : req.body?.event_type
      ? [req.body]
      : [];

    let processed = 0;
    let signalsCreated = 0;
    for (const ev of events) {
      if (ev.event_type === 'follow.follow' || ev.event_type === 'follow.unfollow') {
        const r = processXActivityFollowEvent(db, ev);
        if (r.accepted) {
          processed += 1;
          signalsCreated += r.signalsCreated;
        }
      }
    }
    if (signalsCreated > 0) {
      recomputeAllCandidateScores(db);
    }
    res.json({ ok: true, processed, signalsCreated });
  });

  // --- Auth ---
  app.post('/api/auth/register', (req, res) => {
    const { email, password, name, organization, focusSectors } = req.body || {};
    if (typeof email !== 'string' || !email.includes('@') || email.length > 160) {
      res.status(400).json({ error: '有効なメールアドレスを入力してください。' });
      return;
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'パスワードは8文字以上で設定してください。' });
      return;
    }
    if (typeof name !== 'string' || name.trim().length < 1 || name.length > 80) {
      res.status(400).json({ error: '氏名を入力してください。' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (existing) {
      res.status(409).json({ error: 'このメールアドレスは既に登録されています。' });
      return;
    }

    const sectors = Array.isArray(focusSectors)
      ? focusSectors.filter((s): s is string => typeof s === 'string').slice(0, 6)
      : [];

    const createdAt = new Date().toISOString();
    const inserted = db
      .prepare(
        `INSERT INTO users (email, password_hash, name, organization, role, plan_tier, onboarding_completed, focus_sectors_json, created_at)
         VALUES (?, ?, ?, ?, 'investor', 'free', 0, ?, ?)`
      )
      .run(
        normalizedEmail,
        hashPassword(password),
        name.trim(),
        typeof organization === 'string' ? organization.trim().slice(0, 100) : '',
        JSON.stringify(sectors),
        createdAt
      );

    const userId = Number(inserted.lastInsertRowid);
    const token = createSessionForUser(userId);
    setSessionCookie(req, res, token);
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
    res.status(201).json({ token, user: buildUserProfile(row) });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'メールアドレスとパスワードを入力してください。' });
      return;
    }

    const row = db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(email.trim().toLowerCase()) as Record<string, unknown> | undefined;

    if (!row || !verifyPassword(password, String(row.password_hash))) {
      res.status(401).json({ error: 'メールアドレスまたはパスワードが正しくありません。' });
      return;
    }

    const token = createSessionForUser(Number(row.id));
    setSessionCookie(req, res, token);
    res.json({ token, user: buildUserProfile(row) });
  });

  app.post('/api/auth/demo', (req, res) => {
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(DEMO_EMAIL) as
      | Record<string, unknown>
      | undefined;

    if (!row) {
      res.status(500).json({ error: '体験用アカウントが見つかりません。' });
      return;
    }

    const token = createSessionForUser(Number(row.id));
    setSessionCookie(req, res, token);
    res.json({ token, user: buildUserProfile(row) });
  });

  // Secure password reset / update (prevents unauthenticated takeover and protects demo account)
  app.post('/api/auth/reset-password', (req, res) => {
    const { email, currentPassword, newPassword } = req.body || {};
    if (typeof email !== 'string' || !email.includes('@')) {
      res.status(400).json({ error: '登録済みのメールアドレスを入力してください。' });
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (normalizedEmail === DEMO_EMAIL) {
      res.status(403).json({ error: '体験用デモアカウントのパスワードは変更できません。' });
      return;
    }
    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: '新しいパスワードは8文字以上で入力してください。' });
      return;
    }

    const row = db.prepare('SELECT id, password_hash FROM users WHERE email = ?').get(normalizedEmail) as
      | { id: number; password_hash: string }
      | undefined;

    if (!row || typeof currentPassword !== 'string' || !verifyPassword(currentPassword, row.password_hash)) {
      res.status(401).json({
        error:
          '現在のパスワード確認に失敗しました。現在のパスワードを忘れた場合は、メール送信基盤（SMTP）未接続環境のため導入相談窓口より管理者へご連絡ください。',
      });
      return;
    }

    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), row.id);
    // Invalidate previous sessions on password change
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.id);
    writeAuditLog({ id: row.id, email: normalizedEmail }, 'password_updated', 'user', row.id);
    res.json({ ok: true, message: 'パスワードを更新しました。新しいパスワードでログインしてください。' });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  });

  app.post('/api/auth/logout', (req, res) => {
    const header = req.headers.authorization || '';
    const rawToken = header.startsWith('Bearer ')
      ? header.slice(7).trim()
      : parseSessionCookie(req) || '';
    if (rawToken) {
      const tokenHash = hashSessionToken(rawToken);
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.patch('/api/auth/preferences', requireAuth, (req: AuthedRequest, res) => {
    const {
      focusSectors,
      organization,
      planTier,
      regions,
      stages,
      includeKeywords,
      excludeKeywords,
      minSignalStrength,
      investorTiers,
      notificationFrequency,
      onboardingCompleted,
    } = req.body || {};

    const updates: string[] = [];
    const params: Array<string | number> = [];

    if (Array.isArray(focusSectors)) {
      updates.push('focus_sectors_json = ?');
      params.push(JSON.stringify(focusSectors.filter((s): s is string => typeof s === 'string').slice(0, 8)));
    }
    if (typeof organization === 'string') {
      updates.push('organization = ?');
      params.push(organization.trim().slice(0, 100));
    }
    if (typeof planTier === 'string' && VALID_PLANS.has(planTier as PlanTier)) {
      updates.push('plan_tier = ?');
      params.push(planTier);
    }
    if (Array.isArray(regions)) {
      updates.push('thesis_regions_json = ?');
      params.push(JSON.stringify(regions.filter((s): s is string => typeof s === 'string').slice(0, 8)));
    }
    if (Array.isArray(stages)) {
      updates.push('thesis_stages_json = ?');
      params.push(JSON.stringify(stages.filter((s): s is string => typeof s === 'string').slice(0, 6)));
    }
    if (Array.isArray(includeKeywords)) {
      updates.push('thesis_keywords_json = ?');
      params.push(
        JSON.stringify(
          includeKeywords
            .filter((s): s is string => typeof s === 'string')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 15)
        )
      );
    }
    if (Array.isArray(excludeKeywords)) {
      updates.push('thesis_exclude_keywords_json = ?');
      params.push(
        JSON.stringify(
          excludeKeywords
            .filter((s): s is string => typeof s === 'string')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 15)
        )
      );
    }
    if (typeof minSignalStrength === 'number' && Number.isFinite(minSignalStrength)) {
      updates.push('thesis_min_signal_strength = ?');
      params.push(Math.max(0, Math.min(100, Math.round(minSignalStrength))));
    }
    if (Array.isArray(investorTiers)) {
      const cleanTiers = investorTiers.filter((t): t is InvestorTier => VALID_TIERS.has(t));
      updates.push('thesis_investor_tiers_json = ?');
      params.push(JSON.stringify(cleanTiers));
    }
    if (typeof notificationFrequency === 'string' && VALID_FREQ.has(notificationFrequency as NotificationFrequency)) {
      updates.push('notification_frequency = ?');
      params.push(notificationFrequency);
    }

    if (updates.length > 0) {
      params.push(req.user!.id);
      db.prepare(`UPDATE users SET ${updates.join(', ')}, onboarding_completed = 1 WHERE id = ?`).run(...params);
    } else if (typeof onboardingCompleted === 'boolean') {
      db.prepare('UPDATE users SET onboarding_completed = ? WHERE id = ?').run(
        onboardingCompleted ? 1 : 0,
        req.user!.id
      );
    }

    const updated = getUserFromRequest(req);
    res.json({ user: updated });
  });

  // --- Admin Auth Status & Protected Elevation (strictly blocks demo & arbitrary privilege creation) ---
  app.get('/api/admin/status', requireAuth, (req: AuthedRequest, res) => {
    const envConfigured = Boolean((process.env.ADMIN_PASSCODE || '').trim());
    const claimedRow = db.prepare('SELECT value FROM app_settings WHERE key = ?').get('admin_passcode_hash');
    res.json({
      isAdmin: req.user?.role === 'admin' && !req.user?.is_demo,
      canClaimInitial: !req.user?.is_demo && !envConfigured && !claimedRow,
      envConfigured,
      claimed: Boolean(claimedRow),
    });
  });

  app.post('/api/admin/elevate', requireAuth, (req: AuthedRequest, res) => {
    if (req.user!.is_demo) {
      res.status(403).json({ error: '体験用デモアカウントに運営管理者権限は付与できません。' });
      return;
    }

    const { passcode } = req.body || {};
    if (typeof passcode !== 'string' || passcode.length < 8 || passcode.length > 128) {
      res.status(400).json({ error: '運営管理者パスコードは8文字以上で入力してください。' });
      return;
    }

    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    if (envPasscode) {
      if (!timingSafeStringEqual(passcode, envPasscode)) {
        writeAuditLog(req.user!, 'admin_elevate_failed', 'user', req.user!.id, { reason: 'env_mismatch' });
        res.status(403).json({ error: '運営管理者パスコードが一致しません。' });
        return;
      }
      db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(req.user!.id);
      writeAuditLog(req.user!, 'admin_elevated', 'user', req.user!.id, { mode: 'env' });
      res.json({ ok: true, role: 'admin', mode: 'env', user: getUserFromRequest(req) });
      return;
    }

    const existingHash = db
      .prepare('SELECT value FROM app_settings WHERE key = ?')
      .get('admin_passcode_hash') as { value: string } | undefined;

    if (!existingHash) {
      // Atomic one-time first-run bootstrap for non-demo owner account
      const inserted = db
        .prepare('INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)')
        .run('admin_passcode_hash', hashPassword(passcode), new Date().toISOString());
      if (Number(inserted.changes) === 0) {
        res.status(409).json({ error: '管理者パスコードは既に設定済みです。' });
        return;
      }
      db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(req.user!.id);
      writeAuditLog(req.user!, 'admin_first_run_claimed', 'user', req.user!.id, { mode: 'first_run_claimed' });
      res.json({ ok: true, role: 'admin', mode: 'first_run_claimed', user: getUserFromRequest(req) });
      return;
    }

    if (!verifyPassword(passcode, existingHash.value)) {
      writeAuditLog(req.user!, 'admin_elevate_failed', 'user', req.user!.id, { reason: 'hash_mismatch' });
      res.status(403).json({ error: '運営管理者パスコードが一致しません。' });
      return;
    }

    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(req.user!.id);
    writeAuditLog(req.user!, 'admin_elevated', 'user', req.user!.id, { mode: 'verified' });
    res.json({ ok: true, role: 'admin', mode: 'verified', user: getUserFromRequest(req) });
  });

  // --- Discovery Feed & Candidate Detail ---
  app.get('/api/candidates', requireAuth, (req: AuthedRequest, res) => {
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : 'all_eligible';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const platform = typeof req.query.platform === 'string' ? req.query.platform.trim() : 'all';
    const sector = typeof req.query.sector === 'string' ? req.query.sector.trim() : 'all';
    const timeframe = typeof req.query.timeframe === 'string' ? req.query.timeframe.trim() : 'all';
    const fundingStatus = typeof req.query.fundingStatus === 'string' ? req.query.fundingStatus.trim() : 'all';
    const minInvestors = Math.max(0, Number(req.query.minInvestors || 0) || 0);
    const minOrgs = Math.max(0, Number(req.query.minOrgs || 0) || 0);
    const minThesisFit = Math.max(0, Number(req.query.minThesisFit || 0) || 0);
    const unreadOnly = req.query.unreadOnly === 'true';
    const applyThesis = req.query.applyThesis === 'true';
    const includeDismissed = req.query.includeDismissed === 'true';
    const showExcluded = req.query.showExcluded === 'true' && req.user!.role === 'admin';
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'investors';

    const where: string[] = [];
    const params: Array<string | number> = [];

    if (!showExcluded) {
      where.push('c.is_excluded = 0');
    }

    // P0-3: Strict category filtering — default discovery never mixes general individuals/media/VCs into startups!
    if (category === 'startup') {
      where.push("c.entity_category = 'startup'");
    } else if (category === 'founder_candidate') {
      where.push("c.entity_category = 'founder_candidate'");
    } else if (category === 'convergence') {
      where.push("c.entity_category IN ('startup', 'founder_candidate')");
      where.push('c.unique_investor_count >= 2');
    } else if (category === 'non_startup_audit') {
      // Explicit audit lane (admin or opt-in inspection of non-startup multi-investor accounts)
      where.push("c.entity_category NOT IN ('startup', 'founder_candidate')");
    } else {
      // default 'all_eligible'
      where.push("c.entity_category IN ('startup', 'founder_candidate')");
    }

    if (platform !== 'all' && VALID_PLATFORMS.has(platform as SourcePlatform)) {
      where.push('c.source_platform = ?');
      params.push(platform);
    }

    if (fundingStatus !== 'all' && VALID_FUNDING_STATUSES.has(fundingStatus as FundingStatus)) {
      where.push('c.funding_status = ?');
      params.push(fundingStatus);
    }

    if (timeframe === '24h' || timeframe === '7d' || timeframe === '30d') {
      const hours = timeframe === '24h' ? 24 : timeframe === '7d' ? 168 : 720;
      const sinceIso = new Date(Date.now() - hours * 3600 * 1000).toISOString();
      where.push('c.last_observed_at >= ?');
      params.push(sinceIso);
    }

    if (minInvestors > 0) {
      where.push('c.unique_investor_count >= ?');
      params.push(minInvestors);
    }
    if (minOrgs > 0) {
      where.push('c.independent_org_count >= ?');
      params.push(minOrgs);
    }

    if (q) {
      where.push(
        '(c.name LIKE ? OR c.organization_name LIKE ? OR c.founder_names_json LIKE ? OR c.summary LIKE ? OR c.handle LIKE ? OR c.sectors_json LIKE ?)'
      );
      const like = `%${q}%`;
      params.push(like, like, like, like, like, like);
    }

    if (sector !== 'all') {
      where.push('c.sectors_json LIKE ?');
      params.push(`%${sector}%`);
    }

    const sql = `
      SELECT
        c.*,
        COUNT(DISTINCT se.id) as signal_count,
        GROUP_CONCAT(DISTINCT se.source_platform) as source_platforms_raw,
        GROUP_CONCAT(DISTINCT ti.name || '（' || ti.organization || '）') as investor_names_raw,
        GROUP_CONCAT(DISTINCT ti.organization) as investor_orgs_raw,
        GROUP_CONCAT(DISTINCT ti.tier) as investor_tiers_raw
      FROM candidates c
      LEFT JOIN signal_events se ON se.candidate_id = c.id
      LEFT JOIN tracked_investors ti ON ti.id = se.investor_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      GROUP BY c.id
      LIMIT 200
    `;

    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

    const pipelineRows = db
      .prepare('SELECT * FROM pipeline_items WHERE user_id = ?')
      .all(req.user!.id) as Array<Record<string, unknown>>;
    const pipelineMap = new Map(pipelineRows.map((p) => [Number(p.candidate_id), p]));

    const viewRows = db
      .prepare('SELECT candidate_id, viewed_at FROM candidate_views WHERE user_id = ?')
      .all(req.user!.id) as Array<{ candidate_id: number; viewed_at: string }>;
    const viewMap = new Map(viewRows.map((v) => [v.candidate_id, v.viewed_at]));

    const dismissalRows = db
      .prepare('SELECT candidate_id, reason, dismissed_at FROM candidate_dismissals WHERE user_id = ?')
      .all(req.user!.id) as Array<{ candidate_id: number; reason: string; dismissed_at: string }>;
    const dismissalMap = new Map(dismissalRows.map((d) => [d.candidate_id, d]));

    let items = rows.map((r) => {
      const formatted = formatCandidateRow(
        {
          ...r,
          investor_names_raw: r.investor_names_raw ? String(r.investor_names_raw).replace(/,/g, '||') : '',
          investor_orgs_raw: r.investor_orgs_raw ? String(r.investor_orgs_raw).replace(/,/g, '||') : '',
        },
        req.user!.thesis
      );
      const viewedAt = viewMap.get(formatted.id) || null;
      const dismissal = dismissalMap.get(formatted.id) || null;
      return {
        ...formatted,
        is_viewed: Boolean(viewedAt),
        viewed_at: viewedAt,
        dismissed_reason: dismissal?.reason ?? null,
        dismissed_at: dismissal?.dismissed_at ?? null,
        pipeline: pipelineMap.get(formatted.id) || null,
      };
    });

    if (!includeDismissed) {
      items = items.filter((it) => !it.dismissed_at);
    }

    // Apply live user thesis filters (exclude keywords & min signal strength & minThesisFit)
    if (applyThesis) {
      const minStrength = req.user!.thesis.min_signal_strength || 0;
      items = items.filter(
        (it) =>
          !it._excludedByThesisKeyword &&
          (it.signal_strength ?? 0) >= minStrength &&
          (it.thesis_fit === null || it.thesis_fit >= 40)
      );
    } else {
      // Still always honor user's explicit exclude keywords
      items = items.filter((it) => !it._excludedByThesisKeyword);
    }

    if (minThesisFit > 0) {
      items = items.filter((it) => (it.thesis_fit ?? 0) >= minThesisFit);
    }
    if (unreadOnly) {
      items = items.filter((it) => !it.is_viewed);
    }

    // Evidence-first sorting (concrete investor & VC org counts prioritized over opaque score!)
    items.sort((a, b) => {
      if (sort === 'orgs') {
        return (
          b.independent_org_count - a.independent_org_count ||
          b.unique_investor_count - a.unique_investor_count ||
          Date.parse(b.last_observed_at) - Date.parse(a.last_observed_at)
        );
      }
      if (sort === 'recent') {
        return Date.parse(b.last_observed_at) - Date.parse(a.last_observed_at);
      }
      if (sort === 'thesis_fit') {
        return (
          (b.thesis_fit ?? -1) - (a.thesis_fit ?? -1) ||
          b.unique_investor_count - a.unique_investor_count
        );
      }
      if (sort === 'strength' || sort === 'signal_strength') {
        return (
          (b.signal_strength ?? -1) - (a.signal_strength ?? -1) ||
          b.independent_org_count - a.independent_org_count
        );
      }
      // Default: 'investors' — concrete observed investor convergence first
      return (
        b.unique_investor_count - a.unique_investor_count ||
        b.independent_org_count - a.independent_org_count ||
        (b.thesis_fit ?? 0) - (a.thesis_fit ?? 0) ||
        Date.parse(b.last_observed_at) - Date.parse(a.last_observed_at)
      );
    });

    const stats = db
      .prepare(
        `SELECT
          SUM(CASE WHEN entity_category = 'startup' THEN 1 ELSE 0 END) as startupCount,
          SUM(CASE WHEN entity_category = 'founder_candidate' THEN 1 ELSE 0 END) as founderCount,
          SUM(CASE WHEN entity_category IN ('startup', 'founder_candidate') AND unique_investor_count >= 2 THEN 1 ELSE 0 END) as convergedCount,
          SUM(CASE WHEN entity_category NOT IN ('startup', 'founder_candidate') THEN 1 ELSE 0 END) as filteredNonStartupCount,
          MAX(last_observed_at) as lastObservedAt
         FROM candidates
         WHERE is_excluded = 0`
      )
      .get() as Record<string, unknown>;

    const invStats = db
      .prepare(
        `SELECT
          SUM(CASE WHEN platform = 'x_api_v2' AND is_active = 1 THEN 1 ELSE 0 END) as trackedXCount,
          SUM(CASE WHEN platform = 'bluesky' AND is_active = 1 THEN 1 ELSE 0 END) as trackedBlueskyCount
         FROM tracked_investors`
      )
      .get() as Record<string, unknown>;

    res.json({
      items: items.map(({ _excludedByThesisKeyword, ...rest }) => rest),
      stats: {
        startupCount: Number(stats?.startupCount || 0),
        founderCount: Number(stats?.founderCount || 0),
        convergedCount: Number(stats?.convergedCount || 0),
        filteredNonStartupCount: Number(stats?.filteredNonStartupCount || 0),
        dismissedCount: dismissalRows.length,
        trackedXCount: Number(invStats?.trackedXCount || 0),
        trackedBlueskyCount: Number(invStats?.trackedBlueskyCount || 0),
        xConnected: Boolean((process.env.X_BEARER_TOKEN || '').trim()),
        lastObservedAt: stats?.lastObservedAt ? String(stats.lastObservedAt) : null,
      },
    });
  });

  const VALID_DISMISS_REASONS = new Set([
    'out_of_sector',
    'stage_mismatch',
    'already_known',
    'low_conviction',
    'other',
  ]);

  app.post('/api/candidates/:id/dismiss', requireAuth, (req: AuthedRequest, res) => {
    const candidateId = Number(req.params.id);
    if (!Number.isInteger(candidateId) || candidateId <= 0) {
      res.status(400).json({ error: '不正な候補IDです。' });
      return;
    }
    const cand = db.prepare('SELECT id FROM candidates WHERE id = ?').get(candidateId);
    if (!cand) {
      res.status(404).json({ error: '対象の候補が見つかりません。' });
      return;
    }

    const rawReason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : 'other';
    const reason = VALID_DISMISS_REASONS.has(rawReason) ? rawReason : 'other';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 200) : '';
    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO candidate_dismissals (user_id, candidate_id, reason, note, dismissed_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, candidate_id) DO UPDATE SET
         reason = excluded.reason,
         note = excluded.note,
         dismissed_at = excluded.dismissed_at`
    ).run(req.user!.id, candidateId, reason, note, nowIso);

    res.json({
      ok: true,
      dismissed: {
        candidate_id: candidateId,
        reason,
        dismissed_at: nowIso,
      },
    });
  });

  app.delete('/api/candidates/:id/dismiss', requireAuth, (req: AuthedRequest, res) => {
    const candidateId = Number(req.params.id);
    if (!Number.isInteger(candidateId) || candidateId <= 0) {
      res.status(400).json({ error: '不正な候補IDです。' });
      return;
    }
    db.prepare('DELETE FROM candidate_dismissals WHERE user_id = ? AND candidate_id = ?').run(
      req.user!.id,
      candidateId
    );
    res.json({ ok: true });
  });

  app.get('/api/candidates/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: '不正な候補IDです。' });
      return;
    }

    const row = db.prepare('SELECT * FROM candidates WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      res.status(404).json({ error: '候補が見つかりません。' });
      return;
    }

    // Mark as viewed for Journey E (継続利用: 閲覧済み・未閲覧の識別)
    const nowIso = new Date().toISOString();
    db.prepare(`
      INSERT INTO candidate_views (user_id, candidate_id, viewed_at)
      VALUES (?, ?, ?)
      ON CONFLICT(user_id, candidate_id) DO UPDATE SET viewed_at = excluded.viewed_at
    `).run(req.user!.id, id, nowIso);

    const signals = db
      .prepare(
        `SELECT
          se.*,
          ti.name as investor_name,
          ti.organization as investor_org,
          ti.tier as investor_tier,
          ti.handle as investor_handle
         FROM signal_events se
         LEFT JOIN tracked_investors ti ON ti.id = se.investor_id
         WHERE se.candidate_id = ?
         ORDER BY se.observed_at DESC`
      )
      .all(id) as Array<Record<string, unknown>>;

    const fundingEvents = db
      .prepare('SELECT * FROM funding_events WHERE candidate_id = ? ORDER BY announced_at DESC')
      .all(id) as Array<Record<string, unknown>>;

    const pipeline = db
      .prepare('SELECT * FROM pipeline_items WHERE user_id = ? AND candidate_id = ?')
      .get(req.user!.id, id);

    const formatted = formatCandidateRow(
      {
        ...row,
        signal_count: signals.length,
        source_platforms_raw: Array.from(new Set(signals.map((s) => String(s.source_platform)))).join(','),
        investor_names_raw: signals
          .filter((s) => s.investor_name)
          .map((s) => `${s.investor_name}（${s.investor_org}）`)
          .join('||'),
        investor_orgs_raw: signals
          .filter((s) => s.investor_org)
          .map((s) => String(s.investor_org))
          .join('||'),
        investor_tiers_raw: signals
          .filter((s) => s.investor_tier)
          .map((s) => String(s.investor_tier))
          .join(','),
      },
      req.user!.thesis
    );

    const { _excludedByThesisKeyword, ...cleanCandidate } = formatted;
    res.json({
      candidate: {
        ...cleanCandidate,
        is_viewed: true,
        viewed_at: nowIso,
        signals: signals.map((s) => ({
          id: Number(s.id),
          candidate_id: Number(s.candidate_id),
          investor_id: s.investor_id ? Number(s.investor_id) : null,
          investor_name: s.investor_name ? String(s.investor_name) : null,
          investor_org: s.investor_org ? String(s.investor_org) : null,
          investor_tier: s.investor_tier ? String(s.investor_tier) : null,
          investor_handle: s.investor_handle ? String(s.investor_handle) : null,
          source_platform: String(s.source_platform),
          event_type: String(s.event_type),
          is_baseline: Number(s.is_baseline),
          observed_at: String(s.observed_at),
          source_published_at: s.source_published_at ? String(s.source_published_at) : null,
          evidence_text: String(s.evidence_text),
          evidence_url: sanitizeExternalUrl(String(s.evidence_url || '')),
        })),
        funding_events: fundingEvents.map((fe) => ({
          id: Number(fe.id),
          candidate_id: Number(fe.candidate_id),
          round_name: String(fe.round_name),
          amount_text: fe.amount_text ? String(fe.amount_text) : null,
          announced_at: String(fe.announced_at),
          source_url: sanitizeExternalUrl(String(fe.source_url || '')),
          is_lead_detected: Number(fe.is_lead_detected) === 1,
          first_signal_at: fe.first_signal_at ? String(fe.first_signal_at) : null,
          lead_days: fe.lead_days !== null && fe.lead_days !== undefined ? Number(fe.lead_days) : null,
        })),
        pipeline: pipeline || null,
      },
    });
  });

  // --- Saved Searches (per-user tenant isolated) ---
  app.get('/api/saved-searches', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare('SELECT * FROM saved_searches WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
      .all(req.user!.id) as Array<Record<string, unknown>>;
    res.json({
      searches: rows.map((r) => ({
        id: Number(r.id),
        user_id: Number(r.user_id),
        name: String(r.name),
        filters: safeJsonParse(r.filters_json, {}),
        created_at: String(r.created_at),
      })),
    });
  });

  app.post('/api/saved-searches', requireAuth, (req: AuthedRequest, res) => {
    const { name, filters } = req.body || {};
    if (typeof name !== 'string' || !name.trim() || name.length > 60) {
      res.status(400).json({ error: '保存する検索条件の名前を入力してください（60文字以内）。' });
      return;
    }
    const inserted = db
      .prepare('INSERT INTO saved_searches (user_id, name, filters_json, created_at) VALUES (?, ?, ?, ?)')
      .run(req.user!.id, name.trim(), JSON.stringify(filters || {}), new Date().toISOString());
    res.status(201).json({ id: Number(inserted.lastInsertRowid), ok: true });
  });

  app.delete('/api/saved-searches/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: '不正なIDです。' });
      return;
    }
    db.prepare('DELETE FROM saved_searches WHERE id = ? AND user_id = ?').run(id, req.user!.id);
    res.json({ ok: true });
  });

  // --- Tracked Investors (with separated total follows, delta new follows, valid signals & detail history) ---
  app.get('/api/investors', requireAuth, (_req, res) => {
    const xConfigured = Boolean((process.env.X_BEARER_TOKEN || '').trim());
    const rows = db
      .prepare(
        `SELECT
          ti.*,
          (SELECT COUNT(*) FROM follow_snapshots fs WHERE fs.investor_id = ti.id AND fs.is_active = 1) as observed_follow_count,
          (SELECT COUNT(*) FROM signal_events se WHERE se.investor_id = ti.id AND se.event_type = 'new_follow') as new_follow_count,
          (SELECT COUNT(*) FROM signal_events se JOIN candidates c ON c.id = se.candidate_id
           WHERE se.investor_id = ti.id AND c.is_excluded = 0 AND c.entity_category IN ('startup', 'founder_candidate')) as valid_signal_count
         FROM tracked_investors ti
         ORDER BY CASE WHEN ti.platform = 'x_api_v2' THEN 0 ELSE 1 END, ti.tier ASC, ti.id ASC`
      )
      .all() as Array<Record<string, unknown>>;

    res.json({
      investors: rows.map((r) => {
        const isActive = Number(r.is_active) === 1;
        const platform = String(r.platform) as SourcePlatform;
        const connectionStatus = !isActive
          ? 'paused'
          : platform === 'x_api_v2' && !xConfigured
          ? 'unconnected'
          : 'active';

        return {
          id: Number(r.id),
          name: String(r.name),
          organization: String(r.organization),
          role_title: String(r.role_title),
          tier: String(r.tier),
          platform,
          handle: String(r.handle),
          external_id: r.external_id ? String(r.external_id) : null,
          profile_url: sanitizeExternalUrl(String(r.profile_url || '')),
          focus_sectors: safeJsonParse<string[]>(r.focus_sectors_json, []),
          is_active: isActive,
          connection_status: connectionStatus,
          baseline_completed_at: r.baseline_completed_at ? String(r.baseline_completed_at) : null,
          last_synced_at: r.last_synced_at ? String(r.last_synced_at) : null,
          observed_follow_count: Number(r.observed_follow_count || 0),
          new_follow_count: Number(r.new_follow_count || 0),
          valid_signal_count: Number(r.valid_signal_count || 0),
        };
      }),
    });
  });

  app.get('/api/investors/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: '不正な投資家IDです。' });
      return;
    }
    const inv = db.prepare('SELECT * FROM tracked_investors WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!inv) {
      res.status(404).json({ error: '投資家が見つかりません。' });
      return;
    }

    const recentSignals = db
      .prepare(
        `SELECT se.candidate_id, c.name as candidate_name, c.entity_category, se.event_type, se.observed_at, se.evidence_url
         FROM signal_events se
         JOIN candidates c ON c.id = se.candidate_id
         WHERE se.investor_id = ?
         ORDER BY se.observed_at DESC
         LIMIT 30`
      )
      .all(id) as Array<Record<string, unknown>>;

    res.json({
      recent_signals: recentSignals.map((s) => ({
        candidate_id: Number(s.candidate_id),
        candidate_name: String(s.candidate_name),
        entity_category: String(s.entity_category),
        event_type: String(s.event_type),
        observed_at: String(s.observed_at),
        evidence_url: sanitizeExternalUrl(String(s.evidence_url || '')),
      })),
    });
  });

  app.post('/api/investors', requireAuth, (req: AuthedRequest, res) => {
    const { name, organization, role_title, tier, platform, handle, focus_sectors } = req.body || {};
    if (typeof name !== 'string' || !name.trim() || typeof handle !== 'string' || !handle.trim()) {
      res.status(400).json({ error: '投資家名とアカウントハンドルは必須です。' });
      return;
    }
    const cleanPlatform: SourcePlatform = platform === 'bluesky' ? 'bluesky' : 'x_api_v2';
    const cleanHandle = handle.trim().replace(/^@/, '').slice(0, 100);
    const profileUrl =
      cleanPlatform === 'x_api_v2'
        ? `https://x.com/${cleanHandle}`
        : `https://bsky.app/profile/${cleanHandle}`;

    const validTier = VALID_TIERS.has(tier) ? tier : 'seed_vc';

    try {
      const inserted = db
        .prepare(
          `INSERT INTO tracked_investors (
            name, organization, role_title, tier, platform, handle, profile_url, focus_sectors_json, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
        )
        .run(
          name.trim().slice(0, 80),
          typeof organization === 'string' && organization.trim() ? organization.trim().slice(0, 80) : '独立系',
          typeof role_title === 'string' && role_title.trim() ? role_title.trim().slice(0, 80) : 'キャピタリスト',
          validTier,
          cleanPlatform,
          cleanHandle,
          profileUrl,
          JSON.stringify(Array.isArray(focus_sectors) ? focus_sectors.slice(0, 5) : [])
        );

      res.status(201).json({ id: Number(inserted.lastInsertRowid), ok: true });
    } catch {
      res.status(409).json({ error: '同一プラットフォーム・ハンドルの投資家は既に登録済みです。' });
    }
  });

  app.patch('/api/investors/:id/toggle', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: '不正な投資家IDです。' });
      return;
    }
    const row = db.prepare('SELECT is_active FROM tracked_investors WHERE id = ?').get(id) as
      | { is_active: number }
      | undefined;
    if (!row) {
      res.status(404).json({ error: '投資家が見つかりません。' });
      return;
    }
    const nextState = row.is_active === 1 ? 0 : 1;
    db.prepare('UPDATE tracked_investors SET is_active = ? WHERE id = ?').run(nextState, id);
    res.json({ ok: true, is_active: nextState === 1 });
  });

  // --- Personal Deal Pipeline (strictly isolated by user_id) ---
  app.get('/api/pipeline', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT
          p.id as p_id, p.user_id, p.candidate_id, p.stage, p.memo, p.next_action, p.assignee, p.due_date, p.updated_at,
          c.*,
          (SELECT COUNT(*) FROM signal_events se WHERE se.candidate_id = c.id) as signal_count
         FROM pipeline_items p
         JOIN candidates c ON c.id = p.candidate_id
         WHERE p.user_id = ?
         ORDER BY p.updated_at DESC`
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;

    res.json({
      items: rows.map((r) => {
        const formatted = formatCandidateRow(r, req.user!.thesis);
        const { _excludedByThesisKeyword, ...cleanCandidate } = formatted;
        return {
          id: Number(r.p_id),
          user_id: Number(r.user_id),
          candidate_id: Number(r.candidate_id),
          stage: String(r.stage),
          memo: String(r.memo || ''),
          next_action: String(r.next_action || ''),
          assignee: String(r.assignee || ''),
          due_date: r.due_date ? String(r.due_date) : null,
          updated_at: String(r.updated_at),
          candidate: cleanCandidate,
        };
      }),
    });
  });

  app.put('/api/pipeline/:candidateId', requireAuth, (req: AuthedRequest, res) => {
    const candidateId = Number(req.params.candidateId);
    if (!Number.isInteger(candidateId) || candidateId <= 0) {
      res.status(400).json({ error: '不正な候補IDです。' });
      return;
    }
    const cand = db.prepare('SELECT id FROM candidates WHERE id = ?').get(candidateId);
    if (!cand) {
      res.status(404).json({ error: '対象の投資候補が存在しません。' });
      return;
    }

    if (req.user!.plan_tier === 'free') {
      const existingItem = db
        .prepare('SELECT id FROM pipeline_items WHERE user_id = ? AND candidate_id = ?')
        .get(req.user!.id, candidateId);
      if (!existingItem) {
        const countRow = db
          .prepare('SELECT COUNT(*) as cnt FROM pipeline_items WHERE user_id = ?')
          .get(req.user!.id) as { cnt: number };
        if (countRow.cnt >= 10) {
          res.status(403).json({
            error: 'Freeプランのパイプライン保存上限（10件）に達しています。上位プランへ切替してください。',
          });
          return;
        }
      }
    }

    const { stage, memo, next_action, assignee, due_date } = req.body || {};
    const validStage: PipelineStage = VALID_STAGES.has(stage) ? stage : 'to_research';
    const cleanMemo = typeof memo === 'string' ? memo.slice(0, 2000) : '';
    const cleanNextAction = typeof next_action === 'string' ? next_action.slice(0, 200) : '';
    const cleanAssignee = typeof assignee === 'string' ? assignee.trim().slice(0, 60) : '';
    const cleanDueDate =
      typeof due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(due_date.trim())
        ? due_date.trim()
        : null;
    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO pipeline_items (user_id, candidate_id, stage, memo, next_action, assignee, due_date, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, candidate_id) DO UPDATE SET
         stage = excluded.stage,
         memo = excluded.memo,
         next_action = excluded.next_action,
         assignee = excluded.assignee,
         due_date = excluded.due_date,
         updated_at = excluded.updated_at`
    ).run(
      req.user!.id,
      candidateId,
      validStage,
      cleanMemo,
      cleanNextAction,
      cleanAssignee,
      cleanDueDate,
      nowIso
    );

    const saved = db
      .prepare('SELECT * FROM pipeline_items WHERE user_id = ? AND candidate_id = ?')
      .get(req.user!.id, candidateId);

    res.json({ ok: true, item: saved });
  });

  app.delete('/api/pipeline/:candidateId', requireAuth, (req: AuthedRequest, res) => {
    const candidateId = Number(req.params.candidateId);
    if (!Number.isInteger(candidateId) || candidateId <= 0) {
      res.status(400).json({ error: '不正な候補IDです。' });
      return;
    }
    db.prepare('DELETE FROM pipeline_items WHERE user_id = ? AND candidate_id = ?').run(
      req.user!.id,
      candidateId
    );
    res.json({ ok: true });
  });

  app.get('/api/pipeline/export.csv', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT p.stage, p.memo, p.next_action, p.assignee, p.due_date, p.updated_at,
                c.name, c.organization_name, c.entity_category, c.source_platform,
                c.unique_investor_count, c.independent_org_count, c.funding_status, c.source_url
         FROM pipeline_items p
         JOIN candidates c ON c.id = p.candidate_id
         WHERE p.user_id = ?
         ORDER BY p.updated_at DESC`
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;

    const header = [
      '企業・創業者名',
      '分類',
      '注目投資家数',
      '独立VC組織数',
      '調達状況',
      '情報源',
      'ステージ',
      '担当者',
      '期日',
      '次回アクション',
      '投資メモ',
      '参照URL',
      '更新日時',
    ];
    const lines = [
      header.join(','),
      ...rows.map((r) =>
        [
          r.name,
          r.entity_category,
          r.unique_investor_count,
          r.independent_org_count,
          r.funding_status,
          r.source_platform,
          r.stage,
          r.assignee,
          r.due_date,
          r.next_action,
          r.memo,
          r.source_url,
          r.updated_at,
        ]
          .map((v) => escapeCsvCell(v as string | number))
          .join(',')
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="kizashi-pipeline.csv"');
    res.send('\uFEFF' + lines.join('\n'));
  });

  // --- Reports & Digest (P1: Daily / Weekly thesis-aligned signal digest) ---
  app.get('/api/reports/digest', requireAuth, (req: AuthedRequest, res) => {
    const periodDays = Math.min(30, Math.max(1, Number(req.query.days || 7) || 7));
    const sinceIso = new Date(Date.now() - periodDays * 24 * 3600 * 1000).toISOString();

    const rows = db
      .prepare(
        `SELECT
          c.*,
          COUNT(DISTINCT se.id) as signal_count,
          GROUP_CONCAT(DISTINCT se.source_platform) as source_platforms_raw,
          GROUP_CONCAT(DISTINCT ti.name || '（' || ti.organization || '）') as investor_names_raw,
          GROUP_CONCAT(DISTINCT ti.organization) as investor_orgs_raw,
          GROUP_CONCAT(DISTINCT ti.tier) as investor_tiers_raw
         FROM candidates c
         LEFT JOIN signal_events se ON se.candidate_id = c.id
         LEFT JOIN tracked_investors ti ON ti.id = se.investor_id
         WHERE c.is_excluded = 0
           AND c.entity_category IN ('startup', 'founder_candidate')
           AND c.last_observed_at >= ?
         GROUP BY c.id
         LIMIT 80`
      )
      .all(sinceIso) as Array<Record<string, unknown>>;

    const viewRows = db
      .prepare('SELECT candidate_id, viewed_at FROM candidate_views WHERE user_id = ?')
      .all(req.user!.id) as Array<{ candidate_id: number; viewed_at: string }>;
    const viewMap = new Map(viewRows.map((v) => [v.candidate_id, v.viewed_at]));

    const highlights = rows
      .map((r) => {
        const formatted = formatCandidateRow(
          {
            ...r,
            investor_names_raw: r.investor_names_raw ? String(r.investor_names_raw).replace(/,/g, '||') : '',
            investor_orgs_raw: r.investor_orgs_raw ? String(r.investor_orgs_raw).replace(/,/g, '||') : '',
          },
          req.user!.thesis
        );
        const viewedAt = viewMap.get(formatted.id) || null;
        return { ...formatted, is_viewed: Boolean(viewedAt), viewed_at: viewedAt };
      })
      .filter((c) => !c._excludedByThesisKeyword)
      .sort(
        (a, b) =>
          b.unique_investor_count - a.unique_investor_count ||
          (b.thesis_fit ?? 0) - (a.thesis_fit ?? 0) ||
          Date.parse(b.last_observed_at) - Date.parse(a.last_observed_at)
      );

    const invStats = db
      .prepare(
        `SELECT
          SUM(CASE WHEN platform = 'x_api_v2' AND is_active = 1 THEN 1 ELSE 0 END) as xCount,
          SUM(CASE WHEN platform = 'bluesky' AND is_active = 1 THEN 1 ELSE 0 END) as bskyCount
         FROM tracked_investors`
      )
      .get() as { xCount: number; bskyCount: number };

    res.json({
      generatedAt: new Date().toISOString(),
      periodDays,
      xConnected: Boolean((process.env.X_BEARER_TOKEN || '').trim()),
      summary: {
        newCandidatesCount: highlights.length,
        convergedCandidatesCount: highlights.filter((h) => h.unique_investor_count >= 2).length,
        unreadHighFitCount: highlights.filter((h) => !h.is_viewed && (h.thesis_fit ?? 0) >= 60).length,
        trackedXWaitingCount: Number(invStats?.xCount || 0),
        trackedBlueskyActiveCount: Number(invStats?.bskyCount || 0),
      },
      highlights: highlights.slice(0, 12).map(({ _excludedByThesisKeyword, ...rest }) => rest),
      thesisApplied: req.user!.thesis,
    });
  });

  // --- Customer-Facing Data Status (NO internal costs or admin telemetry exposed) ---
  app.get('/api/data-status', requireAuth, (_req, res) => {
    const connectors = buildConnectorStatuses().map((c) => ({
      platform: c.platform,
      label: c.label,
      roleType: c.roleType,
      status: c.status,
      updateCadence: c.updateCadence,
      scopeNote: c.scopeNote,
      lastRunAt: c.lastRunAt,
      lastRunStatus: c.lastRunStatus,
      totalSignals: c.totalSignals,
    }));

    const latestSync = db
      .prepare('SELECT MAX(finished_at) as lastSyncAt FROM ingestion_runs')
      .get() as { lastSyncAt: string | null };

    res.json({
      connectors,
      lastSyncAt: latestSync?.lastSyncAt || null,
      xConnected: Boolean((process.env.X_BEARER_TOKEN || '').trim()),
      cooldownRemainingSec: Math.max(
        0,
        Math.ceil((CUSTOMER_SYNC_COOLDOWN_MS - (Date.now() - lastCustomerSyncAtMs)) / 1000)
      ),
    });
  });

  // --- Rate-Limited Customer Sync Trigger ---
  app.post('/api/ingestion/sync', requireAuth, async (req: AuthedRequest, res) => {
    const now = Date.now();
    if (req.user!.role !== 'admin' && now - lastCustomerSyncAtMs < CUSTOMER_SYNC_COOLDOWN_MS) {
      const waitSec = Math.ceil((CUSTOMER_SYNC_COOLDOWN_MS - (now - lastCustomerSyncAtMs)) / 1000);
      res.status(429).json({
        error: `過度なAPI呼び出しを防止するため、データ更新は3分間隔で制限しています（あと約${waitSec}秒後に再実行可能）。`,
      });
      return;
    }

    lastCustomerSyncAtMs = now;
    try {
      const summary = await runLiveIngestion(db);
      void runAutonomousHealthCheck(db, 'post_ingestion').catch(() => {});
      res.json({ ok: true, summary });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'データ同期に失敗しました。',
      });
    }
  });

  // --- OPERATOR / ADMIN ONLY ENDPOINTS (Strictly gated by requireAdmin) ---
  app.get('/api/admin/overview', requireAdmin, (_req, res) => {
    const connectors = buildConnectorStatuses();
    const runs = db.prepare('SELECT * FROM ingestion_runs ORDER BY id DESC LIMIT 30').all();
    const deletions = db.prepare('SELECT * FROM compliance_deletions ORDER BY id DESC LIMIT 30').all();
    const auditLogs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 40').all();

    const classificationBreakdown = db
      .prepare(
        `SELECT entity_category, is_excluded, COUNT(*) as count
         FROM candidates
         GROUP BY entity_category, is_excluded
         ORDER BY count DESC`
      )
      .all();

    const monthPrefix = new Date().toISOString().slice(0, 7);
    const spendRow = db
      .prepare(
        `SELECT COALESCE(SUM(estimated_cost_usd), 0) as totalUsd
         FROM ingestion_runs
         WHERE source_platform = 'x_api_v2' AND started_at LIKE ?`
      )
      .get(`${monthPrefix}%`) as { totalUsd: number };

    const userStats = db
      .prepare(
        `SELECT
          COUNT(*) as totalUsers,
          SUM(CASE WHEN email != ? AND plan_tier != 'free' THEN 1 ELSE 0 END) as actualPaidAccounts
         FROM users`
      )
      .get(DEMO_EMAIL) as { totalUsers: number; actualPaidAccounts: number };

    const recentCandidatesForQc = db
      .prepare(
        `SELECT id, name, organization_name, handle, source_platform, entity_category, funding_status,
                unique_investor_count, is_excluded, exclusion_reason, classification_rationale
         FROM candidates
         ORDER BY last_observed_at DESC
         LIMIT 40`
      )
      .all();

    res.json({
      connectors,
      runs,
      deletions,
      auditLogs,
      classificationBreakdown,
      recentCandidatesForQc,
      actualMetrics: {
        monthlyXSpendUsd: Number(spendRow?.totalUsd || 0),
        monthlyBudgetUsd: Number(process.env.X_API_MONTHLY_BUDGET_USD || '50'),
        totalRegisteredUsers: Number(userStats?.totalUsers || 0),
        actualPaidAccounts: Number(userStats?.actualPaidAccounts || 0),
        xConnected: Boolean((process.env.X_BEARER_TOKEN || '').trim()),
      },
    });
  });

  app.patch('/api/admin/candidates/:id/classify', requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: '不正な候補IDです。' });
      return;
    }
    const { entity_category, is_excluded, exclusion_reason } = req.body || {};
    const updates: string[] = [];
    const params: Array<string | number | null> = [];

    if (typeof entity_category === 'string' && VALID_CATEGORIES.has(entity_category as EntityCategory)) {
      updates.push('entity_category = ?', 'entity_type = ?');
      params.push(entity_category, entity_category);
    }
    if (typeof is_excluded === 'boolean') {
      updates.push('is_excluded = ?');
      params.push(is_excluded ? 1 : 0);
      updates.push('exclusion_reason = ?');
      params.push(
        is_excluded
          ? typeof exclusion_reason === 'string' && exclusion_reason.trim()
            ? exclusion_reason.trim().slice(0, 200)
            : '運営管理者による対象外指定'
          : null
      );
    }

    if (updates.length === 0) {
      res.status(400).json({ error: '更新項目を指定してください。' });
      return;
    }

    params.push(id);
    db.prepare(`UPDATE candidates SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    recomputeAllCandidateScores(db);
    writeAuditLog(req.user!, 'candidate_reclassified', 'candidate', id, {
      entity_category,
      is_excluded,
      exclusion_reason,
    });
    res.json({ ok: true });
  });

  app.post('/api/admin/purge', requireAdmin, (req: AuthedRequest, res) => {
    const { platform, targetHandle, reason } = req.body || {};
    if (typeof targetHandle !== 'string' || !targetHandle.trim()) {
      res.status(400).json({ error: '削除対象のハンドルを入力してください。' });
      return;
    }
    const cleanPlatform: SourcePlatform = VALID_PLATFORMS.has(platform) ? platform : 'bluesky';
    const cleanHandle = targetHandle.trim().replace(/^@/, '');
    const cleanReason =
      typeof reason === 'string' && reason.trim()
        ? reason.trim().slice(0, 200)
        : '本人削除・非公開化に伴う24時間コンプライアンス対応';

    const delRes = db
      .prepare('DELETE FROM candidates WHERE source_platform = ? AND (handle = ? OR handle = ?)')
      .run(cleanPlatform, cleanHandle, `@${cleanHandle}`);

    db.prepare('DELETE FROM social_accounts WHERE platform = ? AND (handle = ? OR handle = ?)').run(
      cleanPlatform,
      cleanHandle,
      `@${cleanHandle}`
    );

    const nowIso = new Date().toISOString();
    db.prepare(
      `INSERT INTO compliance_deletions (platform, target_handle, reason, requested_by, purged_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(cleanPlatform, cleanHandle, cleanReason, req.user!.email, nowIso);

    writeAuditLog(req.user!, 'compliance_purge', 'handle', `${cleanPlatform}:${cleanHandle}`, {
      purgedRecords: Number(delRes.changes),
      reason: cleanReason,
    });

    recomputeAllCandidateScores(db);

    res.json({
      ok: true,
      purgedRecords: Number(delRes.changes),
    });
  });

  // --- AUTONOMOUS AI OPS QUEUE, HEALTH WATCHDOG & EMAIL DELIVERY (Admin-only) ---
  app.get('/api/admin/ops/queue', requireAdmin, (_req, res) => {
    const config = getOpsConfig(db);

    const inquiryRows = db
      .prepare(
        `SELECT id, user_id, name, email, organization, category, message,
                status, ai_status, ai_classification, ai_priority,
                ai_summary, ai_guidance, ai_draft_subject, ai_draft_reply, ai_error,
                past_thread_count, owner_notified_at, replied_at, replied_by, created_at
         FROM inquiries
         ORDER BY
           CASE status WHEN 'pending_review' THEN 0 WHEN 'replied' THEN 1 ELSE 2 END ASC,
           created_at DESC
         LIMIT 50`
      )
      .all() as Array<Record<string, unknown>>;

    const msgRows = db
      .prepare(
        `SELECT id, inquiry_id, sender_email, direction, subject, body, sent_via, external_message_id, created_at
         FROM inquiry_messages
         ORDER BY created_at ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const msgsByInquiry = new Map<number, Array<Record<string, unknown>>>();
    for (const m of msgRows) {
      const inqId = Number(m.inquiry_id);
      const arr = msgsByInquiry.get(inqId) ?? [];
      arr.push(m);
      msgsByInquiry.set(inqId, arr);
    }

    const inquiries = inquiryRows.map((row) => {
      const id = Number(row.id);
      return {
        ...row,
        id,
        past_thread_count: Number(row.past_thread_count || 0),
        messages: msgsByInquiry.get(id) ?? [],
      };
    });

    const alertRows = db
      .prepare(
        `SELECT id, alert_key, alert_type, severity, status, title, metrics_json,
                ai_diagnosis, ai_recommended_action, auto_action_taken,
                owner_notified_at, resolved_by, created_at, resolved_at
         FROM ops_alerts
         ORDER BY
           CASE status WHEN 'open' THEN 0 WHEN 'acknowledged' THEN 1 ELSE 2 END ASC,
           created_at DESC
         LIMIT 40`
      )
      .all() as Array<Record<string, unknown>>;

    const alerts = alertRows.map((row) => ({
      id: Number(row.id),
      alert_key: String(row.alert_key),
      alert_type: String(row.alert_type),
      severity: String(row.severity),
      status: String(row.status),
      title: String(row.title),
      metrics: safeJsonParse<Record<string, string | number | boolean>>(row.metrics_json, {}),
      ai_diagnosis: String(row.ai_diagnosis || ''),
      ai_recommended_action: String(row.ai_recommended_action || ''),
      auto_action_taken: row.auto_action_taken ? String(row.auto_action_taken) : null,
      owner_notified_at: row.owner_notified_at ? String(row.owner_notified_at) : null,
      resolved_by: row.resolved_by ? String(row.resolved_by) : null,
      created_at: String(row.created_at),
      resolved_at: row.resolved_at ? String(row.resolved_at) : null,
    }));

    const deliveries = db
      .prepare(
        `SELECT id, recipient_email, email_type, subject, body_preview, provider, status,
                external_id, error_message, related_type, related_id, created_at
         FROM ops_email_deliveries
         ORDER BY id DESC
         LIMIT 40`
      )
      .all();

    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const sent24hRow = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM ops_email_deliveries WHERE status = 'sent' AND created_at >= ?`
      )
      .get(since24h) as { cnt: number };

    res.json({
      config,
      inquiries,
      alerts,
      deliveries,
      counts: {
        pendingInquiries: inquiryRows.filter((r) => r.status === 'pending_review').length,
        openAlerts: alertRows.filter((r) => r.status === 'open').length,
        sentEmails24h: Number(sent24hRow?.cnt || 0),
      },
    });
  });

  app.post('/api/admin/ops/inquiries/:id/retriage', requireAdmin, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: '不正な問い合わせIDです。' });
      return;
    }
    const result = await triageInquiryWithGemini(db, id, { notifyOwner: false });
    writeAuditLog(req.user!, 'ops_inquiry_retriaged', 'inquiry', id, {
      aiStatus: result.aiStatus,
      error: result.error ?? null,
    });
    if (!result.ok) {
      res.status(502).json({ ok: false, error: result.error || 'AI再分析に失敗しました。' });
      return;
    }
    res.json({ ok: true, aiStatus: result.aiStatus });
  });

  app.post('/api/admin/ops/inquiries/:id/approve-send', requireAdmin, async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: '不正な問い合わせIDです。' });
      return;
    }
    const { subject, body } = req.body || {};
    if (typeof body !== 'string' || body.trim().length < 5) {
      res.status(400).json({ error: '返信本文を5文字以上で入力してください。' });
      return;
    }
    const inquiry = db
      .prepare('SELECT id, email, category, ai_draft_subject FROM inquiries WHERE id = ?')
      .get(id) as
      | { id: number; email: string; category: string; ai_draft_subject: string }
      | undefined;
    if (!inquiry) {
      res.status(404).json({ error: '対象の問い合わせが見つかりません。' });
      return;
    }

    const cleanSubject = sanitizeEmailHeader(
      typeof subject === 'string' && subject.trim()
        ? subject.trim()
        : inquiry.ai_draft_subject || `Re: ${inquiry.category || 'お問い合わせの件'}`,
      160
    );
    const cleanBody = body.trim().slice(0, 6000);

    const delivery = await sendTransactionalEmail(db, {
      to: inquiry.email,
      subject: cleanSubject,
      text: cleanBody,
      emailType: 'customer_reply',
      relatedType: 'inquiry',
      relatedId: inquiry.id,
    });

    const nowIso = new Date().toISOString();
    const sentVia = delivery.status === 'sent' ? 'resend_email' : 'recorded_manual';

    db.prepare(
      `INSERT INTO inquiry_messages
        (inquiry_id, sender_email, direction, subject, body, sent_via, external_message_id, created_at)
       VALUES (?, ?, 'outbound', ?, ?, ?, ?, ?)`
    ).run(
      inquiry.id,
      req.user!.email,
      cleanSubject,
      cleanBody,
      sentVia,
      delivery.externalId,
      nowIso
    );

    db.prepare(
      `UPDATE inquiries
       SET status = 'replied',
           ai_draft_subject = ?,
           ai_draft_reply = ?,
           replied_at = ?,
           replied_by = ?
       WHERE id = ?`
    ).run(cleanSubject, cleanBody, nowIso, req.user!.email, inquiry.id);

    writeAuditLog(req.user!, 'ops_inquiry_reply_approved', 'inquiry', inquiry.id, {
      recipient: inquiry.email,
      deliveryStatus: delivery.status,
      provider: delivery.provider,
    });

    res.json({
      ok: true,
      delivery,
      message:
        delivery.status === 'sent'
          ? `${inquiry.email} 宛に返信メールを送信し、履歴へ記録しました。`
          : '返信内容を承認・履歴記録しました（メールAPI未接続のため実送信は保留記録済み）。',
    });
  });

  app.patch('/api/admin/ops/inquiries/:id/status', requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { status } = req.body || {};
    const allowed = new Set(['pending_review', 'replied', 'auto_archived', 'dismissed']);
    if (!Number.isInteger(id) || id <= 0 || typeof status !== 'string' || !allowed.has(status)) {
      res.status(400).json({ error: '不正なパラメータです。' });
      return;
    }
    db.prepare('UPDATE inquiries SET status = ? WHERE id = ?').run(status, id);
    writeAuditLog(req.user!, 'ops_inquiry_status_changed', 'inquiry', id, { status });
    res.json({ ok: true });
  });

  app.post('/api/admin/ops/health-check', requireAdmin, async (req: AuthedRequest, res) => {
    const result = await runAutonomousHealthCheck(db, `manual_admin:${req.user!.email}`);
    writeAuditLog(req.user!, 'ops_health_check_executed', 'system', 'watchdog', result);
    res.json({ ok: true, result });
  });

  app.patch('/api/admin/ops/alerts/:id', requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { status, releaseAutoThrottle } = req.body || {};
    const allowed = new Set(['open', 'acknowledged', 'resolved', 'dismissed']);
    if (!Number.isInteger(id) || id <= 0 || typeof status !== 'string' || !allowed.has(status)) {
      res.status(400).json({ error: '不正なパラメータです。' });
      return;
    }
    const resolvedAt = status === 'resolved' || status === 'dismissed' ? new Date().toISOString() : null;
    db.prepare(
      `UPDATE ops_alerts
       SET status = ?, resolved_by = ?, resolved_at = ?
       WHERE id = ?`
    ).run(status, req.user!.email, resolvedAt, id);

    if (releaseAutoThrottle === true) {
      setSetting(db, 'ops_auto_throttle_active', '0');
    }

    writeAuditLog(req.user!, 'ops_alert_updated', 'ops_alert', id, {
      status,
      releaseAutoThrottle: Boolean(releaseAutoThrottle),
    });
    res.json({ ok: true });
  });

  app.patch('/api/admin/ops/settings', requireAdmin, (req: AuthedRequest, res) => {
    const { ownerEmail, budgetAlertPct, autoThrottleActive } = req.body || {};
    if (typeof ownerEmail === 'string') {
      const clean = ownerEmail.trim();
      if (clean && !isValidEmail(clean)) {
        res.status(400).json({ error: '有効なオーナー通知用メールアドレスを入力してください。' });
        return;
      }
      setSetting(db, 'ops_owner_email', clean);
    }
    if (typeof budgetAlertPct === 'number' && Number.isFinite(budgetAlertPct)) {
      const clamped = Math.max(50, Math.min(100, Math.round(budgetAlertPct)));
      setSetting(db, 'ops_budget_alert_pct', String(clamped));
    }
    if (typeof autoThrottleActive === 'boolean') {
      setSetting(db, 'ops_auto_throttle_active', autoThrottleActive ? '1' : '0');
    }
    const config = getOpsConfig(db);
    writeAuditLog(req.user!, 'ops_settings_updated', 'system', 'ops_config', {
      ownerEmail: config.ownerEmail,
      budgetAlertPct: config.budgetAlertPct,
      autoThrottleActive: config.autoThrottleActive,
    });
    res.json({ ok: true, config });
  });

  app.post('/api/admin/ops/test-email', requireAdmin, async (req: AuthedRequest, res) => {
    const cfg = getOpsConfig(db);
    const targetEmail =
      typeof req.body?.to === 'string' && req.body.to.trim() ? req.body.to.trim() : cfg.ownerEmail;
    if (!targetEmail || !isValidEmail(targetEmail)) {
      res.status(400).json({ error: '通知先メールアドレスを設定してからテスト送信してください。' });
      return;
    }
    const delivery = await sendTransactionalEmail(db, {
      to: targetEmail,
      subject: '[KIZASHI テスト通知] 自律運用メール連携の確認',
      text: [
        'KIZASHI 自律運用エージェントからのテスト通知です。',
        '',
        'このメールが届いていれば、新規問い合わせのAI返信指針ブリーフやシステム異常アラートのプッシュ通知が正常に機能しています。',
        `実行者: ${req.user!.email}`,
        `実行日時: ${new Date().toISOString()}`,
      ].join('\n'),
      emailType: 'owner_test',
      relatedType: 'system',
      relatedId: null,
    });
    writeAuditLog(req.user!, 'ops_test_email_triggered', 'email', targetEmail, {
      status: delivery.status,
      provider: delivery.provider,
    });
    res.json({ ok: true, delivery });
  });

  // --- Scheduled Cron Trigger (Cloud Scheduler / external cron with OPS_CRON_SECRET) ---
  app.post('/api/ops/cron/health-check', async (req, res) => {
    const cronSecret = (process.env.OPS_CRON_SECRET || '').trim();
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    if (!cronSecret || !token || !timingSafeStringEqual(token, cronSecret)) {
      res.status(401).json({ error: 'Unauthorized cron trigger.' });
      return;
    }

    const result = await runAutonomousHealthCheck(db, 'scheduled_cron');
    res.json({ ok: true, result });
  });

  // --- Public Read-Only Overview for Landing Page (no user/private data) ---
  app.get('/api/public/overview', (_req, res) => {
    const counts = db
      .prepare(`
        SELECT
          SUM(CASE WHEN is_excluded = 0 AND entity_category = 'startup' THEN 1 ELSE 0 END) as startupCount,
          SUM(CASE WHEN is_excluded = 0 AND entity_category = 'founder_candidate' THEN 1 ELSE 0 END) as founderCount,
          SUM(CASE WHEN is_excluded = 1 OR entity_category NOT IN ('startup', 'founder_candidate') THEN 1 ELSE 0 END) as filteredCount,
          MAX(last_observed_at) as lastObservedAt
        FROM candidates
      `)
      .get() as {
      startupCount: number | null;
      founderCount: number | null;
      filteredCount: number | null;
      lastObservedAt: string | null;
    };

    const investorStats = db
      .prepare(`
        SELECT
          COUNT(*) as totalInvestors,
          SUM(CASE WHEN platform = 'bluesky' AND is_active = 1 THEN 1 ELSE 0 END) as activeBluesky,
          SUM(CASE WHEN platform = 'x_api_v2' AND is_active = 1 THEN 1 ELSE 0 END) as waitingX
        FROM tracked_investors
      `)
      .get() as {
      totalInvestors: number | null;
      activeBluesky: number | null;
      waitingX: number | null;
    };

    const signalCountRow = db
      .prepare('SELECT COUNT(*) as totalSignals FROM signal_events')
      .get() as { totalSignals: number | null };

    const sampleRows = db
      .prepare(`
        SELECT
          c.id,
          c.name,
          c.entity_category,
          c.source_platform,
          c.funding_status,
          c.summary,
          c.sectors_json,
          c.signal_strength,
          c.info_confidence,
          c.unique_investor_count,
          c.independent_org_count,
          c.delta_follow_count,
          c.last_observed_at
        FROM candidates c
        WHERE c.is_excluded = 0 AND c.entity_category IN ('startup', 'founder_candidate')
        ORDER BY c.independent_org_count DESC, c.unique_investor_count DESC, COALESCE(c.signal_strength, 0) DESC, c.last_observed_at DESC
        LIMIT 20
      `)
      .all() as Array<Record<string, unknown>>;

    const hasJapanese = (row: Record<string, unknown>) =>
      /[\u3040-\u30FF\u4E00-\u9FFF]/.test(`${row.name ?? ''} ${row.summary ?? ''}`);

    const sortedSamples = [...sampleRows].sort((a, b) => {
      const aJp = hasJapanese(a) ? 1 : 0;
      const bJp = hasJapanese(b) ? 1 : 0;
      if (aJp !== bJp) return bJp - aJp;
      const aStartup = a.entity_category === 'startup' ? 1 : 0;
      const bStartup = b.entity_category === 'startup' ? 1 : 0;
      if (aStartup !== bStartup) return bStartup - aStartup;
      return Number(b.unique_investor_count || 0) - Number(a.unique_investor_count || 0);
    });

    // Balance startups & founder candidates when both exist
    const topStartups = sortedSamples.filter((r) => r.entity_category === 'startup').slice(0, 2);
    const topFounders = sortedSamples
      .filter((r) => r.entity_category === 'founder_candidate')
      .slice(0, 2);
    const balancedIds = new Set([...topStartups, ...topFounders].map((r) => r.id));
    const finalSamples = [
      ...topStartups,
      ...topFounders,
      ...sortedSamples.filter((r) => !balancedIds.has(r.id)),
    ].slice(0, 4);

    const xConnected = Boolean(process.env.X_API_BEARER_TOKEN);

    res.json({
      stats: {
        startupCount: Number(counts?.startupCount || 0),
        founderCount: Number(counts?.founderCount || 0),
        filteredCount: Number(counts?.filteredCount || 0),
        trackedInvestorCount: Number(investorStats?.totalInvestors || 0),
        activeBlueskyCount: Number(investorStats?.activeBluesky || 0),
        waitingXCount: Number(investorStats?.waitingX || 0),
        totalSignals: Number(signalCountRow?.totalSignals || 0),
        xConnected,
        lastObservedAt: counts?.lastObservedAt || null,
      },
      samples: finalSamples.map((row) => ({
        id: Number(row.id),
        name: String(row.name || ''),
        entity_category: String(row.entity_category || 'startup') as EntityCategory,
        source_platform: String(row.source_platform || 'bluesky') as SourcePlatform,
        funding_status: String(row.funding_status || 'funding_unconfirmed') as FundingStatus,
        summary: String(row.summary || ''),
        sectors: safeJsonParse<string[]>(row.sectors_json, []),
        signal_strength: row.signal_strength === null || row.signal_strength === undefined ? null : Number(row.signal_strength),
        info_confidence: Number(row.info_confidence || 0),
        unique_investor_count: Number(row.unique_investor_count || 0),
        independent_org_count: Number(row.independent_org_count || 0),
        delta_follow_count: Number(row.delta_follow_count || 0),
        last_observed_at: String(row.last_observed_at || ''),
      })),
    });
  });

  // --- Commercial Inquiry & Deletion Request Endpoint (Auto-triggers AI Triage & Owner Brief) ---
  app.post('/api/inquiries', (req, res) => {
    const user = getUserFromRequest(req);
    const { name, email, organization, category, message } = req.body || {};
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      typeof email !== 'string' ||
      !isValidEmail(email)
    ) {
      res.status(400).json({ error: 'お名前と有効なメールアドレスを入力してください。' });
      return;
    }
    if (typeof message !== 'string' || message.trim().length < 5) {
      res.status(400).json({ error: 'お問い合わせ内容を5文字以上で入力してください。' });
      return;
    }

    const cleanName = name.trim().slice(0, 80);
    const cleanEmail = sanitizeEmailHeader(email, 140);
    const cleanOrg = typeof organization === 'string' ? organization.trim().slice(0, 100) : '';
    const cleanCategory = typeof category === 'string' ? category.trim().slice(0, 60) : '導入相談';
    const cleanMessage = message.trim().slice(0, 2000);
    const nowIso = new Date().toISOString();

    const insertRes = db
      .prepare(
        `INSERT INTO inquiries (user_id, name, email, organization, category, message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(user?.id ?? null, cleanName, cleanEmail, cleanOrg, cleanCategory, cleanMessage, nowIso);

    const inquiryId = Number(insertRes.lastInsertRowid);

    db.prepare(
      `INSERT INTO inquiry_messages (inquiry_id, sender_email, direction, subject, body, sent_via, created_at)
       VALUES (?, ?, 'inbound', ?, ?, 'web_form', ?)`
    ).run(inquiryId, cleanEmail, cleanCategory, cleanMessage, nowIso);

    // Fire-and-forget autonomous AI triage + past-context guidance + owner email brief
    void triageInquiryWithGemini(db, inquiryId, { notifyOwner: true }).catch(() => {});

    res.status(201).json({
      ok: true,
      inquiryId,
      message: '送信を受け付けました。内容を確認のうえ担当者よりご連絡いたします。',
    });
  });

  // --- Evaluation Plan Switcher (strictly separated from real billing) ---
  app.post('/api/billing/plan', requireAuth, (req: AuthedRequest, res) => {
    const { planTier } = req.body || {};
    if (typeof planTier !== 'string' || !VALID_PLANS.has(planTier as PlanTier)) {
      res.status(400).json({ error: '有効なプランを選択してください。' });
      return;
    }
    db.prepare('UPDATE users SET plan_tier = ? WHERE id = ?').run(planTier, req.user!.id);
    const updatedUser = getUserFromRequest(req);
    res.json({
      ok: true,
      mode: 'evaluation_sandbox',
      notice:
        '評価環境のため実課金は発生しません。本番課金の開始には決済基盤契約・特定商取引法に基づく表記の法務確認・オーナー承認が必要です。',
      user: updatedUser,
    });
  });

  // --- Frontend serving (Vite dev middleware or static dist/) ---
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    // Standalone Flow Canvas route (/flow-canvas) isolated from LP & Demo workspace
    app.get(['/flow-canvas', '/flow-canvas/', '/flow-canvas/index.html'], async (req, res, next) => {
      try {
        const htmlPath = path.resolve(process.cwd(), 'flow-canvas/index.html');
        const rawHtml = fs.readFileSync(htmlPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(transformed);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get(['/flow-canvas', '/flow-canvas/', '/flow-canvas/*'], (_req, res) => {
      res.sendFile(path.join(distDir, 'flow-canvas', 'index.html'));
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[KIZASHI] Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[KIZASHI] Fatal server startup error:', err);
  process.exit(1);
});
