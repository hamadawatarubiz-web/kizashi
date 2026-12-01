export type FlowScenarioId = 'sourcing' | 'autonomous_ops' | 'overview';

export type FlowNodeKind = 'entry' | 'agent' | 'screen' | 'decision' | 'outcome';

export type FlowLiveActionTarget =
  | { type: 'view'; view: 'discovery' | 'pipeline' | 'investors' | 'reports' | 'thesis' | 'data_status' | 'account' | 'admin' }
  | { type: 'onboarding' }
  | { type: 'select_first_candidate' }
  | { type: 'landing' };

export interface FlowNode {
  id: string;
  stepNumber?: string;
  kind: FlowNodeKind;
  title: string;
  subtitle: string;
  screenLabel: string;
  x: number;
  y: number;
  userAction: string;
  agentBehavior: string;
  resultOutcome: string;
  liveMetricKey?: 'candidates' | 'pipeline' | 'investors' | 'dismissed' | 'converged';
  liveActionLabel?: string;
  liveActionTarget?: FlowLiveActionTarget;
}

export interface FlowEdge {
  id: string;
  from: string;
  to: string;
  triggerLabel: string;
  tone?: 'primary' | 'signal' | 'warning' | 'muted';
  isMainPath?: boolean;
}

export interface FlowScenario {
  id: FlowScenarioId;
  title: string;
  shortLabel: string;
  summary: string;
  walkthroughOrder: string[];
  nodes: FlowNode[];
  edges: FlowEdge[];
}

export const NODE_WIDTH = 248;
export const NODE_HEIGHT = 114;

export const FLOW_NODE_KIND_META: Record<
  FlowNodeKind,
  { label: string; accentColor: string; subtleBg: string; borderColor: string }
> = {
  entry: {
    label: '起点・設定',
    accentColor: '#131516',
    subtleBg: '#F4F6F8',
    borderColor: '#C9D0D6',
  },
  agent: {
    label: 'AI・自動処理',
    accentColor: '#087B65',
    subtleBg: '#EDF7F4',
    borderColor: '#A7D8C9',
  },
  screen: {
    label: '操作画面',
    accentColor: '#2458A6',
    subtleBg: '#EFF5FC',
    borderColor: '#B8CFE8',
  },
  decision: {
    label: '判断・分岐',
    accentColor: '#9A580D',
    subtleBg: '#FDF8F2',
    borderColor: '#E6C9A2',
  },
  outcome: {
    label: '実務アウトプット',
    accentColor: '#087B65',
    subtleBg: '#131516',
    borderColor: '#131516',
  },
};

