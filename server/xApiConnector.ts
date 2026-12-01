import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  classifyEntityAndSectors,
  diffFollowSnapshot,
  evaluateNoiseFilter,
  extractStructuredEntity,
  resolveFundingStatus,
  sanitizeExternalUrl,
} from '../src/lib/signalEngine';

export interface XApiSyncResult {
  status: 'success' | 'partial' | 'skipped' | 'error';
  recordsFetched: number;
  signalsCreated: number;
  estimatedCostUsd: number;
  errorMessage: string | null;
}

const X_PRICE_PER_USER_READ = 0.01;
const X_PRICE_PER_ACTIVITY_EVENT = 0.01;

interface XUserObject {
  id: string;
  name: string;
  username: string;
  description?: string;
  url?: string;
  location?: string;
  public_metrics?: {
    followers_count?: number;
    following_count?: number;
  };
}

export interface XActivityFollowEvent {
  event_type: 'follow.follow' | 'follow.unfollow';
  event_timestamp?: string;
  source_user: {
    id: string;
    username: string;
  };
  target_user: XUserObject;
}

/**
 * Computes X Activity API CRC response token (`sha256=<base64>`).
 */
export function computeXWebhookCrcResponse(crcToken: string, webhookSecret: string): string {
  const hmac = crypto.createHmac('sha256', webhookSecret).update(crcToken).digest('base64');
  return `sha256=${hmac}`;
}

/**
 * Verifies `x-twitter-webhooks-signature` header using timing-safe HMAC-SHA256 comparison.
 */
