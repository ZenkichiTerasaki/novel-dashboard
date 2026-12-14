# AWS マネジメントコンソール構築手順書（novel-dashboard）

作成日: 2026-11-27  
対象構成: **Amazon S3 + CloudFront / Amazon RDS (PostgreSQL 16) / Amazon ECR + AWS App Runner / AWS Amplify Hosting**

> [!NOTE]
> この手順書は、`novel-dashboard` の Step 1（ローカル移行準備）完了後に、**AWS マネジメントコンソール（ブラウザ画面）で実際にクリックして構築する手順**を順番通りにまとめたものです。  
> 全体設計・アーキテクチャの背景は [docs/1127.md](./1127.md) を参照してください。

---

## 0. 作業前の共通ルール・メモ帳

### リージョンを統一する

- AWS コンソール右上のリージョン表示が **`アジアパシフィック (東京) ap-northeast-1`** になっていることを常に確認してください。
- 例外は **CloudFront 用の ACM SSL 証明書を作る場合のみ `米国東部 (バージニア北部) us-east-1`** です（Part 6 で明記）。

### 作業中に控えておく値（メモ欄）
手順を進める中で発行される値をここにメモしておくと、後半の環境変数設定がスムーズです。

| 項目 | 値（メモ用） |
| :--- | :--- |
| AWS アカウント ID（12桁） | `161824122261` |
| S3 バケット名 | `novel-dashboard-assets-20261129-aws` |
| CloudFront ドメイン | `https://dinjm55j5icbb.cloudfront.net` |
| RDS エンドポイント | `____________.ap-northeast-1.rds.amazonaws.com` |
| RDS パスワード | （Secrets Manager へ保存・Git には絶対書かない） |
| ECR リポジトリ URI | `<ACCOUNT_ID>.dkr.ecr.ap-northeast-1.amazonaws.com/novel-dashboard-api` |
| App Runner API URL | `https://____________.ap-northeast-1.awsapprunner.com` |
| Amplify フロント URL | `https://main.____________.amplifyapp.com` |

---

## Part 1: セキュリティ初期設定 ＆ 予算アラート（最初に1回だけ・必須）

### 1-1. ルートユーザーの MFA（多要素認証）を有効化
1. コンソール上部検索バーで **`IAM`** と検索して開く。
2. ダッシュボードの「セキュリティに関する推奨事項」→ **「MFA を追加」** をクリック。
3. **認証アプリケーション**（Google Authenticator / Microsoft Authenticator 等）を選択し、QR コードを読み取って有効化する。

### 1-2. AWS Budgets（課金アラート）を設定する
想定外の課金を防ぐため、**リソース作成前に必ず設定**します。
1. コンソール上部検索バーで **`Billing and Cost Management`**（請求とコスト管理）を開く。
2. 左メニューの **「予算 (Budgets)」** → **「予算を作成」** をクリック。
3. **「テンプレートを使用」** → **「毎月のコスト予算」** を選択。
4. 以下を入力して **「予算を作成」** をクリック：
   - **予算名**: `novel-dashboard-monthly-budget`
   - **予算額**: 例 `20` USD（自分の許容額に調整）
   - **E メール受信者**: 自分のメールアドレス
   - ※デフォルトで「実績 85%」「実績 100%」「予測 100%」到達時にメール通知が届きます。

### 1-3. 作業用 IAM ユーザーの作成（ローカル CLI ＆ 普段のログイン用）
ルートユーザーのまま作業せず、作業用 IAM ユーザーを作ります。
1. **`IAM`** コンソール → 左メニュー **「ユーザー」** → **「ユーザーの作成」**。
2. ユーザー名（例: `novel-admin`）を入力し、**「AWS マネジメントコンソールへのユーザーアクセスを提供する」** にチェック → **「IAM ユーザーを作成します」** を選択 → パスワード設定。
3. 許可の設定: **「ポリシーを直接アタッチする」** → **`AdministratorAccess`** にチェック → 作成。
4. 作成したユーザーを開き、**「セキュリティ認証情報」** タブから以下を設定：
   - **MFA デバイス** を割り当て。
   - **「アクセスキーを作成」** → ユースケース「コマンドラインインターフェイス (CLI)」を選択して作成し、ローカル PC で `aws configure` に設定する（リージョンは `ap-northeast-1`）。
     ```bash
     aws configure
     # 接続確認
     aws sts get-caller-identity
     ```