export const FLOW_SCENARIOS: FlowScenario[] = [
  {
    id: 'sourcing',
    title: '投資家ソーシング実務フロー（発見 → 判断 → 共有）',
    shortLabel: 'ソーシング実務',
    summary:
      '初回30秒のテーマ設定から、AIの自動シグナル収集・毎朝の高速トリアージ・社内IC共有や温紹介までの一連の操作と結果を確認できます。',
    walkthroughOrder: [
      'src_onboarding',
      'src_collector',
      'src_discovery',
      'src_briefing',
      'src_share',
      'src_pipeline',
    ],
    nodes: [
      {
        id: 'src_onboarding',
        stepNumber: '01',
        kind: 'entry',
        title: '3ステップ初期設定',
        subtitle: '立場・重点領域・お手本投資家を選択',
        screenLabel: '初回オンボーディング / 投資テーマ設定',
        x: 20,
        y: 28,
        userAction: '「シードVC / CVC / エンジェル」と重点領域・キーワードを選んで完了を押す。',
        agentBehavior:
          '投資テーマをDBに保存し、全候補の「テーマ適合度（0〜100）」を即座に再計算して上位候補を抽出します。',
        resultOutcome:
          '画面上部に「あなたのテーマに適合した注目TOP3」が表示され、ディスカバリー一覧が適合度順に並び替わります。',
        liveActionLabel: '30秒設定ウィザードを開く',
        liveActionTarget: { type: 'onboarding' },
      },
      {
        id: 'src_collector',
        stepNumber: '02',
        kind: 'agent',
        title: '自動シグナル収集・分類',
        subtitle: 'Bluesky / PR TIMES / note / GitHub / X',
        screenLabel: 'バックグラウンド収集＆データ接続状況',
        x: 20,
        y: 224,
        userAction: '基本は放置（自動実行）。手動更新したいときだけ「データ接続状況」で同期を実行。',
        agentBehavior:
          'ウォッチ投資家の新規フォロー差分や起業家一次発信を取得し、大企業・メディア・雑音記事を自動除外した上で8分類と3軸スコアを算出します。',
        resultOutcome:
          'ノイズが除去された「スタートアップ」「創業者候補」のみがディスカバリー一覧に追加されます。',
        liveMetricKey: 'investors',
        liveActionLabel: 'データ接続状況を見る',
        liveActionTarget: { type: 'view', view: 'data_status' },
      },
      {
        id: 'src_discovery',
        stepNumber: '03',
        kind: 'screen',
        title: 'ディスカバリー高速トリアージ',
        subtitle: 'J/K移動 · S保存 · X見送りで毎朝5分整理',
        screenLabel: 'ディスカバリー一覧テーブル',
        x: 384,
        y: 224,
        userAction:
          '一覧を上から比較し、気になる候補はクリック（またはJ/K移動）、保存は「S」、不要候補は「X」で即振り分け。',
        agentBehavior:
          '既読化・見送り理由のユーザー別永続化・次の候補への自動フォーカス送りを即座に処理します。',
        resultOutcome:
          '見るべき候補だけが手元に残り、見送った候補は一覧から消えて「元に戻す（Undo）」バーが表示されます。',
        liveMetricKey: 'candidates',
        liveActionLabel: 'ディスカバリーを開く',
        liveActionTarget: { type: 'view', view: 'discovery' },
      },
      {
        id: 'src_briefing',
        stepNumber: '04',
        kind: 'decision',
        title: '候補詳細＆兆しモメンタム',
        subtitle: '4段階の進行度と「今見るべき理由」を精査',
        screenLabel: '右側スプリット詳細パネル',
        x: 748,
        y: 28,
        userAction: 'テーブルの行をクリックして右側詳細パネルを開き、兆しモメンタムと根拠リンクを確認。',
        agentBehavior:
          '「初回観測 → 投資家反応 → 一次発信・製品 → 調達発表」の4段階を自動判定し、発表前の先行ウィンドウかどうかを1行要約します。',
        resultOutcome:
          '誰がいつ注目したかの一次根拠と未確認事項を30秒で把握でき、社内共有か接触準備かを即決できます。',
        liveActionLabel: '先頭候補の詳細を開く',
        liveActionTarget: { type: 'select_first_candidate' },
      },
      {
        id: 'src_dismissed',
        stepNumber: '04b',
        kind: 'decision',
        title: '見送り＆ノイズ除外',
        subtitle: '理由別に非表示・ワンクリックで復帰可能',
        screenLabel: '見送り済みフィルタ / Undoバー',
        x: 384,
        y: 420,
        userAction: '「X」キーまたは「見送り」ボタンから「領域外 / ステージ外 / 接触済み」等を選択。',
        agentBehavior:
          'あなたのアカウント専用の見送りリストへ理由付きで保存し、以降のディスカバリー一覧から自動的に除外します。',
        resultOutcome:
          '一覧が常にクリーンに保たれます。誤操作しても黒帯の「元に戻す」または「見送り済み」トグルからすぐ復元できます。',
        liveMetricKey: 'dismissed',
        liveActionLabel: 'ディスカバリーで確認',
        liveActionTarget: { type: 'view', view: 'discovery' },
      },
      {
        id: 'src_share',
        stepNumber: '05',
        kind: 'outcome',
        title: '1クリック社内共有＆温紹介',
        subtitle: 'Slack/Notion定例メモ＆投資家経由の紹介文',
        screenLabel: '詳細パネル「アプローチ・共有」タブ',
        x: 748,
        y: 224,
        userAction:
          'ヘッダーの「社内共有コピー」を押すか、「アプローチ・共有」タブで「投資家経由で紹介依頼」を選択。',
        agentBehavior:
          '観測済みの一次ソース・評価・注目投資家名をもとに、Slack/Markdown用ICブリーフと共通投資家宛ての紹介依頼文面を自動生成します。',
        resultOutcome:
          '投資委員会やチームSlackへ1秒で共有でき、コールドDMより返信率の高い温紹介（Warm Intro）へすぐ移れます。',
        liveActionLabel: '候補詳細で共有を試す',
        liveActionTarget: { type: 'select_first_candidate' },
      },
      {
        id: 'src_pipeline',
        stepNumber: '06',
        kind: 'outcome',
        title: 'マイパイプライン＆週次ダイジェスト',
        subtitle: '要調査 → コンタクト準備 → 面談設定 → 検討中',
        screenLabel: 'マイパイプライン / ダイジェスト',
        x: 748,
        y: 420,
        userAction:
          '「S」キーまたは「要調査に追加」で保存し、面談進捗・次アクション・期日を更新（CSV出力も可）。',
        agentBehavior:
          '保存候補をステージ別にカンバン整理し、期間内の注目ハイライトを「ダイジェスト」画面に自動集約します。',
        resultOutcome:
          '見つけた兆しを抜け漏れなく面談・投資検討へ繋げ、週次定例の準備時間を大幅に削減できます。',
        liveMetricKey: 'pipeline',
        liveActionLabel: 'マイパイプラインを開く',
        liveActionTarget: { type: 'view', view: 'pipeline' },
      },
    ],
    edges: [
      {
        id: 'e_src_1',
        from: 'src_onboarding',
        to: 'src_collector',
        triggerLabel: 'テーマ反映',
        tone: 'primary',
        isMainPath: true,
      },
      {
        id: 'e_src_2',
        from: 'src_collector',
        to: 'src_discovery',
        triggerLabel: '候補を自動抽出',
        tone: 'signal',
        isMainPath: true,
      },
      {
        id: 'e_src_3',
        from: 'src_discovery',
        to: 'src_briefing',
        triggerLabel: '行クリック / J・K',
        tone: 'primary',
        isMainPath: true,
      },
      {
        id: 'e_src_4',
        from: 'src_discovery',
        to: 'src_pipeline',
        triggerLabel: 'S：要調査保存',
        tone: 'signal',
      },
      {
        id: 'e_src_5',
        from: 'src_discovery',
        to: 'src_dismissed',
        triggerLabel: 'X：見送り',
        tone: 'warning',
      },
      {
        id: 'e_src_6',
        from: 'src_briefing',
        to: 'src_share',
        triggerLabel: '社内共有 / 温紹介',
        tone: 'signal',
        isMainPath: true,
      },
      {
        id: 'e_src_7',
        from: 'src_share',
        to: 'src_pipeline',
        triggerLabel: '面談・検討へ進める',
        tone: 'primary',
        isMainPath: true,
      },
    ],
  },
  {
    id: 'autonomous_ops',
    title: 'AI自律運営フロー（監視・問い合わせ対応・オーナー承認）',
    shortLabel: 'AI自律運営',
    summary:
      '運営オーナーが張り付かずに最小人件費で回す仕組みです。普段は通知ゼロ、問い合わせや異常検知時のみAIが判断指針と返信案を作ってメール通知します。',
    walkthroughOrder: [
      'ops_trigger',
      'ops_agent',
      'ops_inquiry_ai',
      'ops_email',
      'ops_queue',
    ],
    nodes: [
      {
        id: 'ops_trigger',
        stepNumber: '01',
        kind: 'entry',
        title: '外部イベント発生',
        subtitle: '問い合わせ・掲載削除要請・定期ヘルス監視',
        screenLabel: 'LPフォーム / バックグラウンド定期チェック',
        x: 20,
        y: 28,
        userAction:
          '顧客がLPからAPI連携相談や削除要請を送信、または定期タイマーが収集ジョブとAPI予算を自動監視。',
        agentBehavior:
          '入力内容をDBへ安全に記録し、即座にAI自律運営パイプラインを起動します。',
        resultOutcome:
          '運営オーナーが画面を見張っていなくても、すべてのイベントが漏れなくトリアージ対象になります。',
        liveActionLabel: 'LP（問い合わせ導線）を見る',
        liveActionTarget: { type: 'landing' },
      },
      {
        id: 'ops_agent',
        stepNumber: '02',
        kind: 'agent',
        title: 'AI自律診断＆ルール監視',
        subtitle: '正常時は無通知・異常時のみエスカレーション',
        screenLabel: 'AI運営エージェント（server/opsAgent）',
        x: 20,
        y: 224,
        userAction: 'オーナー操作は不要（全自動）。',
        agentBehavior:
          'API予算上限・連続失敗・データ鮮度・削除要請SLAを検査。問い合わせの場合は同一メールアドレスの過去やり取り履歴も自動照合します。',
        resultOutcome:
          '「正常稼働（放置OK）」「問い合わせ対応案の作成」「異常検知＆自動防御」の3ルートに厳格に振り分けます。',
        liveActionLabel: '運営管理を開く',
        liveActionTarget: { type: 'view', view: 'admin' },
      },
      {
        id: 'ops_inquiry_ai',
        stepNumber: '03a',
        kind: 'agent',
        title: 'AI返信案＆判断指針を生成',
        subtitle: '過去履歴を踏まえた優先度・対応方針・下書き',
        screenLabel: 'Geminiトリアージ / 決定論フォールバック',
        x: 384,
        y: 28,
        userAction: 'オーナー操作は不要（受信と同時に自動作成）。',
        agentBehavior:
          '問い合わせ種別・緊急度を分類し、「過去のやり取りを踏まえてこう返すべき」という判断指針と丁寧な日本語返信案を作成します。',
        resultOutcome:
          'オーナーはゼロから文章を考える必要がなく、内容を確認して承認するだけで対応完了できます。',
      },
      {
        id: 'ops_throttle',
        stepNumber: '03b',
        kind: 'decision',
        title: '異常検知＆自動防御スロットル',
        subtitle: '予算80%超過や収集障害時に自動ブレーキ',
        screenLabel: '安全制御エンジン',
        x: 384,
        y: 224,
        userAction: 'オーナー操作は不要（自動で安全側へ倒す）。',
        agentBehavior:
          'API予算が閾値を超えた場合は自動的にX収集を一時スロットルし、高額課金暴走を未然に防止します。',
        resultOutcome:
          '深夜や不在時でもコスト爆発や無制限リトライを防ぎつつ、原因と推奨手順をアラート化します。',
      },
      {
        id: 'ops_silent',
        stepNumber: '03c',
        kind: 'outcome',
        title: '正常稼働（通知ゼロ）',
        subtitle: 'オーナーの手を一切止めないゼロノイズ運用',
        screenLabel: 'サイレント稼働',
        x: 384,
        y: 420,
        userAction: '何もしなくてOK。',
        agentBehavior:
          '異常なしと判定した場合はメール送信を抑止し、通常の収集サイクルだけを継続します。',
        resultOutcome:
          '運営者の意思決定コストと通知疲れをゼロに保ちます。',
      },
      {
        id: 'ops_email',
        stepNumber: '04',
        kind: 'agent',
        title: 'オーナー宛メール通知',
        subtitle: '要点・判断指針・返信案をそのままメール配信',
        screenLabel: 'SMTP / Resend / 送信ログ記録',
        x: 748,
        y: 126,
        userAction: '自分のメールボックスで要約とAIの提案を確認するだけ。',
        agentBehavior:
          '設定済みのオーナーメールアドレスへ、件名・緊急度・過去履歴件数・推奨方針・返信下書きを構造化して送信（未設定時は送信ログへ安全記録）。',
        resultOutcome:
          '管理画面に常駐しなくても、意思決定が必要な瞬間だけスマホやPCメールで状況が分かります。',
      },
      {
        id: 'ops_queue',
        stepNumber: '05',
        kind: 'outcome',
        title: '運営管理キュー（1クリック承認）',
        subtitle: '返信下書きの微修正＆送信・アラート解消',
        screenLabel: '運営管理 > AI自律運営キュー',
        x: 748,
        y: 356,
        userAction: '運営管理画面を開き、AI下書きを確認して「承認して返信を記録・送信」をクリック。',
        agentBehavior:
          '送信内容を過去履歴スレッドへ蓄積し、次回の同一顧客からの問い合わせAI判断にも自動反映します。',
        resultOutcome:
          '使うほどAIの対応精度が上がり、1人運営でも高品質なサポートと安全なシステム保守を維持できます。',
        liveActionLabel: '運営管理画面を開く',
        liveActionTarget: { type: 'view', view: 'admin' },
      },
    ],
    edges: [
      {
        id: 'e_ops_1',
        from: 'ops_trigger',
        to: 'ops_agent',
        triggerLabel: 'イベント検知',
        tone: 'primary',
        isMainPath: true,
      },
      {
        id: 'e_ops_2',
        from: 'ops_agent',
        to: 'ops_inquiry_ai',
        triggerLabel: '問い合わせ受信',
        tone: 'signal',
        isMainPath: true,
      },
      {
        id: 'e_ops_3',
        from: 'ops_agent',
        to: 'ops_throttle',
        triggerLabel: '障害 / 予算80%',
        tone: 'warning',
      },
      {
        id: 'e_ops_4',
        from: 'ops_agent',
        to: 'ops_silent',
        triggerLabel: '全項目正常',
        tone: 'muted',
      },
      {
        id: 'e_ops_5',
        from: 'ops_inquiry_ai',
        to: 'ops_email',
        triggerLabel: '返信案を添付',
        tone: 'signal',
        isMainPath: true,
      },
      {
        id: 'e_ops_6',
        from: 'ops_throttle',
        to: 'ops_email',
        triggerLabel: '緊急アラート',
        tone: 'warning',
      },
      {
        id: 'e_ops_7',
        from: 'ops_email',
        to: 'ops_queue',
        triggerLabel: 'オーナー承認',
        tone: 'primary',
        isMainPath: true,
      },
    ],
  },
  {
    id: 'overview',
    title: 'KIZASHI 全体画面遷移マップ（入口 → 投資家ワークスペース → AI自律運営）',
    shortLabel: '全体俯瞰マップ',
    summary:
      'LPからデモ／アカウント登録を経て、日々のソーシング・監視設定・AI自律運営まで、アプリ内の全画面がどう繋がっているかを1枚のキャンバスで俯瞰できます。',
    walkthroughOrder: [
      'ov_landing',
      'ov_onboard',
      'ov_discovery',
      'ov_pipeline',
      'ov_reports',
    ],
    nodes: [
      {
        id: 'ov_landing',
        stepNumber: 'A',
        kind: 'entry',
        title: 'サービス紹介LP・認証',
        subtitle: '価値説明 → デモ即体験 / 新規登録',
        screenLabel: 'ランディングページ / ログイン画面',
        x: 20,
        y: 224,
        userAction: '「デモ環境を開く」または「無料で始める」をクリック。',
        agentBehavior:
          'デモユーザーなら即座に検証用ワークスペースを起動し、新規登録なら3ステップ初回オンボーディングへ案内します。',
        resultOutcome:
          '初見ユーザーでも迷わず実データ入りのワークスペースへ入れます。',
        liveActionLabel: 'LPを見る',
        liveActionTarget: { type: 'landing' },
      },
      {
        id: 'ov_onboard',
        stepNumber: 'B',
        kind: 'agent',
        title: '投資テーマ＆ウォッチ設定',
        subtitle: '30秒設定・重点領域・監視対象投資家',
        screenLabel: '初回ウィザード / 投資テーマ設定 / ウォッチ投資家',
        x: 384,
        y: 28,
        userAction: '重点領域・キーワード・監視したいVC/エンジェルを設定。',
        agentBehavior:
          '全候補のテーマ適合度を再計算し、監視対象投資家からのシグナル収集条件を最適化します。',
        resultOutcome:
          '「自分に関係ある兆し」だけが上位に来る専用フィードが完成します。',
        liveMetricKey: 'investors',
        liveActionLabel: '投資テーマ設定へ',
        liveActionTarget: { type: 'view', view: 'thesis' },
      },
      {
        id: 'ov_discovery',
        stepNumber: 'C',
        kind: 'screen',
        title: 'ディスカバリー（中核画面）',
        subtitle: '注目TOP3・比較テーブル・兆し詳細・共有',
        screenLabel: 'ディスカバリー + スプリット詳細パネル',
        x: 384,
        y: 224,
        userAction:
          '一覧で比較し、行クリックで兆しモメンタムを確認。S保存・X見送り・1クリック社内共有を実行。',
        agentBehavior:
          '公開ソースからの収集・分類・3軸スコア算出・ICブリーフ＆温紹介文面生成を裏側で常時支援します。',
        resultOutcome:
          '毎日の発掘〜共有〜パイプライン投入が1画面で完結します。',
        liveMetricKey: 'candidates',
        liveActionLabel: 'ディスカバリーへ',
        liveActionTarget: { type: 'view', view: 'discovery' },
      },
      {
        id: 'ov_admin',
        stepNumber: 'F',
        kind: 'agent',
        title: 'AI自律運営コンソール',
        subtitle: '問い合わせAI返信案・異常検知・オーナー通知',
        screenLabel: '運営管理（オーナー専用）',
        x: 384,
        y: 420,
        userAction: 'メール通知が届いたときだけ開き、AI下書きを承認・送信またはアラート解消。',
        agentBehavior:
          '裏側でシステム稼働・API予算・顧客問い合わせを自動診断し、意思決定の負担を極小化します。',
        resultOutcome:
          '最小の運営工数でSaaS全体の信頼性と問い合わせ品質を維持します。',
        liveActionLabel: 'プラン・アカウントへ',
        liveActionTarget: { type: 'view', view: 'account' },
      },
      {
        id: 'ov_pipeline',
        stepNumber: 'D',
        kind: 'outcome',
        title: 'マイパイプライン',
        subtitle: '検討ステージ・担当者・期日・CSV出力',
        screenLabel: 'マイパイプライン（カンバン/一覧）',
        x: 748,
        y: 112,
        userAction: '保存した候補を「要調査 → コンタクト準備 → 面談設定 → 検討中」へ進める。',
        agentBehavior:
          'ディスカバリーの保存操作と双方向同期し、メモやアクション履歴を永続化します。',
        resultOutcome:
          '発掘した有望起業家との面談進捗をチーム全体で追跡できます。',
        liveMetricKey: 'pipeline',
        liveActionLabel: 'パイプラインへ',
        liveActionTarget: { type: 'view', view: 'pipeline' },
      },
      {
        id: 'ov_reports',
        stepNumber: 'E',
        kind: 'screen',
        title: 'ダイジェスト＆データ接続',
        subtitle: '週次ハイライト集約・ソース稼働確認',
        screenLabel: 'ダイジェスト / データ接続状況',
        x: 748,
        y: 336,
        userAction: '週次定例前にダイジェストを確認し、必要に応じてデータソースを手動同期。',
        agentBehavior:
          '直近の複数投資家集中候補とテーマ高適合候補を自動でサマリー化します。',
        resultOutcome:
          '週次レビューやパートナー共有資料の元ネタが自動生成されます。',
        liveActionLabel: 'ダイジェストへ',
        liveActionTarget: { type: 'view', view: 'reports' },
      },
    ],
    edges: [
      {
        id: 'e_ov_1',
        from: 'ov_landing',
        to: 'ov_onboard',
        triggerLabel: '新規 / 30秒設定',
        tone: 'primary',
        isMainPath: true,
      },
      {
        id: 'e_ov_2',
        from: 'ov_landing',
        to: 'ov_discovery',
        triggerLabel: 'デモ環境を開く',
        tone: 'signal',
      },
      {
        id: 'e_ov_3',
        from: 'ov_onboard',
        to: 'ov_discovery',
        triggerLabel: 'TOP3へ反映',
        tone: 'signal',
        isMainPath: true,
      },
      {
        id: 'e_ov_4',
        from: 'ov_discovery',
        to: 'ov_pipeline',
        triggerLabel: 'S：検討へ保存',
        tone: 'signal',
        isMainPath: true,
      },
      {
        id: 'e_ov_5',
        from: 'ov_discovery',
        to: 'ov_reports',
        triggerLabel: '週次集計',
        tone: 'primary',
        isMainPath: true,
      },
      {
        id: 'e_ov_6',
        from: 'ov_landing',
        to: 'ov_admin',
        triggerLabel: '問い合わせ受信',
        tone: 'warning',
      },
      {
        id: 'e_ov_7',
        from: 'ov_admin',
        to: 'ov_discovery',
        triggerLabel: '安全稼働を維持',
        tone: 'muted',
      },
    ],
  },
];

