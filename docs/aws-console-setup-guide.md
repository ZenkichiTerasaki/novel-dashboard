# AWS マネジメントコンソール構築手順書（novel-dashboard）

作成日: 2026-11-27  
最終更新日: 2026-12-17（**AWS App Runner 新規利用終了に伴い Amazon ECS Express Mode 構成へ改訂**）  
対象構成: **Amazon S3 + CloudFront / Amazon RDS (PostgreSQL 16) / Amazon ECR + Amazon ECS Express Mode / AWS Amplify Hosting**

> [!NOTE]
> この手順書は、`novel-dashboard` の Step 1（ローカル移行準備）完了後に、**AWS マネジメントコンソール（ブラウザ画面）で実際にクリックして構築する手順**を順番通りにまとめたものです。  
> 全体設計・アーキテクチャの背景は [docs/1127.md](./1127.md) を参照してください。

---

## ⚠️ 方針変更のお知らせ（2026-12-17 改訂：App Runner → Amazon ECS Express Mode）

### 背景
AWS 公式アナウンスの通り、**2026年4月30日をもって AWS App Runner は新規利用者の受付を終了**し、今後はセキュリティ・可用性の維持のみ（新機能追加なし）のメンテナンスモードへ移行しました。そのため、新規に App Runner サービスを作成することはできません。

### 今後の方針
バックエンド API のホスティング先を、AWS が公式の後継・推奨パスとして案内している **Amazon ECS Express Mode** へ切り替えます。

1. **Amazon ECS Express Mode を採用する理由**
   - App Runner と同じく **Amazon ECR のコンテナイメージを指定するだけ** で、Fargate 上の ECS サービス・Application Load Balancer（ALB）・HTTPS デフォルトドメイン（`https://<id>.ecs.ap-northeast-1.on.aws`）・Auto Scaling・CloudWatch Logs を一括自動構築できる。
   - **Part 1 〜 Part 4-1 で構築済みのリソース（S3 / CloudFront / RDS / Secrets Manager / ECR）をほぼそのまま流用できる**。
   - 裏側で作成される AWS リソース（ALB・Fargate・セキュリティグループ等）がアカウント内にそのまま可視化されるため、将来的な標準 ECS 構成や `infra/`（AWS CDK 等）へのコード化にもスムーズに接続できる。
2. **コスト・運用面の変化（必ず把握しておく点）**
   - App Runner はリクエスト待機中の課金を抑えられましたが、**ECS Express Mode はネイティブなゼロスケール（最小タスク数 0）に非対応**で、裏側で **ALB（固定費 約 $18〜$20/月）＋ Fargate 最小 1 タスク（0.25 vCPU / 0.5 GB で約 $9〜$10/月）** が常時稼働します。
   - そのため、RDS 無料利用枠の適用有無を含め、**常時稼働時の月額目安は約 $30〜$50 程度** になります。Part 1-2 の AWS Budgets のしきい値（例: `$20`）を超過しやすいため、予算額の見直し（例: `$40`〜`$50`）または「使わない期間の停止・削除運用」（Part 6-3 参照）を併用してください。
   - ※仮に ALB 固定費を極力削りたくなった場合は、将来的に EC2 極小構成や Lambda Web Adapter 等へ載せ替える選択肢もありますが、まずは現行の NestJS コンテナ構成のまま最小修正で稼働させられる **Amazon ECS Express Mode** で構築を完了させる方針とします。

### 4-2 完了時点での「修正が必要な点」と「そのまま使えるリソース」一覧

現在 **Part 4-2 まで完了している状態** から進める場合、やり直しが必要な箇所は **IAM ロール（4-2）のみ** です。それ以外の作成済みリソースはすべて活かせます。

