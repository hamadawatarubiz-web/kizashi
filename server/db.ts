import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth';

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  const dbPath = process.env.DATABASE_PATH
    ? path.resolve(process.env.DATABASE_PATH)
    : path.resolve(process.cwd(), 'data', 'kizashi.sqlite');

  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  runMigrations(db);
  seedInitialData(db);

  dbInstance = db;
  return db;
}

function addColumnIfMissing(db: DatabaseSync, table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const hasV1 = db.prepare('SELECT version FROM schema_migrations WHERE version = ?').get('001_initial');
  if (!hasV1) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        name TEXT NOT NULL,
        organization TEXT NOT NULL DEFAULT '',
        role TEXT NOT NULL DEFAULT 'investor',
        plan_tier TEXT NOT NULL DEFAULT 'seed_pro',
        onboarding_completed INTEGER NOT NULL DEFAULT 0,
        focus_sectors_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        token_hash TEXT NOT NULL UNIQUE,
        user_id INTEGER NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS tracked_investors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        organization TEXT NOT NULL,
        role_title TEXT NOT NULL,
        tier TEXT NOT NULL,
        platform TEXT NOT NULL,
        handle TEXT NOT NULL,
        external_id TEXT,
        profile_url TEXT NOT NULL,
        focus_sectors_json TEXT NOT NULL DEFAULT '[]',
        is_active INTEGER NOT NULL DEFAULT 1,
        baseline_completed_at TEXT,
        last_synced_at TEXT,
        UNIQUE(platform, handle)
      );

      CREATE TABLE IF NOT EXISTS follow_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        investor_id INTEGER NOT NULL,
        target_key TEXT NOT NULL,
        first_observed_at TEXT NOT NULL,
        last_observed_at TEXT NOT NULL,
        is_baseline INTEGER NOT NULL DEFAULT 1,
        is_active INTEGER NOT NULL DEFAULT 1,
        UNIQUE(investor_id, target_key),
        FOREIGN KEY (investor_id) REFERENCES tracked_investors(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS candidates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        canonical_key TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        handle TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        source_platform TEXT NOT NULL,
        source_url TEXT NOT NULL,
        data_origin TEXT NOT NULL DEFAULT 'live_api',
        summary TEXT NOT NULL DEFAULT '',
        sectors_json TEXT NOT NULL DEFAULT '[]',
        follower_count INTEGER,
        pr_announced INTEGER NOT NULL DEFAULT 0,
        pr_reference_url TEXT,
        signal_score INTEGER NOT NULL DEFAULT 0,
        score_breakdown_json TEXT NOT NULL DEFAULT '{}',
        confidence_level TEXT NOT NULL DEFAULT 'low',
        uncertainty_note TEXT NOT NULL DEFAULT '',
        first_observed_at TEXT NOT NULL,
        last_observed_at TEXT NOT NULL,
        is_excluded INTEGER NOT NULL DEFAULT 0,
        exclusion_reason TEXT
      );

      CREATE TABLE IF NOT EXISTS signal_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        candidate_id INTEGER NOT NULL,
        investor_id INTEGER,
        source_platform TEXT NOT NULL,
        event_type TEXT NOT NULL,
        is_baseline INTEGER NOT NULL DEFAULT 0,
        observed_at TEXT NOT NULL,
        source_published_at TEXT,
        evidence_text TEXT NOT NULL,
        evidence_url TEXT NOT NULL,
        dedup_key TEXT NOT NULL UNIQUE,
        FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
        FOREIGN KEY (investor_id) REFERENCES tracked_investors(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS pipeline_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        candidate_id INTEGER NOT NULL,
        stage TEXT NOT NULL DEFAULT 'to_research',
        memo TEXT NOT NULL DEFAULT '',
        next_action TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL,
        UNIQUE(user_id, candidate_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS ingestion_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_platform TEXT NOT NULL,
        status TEXT NOT NULL,
        records_fetched INTEGER NOT NULL DEFAULT 0,
        signals_created INTEGER NOT NULL DEFAULT 0,
        estimated_cost_usd REAL NOT NULL DEFAULT 0,
        error_message TEXT,
        started_at TEXT NOT NULL,
        finished_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS compliance_deletions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        platform TEXT NOT NULL,
        target_handle TEXT NOT NULL,
        reason TEXT NOT NULL,
        requested_by TEXT NOT NULL,
        purged_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS inquiries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        organization TEXT NOT NULL,
        category TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_candidates_score ON candidates(is_excluded, signal_score DESC);
      CREATE INDEX IF NOT EXISTS idx_signal_events_candidate ON signal_events(candidate_id);
      CREATE INDEX IF NOT EXISTS idx_pipeline_user ON pipeline_items(user_id, updated_at DESC);
    `);

    db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
      '001_initial',
      new Date().toISOString()
    );
  }

  // 002_entity_model: Separated domain tables (Organizations, People, Social Accounts, Observations, Funding Events, Saved Searches, Views, Audit Logs)
  const hasV2 = db.prepare('SELECT version FROM schema_migrations WHERE version = ?').get('002_entity_model');
  if (!hasV2) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS organizations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        canonical_key TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        website_url TEXT,
        summary TEXT NOT NULL DEFAULT '',
        location TEXT,
        entity_category TEXT NOT NULL DEFAULT 'unclassified',
        funding_status TEXT NOT NULL DEFAULT 'funding_unknown',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS people (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        canonical_key TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        role_title TEXT,
        organization_id INTEGER,
        bio TEXT NOT NULL DEFAULT '',
        location TEXT,
        person_category TEXT NOT NULL DEFAULT 'individual',
        founder_evidence TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS social_accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        platform TEXT NOT NULL,
        external_id TEXT,
        handle TEXT NOT NULL,
        profile_url TEXT NOT NULL,
        follower_count INTEGER,
        candidate_id INTEGER,
        organization_id INTEGER,
        person_id INTEGER,
        observed_at TEXT NOT NULL,
        UNIQUE(platform, handle),
        FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
        FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE SET NULL,
        FOREIGN KEY (person_id) REFERENCES people(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS observations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        candidate_id INTEGER,
        source_platform TEXT NOT NULL,
        raw_type TEXT NOT NULL,
        source_url TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        raw_excerpt TEXT NOT NULL DEFAULT '',
        author_handle TEXT,
        event_at TEXT,
        observed_at TEXT NOT NULL,
        dedup_key TEXT NOT NULL UNIQUE,
        FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS funding_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        organization_id INTEGER,
        candidate_id INTEGER NOT NULL,
        round_name TEXT NOT NULL DEFAULT '公開資金調達発表',
        amount_text TEXT,
        announced_at TEXT NOT NULL,
        source_url TEXT NOT NULL,
        is_lead_detected INTEGER NOT NULL DEFAULT 0,
        first_signal_at TEXT,
        lead_days INTEGER,
        UNIQUE(candidate_id, source_url),
        FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE SET NULL,
        FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS saved_searches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        filters_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS candidate_views (
        user_id INTEGER NOT NULL,
        candidate_id INTEGER NOT NULL,
        viewed_at TEXT NOT NULL,
        PRIMARY KEY (user_id, candidate_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor_user_id INTEGER,
        actor_email TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        detail_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
    `);

    // Extend candidates with normalized entity & decomposed scoring fields
    addColumnIfMissing(db, 'candidates', 'entity_category', "TEXT NOT NULL DEFAULT 'unclassified'");
    addColumnIfMissing(db, 'candidates', 'organization_name', 'TEXT');
    addColumnIfMissing(db, 'candidates', 'founder_names_json', "TEXT NOT NULL DEFAULT '[]'");
    addColumnIfMissing(db, 'candidates', 'website_url', 'TEXT');
    addColumnIfMissing(db, 'candidates', 'location', 'TEXT');
    addColumnIfMissing(db, 'candidates', 'funding_status', "TEXT NOT NULL DEFAULT 'funding_unknown'");
    addColumnIfMissing(db, 'candidates', 'signal_strength', 'INTEGER');
    addColumnIfMissing(db, 'candidates', 'info_confidence', 'INTEGER NOT NULL DEFAULT 25');
    addColumnIfMissing(db, 'candidates', 'freshness_score', 'INTEGER NOT NULL DEFAULT 50');
    addColumnIfMissing(db, 'candidates', 'unique_investor_count', 'INTEGER NOT NULL DEFAULT 0');
    addColumnIfMissing(db, 'candidates', 'independent_org_count', 'INTEGER NOT NULL DEFAULT 0');
    addColumnIfMissing(db, 'candidates', 'delta_follow_count', 'INTEGER NOT NULL DEFAULT 0');
    addColumnIfMissing(db, 'candidates', 'baseline_follow_count', 'INTEGER NOT NULL DEFAULT 0');
    addColumnIfMissing(db, 'candidates', 'classification_rationale', "TEXT NOT NULL DEFAULT ''");
    addColumnIfMissing(db, 'candidates', 'organization_id', 'INTEGER');
    addColumnIfMissing(db, 'candidates', 'person_id', 'INTEGER');

    // Extend users with complete investment thesis preferences
    addColumnIfMissing(db, 'users', 'thesis_regions_json', `TEXT NOT NULL DEFAULT '["東京都","全国・海外含む"]'`);
    addColumnIfMissing(db, 'users', 'thesis_stages_json', `TEXT NOT NULL DEFAULT '["プレシード","シード"]'`);
    addColumnIfMissing(db, 'users', 'thesis_keywords_json', "TEXT NOT NULL DEFAULT '[]'");
    addColumnIfMissing(db, 'users', 'thesis_exclude_keywords_json', "TEXT NOT NULL DEFAULT '[]'");
    addColumnIfMissing(db, 'users', 'thesis_min_signal_strength', 'INTEGER NOT NULL DEFAULT 0');
    addColumnIfMissing(db, 'users', 'thesis_investor_tiers_json', `TEXT NOT NULL DEFAULT '["tier1_vc","seed_vc","angel"]'`);
    addColumnIfMissing(db, 'users', 'notification_frequency', "TEXT NOT NULL DEFAULT 'weekly'");

    // Extend pipeline_items with assignee and due_date
    addColumnIfMissing(db, 'pipeline_items', 'assignee', "TEXT NOT NULL DEFAULT ''");
    addColumnIfMissing(db, 'pipeline_items', 'due_date', 'TEXT');

    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_candidates_category ON candidates(entity_category, is_excluded);
      CREATE INDEX IF NOT EXISTS idx_candidates_investors ON candidates(unique_investor_count DESC, independent_org_count DESC);
      CREATE INDEX IF NOT EXISTS idx_observations_candidate ON observations(candidate_id);
      CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
    `);

    db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
      '002_entity_model',
      new Date().toISOString()
    );
  }

  // 003_autonomous_ops: AI inquiry triage, past conversation memory, health alerts, and outbound email delivery log
  const hasV3 = db.prepare('SELECT version FROM schema_migrations WHERE version = ?').get('003_autonomous_ops');
  if (!hasV3) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS inquiry_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        inquiry_id INTEGER NOT NULL,
        sender_email TEXT NOT NULL,
        direction TEXT NOT NULL DEFAULT 'inbound',
        subject TEXT NOT NULL DEFAULT '',
        body TEXT NOT NULL,
        sent_via TEXT NOT NULL DEFAULT 'web_form',
        external_message_id TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (inquiry_id) REFERENCES inquiries(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS ops_alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        alert_key TEXT NOT NULL UNIQUE,
        alert_type TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'warning',
        status TEXT NOT NULL DEFAULT 'open',
        title TEXT NOT NULL,
        metrics_json TEXT NOT NULL DEFAULT '{}',
        ai_diagnosis TEXT NOT NULL DEFAULT '',
        ai_recommended_action TEXT NOT NULL DEFAULT '',
        auto_action_taken TEXT,
        owner_notified_at TEXT,
        resolved_by TEXT,
        created_at TEXT NOT NULL,
        resolved_at TEXT
      );

      CREATE TABLE IF NOT EXISTS ops_email_deliveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        recipient_email TEXT NOT NULL,
        email_type TEXT NOT NULL,
        subject TEXT NOT NULL,
        body_preview TEXT NOT NULL DEFAULT '',
        provider TEXT NOT NULL DEFAULT 'unconfigured',
        status TEXT NOT NULL DEFAULT 'queued_unconfigured',
        external_id TEXT,
        error_message TEXT,
        related_type TEXT,
        related_id INTEGER,
        created_at TEXT NOT NULL
      );
    `);

    addColumnIfMissing(db, 'inquiries', 'status', "TEXT NOT NULL DEFAULT 'pending_review'");
    addColumnIfMissing(db, 'inquiries', 'ai_status', "TEXT NOT NULL DEFAULT 'pending'");
    addColumnIfMissing(db, 'inquiries', 'ai_classification', "TEXT NOT NULL DEFAULT 'general'");
    addColumnIfMissing(db, 'inquiries', 'ai_priority', "TEXT NOT NULL DEFAULT 'medium'");
    addColumnIfMissing(db, 'inquiries', 'ai_summary', "TEXT NOT NULL DEFAULT ''");
    addColumnIfMissing(db, 'inquiries', 'ai_guidance', "TEXT NOT NULL DEFAULT ''");
    addColumnIfMissing(db, 'inquiries', 'ai_draft_subject', "TEXT NOT NULL DEFAULT ''");
    addColumnIfMissing(db, 'inquiries', 'ai_draft_reply', "TEXT NOT NULL DEFAULT ''");
    addColumnIfMissing(db, 'inquiries', 'ai_error', 'TEXT');
    addColumnIfMissing(db, 'inquiries', 'past_thread_count', 'INTEGER NOT NULL DEFAULT 0');
    addColumnIfMissing(db, 'inquiries', 'owner_notified_at', 'TEXT');
    addColumnIfMissing(db, 'inquiries', 'replied_at', 'TEXT');
    addColumnIfMissing(db, 'inquiries', 'replied_by', 'TEXT');

    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_inquiries_status ON inquiries(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_inquiries_email ON inquiries(email, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_inquiry_messages_inquiry ON inquiry_messages(inquiry_id, created_at ASC);
      CREATE INDEX IF NOT EXISTS idx_ops_alerts_status ON ops_alerts(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_ops_email_deliveries_created ON ops_email_deliveries(created_at DESC);
    `);

    // Backfill initial inbound messages for any pre-existing inquiries
    const existingInquiries = db
      .prepare('SELECT id, email, category, message, created_at FROM inquiries')
      .all() as Array<{
      id: number;
      email: string;
      category: string;
      message: string;
      created_at: string;
    }>;
    const insertMsg = db.prepare(`
      INSERT INTO inquiry_messages (inquiry_id, sender_email, direction, subject, body, sent_via, created_at)
      SELECT ?, ?, 'inbound', ?, ?, 'web_form', ?
      WHERE NOT EXISTS (SELECT 1 FROM inquiry_messages WHERE inquiry_id = ? AND direction = 'inbound')
    `);
    for (const row of existingInquiries) {
      insertMsg.run(row.id, row.email, row.category, row.message, row.created_at, row.id);
    }

    db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
      '003_autonomous_ops',
      new Date().toISOString()
    );
  }

  // Migration 004: Per-user fast triage dismissals (with reason & restore support)
  const hasV4 = db
    .prepare('SELECT version FROM schema_migrations WHERE version = ?')
    .get('004_triage_dismissals');
  if (!hasV4) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS candidate_dismissals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        candidate_id INTEGER NOT NULL,
        reason TEXT NOT NULL DEFAULT 'other',
        note TEXT NOT NULL DEFAULT '',
        dismissed_at TEXT NOT NULL,
        UNIQUE(user_id, candidate_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_candidate_dismissals_user
        ON candidate_dismissals(user_id, dismissed_at DESC);
    `);

    db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
      '004_triage_dismissals',
      new Date().toISOString()
    );
  }
}

