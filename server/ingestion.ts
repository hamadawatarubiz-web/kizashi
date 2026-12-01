import type { DatabaseSync } from 'node:sqlite';
import type { EntityCategory, FundingStatus, InvestorTier, SourcePlatform } from '../src/types';
import {
  classifyEntityAndSectors,
  computeSignalScore,
  diffFollowSnapshot,
  evaluateNoiseFilter,
  extractStructuredEntity,
  resolveFundingStatus,
  sanitizeExternalUrl,
} from '../src/lib/signalEngine';
import { syncXApiV2Connector } from './xApiConnector';

let isSyncInProgress = false;

export interface SyncSummary {
  startedAt: string;
  finishedAt: string;
  results: Array<{
    platform: SourcePlatform;
    status: string;
    recordsFetched: number;
    signalsCreated: number;
    estimatedCostUsd: number;
    errorMessage: string | null;
  }>;
}

interface BskyFollowActor {
  did: string;
  handle: string;
  displayName?: string;
  description?: string;
  indexedAt?: string;
}

interface BskyProfile {
  did: string;
  handle: string;
  displayName?: string;
  description?: string;
  followersCount?: number;
  followsCount?: number;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRssItems(xml: string): Array<{
  title: string;
  link: string;
  description: string;
  pubDate: string | null;
  creator: string;
}> {
  const items: Array<{
    title: string;
    link: string;
    description: string;
    pubDate: string | null;
    creator: string;
  }> = [];

  const itemRegex = /<item[\s>][\s\S]*?<\/item>/gi;
  const matches = xml.match(itemRegex) || [];

  for (const block of matches) {
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
    const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
    const descMatch = block.match(/<description>([\s\S]*?)<\/description>/i);
    const pubDateMatch =
      block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) ||
      block.match(/<dc:date>([\s\S]*?)<\/dc:date>/i);
    const creatorMatch =
      block.match(/<note:creatorName>([\s\S]*?)<\/note:creatorName>/i) ||
      block.match(/<dc:creator>([\s\S]*?)<\/dc:creator>/i);

    const title = titleMatch ? decodeXmlEntities(titleMatch[1]) : '';
    const link = linkMatch ? decodeXmlEntities(linkMatch[1]) : '';
    const description = descMatch ? decodeXmlEntities(descMatch[1]) : '';
    const creator = creatorMatch ? decodeXmlEntities(creatorMatch[1]) : '';
    let pubDate: string | null = null;
    if (pubDateMatch) {
      const parsed = Date.parse(decodeXmlEntities(pubDateMatch[1]));
      if (Number.isFinite(parsed)) {
        pubDate = new Date(parsed).toISOString();
      }
    }

    if (title && link) {
      items.push({ title, link, description, pubDate, creator });
    }
  }

  return items;
}

function upsertNormalizedEntityLinks(
  db: DatabaseSync,
  params: {
    candidateId: number;
    canonicalKey: string;
    entityName: string;
    organizationName: string | null;
    founderNames: string[];
    websiteUrl: string | null;
    location: string | null;
    summary: string;
    entityCategory: EntityCategory;
    fundingStatus: FundingStatus;
    platform: SourcePlatform;
    handle: string;
    profileUrl: string;
    followerCount: number | null;
    nowIso: string;
  }
): void {
  let orgId: number | null = null;
  let personId: number | null = null;

  if (params.organizationName) {
    const orgKey = `org:${params.organizationName.toLowerCase().replace(/\s+/g, '')}`;
    db.prepare(`
      INSERT INTO organizations (canonical_key, name, website_url, summary, location, entity_category, funding_status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(canonical_key) DO UPDATE SET
        website_url = COALESCE(excluded.website_url, organizations.website_url),
        location = COALESCE(excluded.location, organizations.location),
        entity_category = excluded.entity_category,
        funding_status = excluded.funding_status,
        updated_at = excluded.updated_at
    `).run(
      orgKey,
      params.organizationName,
      params.websiteUrl,
      params.summary.slice(0, 360),
      params.location,
      params.entityCategory,
      params.fundingStatus,
      params.nowIso,
      params.nowIso
    );
    const orgRow = db.prepare('SELECT id FROM organizations WHERE canonical_key = ?').get(orgKey) as
      | { id: number }
      | undefined;
    orgId = orgRow?.id ?? null;
  }

  if (params.entityCategory === 'founder_candidate' || params.founderNames.length > 0) {
    const pName = params.founderNames[0] || params.entityName;
    const personKey = `person:${pName.toLowerCase().replace(/\s+/g, '')}:${params.platform}`;
    db.prepare(`
      INSERT INTO people (canonical_key, name, organization_id, bio, location, person_category, founder_evidence, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(canonical_key) DO UPDATE SET
        organization_id = COALESCE(excluded.organization_id, people.organization_id),
        bio = excluded.bio,
        updated_at = excluded.updated_at
    `).run(
      personKey,
      pName,
      orgId,
      params.summary.slice(0, 360),
      params.location,
      params.entityCategory,
      params.entityCategory === 'founder_candidate' ? params.summary.slice(0, 180) : null,
      params.nowIso,
      params.nowIso
    );
    const pRow = db.prepare('SELECT id FROM people WHERE canonical_key = ?').get(personKey) as
      | { id: number }
      | undefined;
    personId = pRow?.id ?? null;
  }

  db.prepare(`
    UPDATE candidates SET organization_id = COALESCE(?, organization_id), person_id = COALESCE(?, person_id)
    WHERE id = ?
  `).run(orgId, personId, params.candidateId);

  if (params.handle && params.handle !== 'prtimes.jp') {
    db.prepare(`
      INSERT INTO social_accounts (platform, external_id, handle, profile_url, follower_count, candidate_id, organization_id, person_id, observed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(platform, handle) DO UPDATE SET
        follower_count = COALESCE(excluded.follower_count, social_accounts.follower_count),
        observed_at = excluded.observed_at
    `).run(
      params.platform,
      params.canonicalKey,
      params.handle,
      params.profileUrl,
      params.followerCount,
      params.candidateId,
      orgId,
      personId,
      params.nowIso
    );
  }
}