---

## Part 2: Amazon S3 + CloudFront 構築 ＆ ローカルからの疎通テスト

最初にストレージだけ AWS へつなぎ、**ローカルで動いているアプリから S3 へアップロード＆CloudFront 経由でプレビュー表示**できることを確認します。

### 2-1. S3 バケットの作成
1. コンソール上部検索バーで **`S3`** を開く → **「バケットを作成」**。
2. 以下を設定して作成（東京リージョン `ap-northeast-1`）：
   - **バケット名**: 世界中で一意な名前（例: `novel-dashboard-assets-20261127-xxxx`）
   - **オブジェクト所有者**: `ACL 無効 (推奨)`
   - **パブリックアクセスをすべてブロック**: **すべてチェック（ON のまま）**
   - **バケットのバージョニング**: 無効（必要なら有効）
   - **デフォルトの暗号化**: `Amazon S3 マネージドキー (SSE-S3)`
3. 作成したバケットを開き、**「アクセス許可」** タブ → 一番下の **「Cross-Origin Resource Sharing (CORS)」** → **「編集」** をクリックし、以下を貼り付けて保存：
   ```json
   [
     {
       "AllowedHeaders": ["*"],
       "AllowedMethods": ["GET", "HEAD", "PUT"],
       "AllowedOrigins": [
         "http://localhost:3001"
       ],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3000
     }
   ]
   ```
   > [!TIP]
   > Part 5〜6 でフロントエンドの本番 URL（Amplify URL や独自ドメイン）が決まったら、`AllowedOrigins` にその `https://...` URL を追加してください。

### 2-2. CloudFront ディストリビューションの作成（OAC で安全に配信）
S3 を非公開のまま、CloudFront 経由でのみ画像・音声を高速配信します。
1. コンソール上部検索バーで **`CloudFront`** を開く → **「ディストリビューションを作成」**。
2. **オリジン** セクション：
   - **オリジンドメイン**: 2-1 で作成した S3 バケットを選択。
   - **オリジンアクセス**: **「Origin access control settings (recommended)」** を選択。
   - **「コントロール設定を作成」** → そのまま **「作成」** をクリックし、作成された OAC を選択。
3. **デフォルトのキャッシュビヘイビア** セクション：
   - **ビューワープロトコルポリシー**: `Redirect HTTP to HTTPS`
   - **許可された HTTP メソッド**: `GET, HEAD`
   - **キャッシュポリシー**: `CachingOptimized`
4. **ウェブアプリケーションファイアウォール (WAF)**: 個人・小規模用途では課金節約のため **「セキュリティ保護を有効にしない」** を選択。
5. **「ディストリビューションを作成」** をクリック。
6. 作成直後に画面上部に表示される黄色バナー **「S3 バケットポリシーを更新する必要があります」** の **「ポリシーをコピー」** ボタンをクリック。
7. **`S3`** コンソール → 対象バケット → **「アクセス許可」** タブ → **「バケットポリシー」** → **「編集」** → コピーした JSON を貼り付けて保存。
8. CloudFront 一覧画面の **「ディストリビューションドメイン名」**（`https://dxxxxxxxx.cloudfront.net`）をメモ。