| 完了済み手順 | 作成済みリソース | 今後の扱い | 修正・対応内容 |
| :--- | :--- | :--- | :--- |
| **Part 1-1〜1-3** | MFA / Budgets / IAM ユーザー | **継続利用（一部調整）** | Budgets の予算額（`$20`）を ECS Express Mode のコスト目安に合わせて見直し推奨 |
| **Part 2-1〜2-3** | S3 バケット / CloudFront / `novel-dashboard-s3-assets-policy` | **そのまま再利用** | 変更不要 |
| **Part 3-1** | `novel-dashboard-api-sg` / `novel-dashboard-rds-sg` | **そのまま再利用（連携確認あり）** | Express Mode のネットワーク設定で `novel-dashboard-api-sg` を紐づけるか、自動生成されたサービス用 SG を `novel-dashboard-rds-sg`（5432）に追加する（4-3〜4-4 で手順明記） |
| **Part 3-2〜3-3** | RDS (`novel-dashboard-db`) / Secrets Manager (`novel-dashboard/prod/database-url`) | **そのまま再利用** | 変更不要 |
| **Part 4-1** | ECR (`novel-dashboard-api`) ＆ プッシュ済みイメージ | **そのまま再利用** | 変更不要（ECS Express Mode のデプロイ元としてそのまま使用） |
| **Part 4-2（ポリシー）** | `novel-dashboard-read-db-secret-policy` | **そのまま再利用** | **ECS タスク実行ロール** へアタッチして流用 |
| **Part 4-2（ロール）** | `novel-dashboard-apprunner-instance-role` | **要削除・作り直し** | 信頼ポリシーが `tasks.apprunner.amazonaws.com` のため ECS では使用不可。削除し、ECS 用の **タスク実行ロール**・**タスクロール**（＋**インフラストラクチャロール**）を新規作成する（改訂版 4-2 参照） |
| **旧 Part 4-3** | App Runner VPC コネクタ | **不要（スキップ）** | ECS Fargate は VPC サブネット内で直接稼働するため VPC コネクタは不要 |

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
| Secrets Manager ARN | `arn:aws:secretsmanager:ap-northeast-1:161824122261:secret:novel-dashboard/prod/database-url-______` |
| ECR リポジトリ URI | `161824122261.dkr.ecr.ap-northeast-1.amazonaws.com/novel-dashboard-api` |
| ECS Express Mode API URL | `https://____________.ecs.ap-northeast-1.on.aws` |
| Amplify フロント URL | `https://main.____________.amplifyapp.com` |

---

## Part 1: セキュリティ初期設定 ＆ 予算アラート（完了済み）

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
   - **予算額**: 例 `20`〜`50` USD（自分の許容額に調整）
   - **E メール受信者**: 自分のメールアドレス
   - ※デフォルトで「実績 85%」「実績 100%」「予測 100%」到達時にメール通知が届きます。
   > [!NOTE]
   > ECS Express Mode へ切り替えた場合、ALB（約 $18〜$20/月）＋ Fargate（約 $9〜$10/月〜）の固定費が発生します。`$20` のままだと初月からアラートが届きやすいため、必要に応じて予算額を見直してください。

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

## Part 2: Amazon S3 + CloudFront 構築 ＆ ローカルからの疎通テスト（完了済み）

最初にストレージだけ AWS へつなぎ、**ローカルで動いているアプリから S3 へアップロード＆CloudFront 経由でプレビュー表示**できることを確認します。