export function verifyXWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  webhookSecret: string
): boolean {
  if (!signatureHeader || !webhookSecret) return false;
  const expected = `sha256=${crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('base64')}`;
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Processes an incoming X Activity API `follow.follow` or `follow.unfollow` webhook event.
 * - Uses stable X user IDs (`x:<id>`).
 * - Distinguishes actual `event_timestamp` from server `observed_at`.
 * - Enforces idempotent deduplication and noise/classification gates.
 */
export function processXActivityFollowEvent(
  db: DatabaseSync,
  event: XActivityFollowEvent
): { accepted: boolean; signalsCreated: number; reason?: string } {
  const nowIso = new Date().toISOString();
  const eventAt = event.event_timestamp && Number.isFinite(Date.parse(event.event_timestamp))
    ? new Date(Date.parse(event.event_timestamp)).toISOString()
    : null;

  const inv = db
    .prepare(
      `SELECT id, name, organization FROM tracked_investors
       WHERE platform = 'x_api_v2' AND is_active = 1
         AND (external_id = ? OR LOWER(handle) = LOWER(?))`
    )
    .get(event.source_user.id, event.source_user.username) as
    | { id: number; name: string; organization: string }
    | undefined;

  if (!inv) {
    return { accepted: false, signalsCreated: 0, reason: 'untracked_investor' };
  }

  const target = event.target_user;
  const targetKey = `x:${target.id}`;

  if (event.event_type === 'follow.unfollow') {
    db.prepare(
      'UPDATE follow_snapshots SET is_active = 0, last_observed_at = ? WHERE investor_id = ? AND target_key = ?'
    ).run(nowIso, inv.id, targetKey);
    return { accepted: true, signalsCreated: 0 };
  }

  // Record active follow snapshot
  db.prepare(`
    INSERT INTO follow_snapshots (investor_id, target_key, first_observed_at, last_observed_at, is_baseline, is_active)
    VALUES (?, ?, ?, ?, 0, 1)
    ON CONFLICT(investor_id, target_key) DO UPDATE SET last_observed_at = excluded.last_observed_at, is_active = 1
  `).run(inv.id, targetKey, nowIso, nowIso);

  const followerCount = target.public_metrics?.followers_count ?? null;
  const noise = evaluateNoiseFilter({
    name: target.name,
    handle: target.username,
    description: target.description || '',
    followerCount,
  });
  if (noise.isNoise) {
    return { accepted: true, signalsCreated: 0, reason: 'noise_filtered' };
  }

  const extracted = extractStructuredEntity({
    rawTitle: target.name,
    rawDescription: `${target.description || ''} ${target.url || ''} ${target.location || ''}`,
    sourcePlatform: 'x_api_v2',
  });

  const classification = classifyEntityAndSectors({
    name: target.name,
    description: target.description || '',
    sourcePlatform: 'x_api_v2',
    followerCount,
  });

  const profileUrl = sanitizeExternalUrl(`https://x.com/${target.username}`);
  const fundingStatus = resolveFundingStatus({
    isFundingAnnounced: extracted.isFundingAnnouncement,
    isProductAnnounced: extracted.isProductOrLaunchAnnouncement,
    isFoundingSignal: classification.entityCategory === 'founder_candidate',
    hasEntityMatchForPrCheck: Boolean(extracted.organizationName),
  });

  const existing = db.prepare('SELECT id FROM candidates WHERE canonical_key = ?').get(targetKey) as
    | { id: number }
    | undefined;

  let candidateId: number;
  if (existing) {
    candidateId = existing.id;
    db.prepare(
      `UPDATE candidates
       SET name = ?, organization_name = COALESCE(?, organization_name), founder_names_json = ?,
           website_url = COALESCE(?, website_url), location = COALESCE(?, location),
           entity_type = ?, entity_category = ?, funding_status = ?, summary = ?,
           sectors_json = ?, follower_count = ?, classification_rationale = ?, last_observed_at = ?
       WHERE id = ?`
    ).run(
      extracted.entityName,
      extracted.organizationName,
      JSON.stringify(extracted.founderNames),
      extracted.websiteUrl,
      extracted.location || target.location || null,
      classification.entityCategory,
      classification.entityCategory,
      fundingStatus,
      (target.description || '').slice(0, 400),
      JSON.stringify(classification.sectors),
      followerCount,
      classification.rationale,
      nowIso,
      candidateId
    );
  } else {
    const inserted = db
      .prepare(
        `INSERT INTO candidates (
          canonical_key, name, organization_name, founder_names_json, website_url, location,
          handle, entity_type, entity_category, source_platform, source_url, data_origin,
          summary, sectors_json, follower_count, funding_status, classification_rationale,
          first_observed_at, last_observed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'x_api_v2', ?, 'live_api', ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        targetKey,
        extracted.entityName,
        extracted.organizationName,
        JSON.stringify(extracted.founderNames),
        extracted.websiteUrl,
        extracted.location || target.location || null,
        `@${target.username}`,
        classification.entityCategory,
        classification.entityCategory,
        profileUrl,
        (target.description || '').slice(0, 400),
        JSON.stringify(classification.sectors),
        followerCount,
        fundingStatus,
        classification.rationale,
        nowIso,
        nowIso
      );
    candidateId = Number(inserted.lastInsertRowid);
  }

  // Record raw Observation + Social Account
  db.prepare(`
    INSERT OR IGNORE INTO social_accounts (platform, external_id, handle, profile_url, follower_count, candidate_id, observed_at)
    VALUES ('x_api_v2', ?, ?, ?, ?, ?, ?)
  `).run(target.id, `@${target.username}`, profileUrl, followerCount, candidateId, nowIso);

  const dedupKey = `x_activity:${inv.id}:${targetKey}:new_follow`;
  db.prepare(`
    INSERT OR IGNORE INTO observations (candidate_id, source_platform, raw_type, source_url, title, raw_excerpt, author_handle, event_at, observed_at, dedup_key)
    VALUES (?, 'x_api_v2', 'activity_follow', ?, ?, ?, ?, ?, ?, ?)
  `).run(
    candidateId,
    profileUrl,
    `${inv.name} followed @${target.username}`,
    (target.description || '').slice(0, 300),
    event.source_user.username,
    eventAt,
    nowIso,
    dedupKey
  );

  const evRes = db
    .prepare(
      `INSERT OR IGNORE INTO signal_events (
        candidate_id, investor_id, source_platform, event_type, is_baseline,
        observed_at, source_published_at, evidence_text, evidence_url, dedup_key
      ) VALUES (?, ?, 'x_api_v2', 'new_follow', 0, ?, ?, ?, ?, ?)`
    )
    .run(
      candidateId,
      inv.id,
      nowIso,
      eventAt,
      `X Activity API（follow.follow）で${inv.name}（${inv.organization}）の新規フォローを検知`,
      profileUrl,
      dedupKey
    );

  db.prepare(`
    INSERT INTO ingestion_runs (source_platform, status, records_fetched, signals_created, estimated_cost_usd, error_message, started_at, finished_at)
    VALUES ('x_api_v2', 'success', 1, ?, ?, NULL, ?, ?)
  `).run(Number(evRes.changes), X_PRICE_PER_ACTIVITY_EVENT, nowIso, nowIso);

  return { accepted: true, signalsCreated: Number(evRes.changes) };
}

/**
 * Official X API v2 Connector (`GET /2/users/:id/following`).
 * - Strictly requires `process.env.X_BEARER_TOKEN` (approved Pay-Per-Use or Enterprise credentials).
 * - Enforces monthly hard spend guardrail (`X_API_MONTHLY_BUDGET_USD`, default $50).
 * - Supports `X_POLL_MODE=full_diff` (default for safe order-independent diffing) or `top_n`
 *   (explicitly flagged as unverified window appearance — never asserts guaranteed new follow).
 * - Handles HTTP 429 rate-limit headers gracefully without misclassifying unfollows.
 */
export async function syncXApiV2Connector(db: DatabaseSync): Promise<XApiSyncResult> {
  const bearer = (process.env.X_BEARER_TOKEN || '').trim();
  const startedAt = new Date().toISOString();

  if (!bearer) {
    const msg =
      'X_BEARER_TOKEN未設定のため未接続（X API v2従量課金 $0.010/件・X Developer Policy確認およびオーナー承認後に有効化）';
    db.prepare(`
      INSERT INTO ingestion_runs (source_platform, status, records_fetched, signals_created, estimated_cost_usd, error_message, started_at, finished_at)
      VALUES ('x_api_v2', 'skipped', 0, 0, 0, ?, ?, ?)
    `).run(msg, startedAt, new Date().toISOString());

    return {
      status: 'skipped',
      recordsFetched: 0,
      signalsCreated: 0,
      estimatedCostUsd: 0,
      errorMessage: msg,
    };
  }

  const throttleRow = db
    .prepare(`SELECT value FROM app_settings WHERE key = 'ops_auto_throttle_active'`)
    .get() as { value?: string } | undefined;
  if (throttleRow?.value === '1') {
    const msg =
      '自律運用ウォッチドッグの月間予算自動ブレーキが発動中のため、X API取得を一時停止しています（運営コンソールから解除可能）';
    db.prepare(`
      INSERT INTO ingestion_runs (source_platform, status, records_fetched, signals_created, estimated_cost_usd, error_message, started_at, finished_at)
      VALUES ('x_api_v2', 'skipped', 0, 0, 0, ?, ?, ?)
    `).run(msg, startedAt, new Date().toISOString());

    return {
      status: 'skipped',
      recordsFetched: 0,
      signalsCreated: 0,
      estimatedCostUsd: 0,
      errorMessage: msg,
    };
  }

  const pollMode = process.env.X_POLL_MODE === 'top_n' ? 'top_n' : 'full_diff';
  const maxPagesPerInvestor = pollMode === 'top_n' ? 1 : 10;
  const pageSize = pollMode === 'top_n' ? 30 : 100;

  const budgetUsd = Number(process.env.X_API_MONTHLY_BUDGET_USD || '50');
  const monthPrefix = startedAt.slice(0, 7);
  const spentRow = db
    .prepare(
      `SELECT COALESCE(SUM(estimated_cost_usd), 0) as total
       FROM ingestion_runs
       WHERE source_platform = 'x_api_v2' AND started_at LIKE ?`
    )
    .get(`${monthPrefix}%`) as { total: number } | undefined;

  const spentThisMonth = Number(spentRow?.total || 0);
  if (spentThisMonth >= budgetUsd) {
    const msg = `当月X API予算上限（$${budgetUsd.toFixed(2)}）に到達したため自動停止しました（実績: $${spentThisMonth.toFixed(2)}）`;
    db.prepare(`
      INSERT INTO ingestion_runs (source_platform, status, records_fetched, signals_created, estimated_cost_usd, error_message, started_at, finished_at)
      VALUES ('x_api_v2', 'skipped', 0, 0, 0, ?, ?, ?)
    `).run(msg, startedAt, new Date().toISOString());

    return {
      status: 'skipped',
      recordsFetched: 0,
      signalsCreated: 0,
      estimatedCostUsd: 0,
      errorMessage: msg,
    };
  }

  const investors = db
    .prepare(`SELECT * FROM tracked_investors WHERE platform = 'x_api_v2' AND is_active = 1`)
    .all() as Array<{
    id: number;
    name: string;
    organization: string;
    handle: string;
    external_id: string | null;
    baseline_completed_at: string | null;
  }>;

  let recordsFetched = 0;
  let signalsCreated = 0;
  let hadPartialError = false;
  let lastError: string | null = null;
  const nowIso = new Date().toISOString();

  for (const inv of investors) {
    if (spentThisMonth + recordsFetched * X_PRICE_PER_USER_READ >= budgetUsd) {
      hadPartialError = true;
      lastError = `予算上限（$${budgetUsd}）到達のため途中で取得を安全停止しました`;
      break;
    }

    try {
      let userId = inv.external_id;
      if (!userId) {
        const lookupRes = await fetch(
          `https://api.x.com/2/users/by/username/${encodeURIComponent(inv.handle)}`,
          {
            headers: { Authorization: `Bearer ${bearer}` },
            signal: AbortSignal.timeout(8000),
          }
        );
        if (lookupRes.status === 429) {
          hadPartialError = true;
          lastError = 'X APIレート制限（HTTP 429）を検知したため安全待機しました';
          break;
        }
        if (!lookupRes.ok) {
          hadPartialError = true;
          lastError = `X API ユーザー照会失敗 (HTTP ${lookupRes.status})`;
          continue;
        }
        const lookupJson = (await lookupRes.json()) as { data?: { id?: string } };
        userId = lookupJson.data?.id || null;
        if (!userId) continue;
        db.prepare('UPDATE tracked_investors SET external_id = ? WHERE id = ?').run(userId, inv.id);
        recordsFetched += 1;
      }

      const fetchedUsers: XUserObject[] = [];
      let nextToken: string | undefined;
      let pagesFetched = 0;
      let reachedEnd = false;

      while (pagesFetched < maxPagesPerInvestor) {
        const qs = new URLSearchParams({
          max_results: String(pageSize),
          'user.fields': 'description,public_metrics,url,location,created_at',
        });
        if (nextToken) qs.set('pagination_token', nextToken);

        const followingRes = await fetch(
          `https://api.x.com/2/users/${encodeURIComponent(userId)}/following?${qs.toString()}`,
          {
            headers: { Authorization: `Bearer ${bearer}` },
            signal: AbortSignal.timeout(10000),
          }
        );

        if (followingRes.status === 429) {
          hadPartialError = true;
          lastError = 'X APIレート制限（HTTP 429）到達のため残りの取得を次回へ繰越しました';
          break;
        }
        if (!followingRes.ok) {
          hadPartialError = true;
          lastError = `X API following取得エラー (HTTP ${followingRes.status})`;
          break;
        }

        const payload = (await followingRes.json()) as {
          data?: XUserObject[];
          meta?: { next_token?: string };
        };
        const pageUsers = payload.data || [];
        fetchedUsers.push(...pageUsers);
        recordsFetched += pageUsers.length;
        pagesFetched += 1;

        if (!payload.meta?.next_token) {
          reachedEnd = true;
          break;
        }
        nextToken = payload.meta.next_token;

        if (spentThisMonth + recordsFetched * X_PRICE_PER_USER_READ >= budgetUsd) {
          hadPartialError = true;
          lastError = `予算上限（$${budgetUsd}）到達のためページネーションを安全停止しました`;
          break;
        }
      }

      if (fetchedUsers.length === 0) continue;

      const prevRows = db
        .prepare('SELECT target_key FROM follow_snapshots WHERE investor_id = ? AND is_active = 1')
        .all(inv.id) as Array<{ target_key: string }>;

      const isBaselineRun = !inv.baseline_completed_at;
      const fetchedKeys = fetchedUsers.map((u) => `x:${u.id}`);

      const diff = diffFollowSnapshot(
        prevRows.map((r) => r.target_key),
        fetchedKeys,
        {
          isBaselineRun,
          fetchCompleted: reachedEnd,
          orderingGuaranteed: reachedEnd,
        }
      );

      const upsertSnap = db.prepare(`
        INSERT INTO follow_snapshots (investor_id, target_key, first_observed_at, last_observed_at, is_baseline, is_active)
        VALUES (?, ?, ?, ?, ?, 1)
        ON CONFLICT(investor_id, target_key) DO UPDATE SET last_observed_at = excluded.last_observed_at, is_active = 1
      `);

      for (const u of fetchedUsers) {
        const key = `x:${u.id}`;
        const isBaselineKey = isBaselineRun ? 1 : 0;
        upsertSnap.run(inv.id, key, nowIso, nowIso, isBaselineKey);

        const isNew = !isBaselineRun && diff.newFollows.includes(key);
        if (!isBaselineRun && !isNew) continue;

        const followerCount = u.public_metrics?.followers_count ?? null;
        const noise = evaluateNoiseFilter({
          name: u.name,
          handle: u.username,
          description: u.description || '',
          followerCount,
        });
        if (noise.isNoise) continue;

        const extracted = extractStructuredEntity({
          rawTitle: u.name,
          rawDescription: `${u.description || ''} ${u.url || ''} ${u.location || ''}`,
          sourcePlatform: 'x_api_v2',
        });

        const classification = classifyEntityAndSectors({
          name: u.name,
          description: u.description || '',
          sourcePlatform: 'x_api_v2',
          followerCount,
        });

        const profileUrl = sanitizeExternalUrl(`https://x.com/${u.username}`);
        const fundingStatus = resolveFundingStatus({
          isFundingAnnounced: extracted.isFundingAnnouncement,
          isProductAnnounced: extracted.isProductOrLaunchAnnouncement,
          isFoundingSignal: classification.entityCategory === 'founder_candidate',
          hasEntityMatchForPrCheck: Boolean(extracted.organizationName),
        });

        const existingCand = db
          .prepare('SELECT id FROM candidates WHERE canonical_key = ?')
          .get(key) as { id: number } | undefined;

        let candidateId: number;
        if (existingCand) {
          candidateId = existingCand.id;
          db.prepare(
            `UPDATE candidates
             SET name = ?, organization_name = COALESCE(?, organization_name),
                 founder_names_json = ?, website_url = COALESCE(?, website_url),
                 location = COALESCE(?, location), entity_type = ?, entity_category = ?,
                 funding_status = ?, summary = ?, sectors_json = ?, follower_count = ?,
                 classification_rationale = ?, last_observed_at = ?
             WHERE id = ?`
          ).run(
            extracted.entityName,
            extracted.organizationName,
            JSON.stringify(extracted.founderNames),
            extracted.websiteUrl,
            extracted.location || u.location || null,
            classification.entityCategory,
            classification.entityCategory,
            fundingStatus,
            (u.description || '').slice(0, 400),
            JSON.stringify(classification.sectors),
            followerCount,
            classification.rationale,
            nowIso,
            candidateId
          );
        } else {
          const inserted = db
            .prepare(
              `INSERT INTO candidates (
                canonical_key, name, organization_name, founder_names_json, website_url, location,
                handle, entity_type, entity_category, source_platform, source_url, data_origin,
                summary, sectors_json, follower_count, funding_status, classification_rationale,
                first_observed_at, last_observed_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'x_api_v2', ?, 'live_api', ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              key,
              extracted.entityName,
              extracted.organizationName,
              JSON.stringify(extracted.founderNames),
              extracted.websiteUrl,
              extracted.location || u.location || null,
              `@${u.username}`,
              classification.entityCategory,
              classification.entityCategory,
              profileUrl,
              (u.description || '').slice(0, 400),
              JSON.stringify(classification.sectors),
              followerCount,
              fundingStatus,
              classification.rationale,
              nowIso,
              nowIso
            );
          candidateId = Number(inserted.lastInsertRowid);
        }

        // Only emit `new_follow` if diff certainty is `verified_delta`; unverified Top-N window appearances stay `baseline_follow` with explicit note
        const eventType =
          isBaselineRun || diff.newFollowCertainty !== 'verified_delta' ? 'baseline_follow' : 'new_follow';
        const dedupKey = `x:${inv.id}:${key}:${eventType}`;
        const evidenceNote = isBaselineRun
          ? `X公式API v2 初回ベースライン観測（@${u.username}）`
          : diff.newFollowCertainty === 'verified_delta'
          ? `X公式API v2 全件差分観測で${inv.name}（${inv.organization}）の新規フォローを検知`
          : `X公式API v2 部分取得ウィンドウ内での出現を観測（順序未保証のため新規フォロー断定不可）`;

        const evRes = db
          .prepare(
            `INSERT OR IGNORE INTO signal_events (
              candidate_id, investor_id, source_platform, event_type, is_baseline,
              observed_at, source_published_at, evidence_text, evidence_url, dedup_key
            ) VALUES (?, ?, 'x_api_v2', ?, ?, ?, NULL, ?, ?, ?)`
          )
          .run(
            candidateId,
            inv.id,
            eventType,
            eventType === 'baseline_follow' ? 1 : 0,
            nowIso,
            evidenceNote,
            profileUrl,
            dedupKey
          );
        if (Number(evRes.changes) > 0) signalsCreated += 1;
      }

      if (!isBaselineRun && !diff.abortedPartialFetch && diff.unfollowed.length > 0) {
        const markInactive = db.prepare(
          'UPDATE follow_snapshots SET is_active = 0, last_observed_at = ? WHERE investor_id = ? AND target_key = ?'
        );
        for (const unfollowedKey of diff.unfollowed) {
          markInactive.run(nowIso, inv.id, unfollowedKey);
        }
      }

      db.prepare(
        `UPDATE tracked_investors SET baseline_completed_at = COALESCE(baseline_completed_at, ?), last_synced_at = ? WHERE id = ?`
      ).run(nowIso, nowIso, inv.id);
    } catch (err) {
      hadPartialError = true;
      lastError = err instanceof Error ? err.message : 'X API通信エラー';
    }
  }

  const estimatedCostUsd = Number((recordsFetched * X_PRICE_PER_USER_READ).toFixed(4));
  const status = hadPartialError ? (recordsFetched > 0 ? 'partial' : 'error') : 'success';

  db.prepare(`
    INSERT INTO ingestion_runs (source_platform, status, records_fetched, signals_created, estimated_cost_usd, error_message, started_at, finished_at)
    VALUES ('x_api_v2', ?, ?, ?, ?, ?, ?, ?)
  `).run(status, recordsFetched, signalsCreated, estimatedCostUsd, lastError, startedAt, new Date().toISOString());

  return { status, recordsFetched, signalsCreated, estimatedCostUsd, errorMessage: lastError };
}