### 2-3. バックエンド用 S3 最小権限 IAM ポリシーの作成
1. **`IAM`** コンソール → 左メニュー **「ポリシー」** → **「ポリシーを作成」** → **「JSON」** タブを選択。
2. `<BUCKET_NAME>` を自分の S3 バケット名に書き換えて貼り付け：
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "ListProjectAssets",
         "Effect": "Allow",
         "Action": ["s3:ListBucket"],
         "Resource": "arn:aws:s3:::<BUCKET_NAME>",
         "Condition": {
           "StringLike": {
             "s3:prefix": ["projects/*"]
           }
         }
       },
       {
         "Sid": "ManageProjectAssetObjects",
         "Effect": "Allow",
         "Action": [
           "s3:GetObject",
           "s3:PutObject",
           "s3:DeleteObject"
         ],
         "Resource": "arn:aws:s3:::<BUCKET_NAME>/projects/*"
       }
     ]
   }
   ```
3. ポリシー名: **`novel-dashboard-s3-assets-policy`** で作成。

### 2-4. ローカル環境から S3 連携を疎通テストする（任意・おすすめ）
本番デプロイ前に S3 連携だけ単体確認したい場合は、以下を行います。
1. ローカルテスト用 IAM ユーザー（例: `novel-local-s3-dev`）を作成し、2-3 の `novel-dashboard-s3-assets-policy` のみをアタッチ → アクセスキーを発行。
2. `backend/.env`（Git 無視対象）に一時的に以下を追加し、`docker-compose.yml` の `ASSET_STORAGE_DRIVER` を一時的に `s3` に変更（または `.env` で渡す）：
   ```env
   ASSET_STORAGE_DRIVER=s3
   AWS_REGION=ap-northeast-1
   S3_BUCKET_NAME=novel-dashboard-assets-xxxx
   AWS_ACCESS_KEY_ID=AKIA...
   AWS_SECRET_ACCESS_KEY=...
   ```
3. `frontend/.env.local` に以下を設定：
   ```env
   NEXT_PUBLIC_API_URL=http://localhost:3000
   NEXT_PUBLIC_ASSET_BASE_URL=https://dxxxxxxxx.cloudfront.net
   ```
4. `docker compose restart api` およびフロントエンド再起動後、アセット管理画面に `Storage: AWS S3` と表示され、画像アップロード → S3 バケットに `projects/{id}/characters/...` が作成され、ゲームプレビューに表示されれば **Part 2 成功**！
   - ※テスト終了後、本番デプロイではアクセスキーは使わず **IAM ロール** を使用するため、ローカルテスト用キーは不要になったら無効化・削除しておくと安全です。

---

## Part 3: セキュリティグループ ＆ Amazon RDS（PostgreSQL 16）構築

### 3-1. セキュリティグループを 2 つ作成する
1. コンソール上部検索バーで **`VPC`** を開く → 左メニュー **「セキュリティグループ」** → **「セキュリティグループを作成」**。
2. **1つ目（API 用）**:
   - **セキュリティグループ名**: `novel-dashboard-api-sg`
   - **説明**: `Security group for novel-dashboard API`
   - **VPC**: デフォルト VPC を選択（VPC ID をメモしておく）
   - **インバウンドルール**: なし（App Runner VPC Connector はアウトバウンド専用のため不要）
   - **アウトバウンドルール**: すべてのトラフィック `0.0.0.0/0`（デフォルトのまま）
   - **作成**をクリック。
3. **2つ目（RDS 用）**:
   - **セキュリティグループ名**: `novel-dashboard-rds-sg`
   - **説明**: `Security group for novel-dashboard PostgreSQL`
   - **VPC**: 1つ目と同じ VPC を選択
   - **インバウンドルール** → **「ルールを追加」**:
     - **タイプ**: `PostgreSQL`（ポート `5432`）
     - **ソース**: `カスタム` → 検索欄で **`novel-dashboard-api-sg`** を選択（※`0.0.0.0/0` は絶対に設定しない）
   - **作成**をクリック。

### 3-2. Amazon RDS（PostgreSQL 16）の作成
1. コンソール上部検索バーで **`RDS`** を開く → 左メニュー **「データベース」** → **「データベースの作成」**。
2. 以下を選択・入力：
   - **データベース作成方法**: `標準作成`
   - **エンジンのオプション**: `PostgreSQL` / バージョン `PostgreSQL 16.x`
   - **テンプレート**: `無料利用枠`（無料枠対象外の場合は `開発/テスト`）
   - **DB インスタンス識別子**: `novel-dashboard-db`
   - **マスターユーザー名**: `postgres`
   - **認証情報管理**: `セルフマネージド` → 強力なマスターパスワードを設定して控える
   - **DB インスタンスクラス**: バースト可能クラス → **`db.t4g.micro`**
   - **ストレージ**: `汎用 SSD (gp3)` / 割り当てストレージ `20` GiB
   - **接続**:
     - **VPC**: 3-1 と同じ VPC
     - **パブリックアクセス**: **「なし」**（インターネットから遮断）
     - **VPC セキュリティグループ**: `既存のものを選択` → `default` を外し、**`novel-dashboard-rds-sg`** を選択
   - **追加設定**（折りたたまれているので開く）：
     - **最初のデータベース名**: **`novel_dashboard`**（※重要！入れ忘れるとデフォルトDBが作られません）
     - **自動バックアップを有効にする**: チェック（保持期間 `7` 日）
3. **「データベースの作成」** をクリック（ステータスが「利用可能」になるまで 5〜10 分ほど待ちます）。
4. 完了後、インスタンス詳細画面の **「接続とセキュリティ」** タブから **エンドポイント** をメモ。

### 3-3. Secrets Manager に `DATABASE_URL` を保存する
1. コンソール上部検索バーで **`Secrets Manager`** を開く → **「新しいシークレットを保存する」**。
2. **シークレットのタイプ**: `その他のシークレットのタイプ`。
3. **「プレーンテキスト」** タブをクリックし、既存の JSON 雛形をすべて消して以下をそのまま 1 行で入力（`<PASSWORD>` と `<RDS_ENDPOINT>` を置換）：
   ```text
   postgresql://postgres:<PASSWORD>@<RDS_ENDPOINT>:5432/novel_dashboard?sslmode=require
   ```
   > [!IMPORTANT]
   > パスワードに `@`, `:`, `/`, `?`, `#`, `%` などの記号が含まれる場合は URL エンコードするか、記号を含まない英数字のみのランダム32文字パスワードにするとトラブルを防げます。また、RDS は SSL 接続を要求するため末尾の **`?sslmode=require`** を付けておきます。