### 2-1. S3 バケットの作成
1. コンソール上部検索バーで **`S3`** を開く → **「バケットを作成」**。
2. 以下を設定して作成（東京リージョン `ap-northeast-1`）：
   - **バケット名**: 世界中で一意な名前（例: `novel-dashboard-assets-20261129-aws`）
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
   S3_BUCKET_NAME=novel-dashboard-assets-20261129-aws
   AWS_ACCESS_KEY_ID=AKIA...
   AWS_SECRET_ACCESS_KEY=...
   ```
3. `frontend/.env.local` に以下を設定：
   ```env
   NEXT_PUBLIC_API_URL=http://localhost:3000
   NEXT_PUBLIC_ASSET_BASE_URL=https://dinjm55j5icbb.cloudfront.net
   ```
4. `docker compose restart api` およびフロントエンド再起動後、アセット管理画面に `Storage: AWS S3` と表示され、画像アップロード → S3 バケットに `projects/{id}/characters/...` が作成され、ゲームプレビューに表示されれば **Part 2 成功**！
   - ※テスト終了後、本番デプロイではアクセスキーは使わず **IAM ロール** を使用するため、ローカルテスト用キーは不要になったら無効化・削除しておくと安全です。

---

## Part 3: セキュリティグループ ＆ Amazon RDS（PostgreSQL 16）構築（完了済み）

### 3-1. セキュリティグループを 2 つ作成する
1. コンソール上部検索バーで **`VPC`** を開く → 左メニュー **「セキュリティグループ」** → **「セキュリティグループを作成」**。
2. **1つ目（API 用）**:
   - **セキュリティグループ名**: `novel-dashboard-api-sg`
   - **説明**: `Security group for novel-dashboard API`
   - **VPC**: デフォルト VPC を選択（VPC ID をメモしておく）
   - **インバウンドルール**: なし（※ECS Express Mode で追加セキュリティグループとして指定する場合も、ALB → コンテナ間のインバウンド許可は Express Mode が自動管理するサービス用 SG が担うため、ここは「なし」のままで問題ありません。詳細は 4-4 を参照）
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

## Part 4: バックエンド API デプロイ（Amazon ECR + Amazon ECS Express Mode）

### 4-1. ECR リポジトリ作成 ＆ 本番イメージのプッシュ（完了済み）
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
   > [!TIP]
   > 4-1 でプッシュ済みの `novel-dashboard-api:latest` は、そのまま Amazon ECS Express Mode で利用できます（再ビルド不要）。

---

### 4-2.【要修正・ここから再開】ECS 用 IAM ロール作成 ＆ 旧 App Runner ロール整理

> [!IMPORTANT]
> **App Runner と ECS の決定的な違い（最重要ハマりポイント）**
> - App Runner では 1 つのインスタンスロールに S3 と Secrets Manager の両方を付与していました。
> - **ECS では役割が 3 つの IAM ロールに分離**されます。特に **Secrets Manager から `DATABASE_URL` をコンテナ環境変数へ注入する権限（`novel-dashboard-read-db-secret-policy`）は「タスクロール」ではなく「タスク実行ロール」に付与する必要がある** 点に注意してください！

| ECS で使うロール | 信頼エンティティ | 役割 | アタッチするポリシー |
| :--- | :--- | :--- | :--- |
| ① **タスク実行ロール**<br>（`novel-dashboard-ecs-execution-role`） | `ecs-tasks.amazonaws.com` | ECR イメージ取得・CloudWatch Logs 書き込み・**起動前の Secrets Manager 読み取り** | ・`AmazonECSTaskExecutionRolePolicy`（AWS管理）<br>・`novel-dashboard-read-db-secret-policy`（★作成済み） |
| ② **タスクロール**<br>（`novel-dashboard-ecs-task-role`） | `ecs-tasks.amazonaws.com` | コンテナ内の NestJS アプリ（AWS SDK）が **S3 を操作する権限** | ・`novel-dashboard-s3-assets-policy`（★Part 2-3 で作成済み） |
| ③ **インフラストラクチャロール**<br>（`ecsInfrastructureRoleForExpressServices`） | `ecs.amazonaws.com` | Express Mode が ALB・ターゲットグループ・SG・Auto Scaling を自動構築する権限 | ・`AmazonECSInfrastructureRoleforExpressGatewayServices`（AWS管理）<br>※4-3 のコンソール画面で「新しいロールを作成」を選べば自動作成可 |

#### 手順 A: 不要になった App Runner 用ロールを削除する（整理）
1. **`IAM`** コンソール → 左メニュー **「ロール」** で **`novel-dashboard-apprunner-instance-role`** を検索。
2. 選択して **「削除」** をクリック（ロール名を入力して確定）。
   - ※アタッチしていたポリシー（`novel-dashboard-s3-assets-policy` と `novel-dashboard-read-db-secret-policy`）自体は削除されず残ります。そのまま手順 B・C で再利用します。

#### 手順 B: タスク実行ロール（`novel-dashboard-ecs-execution-role`）を作成する
1. **`IAM`** コンソール → 左メニュー **「ロール」** → **「ロールを作成」**。
2. **信頼されたエンティティタイプ**: `AWS のサービス`。
3. **ユースケース**: サービスで **`Elastic Container Service`** → **`Elastic Container Service Task`** を選択 → **「次へ」**。
   - （カスタム信頼ポリシーを使う場合は Principal に `"Service": "ecs-tasks.amazonaws.com"` を指定）
4. **許可を追加** で以下の **2 つ** にチェックを入れて **「次へ」**：
   - **`AmazonECSTaskExecutionRolePolicy`**（AWS 管理ポリシー）
   - **`novel-dashboard-read-db-secret-policy`**（旧 4-2 で作成済みのカスタマー管理ポリシー）
5. **ロール名**: **`novel-dashboard-ecs-execution-role`** → **「ロールを作成」**。

#### 手順 C: タスクロール（`novel-dashboard-ecs-task-role`）を作成する
1. **`IAM`** コンソール → 左メニュー **「ロール」** → **「ロールを作成」**。
2. **信頼されたエンティティタイプ**: `AWS のサービス` → **`Elastic Container Service`** → **`Elastic Container Service Task`** → **「次へ」**。
3. **許可を追加** で以下の **1 つ** にチェックを入れて **「次へ」**：
   - **`novel-dashboard-s3-assets-policy`**（Part 2-3 で作成済みのカスタマー管理ポリシー）
4. **ロール名**: **`novel-dashboard-ecs-task-role`** → **「ロールを作成」**。

#### 手順 D: インフラストラクチャロールの確認（事前作成したい場合のみ）
- 次の 4-3 の ECS Express Mode 作成画面で「新しいロールを作成（Create new role）」を選べば自動で `ecsInfrastructureRoleForExpressServices` が作成されます。
- もし事前に手動作成したい場合は、`IAM` → `ロールを作成` → `カスタム信頼ポリシー`（`"Service": "ecs.amazonaws.com"`）→ AWS 管理ポリシー **`AmazonECSInfrastructureRoleforExpressGatewayServices`** をアタッチし、ロール名 **`ecsInfrastructureRoleForExpressServices`** で作成してください。

---

### 4-3. Amazon ECS Express Mode サービスの作成 ＆ 初回マイグレーション自動実行

> [!NOTE]
> 旧手順にあった「App Runner VPC コネクタ」は **不要** です。ECS Fargate タスクは指定した VPC サブネット内で直接起動するため、そのまま RDS へ通信できます。

1. コンソール上部検索バーで **`Elastic Container Service`**（ECS）を開く。
2. 左メニューの **「Express mode」**（またはクラスター内のサービス作成で Express Mode）を開き、**「作成（Create）」** をクリック。
3. **アプリケーションの基本設定（コンテナイメージ）**：
   - **イメージ URI**: 「ECR イメージを参照（Browse ECR images）」から **`novel-dashboard-api`** の **`latest`** を選択。
4. **IAM ロール設定**：
   - **タスク実行ロール（Task execution role）**: **`novel-dashboard-ecs-execution-role`**（手順 B で作成）を選択。
   - **インフラストラクチャロール（Infrastructure role）**: 既存の `ecsInfrastructureRoleForExpressServices` を選択、なければ **「新しいロールを作成」** を選択。
5. **追加設定（Additional configurations）** を展開して以下を設定：
   - **サービス名**: `novel-dashboard-api`
   - **クラスター**: `default`（そのまま、または新規 `novel-dashboard-cluster`）
   - **CPU / メモリ**: `0.25 vCPU` / `0.5 GB`（または `0.5 vCPU` / `1 GB`）※小規模なら最小構成で十分
   - **タスクロール（Task role）**: **`novel-dashboard-ecs-task-role`**（手順 C で作成）を選択。
   - **コンテナポート**: **`3000`**
   - **ヘルスチェックパス**: **`/health`**
   - **開始コマンド（Command）**（※初回デプロイ時に自動でマイグレーションを流す設定）：
     ```text
     sh,-c,npx prisma migrate deploy && node dist/main
     ```
     > [!TIP]
     > ECS コンソールの `Command` 欄はカンマ区切りで配列（`["sh", "-c", "npx prisma migrate deploy && node dist/main"]`）として解釈されます。  
     > `backend/package.json` の `dependencies` に `prisma` が含まれており、本番イメージにも `prisma/migrations/` が同梱済みのため、踏み台サーバーなしに安全かつ冪等に `prisma migrate deploy` が実行されます。  
     > ※万一コンソールの Command 上書きが意図通り解釈されない場合は、代替手段として `backend/Dockerfile` の最終行を `CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main"]` に変更して 4-1 の手順で再プッシュする形でも同じ動作になります。
   - **環境変数（Environment variables）**：
     - **プレーンテキスト環境変数**（追加）：
       | キー | 値 |
       | :--- | :--- |
       | `NODE_ENV` | `production` |
       | `PORT` | `3000` |
       | `COOKIE_SECURE` | `true` |
       | `COOKIE_SAME_SITE` | `none`（※Part 5 の一時テスト用。Part 6 で独自ドメイン化したら `lax` へ変更） |
       | `ASSET_STORAGE_DRIVER` | `s3` |
       | `AWS_REGION` | `ap-northeast-1` |
       | `S3_BUCKET_NAME` | `novel-dashboard-assets-20261129-aws` |
       | `CORS_ORIGIN` | `http://localhost:3001`（※Part 5 で Amplify URL が確定したら差し替え） |
       | `REGISTRATION_ENABLED` | `false`（※本番では未設定でも安全側で停止。メンバー登録時のみ `true` に変更） |
       | `REGISTRATION_INVITE_CODE` | （任意・推測困難なランダム文字列。設定すると招待コード一致時のみ登録許可） |
     - **シークレット（Secrets）**（「AWS Secrets Manager」の ARN を指定）：
       | キー | ValueFrom（シークレットの ARN） |
       | :--- | :--- |
       | `DATABASE_URL` | Part 3-3 で作成した `novel-dashboard/prod/database-url` の ARN |
   - **ネットワーク設定（Networking）**：
     - **VPC**: Part 3 と同じデフォルト VPC
     - **サブネット**: 2 つ以上のサブネットを選択（デフォルト VPC のパブリックサブネット 2 つ以上）
     - **セキュリティグループ**: 既存の **`novel-dashboard-api-sg`** を追加選択できる場合は選択しておく（※選択しない／自動生成 SG のみになる場合でも、次の 4-4 で RDS 側の許可を紐づければ接続できます）。