export function getFlowScenario(id: FlowScenarioId): FlowScenario {
  return FLOW_SCENARIOS.find((s) => s.id === id) ?? FLOW_SCENARIOS[0];
}

export interface NodePositionMap {
  [nodeId: string]: { x: number; y: number };
}

export function getInitialPositions(scenario: FlowScenario): NodePositionMap {
  const map: NodePositionMap = {};
  for (const node of scenario.nodes) {
    map[node.id] = { x: node.x, y: node.y };
  }
  return map;
}

export interface EdgeGeometry {
  d: string;
  labelX: number;
  labelY: number;
}

export function computeBezierEdgePath(
  from: { x: number; y: number },
  to: { x: number; y: number },
  width = NODE_WIDTH,
  height = NODE_HEIGHT
): EdgeGeometry {
  const fromCx = from.x + width / 2;
  const fromCy = from.y + height / 2;
  const toCx = to.x + width / 2;
  const toCy = to.y + height / 2;
  const dx = toCx - fromCx;
  const dy = toCy - fromCy;

  let startX: number;
  let startY: number;
  let endX: number;
  let endY: number;
  let c1x: number;
  let c1y: number;
  let c2x: number;
  let c2y: number;

  if (Math.abs(dx) >= Math.abs(dy) * 0.75) {
    // Horizontal connection (Right -> Left, or Left -> Right)
    const goingRight = dx >= 0;
    startX = goingRight ? from.x + width : from.x;
    startY = fromCy;
    endX = goingRight ? to.x : to.x + width;
    endY = toCy;
    const curve = Math.max(48, Math.min(140, Math.abs(endX - startX) * 0.45));
    c1x = goingRight ? startX + curve : startX - curve;
    c1y = startY;
    c2x = goingRight ? endX - curve : endX + curve;
    c2y = endY;
  } else {
    // Vertical connection (Bottom -> Top, or Top -> Bottom)
    const goingDown = dy >= 0;
    startX = fromCx;
    startY = goingDown ? from.y + height : from.y;
    endX = toCx;
    endY = goingDown ? to.y : to.y + height;
    const curve = Math.max(40, Math.min(120, Math.abs(endY - startY) * 0.45));
    c1x = startX;
    c1y = goingDown ? startY + curve : startY - curve;
    c2x = endX;
    c2y = goingDown ? endY - curve : endY + curve;
  }

  // Cubic Bézier midpoint at t = 0.5
  const labelX = 0.125 * startX + 0.375 * c1x + 0.375 * c2x + 0.125 * endX;
  const labelY = 0.125 * startY + 0.375 * c1y + 0.375 * c2y + 0.125 * endY;

  const d = `M ${Math.round(startX)} ${Math.round(startY)} C ${Math.round(c1x)} ${Math.round(c1y)}, ${Math.round(c2x)} ${Math.round(c2y)}, ${Math.round(endX)} ${Math.round(endY)}`;
  return { d, labelX: Math.round(labelX), labelY: Math.round(labelY) };
}

