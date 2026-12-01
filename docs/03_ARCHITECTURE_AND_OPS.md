# 技術設計書・本番運用手順書

## 1. システム構成（初期事業者が現実的に運用可能な最小堅牢構成）
- **フロントエンド**: React 19 + TypeScript + Tailwind CSS v4 + Vite 8（日本語UI、1440pxデスクトップ優先＋モバイルレスポンシブ）
- **バックエンド**: Express 4 + TypeScript (`server.ts`, 本番/開発共通ポート3000)
- **データベース**: SQLite（Node.js 22標準 `node:sqlite` / WALモード / 外部キー制約有効 / バージョン管理マイグレーション）
  - 初期フェーズでは単一インスタンスで低コスト・ゼロ運用負荷。顧客・データ規模拡大時は PostgreSQL へ容易に移行可能な標準SQL設計。
- **認証・認可**:
  - `crypto.scrypt`（ランダム16バイトソルト）によるパスワードハッシュ化。
  - 署名付きHMAC-SHA256 Bearerセッショントークン（有効期限管理、クライアント側はReactメモリ保持でXSSによるlocalStorage窃取を防止）。
  - ユーザー単位のパイプライン・ウォッチリスト・ロール（`investor` / `admin`）認可チェックを全保護ルートで強制。
  - 管理者パスワード未設定時は初回セットアップルートでオーナーが安全に設定可能（`ADMIN_PASSCODE` 環境変数設定時はそちらを優先）。

## 2. データベーススキーマ概要
- `schema_migrations`: マイグレーション適用履歴
- `users`: 会員情報（email, password_hash, name, organization, role, plan_tier, onboarding_completed, created_at）
- `sessions`: アクティブセッション（token_hash, user_id, expires_at）
- `tracked_investors`: 監視対象投資家（id, name, organization, role_title, tier, platform, handle, external_id, profile_url, focus_sectors, is_active, baseline_completed_at, last_synced_at）
- `follow_snapshots`: フォロー関係スナップショット（investor_id, target_key, first_observed_at, last_observed_at, is_baseline, is_active）
  - **誤検知防止**: `baseline_completed_at IS NULL` の初回取得時は全件 `is_baseline = 1` とし、新規フォローイベントを発火しない。また取得が途中で失敗・中断した場合は `is_active = 0`（フォロー解除）への更新を一切行わない。
- `candidates`: 発掘されたスタートアップ・起業家候補（id, canonical_key, name, handle, entity_type, source_platform, source_url, data_origin, summary, sectors_json, follower_count, pr_announced, pr_reference_url, signal_score, score_breakdown_json, confidence_level, uncertainty_note, first_observed_at, last_observed_at, is_excluded, exclusion_reason）
- `signal_events`: 個別の行動シグナル根拠（id, candidate_id, investor_id, source_platform, event_type, is_baseline, observed_at, source_published_at, evidence_text, evidence_url）
- `pipeline_items`: 顧客ごとの保存・追跡パイプライン（id, user_id, candidate_id, stage, memo, next_action, updated_at）
- `ingestion_runs`: 定期・手動データ取得の実行ログ（id, source_platform, status, records_fetched, signals_created, estimated_cost_usd, error_message, started_at, finished_at）
- `compliance_deletions`: 24時間削除コンプライアンス対応の削除証跡ログ（id, platform, target_handle, reason, requested_by, purged_at）
- `inquiries`: 顧客・導入相談の問い合わせ記録

## 3. データ取得コネクタ設計（変更容易性）
全コネクタは統一インターフェース `SignalConnector` を実装し、取得元の追加・切替・停止を独立して制御可能。
1. **Bluesky ATProto Connector (`live_api`)**:
   - `app.bsky.graph.getFollows` + `app.bsky.actor.getProfiles` を使用。
   - 日本の実在VC・エンジェル・スタートアップ支援者の公開フォロー一覧を取得し、スナップショット差分＋収束検知＋ノイズ除去を実行。
2. **note.com Founder RSS Connector (`live_api`)**:
   - `#スタートアップ` / `#起業` / `#生成AI` の公開RSSを取得し、創業記・新規事業・プレシード発信を抽出。
3. **PR TIMES Pre-PR Verification Connector (`live_api`)**:
   - `prtimes.jp/index.rdf` から最新リリースを取得し、候補企業名との照合による `pr_announced`（既発表 / 未発表）判定およびシード資金調達リリース検知を実行。
4. **X API v2 Official Connector (`x_api_v2`)**:
   - `GET /2/users/:id/following?max_results=30&user.fields=description,public_metrics,url,created_at`
   - `x-rate-limit-remaining` 監視、429バックオフ、月間予算上限（`X_API_MONTHLY_BUDGET_USD`）超過時の自動停止を実装。
   - `X_BEARER_TOKEN` 未設定時は安全にスキップし、管理画面に設定手順と予算試算を表示。

## 4. セキュリティ対策
- 全SQLクエリでパラメータバインディングを使用（文字列結合ゼロ）。
- 外部URL（プロフィール・記事リンク）は `http:` / `https:` スキーム検証済みのみ出力（`javascript:` 等を遮断）。
- APIキー・トークンはすべてサーバー側 `process.env` のみ参照し、クライアントへ一切露出しない。
- エラーレスポンスにスタックトレースや機密情報を返さない。

## 5. 環境構築・本番デプロイ・運用手順
### ローカル/検証環境
```bash
npm install
cp .env.example .env
npm test          # ユニットテスト
npm run lint      # TypeScript型チェック
npm run build     # フロントエンド本番ビルド
npm run dev       # 開発サーバー (http://localhost:3000)
```
### 本番環境デプロイ（Cloud Run / Node.jsコンテナ）
1. 環境変数（`APP_URL`, `DATABASE_PATH` または永続ボリューム上のSQLite/Cloud SQL、`ADMIN_PASSCODE`、承認後に `X_BEARER_TOKEN` / `STRIPE_SECRET_KEY`）をシークレットマネージャへ設定。
2. `npm run build` を実行し、`npm start`（`NODE_ENV=production tsx server.ts`）でポート3000を起動。
3. バックアップ: SQLite WALチェックポイント後に日次スナップショットをGCS/S3へ退避。
4. 障害対応: `ingestion_runs` テーブルで連続失敗を検知した場合、該当コネクタのみ自動サーキットブレーカー停止し、既存データの参照・パイプライン操作を継続可能にする。