6. 設定内容を確認し、**「作成（Create）」** をクリック（ALB・証明書・ターゲットグループ・Fargate タスクのプロビジョニングに 3〜5 分ほどかかります）。

---

### 4-4. RDS 接続用セキュリティグループの確認 ＆ `/health` 疎通テスト

1. 作成した Express Mode サービスの詳細画面を開き、**「リソース（Resources）」** タブまたは **「ネットワーキング（Networking）」** タブを確認します。
2. **RDS との接続経路を確認（重要）**：
   - 4-3 で `novel-dashboard-api-sg` をタスクに付与できていれば、すでに `novel-dashboard-rds-sg` のインバウンド 5432 が許可されているため追加設定不要です。
   - もし **Express Mode が自動生成したサービス用セキュリティグループ** のみがタスクに付与されている場合（または DB 接続タイムアウトでヘルスチェックに失敗する場合）は、以下を実施してください：
     1. ECS Express Mode の「リソース」タブから **ECS サービス（タスク）に割り当てられているセキュリティグループ ID** を控える（※ALB の SG ではなく、**タスク／サービス側の SG** です）。
     2. **`VPC`** コンソール → **「セキュリティグループ」** → **`novel-dashboard-rds-sg`** を開く。
     3. **「インバウンドルールを編集」** → ルールを追加：
        - **タイプ**: `PostgreSQL`（ポート `5432`）
        - **ソース**: `カスタム` → 控えた **ECS Express Mode のサービス用セキュリティグループ** を選択して保存。