export interface OutgoingBranch {
  edge: FlowEdge;
  targetNode: FlowNode;
}

export function getOutgoingBranches(
  scenario: FlowScenario,
  nodeId: string
): OutgoingBranch[] {
  const nodeMap = new Map(scenario.nodes.map((n) => [n.id, n]));
  return scenario.edges
    .filter((e) => e.from === nodeId)
    .map((edge) => {
      const targetNode = nodeMap.get(edge.to);
      return targetNode ? { edge, targetNode } : null;
    })
    .filter((item): item is OutgoingBranch => item !== null);
}

export function getIncomingBranches(
  scenario: FlowScenario,
  nodeId: string
): Array<{ edge: FlowEdge; sourceNode: FlowNode }> {
  const nodeMap = new Map(scenario.nodes.map((n) => [n.id, n]));
  return scenario.edges
    .filter((e) => e.to === nodeId)
    .map((edge) => {
      const sourceNode = nodeMap.get(edge.from);
      return sourceNode ? { edge, sourceNode } : null;
    })
    .filter(
      (item): item is { edge: FlowEdge; sourceNode: FlowNode } => item !== null
    );
}

export function getFlowBoundingBox(
  positions: NodePositionMap,
  width = NODE_WIDTH,
  height = NODE_HEIGHT
): { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number } {
  const coords = Object.values(positions);
  if (coords.length === 0) {
    return { minX: 0, minY: 0, maxX: width, maxY: height, width, height };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of coords) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x + width > maxX) maxX = p.x + width;
    if (p.y + height > maxY) maxY = p.y + height;
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