4. **シークレット名**: `novel-dashboard/prod/database-url` → 作成。
5. 作成したシークレットの詳細画面から **「シークレットの ARN」**（`arn:aws:secretsmanager:ap-northeast-1:...`）をメモ。

---

## Part 4: バックエンド API デプロイ（Amazon ECR + AWS App Runner）

### 4-1. ECR リポジトリ作成 ＆ 本番イメージのプッシュ
1. コンソール上部検索バーで **`Elastic Container Registry (ECR)`** を開く → **「リポジトリを作成」**。
2. 可視性: `プライベート` / リポジトリ名: **`novel-dashboard-api`** → **作成**。
3. ローカル PC のターミナル（リポジトリルート `novel-dashboard/`）から、本番用マルチステージ `backend/Dockerfile` をビルド＆プッシュ：
   ```bash
   # 1. ECR にログイン（<ACCOUNT_ID> を自分の12桁IDに置換）
   aws ecr get-login-password --region ap-northeast-1 | docker login --username AWS --password-stdin <ACCOUNT_ID>.dkr.ecr.ap-northeast-1.amazonaws.com

   # 2. 本番イメージ（prod ステージ）をビルド
   docker build --target prod -t novel-dashboard-api:latest ./backend

   # 3. タグ付け & プッシュ
   docker tag novel-dashboard-api:latest <ACCOUNT_ID>.dkr.ecr.ap-northeast-1.amazonaws.com/novel-dashboard-api:latest
   docker push <ACCOUNT_ID>.dkr.ecr.ap-northeast-1.amazonaws.com/novel-dashboard-api:latest
   ```