3. サービスのステータスがアクティブになったら、発行された **デフォルト HTTPS ドメイン**（`https://<ランダムID>.ecs.ap-northeast-1.on.aws`）を控えます（Part 0 のメモ欄に記入）。
4. ブラウザで `https://<ECS_EXPRESS_URL>/health` を開き、`{"status":"ok","database":"connected",...}` が返れば **RDS 接続＆マイグレーション＆API 起動すべて成功**！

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
   | `NEXT_PUBLIC_API_URL` | `https://<ECS_EXPRESS_URL>`（末尾スラッシュなし） |
   | `NEXT_PUBLIC_ASSET_BASE_URL` | `https://dinjm55j5icbb.cloudfront.net`（末尾スラッシュなし） |
5. **「保存してデプロイ」** をクリック（初回ビルドに 3〜5 分）。
6. 発行された Amplify の URL（`https://main.xxxxxxxx.amplifyapp.com`）をメモ。

### 5-2. CORS 設定を本番フロント URL へ更新する（2 箇所）
1. **Amazon ECS → Express mode (`novel-dashboard-api`)** → **「更新（Update）」**（設定編集）→ **環境変数**：
   - `CORS_ORIGIN` を `https://main.xxxxxxxx.amplifyapp.com` に更新して保存（自動でローリングデプロイが走ります）。
2. **S3 バケット (`novel-dashboard-assets-20261129-aws`)** → **「アクセス許可」** タブ → **CORS** を編集し、`AllowedOrigins` に `https://main.xxxxxxxx.amplifyapp.com` を追加。

### 5-3. 本番環境での動作確認
ブラウザ（まずは Chrome / Edge 推奨）で Amplify の URL を開き、以下を一通りテストします：
1. 新規ユーザー登録 → 自動ログイン → ページリロードしてもログインが維持されること。
2. プロジェクト作成 → アセット管理画面で `Storage: AWS S3` が表示されること。
3. 立ち絵・背景画像をアップロード → S3 に保存され、シナリオ編集画面のプレビューに CloudFront 経由で表示されること。
4. 別アカウントを作成 → メンバー管理タブから `VIEWER` / `EDITOR` として招待し、ロール別 UI と権限制御が動くこと。

---

## Part 6: 独自ドメイン・HTTPS・運用コスト管理（本番仕上げ）

> [!IMPORTANT]
> Part 5 の一時ドメイン構成（`*.amplifyapp.com` ↔ `*.ecs.ap-northeast-1.on.aws`）は別ドメイン扱いになるため、Safari などの ITP（クロスサイト Cookie 制限）でログイン維持が不安定になる場合があります。  
> **仲間内・実運用では独自ドメインを取得し、サブドメイン統一（例: `app.example.com` / `api.example.com` / `assets.example.com`）へ切り替えることを強く推奨します。**