interface SeedInvestor {
  name: string;
  organization: string;
  role_title: string;
  tier: 'tier1_vc' | 'seed_vc' | 'angel' | 'ecosystem';
  platform: 'bluesky' | 'x_api_v2';
  handle: string;
  profile_url: string;
  focus_sectors: string[];
}

const INITIAL_JP_INVESTORS: SeedInvestor[] = [
  // Primary Japanese Seed / Pre-seed VCs & Angels on X (awaiting official X API credentials & owner approval)
  {
    name: '佐俣 アンリ',
    organization: 'ANRI',
    role_title: '代表パートナー',
    tier: 'tier1_vc',
    platform: 'x_api_v2',
    handle: 'Anrit',
    profile_url: 'https://x.com/Anrit',
    focus_sectors: ['ディープテック・宇宙・ロボ', '生成AI・LLM', 'B2B SaaS・業務DX'],
  },
  {
    name: 'ジェームズ・ライニー',
    organization: 'Coral Capital',
    role_title: '創業パートナー & CEO',
    tier: 'tier1_vc',
    platform: 'x_api_v2',
    handle: 'jamesriney',
    profile_url: 'https://x.com/jamesriney',
    focus_sectors: ['生成AI・LLM', 'ディープテック・宇宙・ロボ', 'B2B SaaS・業務DX'],
  },
  {
    name: '本間 真彦',
    organization: 'Incubate Fund',
    role_title: '代表パートナー',
    tier: 'tier1_vc',
    platform: 'x_api_v2',
    handle: 'magocan',
    profile_url: 'https://x.com/magocan',
    focus_sectors: ['B2B SaaS・業務DX', 'ヘルスケア・医療'],
  },
  {
    name: '赤浦 徹',
    organization: 'Incubate Fund',
    role_title: '代表パートナー',
    tier: 'tier1_vc',
    platform: 'x_api_v2',
    handle: 'akaura',
    profile_url: 'https://x.com/akaura',
    focus_sectors: ['B2B SaaS・業務DX', '生成AI・LLM', 'フィンテック・Web3'],
  },
  {
    name: '金子 剛士',
    organization: 'East Ventures',
    role_title: 'パートナー',
    tier: 'tier1_vc',
    platform: 'x_api_v2',
    handle: 'evkaneko',
    profile_url: 'https://x.com/evkaneko',
    focus_sectors: ['B2B SaaS・業務DX', '生成AI・LLM'],
  },
  {
    name: '松山 太河',
    organization: 'East Ventures',
    role_title: 'Co-founder & Managing Partner',
    tier: 'tier1_vc',
    platform: 'x_api_v2',
    handle: 'taigam',
    profile_url: 'https://x.com/taigam',
    focus_sectors: ['生成AI・LLM', 'B2B SaaS・業務DX', 'フィンテック・Web3'],
  },
  {
    name: '木下 慶彦',
    organization: 'Skyland Ventures',
    role_title: '代表パートナー・CEO',
    tier: 'seed_vc',
    platform: 'x_api_v2',
    handle: 'kinoshitay',
    profile_url: 'https://x.com/kinoshitay',
    focus_sectors: ['生成AI・LLM', 'フィンテック・Web3'],
  },
  {
    name: '前田 ヒロ',
    organization: 'ALL STAR SAAS FUND',
    role_title: 'マネージングパートナー',
    tier: 'tier1_vc',
    platform: 'x_api_v2',
    handle: 'djtokyo',
    profile_url: 'https://x.com/djtokyo',
    focus_sectors: ['B2B SaaS・業務DX', '生成AI・LLM'],
  },
  {
    name: '廣澤 太紀',
    organization: 'THE SEED',
    role_title: '代表パートナー',
    tier: 'seed_vc',
    platform: 'x_api_v2',
    handle: 'HirozawaDaiki',
    profile_url: 'https://x.com/HirozawaDaiki',
    focus_sectors: ['生成AI・LLM', 'B2B SaaS・業務DX', 'クライメート・地域産業'],
  },
  {
    name: '有安 伸宏',
    organization: '独立系エンジェル投資家',
    role_title: 'エンジェル投資家・起業家',
    tier: 'angel',
    platform: 'x_api_v2',
    handle: 'ariyasu',
    profile_url: 'https://x.com/ariyasu',
    focus_sectors: ['B2B SaaS・業務DX', '生成AI・LLM', '開発者基盤・OSS'],
  },
  {
    name: '澤山 陽平',
    organization: 'Coral Capital',
    role_title: 'Founding Partner',
    tier: 'tier1_vc',
    platform: 'x_api_v2',
    handle: 'yohei',
    profile_url: 'https://x.com/yohei',
    focus_sectors: ['生成AI・LLM', 'B2B SaaS・業務DX', 'フィンテック・Web3'],
  },
  {
    name: '村田 祐介',
    organization: 'Incubate Fund',
    role_title: '代表パートナー',
    tier: 'tier1_vc',
    platform: 'x_api_v2',
    handle: 'yusukemurata',
    profile_url: 'https://x.com/yusukemurata',
    focus_sectors: ['B2B SaaS・業務DX', 'ヘルスケア・医療', '生成AI・LLM'],
  },
  // Auxiliary live Bluesky follow-graph investors (secondary / technical validation source)
  {
    name: '西村 賢',
    organization: 'Coral Capital',
    role_title: 'Partner',
    tier: 'tier1_vc',
    platform: 'bluesky',
    handle: 'ken-nishimura.bsky.social',
    profile_url: 'https://bsky.app/profile/ken-nishimura.bsky.social',
    focus_sectors: ['生成AI・LLM', 'B2B SaaS・業務DX', 'ディープテック・宇宙・ロボ'],
  },
  {
    name: '澤山 陽平',
    organization: 'Coral Capital',
    role_title: 'Founding Partner',
    tier: 'tier1_vc',
    platform: 'bluesky',
    handle: 'yoheisawayama.bsky.social',
    profile_url: 'https://bsky.app/profile/yoheisawayama.bsky.social',
    focus_sectors: ['生成AI・LLM', 'B2B SaaS・業務DX', 'フィンテック・Web3'],
  },
  {
    name: '村田 祐介',
    organization: 'Incubate Fund',
    role_title: 'Co-founder & General Partner',
    tier: 'tier1_vc',
    platform: 'bluesky',
    handle: 'yusukemurata.bsky.social',
    profile_url: 'https://bsky.app/profile/yusukemurata.bsky.social',
    focus_sectors: ['B2B SaaS・業務DX', 'ヘルスケア・医療', '生成AI・LLM'],
  },
  {
    name: '小山 一輝',
    organization: 'Incubate Fund',
    role_title: 'Venture Capitalist',
    tier: 'seed_vc',
    platform: 'bluesky',
    handle: 'kazuki.bsky.social',
    profile_url: 'https://bsky.app/profile/kazuki.bsky.social',
    focus_sectors: ['生成AI・LLM', 'B2B SaaS・業務DX'],
  },
  {
    name: '竹川 祐也',
    organization: 'サイバーエージェント・キャピタル',
    role_title: 'ベンチャーキャピタリスト',
    tier: 'seed_vc',
    platform: 'bluesky',
    handle: 'yuyat-aloha.bsky.social',
    profile_url: 'https://bsky.app/profile/yuyat-aloha.bsky.social',
    focus_sectors: ['生成AI・LLM', 'B2B SaaS・業務DX', 'フィンテック・Web3'],
  },
  {
    name: '大谷 直之',
    organization: 'Gazelle Capital',
    role_title: 'キャピタリスト',
    tier: 'seed_vc',
    platform: 'bluesky',
    handle: 'naoyuki-gazelle.bsky.social',
    profile_url: 'https://bsky.app/profile/naoyuki-gazelle.bsky.social',
    focus_sectors: ['クライメート・地域産業', 'B2B SaaS・業務DX'],
  },
  {
    name: '亀岡 千紘',
    organization: 'Z Venture Capital',
    role_title: '投資担当',
    tier: 'seed_vc',
    platform: 'bluesky',
    handle: 'chihirokameoka.bsky.social',
    profile_url: 'https://bsky.app/profile/chihirokameoka.bsky.social',
    focus_sectors: ['生成AI・LLM', '開発者基盤・OSS'],
  },
  {
    name: '鳥居 佑輝',
    organization: 'Torii Capital / Fracton Ventures メンター',
    role_title: 'CEO / 元East Ventures',
    tier: 'angel',
    platform: 'bluesky',
    handle: 'torii.bsky.social',
    profile_url: 'https://bsky.app/profile/torii.bsky.social',
    focus_sectors: ['フィンテック・Web3', '生成AI・LLM', '開発者基盤・OSS'],
  },
  {
    name: '納富 順平（ぺーたろー）',
    organization: 'pilot boat',
    role_title: 'スタートアップ・VC専門ライター',
    tier: 'ecosystem',
    platform: 'bluesky',
    handle: 'jumpei-notomi.bsky.social',
    profile_url: 'https://bsky.app/profile/jumpei-notomi.bsky.social',
    focus_sectors: ['B2B SaaS・業務DX', '生成AI・LLM', 'ディープテック・宇宙・ロボ'],
  },
  {
    name: '福田 和博',
    organization: '株式会社ハンズオン / NEXs Tokyo メンター',
    role_title: 'エンジェル投資家・起業支援家',
    tier: 'angel',
    platform: 'bluesky',
    handle: 'kazfukuda.bsky.social',
    profile_url: 'https://bsky.app/profile/kazfukuda.bsky.social',
    focus_sectors: ['B2B SaaS・業務DX', 'クライメート・地域産業'],
  },
  {
    name: 'Yoshi',
    organization: '独立系エンジェル投資家',
    role_title: 'スタートアップ顧問・エンジェル',
    tier: 'angel',
    platform: 'bluesky',
    handle: 'ystk55.bsky.social',
    profile_url: 'https://bsky.app/profile/ystk55.bsky.social',
    focus_sectors: ['B2B SaaS・業務DX', '開発者基盤・OSS'],
  },
  {
    name: 'Takumi Sakamoto',
    organization: 'SF/Tokyo テックエンジェル',
    role_title: '元VPoE / SRE・データ基盤',
    tier: 'angel',
    platform: 'bluesky',
    handle: 'takus.me',
    profile_url: 'https://bsky.app/profile/takus.me',
    focus_sectors: ['開発者基盤・OSS', '生成AI・LLM'],
  },
  {
    name: '但野 謙介',
    organization: '独立系シードVC / パイオニズム理事',
    role_title: 'ベンチャーキャピタリスト',
    tier: 'seed_vc',
    platform: 'bluesky',
    handle: 'kentadano.bsky.social',
    profile_url: 'https://bsky.app/profile/kentadano.bsky.social',
    focus_sectors: ['クライメート・地域産業', 'ディープテック・宇宙・ロボ'],
  },
  {
    name: 'こぎそ',
    organization: 'CrossRel',
    role_title: 'スタートアップデザイン・PR支援',
    tier: 'ecosystem',
    platform: 'bluesky',
    handle: 'kgsi.bsky.social',
    profile_url: 'https://bsky.app/profile/kgsi.bsky.social',
    focus_sectors: ['生成AI・LLM', 'B2B SaaS・業務DX'],
  },
];