### 4-2. App Runner インスタンス用 IAM ロール作成（S3 & Secrets 読み取り権限）
1. **`IAM`** コンソール → 左メニュー **「ポリシー」** → **「ポリシーを作成」** → **JSON** タブで、Secrets Manager 読み取りポリシーを作成（`<SECRET_ARN>` を 3-3 でメモした ARN に置換）：
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Action": ["secretsmanager:GetSecretValue"],
         "Resource": "<SECRET_ARN>"
       }
     ]
   }
   ```
   - ポリシー名: **`novel-dashboard-read-db-secret-policy`**
2. 左メニュー **「ロール」** → **「ロールを作成」**：
   - **信頼されたエンティティタイプ**: `カスタム信頼ポリシー`
   - 以下を貼り付け：
     ```json
     {
       "Version": "2012-10-17",
       "Statement": [
         {
           "Effect": "Allow",
           "Principal": {
             "Service": "tasks.apprunner.amazonaws.com"
           },
           "Action": "sts:AssumeRole"
         }
       ]
     }
     ```
   - **許可を追加** で以下の 2 つにチェック：
     - `novel-dashboard-s3-assets-policy`（Part 2-3 で作成）
     - `novel-dashboard-read-db-secret-policy`（上記で作成）
   - ロール名: **`novel-dashboard-apprunner-instance-role`** → 作成。

### 4-3. App Runner の VPC コネクタ作成（RDS への接続経路）
1. コンソール上部検索バーで **`App Runner`** を開く → 左メニュー **「VPC コネクタ」** → **「作成」**。
2. 以下を設定して作成：
   - **VPC コネクタ名**: `novel-dashboard-vpc-connector`
   - **VPC**: Part 3 と同じ VPC
   - **サブネット**: 2 つ以上のサブネットを選択
   - **セキュリティグループ**: **`novel-dashboard-api-sg`** を選択

### 4-4. App Runner サービスの作成 ＆ 初回マイグレーション自動実行
1. **`App Runner`** → **「サービスを作成」**。
2. **ステップ 1: ソースとデプロイ**：
   - **リポジトリタイプ**: `コンテナレジストリ` / **プロバイダ**: `Amazon ECR`
   - **コンテナイメージ URI**: 「参照」から `novel-dashboard-api` の `latest` を選択。
   - **デプロイトリガー**: `手動`（CI/CD 導入時に自動へ変更可能）
   - **ECR アクセスロール**: `新しいサービスロールを作成`（自動で作成される）
3. **ステップ 2: サービスの設定**：
   - **サービス名**: `novel-dashboard-api`
   - **仮想 CPU / メモリ**: `0.25 vCPU` / `0.5 GB`（または `0.5 vCPU` / `1 GB`）※小規模なら最小構成で十分
   - **ポート**: **`3000`**
   - **開始コマンド**（※初回デプロイ時に自動でマイグレーションを流す設定）：
     ```text
     sh -c "npx prisma migrate deploy && node dist/main"
     ```
     > [!TIP]
     > `backend/package.json` の `dependencies` に `prisma` が含まれており、本番イメージにも `prisma/migrations/` が同梱済みのため、踏み台サーバーなしに安全かつ冪等に `prisma migrate deploy` が実行されます。
   - **環境変数**:
     - **プレーンテキスト環境変数**（追加）:
       | キー | 値 |
       | :--- | :--- |
       | `NODE_ENV` | `production` |
       | `PORT` | `3000` |
       | `COOKIE_SECURE` | `true` |
       | `COOKIE_SAME_SITE` | `none`（※Part 5 の一時テスト用。Part 6 で独自ドメイン化したら `lax` へ変更） |
       | `ASSET_STORAGE_DRIVER` | `s3` |
       | `AWS_REGION` | `ap-northeast-1` |
       | `S3_BUCKET_NAME` | `novel-dashboard-assets-xxxx`（Part 2-1 のバケット名） |
       | `CORS_ORIGIN` | `http://localhost:3001`（※Part 5 で Amplify URL が確定したら差し替え） |
     - **シークレット環境変数**（「AWS Secrets Manager」から追加）：
       | キー | ソース |
       | :--- | :--- |
       | `DATABASE_URL` | Part 3-3 で作成した `novel-dashboard/prod/database-url` の ARN |
   - **ヘルスチェック**:
     - プロトコル: `HTTP`
     - パス: **`/health`**
   - **セキュリティ** → **インスタンスロール**: **`novel-dashboard-apprunner-instance-role`**（4-2 で作成）を選択。
   - **ネットワーキング** → **送信ネットワークトラフィック**: `カスタム VPC` → **`novel-dashboard-vpc-connector`**（4-3 で作成）を選択。