### 6-1. 独自ドメインの割り当て（Route 53 + ACM）
1. **`Route 53`** でドメインを取得（または他社取得ドメインのホストゾーンを作成）。
2. 各サービスにカスタムドメインを設定：
   - **Amplify**: `app.example.com`（Amplify コンソールの「ドメイン管理」から数クリックで ACM 証明書発行＋DNS 設定まで自動化可能）。
   - **ECS Express Mode（ALB）**: `api.example.com`
     1. **`ACM`**（**東京リージョン `ap-northeast-1`**）で `api.example.com` 用のパブリック証明書をリクエストし、Route 53 で DNS 検証を完了する。
     2. ECS Express Mode サービス詳細の **「リソース」** タブから、自動作成された **Application Load Balancer (ALB)** を開く。
     3. ALB の **HTTPS (443) リスナー** に上記 ACM 証明書を追加（SNI）し、ホストヘッダーが `api.example.com` のリクエストを `novel-dashboard-api` のターゲットグループへ転送するリスナールールを追加する。
     4. **`Route 53`** で `api.example.com` の **A レコード（エイリアス）** を作成し、ターゲットに上記 ALB を指定する。
   - **CloudFront**: `assets.example.com`（**`us-east-1`** の ACM で証明書を作成し、CloudFront の代替ドメイン名に設定＋Route 53 で Alias レコード追加）。
3. 環境変数を最終値に更新してセキュリティを最大化：
   - **ECS Express Mode (`novel-dashboard-api`)**:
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
2. ECS Express Mode が自動作成したロググループ（`/aws/ecs/.../novel-dashboard-api...`、サービス詳細の「ログ」タブからもリンクで開けます）を開き、**「保持設定」** をデフォルトの「失効しない」から **`14 日`** または **`30 日`** に変更する。

### 6-3. 使わない期間の一時停止・課金節約メモ
- **Amazon ECS Express Mode（Fargate + ALB）**:
  - App Runner のような「1 クリック一時停止」はありません。また、**ALB 自体に月額約 $18〜$20 の固定費がかかる** 点に注意が必要です。
  - **短期間の節約**: サービスの希望タスク数を `0` にすると Fargate のコンピュート課金は止められます（ただし ALB 固定費は継続します）。
  - **長期間（数週間〜）使わない場合**: Express Mode サービス自体を **削除** するのが最も確実です（ECR イメージ・RDS・S3・Secrets Manager・IAM ロールが残っていれば、再開時は 4-3 の手順で数分で再作成できます）。
- **RDS**: DB インスタンス詳細の **「アクション → 一時的に停止」** で停止可能（※ただし **7 日経過すると AWS 仕様で自動再開する** 点に注意）。長期停止する場合はスナップショットを取ってから削除するのが最も確実です。
- **S3 / CloudFront / Amplify**: ほぼ従量課金のため、アクセスが少ない間は数円〜数十円/月程度に収まります。

### 6-4. 新規アカウント登録の制御（登録停止 ＆ 招待コード運用）
第三者が勝手にアカウントを作成できないよう、ECS Express Mode の環境変数だけで新規登録を制御できます（Amplify 側の再ビルドは不要です）。

- **普段の運用（登録完全停止・推奨）**:
  - `REGISTRATION_ENABLED=false`（または未設定のまま。`NODE_ENV=production` では自動で停止扱い）
  - 挙動: `POST /users` が `403 Forbidden` を返し、ログイン画面の「新規登録する」リンクも自動で非表示になります。
- **新しい仲間を招待したい時**:
  - ECS Express Mode の環境変数を以下に更新して保存：
    - `REGISTRATION_ENABLED=true`
    - `REGISTRATION_INVITE_CODE=<ランダムな招待コード>`
  - 挙動: `/register` 画面に「招待コード」入力欄が表示され、コードが一致する人のみ登録可能になります。登録完了後に `REGISTRATION_ENABLED=false` へ戻せば再び封鎖できます。

### 6-5. ブルートフォース対策 ＆ 課金暴走防止
- **アプリ側レート制限（実装済み）**:
  - `@nestjs/throttler` ＋ ALB 対応の `trust proxy` により、`POST /auth/login` は **1 分 10 回・15 分 30 回**、`POST /users` は **1 分 5 回・15 分 15 回**（同一クライアント IP あたり）で `429 Too Many Requests` を返します（`GET /health` は除外）。
  - もし将来 CloudFront + ALB の 2 段プロキシ構成にする場合は、ECS の環境変数に `TRUST_PROXY=2` を追加してください（ALB 単独の現状はデフォルト `1` で OK）。