export function computeFitTransform(
  bbox: { minX: number; minY: number; width: number; height: number },
  viewportWidth: number,
  viewportHeight: number,
  padding = 48
): { scale: number; x: number; y: number } {
  const availW = Math.max(200, viewportWidth - padding * 2);
  const availH = Math.max(180, viewportHeight - padding * 2);
  const rawScale = Math.min(availW / bbox.width, availH / bbox.height);
  const scale = Math.max(0.45, Math.min(1, Number(rawScale.toFixed(3))));
  const scaledW = bbox.width * scale;
  const scaledH = bbox.height * scale;
  const x = Math.round((viewportWidth - scaledW) / 2 - bbox.minX * scale);
  const y = Math.round((viewportHeight - scaledH) / 2 - bbox.minY * scale);
  return { scale, x, y };
}

export function advanceWalkthroughStep(
  scenario: FlowScenario,
  currentNodeId: string,
  direction: 'next' | 'prev'
): string {
  const order = scenario.walkthroughOrder;
  if (order.length === 0) return currentNodeId;
  const idx = order.indexOf(currentNodeId);
  if (idx < 0) return order[0];
  if (direction === 'next') {
    return order[Math.min(order.length - 1, idx + 1)];
  }
  return order[Math.max(0, idx - 1)];
}