async function syncBlueskyLiveFollowGraph(db: DatabaseSync): Promise<{
  status: 'success' | 'partial' | 'error';
  recordsFetched: number;
  signalsCreated: number;
  errorMessage: string | null;
}> {
  const startedAt = new Date().toISOString();
  const investors = db
    .prepare(`SELECT * FROM tracked_investors WHERE platform = 'bluesky' AND is_active = 1`)
    .all() as Array<{
    id: number;
    name: string;
    organization: string;
    handle: string;
    baseline_completed_at: string | null;
  }>;

  let recordsFetched = 0;
  let signalsCreated = 0;
  let failedInvestors = 0;
  let lastError: string | null = null;

  const targetActorMap = new Map<string, BskyFollowActor>();
  const pendingEvents: Array<{
    targetDid: string;
    investorId: number;
    investorName: string;
    investorOrg: string;
    isBaseline: boolean;
  }> = [];

  const nowIso = new Date().toISOString();

  for (const inv of investors) {
    try {
      const res = await fetch(
        `https://public.api.bsky.app/xrpc/app.bsky.graph.getFollows?actor=${encodeURIComponent(inv.handle)}&limit=100`,
        {
          headers: { 'User-Agent': 'KizashiIntel/2.0' },
          signal: AbortSignal.timeout(8000),
        }
      );

      if (!res.ok) {
        failedInvestors += 1;
        lastError = `Bluesky getFollows失敗 (${inv.handle}: HTTP ${res.status})`;
        continue;
      }

      const data = (await res.json()) as { follows?: BskyFollowActor[]; cursor?: string };
      const follows = data.follows || [];
      recordsFetched += follows.length;

      const prevRows = db
        .prepare('SELECT target_key FROM follow_snapshots WHERE investor_id = ? AND is_active = 1')
        .all(inv.id) as Array<{ target_key: string }>;

      const isBaselineRun = !inv.baseline_completed_at;
      const fetchCompleted = !data.cursor;
      const fetchedKeys = follows.map((f) => `bsky:${f.did}`);

      const diff = diffFollowSnapshot(
        prevRows.map((r) => r.target_key),
        fetchedKeys,
        { isBaselineRun, fetchCompleted }
      );

      const upsertSnap = db.prepare(`
        INSERT INTO follow_snapshots (investor_id, target_key, first_observed_at, last_observed_at, is_baseline, is_active)
        VALUES (?, ?, ?, ?, ?, 1)
        ON CONFLICT(investor_id, target_key) DO UPDATE SET last_observed_at = excluded.last_observed_at, is_active = 1
      `);

      for (const f of follows) {
        const key = `bsky:${f.did}`;
        upsertSnap.run(inv.id, key, nowIso, nowIso, isBaselineRun ? 1 : 0);
        targetActorMap.set(f.did, f);

        const isNewFollow = !isBaselineRun && diff.newFollows.includes(key);
        if (isBaselineRun || isNewFollow) {
          pendingEvents.push({
            targetDid: f.did,
            investorId: inv.id,
            investorName: inv.name,
            investorOrg: inv.organization,
            isBaseline: isBaselineRun,
          });
        }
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
      failedInvestors += 1;
      lastError = err instanceof Error ? err.message : 'Bluesky通信エラー';
    }
  }

  const targetInvestorCount = new Map<string, number>();
  for (const ev of pendingEvents) {
    targetInvestorCount.set(ev.targetDid, (targetInvestorCount.get(ev.targetDid) || 0) + 1);
  }

  const candidateDids: string[] = [];
  for (const [did, actor] of targetActorMap.entries()) {
    const overlap = targetInvestorCount.get(did) || 0;
    const noiseQuick = evaluateNoiseFilter({
      name: actor.displayName || actor.handle,
      handle: actor.handle,
      description: actor.description || '',
      followerCount: null,
    });
    if (noiseQuick.isNoise) continue;

    const classification = classifyEntityAndSectors({
      name: actor.displayName || actor.handle,
      description: actor.description || '',
      sourcePlatform: 'bluesky',
    });

    // Keep eligible startups/founders OR multi-investor accounts (which stay cleanly classified as individual/unclassified for audit, NOT forced into startup!)
    if (classification.isInvestmentEligible || overlap >= 2) {
      candidateDids.push(did);
    }
  }

  const enrichedProfiles = new Map<string, BskyProfile>();
  const batchList = candidateDids.slice(0, 75);
  for (let i = 0; i < batchList.length; i += 25) {
    const chunk = batchList.slice(i, i + 25);
    const qs = chunk.map((d) => `actors=${encodeURIComponent(d)}`).join('&');
    try {
      const profRes = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.actor.getProfiles?${qs}`, {
        headers: { 'User-Agent': 'KizashiIntel/2.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (profRes.ok) {
        const profJson = (await profRes.json()) as { profiles?: BskyProfile[] };
        for (const p of profJson.profiles || []) {
          enrichedProfiles.set(p.did, p);
        }
      }
    } catch {
      // Non-fatal
    }
  }

  const candidateIdByDid = new Map<string, number>();

  for (const did of batchList) {
    const actor = targetActorMap.get(did);
    if (!actor) continue;
    const enriched = enrichedProfiles.get(did);
    const rawDisplayName = (enriched?.displayName || actor.displayName || actor.handle).trim();
    const description = (enriched?.description || actor.description || '').replace(/\s+/g, ' ').trim();
    const followerCount = typeof enriched?.followersCount === 'number' ? enriched.followersCount : null;

    const noise = evaluateNoiseFilter({
      name: rawDisplayName,
      handle: actor.handle,
      description,
      followerCount,
    });
    if (noise.isNoise) continue;

    const isTrackedSelf = investors.some((inv) => inv.handle.toLowerCase() === actor.handle.toLowerCase());
    if (isTrackedSelf) continue;

    const extracted = extractStructuredEntity({
      rawTitle: rawDisplayName,
      rawDescription: description,
      sourcePlatform: 'bluesky',
    });

    const classification = classifyEntityAndSectors({
      name: rawDisplayName,
      description,
      sourcePlatform: 'bluesky',
      followerCount,
    });

    const fundingStatus = resolveFundingStatus({
      isFundingAnnounced: extracted.isFundingAnnouncement,
      isProductAnnounced: extracted.isProductOrLaunchAnnouncement,
      isFoundingSignal: classification.entityCategory === 'founder_candidate',
      hasEntityMatchForPrCheck: Boolean(extracted.organizationName),
    });

    const canonicalKey = `bsky:${did}`;
    const profileUrl = sanitizeExternalUrl(`https://bsky.app/profile/${actor.handle}`);
    const existing = db
      .prepare('SELECT id FROM candidates WHERE canonical_key = ?')
      .get(canonicalKey) as { id: number } | undefined;

    let candidateId: number;
    if (existing) {
      candidateId = existing.id;
      db.prepare(
        `UPDATE candidates
         SET name = ?, organization_name = COALESCE(?, organization_name),
             founder_names_json = ?, website_url = COALESCE(?, website_url),
             location = COALESCE(?, location), handle = ?,
             entity_type = ?, entity_category = ?, funding_status = ?,
             summary = ?, sectors_json = ?, follower_count = ?,
             classification_rationale = ?, last_observed_at = ?
         WHERE id = ?`
      ).run(
        extracted.entityName,
        extracted.organizationName,
        JSON.stringify(extracted.founderNames),
        extracted.websiteUrl,
        extracted.location,
        `@${actor.handle}`,
        classification.entityCategory,
        classification.entityCategory,
        fundingStatus,
        description.slice(0, 420) || '公開プロフィールに詳細記載なし（一次確認が必要）',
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
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'bluesky', ?, 'live_api', ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          canonicalKey,
          extracted.entityName,
          extracted.organizationName,
          JSON.stringify(extracted.founderNames),
          extracted.websiteUrl,
          extracted.location,
          `@${actor.handle}`,
          classification.entityCategory,
          classification.entityCategory,
          profileUrl,
          description.slice(0, 420) || '公開プロフィールに詳細記載なし（一次確認が必要）',
          JSON.stringify(classification.sectors),
          followerCount,
          fundingStatus,
          classification.rationale,
          nowIso,
          nowIso
        );
      candidateId = Number(inserted.lastInsertRowid);
    }

    upsertNormalizedEntityLinks(db, {
      candidateId,
      canonicalKey,
      entityName: extracted.entityName,
      organizationName: extracted.organizationName,
      founderNames: extracted.founderNames,
      websiteUrl: extracted.websiteUrl,
      location: extracted.location,
      summary: description,
      entityCategory: classification.entityCategory,
      fundingStatus,
      platform: 'bluesky',
      handle: `@${actor.handle}`,
      profileUrl,
      followerCount,
      nowIso,
    });

    candidateIdByDid.set(did, candidateId);
  }

  const insertSignal = db.prepare(`
    INSERT OR IGNORE INTO signal_events (
      candidate_id, investor_id, source_platform, event_type, is_baseline,
      observed_at, source_published_at, evidence_text, evidence_url, dedup_key
    ) VALUES (?, ?, 'bluesky', ?, ?, ?, NULL, ?, ?, ?)
  `);

  for (const ev of pendingEvents) {
    const candidateId = candidateIdByDid.get(ev.targetDid);
    if (!candidateId) continue;
    const actor = targetActorMap.get(ev.targetDid);
    if (!actor) continue;

    const eventType = ev.isBaseline ? 'baseline_follow' : 'new_follow';
    const dedupKey = `bsky:${ev.investorId}:${ev.targetDid}:${eventType}`;
    const profileUrl = sanitizeExternalUrl(`https://bsky.app/profile/${actor.handle}`);

    db.prepare(`
      INSERT OR IGNORE INTO observations (candidate_id, source_platform, raw_type, source_url, title, raw_excerpt, author_handle, event_at, observed_at, dedup_key)
      VALUES (?, 'bluesky', ?, ?, ?, ?, ?, NULL, ?, ?)
    `).run(
      candidateId,
      eventType,
      profileUrl,
      `${ev.investorName} -> @${actor.handle}`,
      (actor.description || '').slice(0, 260),
      actor.handle,
      nowIso,
      dedupKey
    );

    const res = insertSignal.run(
      candidateId,
      ev.investorId,
      eventType,
      ev.isBaseline ? 1 : 0,
      nowIso,
      ev.isBaseline
        ? `${ev.investorName}（${ev.investorOrg}）の初回ベースライン観測でフォロー関係を確認（Bluesky補助ソース）`
        : `${ev.investorName}（${ev.investorOrg}）が新規フォローしたことを差分検知（Bluesky補助ソース）`,
      profileUrl,
      dedupKey
    );
    if (Number(res.changes) > 0) signalsCreated += 1;
  }

  const status = failedInvestors === 0 ? 'success' : failedInvestors < investors.length ? 'partial' : 'error';
  db.prepare(`
    INSERT INTO ingestion_runs (source_platform, status, records_fetched, signals_created, estimated_cost_usd, error_message, started_at, finished_at)
    VALUES ('bluesky', ?, ?, ?, 0, ?, ?, ?)
  `).run(status, recordsFetched, signalsCreated, lastError, startedAt, new Date().toISOString());

  return { status, recordsFetched, signalsCreated, errorMessage: lastError };
}

async function syncNoteFounderRss(db: DatabaseSync): Promise<{
  status: 'success' | 'partial' | 'error';
  recordsFetched: number;
  signalsCreated: number;
  errorMessage: string | null;
}> {
  const startedAt = new Date().toISOString();
  const hashtags = ['スタートアップ', '資金調達', '起業'];
  let recordsFetched = 0;
  let signalsCreated = 0;
  let errors = 0;
  let lastError: string | null = null;
  const nowIso = new Date().toISOString();

  for (const tag of hashtags) {
    try {
      const res = await fetch(`https://note.com/hashtag/${encodeURIComponent(tag)}/rss`, {
        headers: { 'User-Agent': 'KizashiIntel/2.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        errors += 1;
        lastError = `note.com RSS取得失敗 (#${tag}: HTTP ${res.status})`;
        continue;
      }
      const xml = await res.text();
      const items = parseRssItems(xml);
      recordsFetched += items.length;

      for (const item of items.slice(0, 12)) {
        const cleanUrl = sanitizeExternalUrl(item.link);
        if (!cleanUrl) continue;

        const handleMatch = cleanUrl.match(/note\.com\/([a-zA-Z0-9_-]+)/);
        const authorHandle = handleMatch
          ? handleMatch[1]
          : `note-${Buffer.from(cleanUrl).toString('hex').slice(0, 8)}`;
        const authorLabel = item.creator || authorHandle;

        const noise = evaluateNoiseFilter({
          name: `${item.title} ${authorLabel}`,
          handle: authorHandle,
          description: item.description,
          followerCount: null,
        });
        if (noise.isNoise) continue;

        const extracted = extractStructuredEntity({
          rawTitle: item.title,
          rawDescription: item.description,
          authorLabel,
          sourcePlatform: 'note',
        });

        // P0-2 / P0-3: Do NOT turn advice, job-change, or non-founding blog articles into startup candidates!
        if (extracted.isNonStartupArticle) continue;

        const classification = classifyEntityAndSectors({
          name: extracted.entityName,
          description: `${item.title} ${item.description}`,
          sourcePlatform: 'note',
          isNonStartupArticle: extracted.isNonStartupArticle,
        });
        if (!classification.isInvestmentEligible) continue;

        const fundingStatus = resolveFundingStatus({
          isFundingAnnounced: extracted.isFundingAnnouncement,
          isProductAnnounced: extracted.isProductOrLaunchAnnouncement,
          isFoundingSignal: classification.entityCategory === 'founder_candidate',
          hasEntityMatchForPrCheck: Boolean(extracted.organizationName),
        });

        const canonicalKey = `note:${authorHandle}`;
        const existing = db
          .prepare('SELECT id FROM candidates WHERE canonical_key = ?')
          .get(canonicalKey) as { id: number } | undefined;

        const cleanSummary = (item.description || item.title).replace(/\s*続きをみる\s*$/u, '').slice(0, 380);

        let candidateId: number;
        if (existing) {
          candidateId = existing.id;
          db.prepare(
            `UPDATE candidates
             SET name = ?, organization_name = COALESCE(?, organization_name),
                 founder_names_json = ?, website_url = COALESCE(?, website_url),
                 entity_type = ?, entity_category = ?, funding_status = ?,
                 classification_rationale = ?, last_observed_at = ?
             WHERE id = ?`
          ).run(
            extracted.entityName,
            extracted.organizationName,
            JSON.stringify(extracted.founderNames),
            extracted.websiteUrl,
            classification.entityCategory,
            classification.entityCategory,
            fundingStatus,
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
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'note', ?, 'live_api', ?, ?, NULL, ?, ?, ?, ?)`
            )
            .run(
              canonicalKey,
              extracted.entityName,
              extracted.organizationName,
              JSON.stringify(extracted.founderNames),
              extracted.websiteUrl,
              extracted.location,
              `note/@${authorHandle}`,
              classification.entityCategory,
              classification.entityCategory,
              cleanUrl,
              cleanSummary,
              JSON.stringify(classification.sectors),
              fundingStatus,
              classification.rationale,
              nowIso,
              nowIso
            );
          candidateId = Number(inserted.lastInsertRowid);
        }

        upsertNormalizedEntityLinks(db, {
          candidateId,
          canonicalKey,
          entityName: extracted.entityName,
          organizationName: extracted.organizationName,
          founderNames: extracted.founderNames,
          websiteUrl: extracted.websiteUrl,
          location: extracted.location,
          summary: cleanSummary,
          entityCategory: classification.entityCategory,
          fundingStatus,
          platform: 'note',
          handle: `note/@${authorHandle}`,
          profileUrl: cleanUrl,
          followerCount: null,
          nowIso,
        });

        // Article is stored strictly as Observation + Evidence!
        const dedupKey = `note:${cleanUrl}`;
        db.prepare(`
          INSERT OR IGNORE INTO observations (candidate_id, source_platform, raw_type, source_url, title, raw_excerpt, author_handle, event_at, observed_at, dedup_key)
          VALUES (?, 'note', 'founder_article', ?, ?, ?, ?, ?, ?, ?)
        `).run(candidateId, cleanUrl, item.title.slice(0, 140), cleanSummary.slice(0, 260), authorHandle, item.pubDate, nowIso, dedupKey);

        const evRes = db
          .prepare(
            `INSERT OR IGNORE INTO signal_events (
              candidate_id, investor_id, source_platform, event_type, is_baseline,
              observed_at, source_published_at, evidence_text, evidence_url, dedup_key
            ) VALUES (?, NULL, 'note', 'founder_note', 0, ?, ?, ?, ?, ?)`
          )
          .run(
            candidateId,
            nowIso,
            item.pubDate,
            `note #${tag} 起業家一次発信を根拠として紐づけ: 「${item.title.slice(0, 90)}」`,
            cleanUrl,
            dedupKey
          );
        if (Number(evRes.changes) > 0) signalsCreated += 1;
      }
    } catch (err) {
      errors += 1;
      lastError = err instanceof Error ? err.message : 'note.com RSS通信エラー';
    }
  }

  const status = errors === 0 ? 'success' : errors < hashtags.length ? 'partial' : 'error';
  db.prepare(`
    INSERT INTO ingestion_runs (source_platform, status, records_fetched, signals_created, estimated_cost_usd, error_message, started_at, finished_at)
    VALUES ('note', ?, ?, ?, 0, ?, ?, ?)
  `).run(status, recordsFetched, signalsCreated, lastError, startedAt, new Date().toISOString());

  return { status, recordsFetched, signalsCreated, errorMessage: lastError };
}

async function syncPrTimesVerificationFeed(db: DatabaseSync): Promise<{
  status: 'success' | 'error';
  recordsFetched: number;
  signalsCreated: number;
  errorMessage: string | null;
}> {
  const startedAt = new Date().toISOString();
  const nowIso = new Date().toISOString();
  try {
    const res = await fetch('https://prtimes.jp/index.rdf', {
      headers: { 'User-Agent': 'KizashiIntel/2.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const msg = `PR TIMES RDF取得失敗 (HTTP ${res.status})`;
      db.prepare(`
        INSERT INTO ingestion_runs (source_platform, status, records_fetched, signals_created, estimated_cost_usd, error_message, started_at, finished_at)
        VALUES ('prtimes', 'error', 0, 0, 0, ?, ?, ?)
      `).run(msg, startedAt, new Date().toISOString());
      return { status: 'error', recordsFetched: 0, signalsCreated: 0, errorMessage: msg };
    }

    const xml = await res.text();
    const items = parseRssItems(xml);
    let signalsCreated = 0;

    // Cross-check existing candidates against funding/product announcements
    const existingCandidates = db
      .prepare('SELECT id, name, organization_name, first_observed_at FROM candidates WHERE is_excluded = 0')
      .all() as Array<{
      id: number;
      name: string;
      organization_name: string | null;
      first_observed_at: string;
    }>;

    for (const item of items) {
      const cleanUrl = sanitizeExternalUrl(item.link);
      if (!cleanUrl) continue;
      const combined = `${item.title} ${item.description}`;

      const extracted = extractStructuredEntity({
        rawTitle: item.title,
        rawDescription: item.description,
        sourcePlatform: 'prtimes',
      });

      // Match existing candidates to verify Funding Events & genuine lead detection
      for (const c of existingCandidates) {
        const matchKey = (c.organization_name || c.name).trim();
        if (matchKey.length >= 3 && combined.includes(matchKey)) {
          const announcedIso = item.pubDate || nowIso;
          const nextFundingStatus = resolveFundingStatus({
            isFundingAnnounced: extracted.isFundingAnnouncement,
            isProductAnnounced: extracted.isProductOrLaunchAnnouncement,
            isFoundingSignal: false,
            hasEntityMatchForPrCheck: true,
            firstSignalAt: c.first_observed_at,
            fundingAnnouncedAt: announcedIso,
          });
          db.prepare(
            'UPDATE candidates SET pr_announced = 1, pr_reference_url = ?, funding_status = ? WHERE id = ?'
          ).run(cleanUrl, nextFundingStatus, c.id);

          if (extracted.isFundingAnnouncement) {
            const isLead = Date.parse(c.first_observed_at) < Date.parse(announcedIso) - 3600 * 1000;
            const leadDays = isLead
              ? Math.max(1, Math.round((Date.parse(announcedIso) - Date.parse(c.first_observed_at)) / 86400000))
              : null;
            db.prepare(`
              INSERT OR IGNORE INTO funding_events (candidate_id, round_name, announced_at, source_url, is_lead_detected, first_signal_at, lead_days)
              VALUES (?, ?, ?, ?, ?, ?, ?)
            `).run(c.id, '資金調達発表（PR TIMES）', announcedIso, cleanUrl, isLead ? 1 : 0, c.first_observed_at, leadDays);
          }
        }
      }

      // Only ingest genuinely eligible startups (funding/launch releases) with CLEAN extracted company name!
      if (extracted.isNonStartupArticle) continue;
      const isStartupAnnouncement =
        extracted.isFundingAnnouncement ||
        (extracted.isProductOrLaunchAnnouncement && /スタートアップ|AIエージェント|SaaS|シード|Microsoft for Startups/i.test(combined));
      if (!isStartupAnnouncement) continue;

      const classification = classifyEntityAndSectors({
        name: extracted.entityName,
        description: `${item.title} ${item.description}`,
        sourcePlatform: 'prtimes',
        isNonStartupArticle: extracted.isNonStartupArticle,
      });
      if (!classification.isInvestmentEligible) continue;

      const orgCanonical = `pr_org:${(extracted.organizationName || extracted.entityName).toLowerCase().replace(/\s+/g, '').slice(0, 64)}`;
      const existing = db
        .prepare('SELECT id, first_observed_at FROM candidates WHERE canonical_key = ?')
        .get(orgCanonical) as { id: number; first_observed_at: string } | undefined;

      const fundingStatus = resolveFundingStatus({
        isFundingAnnounced: extracted.isFundingAnnouncement,
        isProductAnnounced: extracted.isProductOrLaunchAnnouncement,
        isFoundingSignal: false,
        hasEntityMatchForPrCheck: true,
        firstSignalAt: existing?.first_observed_at || null,
        fundingAnnouncedAt: item.pubDate || nowIso,
      });

      const summary = (item.description || item.title).slice(0, 380);
      let candidateId: number;
      if (existing) {
        candidateId = existing.id;
        db.prepare(
          `UPDATE candidates SET funding_status = ?, pr_announced = 1, pr_reference_url = ?, last_observed_at = ? WHERE id = ?`
        ).run(fundingStatus, cleanUrl, nowIso, candidateId);
      } else {
        const inserted = db
          .prepare(
            `INSERT INTO candidates (
              canonical_key, name, organization_name, founder_names_json, website_url, location,
              handle, entity_type, entity_category, source_platform, source_url, data_origin,
              summary, sectors_json, follower_count, pr_announced, pr_reference_url,
              funding_status, classification_rationale, first_observed_at, last_observed_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'prtimes.jp', ?, ?, 'prtimes', ?, 'live_api', ?, ?, NULL, 1, ?, ?, ?, ?, ?)`
          )
          .run(
            orgCanonical,
            extracted.entityName,
            extracted.organizationName || extracted.entityName,
            JSON.stringify(extracted.founderNames),
            extracted.websiteUrl,
            extracted.location,
            classification.entityCategory,
            classification.entityCategory,
            cleanUrl,
            summary,
            JSON.stringify(classification.sectors),
            cleanUrl,
            fundingStatus,
            classification.rationale,
            nowIso,
            nowIso
          );
        candidateId = Number(inserted.lastInsertRowid);
      }

      upsertNormalizedEntityLinks(db, {
        candidateId,
        canonicalKey: orgCanonical,
        entityName: extracted.entityName,
        organizationName: extracted.organizationName || extracted.entityName,
        founderNames: extracted.founderNames,
        websiteUrl: extracted.websiteUrl,
        location: extracted.location,
        summary,
        entityCategory: classification.entityCategory,
        fundingStatus,
        platform: 'prtimes',
        handle: 'prtimes.jp',
        profileUrl: cleanUrl,
        followerCount: null,
        nowIso,
      });

      const dedupKey = `prtimes:${cleanUrl}`;
      db.prepare(`
        INSERT OR IGNORE INTO observations (candidate_id, source_platform, raw_type, source_url, title, raw_excerpt, author_handle, event_at, observed_at, dedup_key)
        VALUES (?, 'prtimes', ?, ?, ?, ?, NULL, ?, ?, ?)
      `).run(
        candidateId,
        extracted.isFundingAnnouncement ? 'funding_release' : 'product_release',
        cleanUrl,
        item.title.slice(0, 140),
        summary.slice(0, 260),
        item.pubDate,
        nowIso,
        dedupKey
      );

      if (extracted.isFundingAnnouncement) {
        db.prepare(`
          INSERT OR IGNORE INTO funding_events (candidate_id, round_name, announced_at, source_url, is_lead_detected, first_signal_at, lead_days)
          VALUES (?, '資金調達発表（PR TIMES）', ?, ?, 0, NULL, NULL)
        `).run(candidateId, item.pubDate || nowIso, cleanUrl);
      }

      const evRes = db
        .prepare(
          `INSERT OR IGNORE INTO signal_events (
            candidate_id, investor_id, source_platform, event_type, is_baseline,
            observed_at, source_published_at, evidence_text, evidence_url, dedup_key
          ) VALUES (?, NULL, 'prtimes', ?, 0, ?, ?, ?, ?, ?)`
        )
        .run(
          candidateId,
          extracted.isFundingAnnouncement ? 'funding_release' : 'pr_release',
          nowIso,
          item.pubDate,
          `PR TIMES 公式リリース: 「${item.title.slice(0, 95)}」`,
          cleanUrl,
          dedupKey
        );
      if (Number(evRes.changes) > 0) signalsCreated += 1;
    }

    db.prepare(`
      INSERT INTO ingestion_runs (source_platform, status, records_fetched, signals_created, estimated_cost_usd, error_message, started_at, finished_at)
      VALUES ('prtimes', 'success', ?, ?, 0, NULL, ?, ?)
    `).run(items.length, signalsCreated, startedAt, new Date().toISOString());

    return { status: 'success', recordsFetched: items.length, signalsCreated, errorMessage: null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'PR TIMES通信エラー';
    db.prepare(`
      INSERT INTO ingestion_runs (source_platform, status, records_fetched, signals_created, estimated_cost_usd, error_message, started_at, finished_at)
      VALUES ('prtimes', 'error', 0, 0, 0, ?, ?, ?)
    `).run(msg, startedAt, new Date().toISOString());
    return { status: 'error', recordsFetched: 0, signalsCreated: 0, errorMessage: msg };
  }
}

/**
 * Cleans and reclassifies legacy candidates in SQLite using the strict P0-2/P0-3/P0-4 entity model
 * so existing article headlines and general individuals are properly separated and never shown as startups.
 */
export function reclassifyExistingCandidates(db: DatabaseSync): void {
  const rows = db
    .prepare(
      `SELECT id, canonical_key, name, handle, source_platform, source_url, summary, follower_count, pr_announced, first_observed_at, last_observed_at
       FROM candidates`
    )
    .all() as Array<{
    id: number;
    canonical_key: string;
    name: string;
    handle: string;
    source_platform: SourcePlatform;
    source_url: string;
    summary: string;
    follower_count: number | null;
    pr_announced: number;
    first_observed_at: string;
    last_observed_at: string;
  }>;

  const nowIso = new Date().toISOString();

  for (const row of rows) {
    const noise = evaluateNoiseFilter({
      name: row.name,
      handle: row.handle,
      description: row.summary,
      followerCount: row.follower_count,
      sourcePlatform: row.source_platform,
    });

    const authorPart =
      row.source_platform === 'note' && row.name.includes(' — ') ? row.name.split(' — ')[0].trim() : undefined;
    const rawTitlePart =
      row.source_platform === 'note' && row.name.includes(' — ')
        ? row.name.split(' — ').slice(1).join(' — ').trim()
        : row.name;

    const extracted = extractStructuredEntity({
      rawTitle: rawTitlePart,
      rawDescription: row.summary,
      authorLabel: authorPart,
      sourcePlatform: row.source_platform,
    });

    const classification = classifyEntityAndSectors({
      name: extracted.entityName,
      description: row.summary,
      sourcePlatform: row.source_platform,
      followerCount: row.follower_count,
      isNonStartupArticle: extracted.isNonStartupArticle || noise.isNoise,
    });

    const fundingStatus = resolveFundingStatus({
      isFundingAnnounced: extracted.isFundingAnnouncement,
      isProductAnnounced: extracted.isProductOrLaunchAnnouncement || (row.pr_announced === 1 && !extracted.isFundingAnnouncement),
      isFoundingSignal: classification.entityCategory === 'founder_candidate',
      hasEntityMatchForPrCheck: Boolean(extracted.organizationName) || row.source_platform === 'prtimes',
    });

    const shouldExclude = noise.isNoise || extracted.isNonStartupArticle;
    const exclusionReason = noise.reason || extracted.rejectionReason || null;

    db.prepare(`
      UPDATE candidates
      SET name = ?,
          organization_name = ?,
          founder_names_json = ?,
          website_url = COALESCE(?, website_url),
          location = COALESCE(?, location),
          entity_type = ?,
          entity_category = ?,
          funding_status = ?,
          sectors_json = ?,
          classification_rationale = ?,
          is_excluded = CASE WHEN exclusion_reason = '管理者QCにより除外設定' THEN 1 ELSE ? END,
          exclusion_reason = CASE WHEN exclusion_reason = '管理者QCにより除外設定' THEN exclusion_reason ELSE ? END
      WHERE id = ?
    `).run(
      extracted.entityName,
      extracted.organizationName,
      JSON.stringify(extracted.founderNames),
      extracted.websiteUrl,
      extracted.location,
      classification.entityCategory,
      classification.entityCategory,
      fundingStatus,
      JSON.stringify(classification.sectors),
      classification.rationale,
      shouldExclude ? 1 : 0,
      exclusionReason,
      row.id
    );

    upsertNormalizedEntityLinks(db, {
      candidateId: row.id,
      canonicalKey: row.canonical_key,
      entityName: extracted.entityName,
      organizationName: extracted.organizationName,
      founderNames: extracted.founderNames,
      websiteUrl: extracted.websiteUrl,
      location: extracted.location,
      summary: row.summary,
      entityCategory: classification.entityCategory,
      fundingStatus,
      platform: row.source_platform,
      handle: row.handle,
      profileUrl: row.source_url,
      followerCount: row.follower_count,
      nowIso,
    });
  }
}

export function recomputeAllCandidateScores(db: DatabaseSync): void {
  const candidates = db
    .prepare(
      `SELECT id, name, summary, source_platform, entity_category, funding_status,
              sectors_json, follower_count, website_url, founder_names_json, location, last_observed_at
       FROM candidates`
    )
    .all() as Array<{
    id: number;
    name: string;
    summary: string;
    source_platform: SourcePlatform;
    entity_category: EntityCategory;
    funding_status: FundingStatus;
    sectors_json: string;
    follower_count: number | null;
    website_url: string | null;
    founder_names_json: string;
    location: string | null;
    last_observed_at: string;
  }>;

  const selectEvents = db.prepare(`
    SELECT se.investor_id, se.event_type, se.is_baseline, se.observed_at, se.source_published_at,
           se.source_platform, ti.tier, ti.organization
    FROM signal_events se
    LEFT JOIN tracked_investors ti ON ti.id = se.investor_id
    WHERE se.candidate_id = ?
  `);

  const updateCandidate = db.prepare(`
    UPDATE candidates
    SET signal_score = ?,
        signal_strength = ?,
        info_confidence = ?,
        freshness_score = ?,
        unique_investor_count = ?,
        independent_org_count = ?,
        delta_follow_count = ?,
        baseline_follow_count = ?,
        score_breakdown_json = ?,
        confidence_level = ?,
        uncertainty_note = ?
    WHERE id = ?
  `);

  const nowIso = new Date().toISOString();

  for (const c of candidates) {
    const events = selectEvents.all(c.id) as Array<{
      investor_id: number | null;
      event_type: string;
      is_baseline: number;
      observed_at: string;
      source_published_at: string | null;
      source_platform: SourcePlatform;
      tier: InvestorTier | null;
      organization: string | null;
    }>;

    const investorSignals: Array<{
      investorId: number;
      organization: string;
      tier: InvestorTier;
      isDelta: boolean;
      platform: SourcePlatform;
    }> = [];
    let contentSignalCount = 0;
    let latestIso = c.last_observed_at;

    for (const ev of events) {
      if (ev.investor_id && ev.tier) {
        investorSignals.push({
          investorId: ev.investor_id,
          organization: ev.organization || '独立系',
          tier: ev.tier,
          isDelta: ev.event_type === 'new_follow',
          platform: ev.source_platform,
        });
      } else if (ev.event_type !== 'unfollow') {
        contentSignalCount += 1;
      }

      const evTime = ev.source_published_at || ev.observed_at;
      if (evTime && evTime > latestIso) latestIso = evTime;
    }

    const sectors = JSON.parse(c.sectors_json || '[]') as string[];
    const founderNames = JSON.parse(c.founder_names_json || '[]') as string[];

    const scored = computeSignalScore({
      investorSignals,
      contentSignalCount,
      followerCount: c.follower_count,
      fundingStatus: c.funding_status || 'funding_unknown',
      hasOfficialWebsite: Boolean(c.website_url),
      hasFounderInfo: founderNames.length > 0 || c.entity_category === 'founder_candidate',
      entityCategory: c.entity_category || 'unclassified',
      sectors,
      location: c.location,
      summary: c.summary,
      name: c.name,
      latestObservedIso: latestIso,
      nowIso,
      startupRelevance: c.entity_category === 'startup' || c.entity_category === 'founder_candidate' ? 80 : 25,
    });

    updateCandidate.run(
      scored.breakdown.signalStrength ?? 0,
      scored.breakdown.signalStrength,
      scored.breakdown.infoConfidence,
      scored.breakdown.freshnessScore,
      scored.breakdown.uniqueInvestorCount,
      scored.breakdown.independentOrgCount,
      scored.breakdown.deltaFollowCount,
      scored.breakdown.baselineFollowCount,
      JSON.stringify(scored.breakdown),
      scored.confidenceLevel,
      scored.uncertaintyNote,
      c.id
    );
  }
}

export async function runLiveIngestion(db: DatabaseSync): Promise<SyncSummary> {
  if (isSyncInProgress) {
    const now = new Date().toISOString();
    return {
      startedAt: now,
      finishedAt: now,
      results: [
        {
          platform: 'bluesky',
          status: 'skipped',
          recordsFetched: 0,
          signalsCreated: 0,
          estimatedCostUsd: 0,
          errorMessage: '別の同期処理が進行中です。完了後に再実行してください。',
        },
      ],
    };
  }

  isSyncInProgress = true;
  const startedAt = new Date().toISOString();
  try {
    const [bsky, note, prtimes, xapi] = await Promise.all([
      syncBlueskyLiveFollowGraph(db),
      syncNoteFounderRss(db),
      syncPrTimesVerificationFeed(db),
      syncXApiV2Connector(db),
    ]);

    reclassifyExistingCandidates(db);
    recomputeAllCandidateScores(db);

    return {
      startedAt,
      finishedAt: new Date().toISOString(),
      results: [
        { platform: 'x_api_v2', ...xapi },
        { platform: 'bluesky', ...bsky, estimatedCostUsd: 0 },
        { platform: 'note', ...note, estimatedCostUsd: 0 },
        { platform: 'prtimes', ...prtimes, estimatedCostUsd: 0 },
      ],
    };
  } finally {
    isSyncInProgress = false;
  }
}