function seedInitialData(db: DatabaseSync): void {
  const insertInvestor = db.prepare(`
    INSERT OR IGNORE INTO tracked_investors (
      name, organization, role_title, tier, platform, handle, profile_url, focus_sectors_json, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  for (const inv of INITIAL_JP_INVESTORS) {
    insertInvestor.run(
      inv.name,
      inv.organization,
      inv.role_title,
      inv.tier,
      inv.platform,
      inv.handle,
      inv.profile_url,
      JSON.stringify(inv.focus_sectors)
    );
  }

  // Ensure a standard evaluation investor account exists for instant 1-click evaluation (strictly non-admin)
  const demoEmail = 'analyst@demo-seed.vc';
  const existingDemo = db.prepare('SELECT id, role FROM users WHERE email = ?').get(demoEmail) as
    | { id: number; role: string }
    | undefined;
  if (!existingDemo) {
    db.prepare(`
      INSERT INTO users (email, password_hash, name, organization, role, plan_tier, onboarding_completed, focus_sectors_json, created_at)
      VALUES (?, ?, ?, ?, 'investor', 'seed_pro', 1, ?, ?)
    `).run(
      demoEmail,
      hashPassword('kizashi-demo-workspace'),
      '高橋 蓮（評価用アカウント）',
      '東京シードキャピタル（体験環境）',
      JSON.stringify(['生成AI・LLM', 'B2B SaaS・業務DX', '開発者基盤・OSS']),
      new Date().toISOString()
    );
  } else if (existingDemo.role !== 'investor') {
    // Hard safety: never allow demo account to remain admin
    db.prepare("UPDATE users SET role = 'investor' WHERE email = ?").run(demoEmail);
  }
}