4. **「作成してデプロイ」** をクリック（初回起動に 3〜5 分ほどかかります）。
5. ステータスが **`Running`** になったら、発行された **デフォルトドメイン** にアクセスして疎通確認：
   - ブラウザで `https://<APP_RUNNER_URL>/health` を開き、`{"status":"ok","database":"connected",...}` が返れば **RDS 接続＆マイグレーション＆API 起動すべて成功**！

---

## Part 5: フロントエンド デプロイ（AWS Amplify Hosting）

### 5-1. GitHub リポジトリを Amplify に接続
※先にローカルの最新変更を GitHub へ `git push` しておきます。

1. コンソール上部検索バーで **`AWS Amplify`** を開く → **「新しいアプリを作成」**。
2. **「GitHub」** を選択して認証 → リポジトリ `novel-dashboard`・ブランチ `main` を選択。
3. **「アプリはモノレポです」** にチェックを入れ、ルートディレクトリに **`frontend`** を入力。
4. **詳細設定 → 環境変数** に以下を追加：
   | キー | 値 |
   | :--- | :--- |
   | `NEXT_PUBLIC_API_URL` | `https://<APP_RUNNER_URL>`（末尾スラッシュなし） |
   | `NEXT_PUBLIC_ASSET_BASE_URL` | `https://<CLOUDFRONT_DOMAIN>`（末尾スラッシュなし） |
5. **「保存してデプロイ」** をクリック（初回ビルドに 3〜5 分）。
6. 発行された Amplify の URL（`https://main.xxxxxxxx.amplifyapp.com`）をメモ。

### 5-2. CORS 設定を本番フロント URL へ更新する（2 箇所）
1. **App Runner (`novel-dashboard-api`)** → **「設定」** タブ → **「環境変数」** を編集：
   - `CORS_ORIGIN` を `https://main.xxxxxxxx.amplifyapp.com` に更新して再デプロイ。
2. **S3 バケット** → **「アクセス許可」** タブ → **CORS** を編集し、`AllowedOrigins` に `https://main.xxxxxxxx.amplifyapp.com` を追加。

### 5-3. 本番環境での動作確認
ブラウザ（まずは Chrome / Edge 推奨）で Amplify の URL を開き、以下を一通りテストします：
1. 新規ユーザー登録 → 自動ログイン → ページリロードしてもログインが維持されること。
2. プロジェクト作成 → アセット管理画面で `Storage: AWS S3` が表示されること。
3. 立ち絵・背景画像をアップロード → S3 に保存され、シナリオ編集画面のプレビューに CloudFront 経由で表示されること。
4. 別アカウントを作成 → メンバー管理タブから `VIEWER` / `EDITOR` として招待し、ロール別 UI と権限制御が動くこと。

---

## Part 6: 独自ドメイン・HTTPS・運用コスト管理（本番仕上げ）