- **ECS Express Mode の最大タスク数制限（おすすめ）**:
  - ECS → Express mode (`novel-dashboard-api`) → スケーリング設定で **最大タスク数を `1`（または `2`）** にしておくと、万一大量アクセスを受けても Fargate の自動スケールによる想定外課金を防げます。

---

## Part 7: GitHub Actions によるバックエンド自動デプロイ（CI/CD）

リポジトリ内の [`.github/workflows/deploy-backend.yml`](../.github/workflows/deploy-backend.yml) を有効化すると、`backend/` を変更して `main` ブランチへ `git push` するだけで **ビルド＆テスト → ECR プッシュ → ECS Express Mode 更新** まで全自動で完了します（既存の環境変数・Secrets Manager・開始コマンドはそのまま保持されます）。

長期的な AWS アクセスキーを GitHub に置かず、安全な **OIDC（一時認証情報）** を使います。以下の初期設定を **1 回だけ** 行ってください。

### 7-1. IAM に GitHub OIDC ID プロバイダを追加する（初回 1 回のみ）
1. **`IAM`** コンソール → 左メニュー **「ID プロバイダ」** → **「プロバイダを追加」**。
2. 以下を入力して **「プロバイダを追加」** をクリック：
   - **プロバイダのタイプ**: `OpenID Connect`
   - **プロバイダの URL**: `https://token.actions.githubusercontent.com`
   - **対象者（Audience）**: `sts.amazonaws.com`

### 7-2. GitHub Actions 用デプロイ IAM ポリシー＆ロールを作成する
1. **`IAM`** コンソール → 左メニュー **「ポリシー」** → **「ポリシーを作成」** → **「JSON」** タブで以下を貼り付け：
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "EcrAuthToken",
         "Effect": "Allow",
         "Action": ["ecr:GetAuthorizationToken"],
         "Resource": "*"
       },
       {
         "Sid": "EcrPushNovelDashboardApi",
         "Effect": "Allow",
         "Action": [
           "ecr:BatchCheckLayerAvailability",
           "ecr:BatchGetImage",
           "ecr:CompleteLayerUpload",
           "ecr:GetDownloadUrlForLayer",
           "ecr:InitiateLayerUpload",
           "ecr:PutImage",
           "ecr:UploadLayerPart"
         ],
         "Resource": "arn:aws:ecr:ap-northeast-1:161824122261:repository/novel-dashboard-api"
       },
       {
         "Sid": "EcsExpressDeploy",
         "Effect": "Allow",
         "Action": [
           "ecs:DescribeExpressGatewayService",
           "ecs:UpdateExpressGatewayService",
           "ecs:DescribeServices"
         ],
         "Resource": "*"
       },
       {
         "Sid": "PassEcsRoles",
         "Effect": "Allow",
         "Action": ["iam:PassRole"],
         "Resource": [
           "arn:aws:iam::161824122261:role/novel-dashboard-ecs-execution-role",
           "arn:aws:iam::161824122261:role/novel-dashboard-ecs-task-role",
           "arn:aws:iam::161824122261:role/ecsInfrastructureRoleForExpressServices"
         ],
         "Condition": {
           "StringEquals": {
             "iam:PassedToService": [
               "ecs-tasks.amazonaws.com",
               "ecs.amazonaws.com"
             ]
           }
         }
       }
     ]
   }
   ```
   - ポリシー名: **`novel-dashboard-github-actions-deploy-policy`** で作成。
   - ※もしインフラストラクチャロール名が自動生成等で異なる場合は、`PassEcsRoles` の 3 行目を実際のロール ARN に合わせてください。
2. 左メニュー **「ロール」** → **「ロールを作成」**：
   - **信頼されたエンティティタイプ**: `カスタム信頼ポリシー`
   - 以下を貼り付け（`ZenkichiTerasaki/novel-dashboard` の `main` ブランチからの実行のみ許可）：
     ```json
     {
       "Version": "2012-10-17",
       "Statement": [
         {
           "Effect": "Allow",
           "Principal": {
             "Federated": "arn:aws:iam::161824122261:oidc-provider/token.actions.githubusercontent.com"
           },
           "Action": "sts:AssumeRoleWithWebIdentity",
           "Condition": {
             "StringEquals": {
               "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
               "token.actions.githubusercontent.com:sub": "repo:ZenkichiTerasaki/novel-dashboard:ref:refs/heads/main"
             }
           }
         }
       ]
     }
     ```
   - **許可を追加**: **`novel-dashboard-github-actions-deploy-policy`** にチェック。
   - **ロール名**: **`novel-dashboard-github-actions-deploy-role`** → 作成。
   - 作成したロールの **ARN**（`arn:aws:iam::161824122261:role/novel-dashboard-github-actions-deploy-role`）を控える。

### 7-3. GitHub リポジトリの Secrets に 2 つ登録する
1. GitHub で `ZenkichiTerasaki/novel-dashboard` を開き、**Settings → Secrets and variables → Actions** を開く。
2. **「New repository secret」** から以下の 2 つを登録する：
   | Secret 名 | 値 |
   | :--- | :--- |
   | `AWS_DEPLOY_ROLE_ARN` | `arn:aws:iam::161824122261:role/novel-dashboard-github-actions-deploy-role` |
   | `ECS_EXPRESS_SERVICE_ARN` | ECS Express Mode の `novel-dashboard-api` 詳細画面に表示されている **サービス ARN**（例: `arn:aws:ecs:ap-northeast-1:161824122261:service/default/novel-dashboard-api`） |

### 7-4. 動作確認
1. 変更を `git commit` ＆ `git push origin main` する（または GitHub の **Actions** タブ → **Deploy Backend to Amazon ECS Express Mode** → **Run workflow** で手動実行）。
2. `Build & Unit Tests` → `Build, Push ECR & Update ECS Express Mode` の両方が緑（成功）になれば完了！
3. 以後は `backend/` 配下を修正して `git push` するだけで、フロントエンド（Amplify）と同じくバックエンドも自動デプロイされます。

---

## トラブルシューティング早見表

| 症状 | 主な原因と確認箇所 |
| :--- | :--- |
| ECS タスクが起動直後に `CannotPullContainerError` または `ResourceInitializationError`（Secrets 取得失敗）で止まる | ① **タスク実行ロール**（`novel-dashboard-ecs-execution-role`）に `AmazonECSTaskExecutionRolePolicy` と **`novel-dashboard-read-db-secret-policy`** が両方アタッチされているか確認（※タスクロールではなく**タスク実行ロール**に付ける！） ② `DATABASE_URL` に指定した Secrets Manager ARN に誤字がないか確認 |
| デプロイが進まない／ALB ヘルスチェック失敗でタスクが再起動を繰り返す | ① `novel-dashboard-rds-sg` のインバウンド 5432 に ECS タスクの SG（`novel-dashboard-api-sg` または Express Mode 自動生成のサービス用 SG）が入っているか確認 ② `DATABASE_URL` のパスワード・DB名 `novel_dashboard`・`?sslmode=require` が正しいか確認 ③ 開始コマンド（`sh,-c,npx prisma migrate deploy && node dist/main`）の書式ミスがないか CloudWatch Logs（`/aws/ecs/...`）を確認 ④ コンテナポート `3000`・ヘルスチェックパス `/health` の一致を確認 |
| タスクログに `exec format error` が出て起動しない | コンテナの CPU アーキテクチャ不一致（ARM64 PC でビルドしたイメージを X86_64 Fargate で起動している等）。`docker build --platform linux/amd64 --target prod -t novel-dashboard-api:latest ./backend` でビルドし直して ECR へ再プッシュする |
| ログイン自体は `200 OK` なのに画面遷移すると `/login` に戻される | Cookie がブラウザに保存・送信されていない。クロスドメイン時は `COOKIE_SAME_SITE=none` + `COOKIE_SECURE=true` が必須。独自ドメイン時は `COOKIE_DOMAIN=.example.com` と `CORS_ORIGIN` の一致を確認 |
| S3 へのアップロードや一覧取得で API が `500` / `AccessDenied` を返す | **タスクロール**（`novel-dashboard-ecs-task-role`）が Express Mode サービスに割り当てられているか、`novel-dashboard-s3-assets-policy` の `<BUCKET_NAME>` が実際のバケット名（`novel-dashboard-assets-20261129-aws`）と一致しているか確認 |
| S3 へのアップロード時にブラウザで `CORS error` が出る | S3 バケットの CORS 設定の `AllowedOrigins` に現在のフロントエンド URL（`https://...`、末尾スラッシュなし）が含まれているか、`PUT` が許可されているか確認 |
| 画像アップロードは成功するのにプレビューで画像が表示されない（403） | CloudFront の OAC 用バケットポリシーが S3 に適用されているか、`NEXT_PUBLIC_ASSET_BASE_URL` の末尾に余計なスラッシュやパス違いがないか確認 |