> [!IMPORTANT]
> Part 5 の一時ドメイン構成（`*.amplifyapp.com` ↔ `*.awsapprunner.com`）は別ドメイン扱いになるため、Safari などの ITP（クロスサイト Cookie 制限）でログイン維持が不安定になる場合があります。  
> **仲間内・実運用では独自ドメインを取得し、サブドメイン統一（例: `app.example.com` / `api.example.com` / `assets.example.com`）へ切り替えることを強く推奨します。**

### 6-1. 独自ドメインの割り当て（Route 53 + ACM）
1. **`Route 53`** でドメインを取得（または他社取得ドメインのホストゾーンを作成）。
2. 各サービスにカスタムドメインを設定：
   - **Amplify**: `app.example.com`（Amplify コンソールの「ドメイン管理」から数クリックで ACM 証明書発行＋DNS 設定まで自動化可能）。
   - **App Runner**: `api.example.com`（App Runner の「カスタムドメイン」からリンクし、表示された CNAME レコードを Route 53 に登録）。
   - **CloudFront**: `assets.example.com`（**`us-east-1`** の ACM で証明書を作成し、CloudFront の代替ドメイン名に設定＋Route 53 で Alias レコード追加）。
3. 環境変数を最終値に更新してセキュリティを最大化：
   - **App Runner**:
     - `CORS_ORIGIN=https://app.example.com`
     - `COOKIE_SECURE=true`
     - `COOKIE_SAME_SITE=lax`
     - `COOKIE_DOMAIN=.example.com`
   - **Amplify**:
     - `NEXT_PUBLIC_API_URL=https://api.example.com`
     - `NEXT_PUBLIC_ASSET_BASE_URL=https://assets.example.com`
   - **S3 CORS**: `AllowedOrigins` を `["https://app.example.com"]` に絞る。

### 6-2. CloudWatch Logs の保持期間設定（課金防止）
1. コンソール上部検索バーで **`CloudWatch`** → 左メニュー **「ロググループ」**。
2. `/aws/apprunner/novel-dashboard-api/...` のロググループを開き、**「保持設定」** をデフォルトの「失効しない」から **`14 日`** または **`30 日`** に変更する。

### 6-3. 使わない期間の一時停止・課金節約メモ
- **App Runner**: サービス詳細画面の **「アクション → 一時停止」** でコンピュート課金を止められる（再開も1クリック）。
- **RDS**: DB インスタンス詳細の **「アクション → 一時的に停止」** で停止可能（※ただし **7 日経過すると AWS 仕様で自動再開する** 点に注意）。長期停止する場合はスナップショットを取ってから削除するのが最も確実です。
- **S3 / CloudFront / Amplify**: ほぼ従量課金のため、アクセスが少ない間は数円〜数十円/月程度に収まります。

---

## トラブルシューティング早見表

| 症状 | 主な原因と確認箇所 |
| :--- | :--- |
| App Runner のデプロイがヘルスチェック失敗でロールバックされる | ① `novel-dashboard-rds-sg` のインバウンド 5432 に `novel-dashboard-api-sg` が入っているか ② `DATABASE_URL` のパスワード・DB名 `novel_dashboard`・`?sslmode=require` が正しいか ③ CloudWatch Logs（アプリケーションログ）を確認 |
| ログイン自体は `200 OK` なのに画面遷移すると `/login` に戻される | Cookie がブラウザに保存・送信されていない。クロスドメイン時は `COOKIE_SAME_SITE=none` + `COOKIE_SECURE=true` が必須。独自ドメイン時は `COOKIE_DOMAIN=.example.com` と `CORS_ORIGIN` の一致を確認 |
| S3 へのアップロード時にブラウザで `CORS error` が出る | S3 バケットの CORS 設定の `AllowedOrigins` に現在のフロントエンド URL（`https://...`、末尾スラッシュなし）が含まれているか、`PUT` が許可されているか確認 |
| 画像アップロードは成功するのにプレビューで画像が表示されない（403） | CloudFront の OAC 用バケットポリシーが S3 に適用されているか、`NEXT_PUBLIC_ASSET_BASE_URL` の末尾に余計なスラッシュやパス違いがないか確認 |
