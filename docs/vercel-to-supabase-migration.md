# Vercel依存削減・Supabase移行計画

> Status update (2026-11-22): GAS direct reads and LINE writes to Supabase have been verified in production. The two Vercel LINE/image API routes and their server-only handlers have now been removed. This plan's first three migration phases are complete. Vercel remains only for the React Router web application unless that app is also retired.

## 目的

- まずVercel上のLINE関連APIへの依存をなくし、停止可能なサーバー機能を早く減らす
- GASからSupabaseを直接利用し、画像一覧取得とLINE同期を移す
- GASでの運用を安定させた後、必要なら処理をSupabase Edge Functionへ移せる形に保つ
- 移行中も既存機能を停止させない
- 秘密鍵をブラウザへ公開しない。GASに置く場合はScript Propertiesで管理し、漏洩時のローテーション手順を用意する

## DBマイグレーションについて

今回のGAS直接接続では、既存の`topics`、`profiles`、`answers`テーブルとStorage bucketをそのまま使うため、DBスキーマのマイグレーション（テーブル・列・インデックス・RLSなどの変更）は発生しない。変更するのはGASの接続先と処理コード、およびGAS Script Properties。

この文書でいう「移行」は、Vercel APIからGAS直接接続へ処理の実行場所を切り替える意味であり、DBマイグレーションとは別。

## 現状

### 現在Vercel上で動くもの

- React RouterのSSR/loader/action
- Webアプリ用の`SUPABASE_SECRET_KEY`を使うサーバー処理

### Supabaseで既に直接使えるもの

- DB読み取り・書き込み
- Storageの画像カタログ
- 公開Storage URL
- RLSポリシー
- 画像アップロード用ローカルCLI

### 移行対象外にするもの

- 画像のブラウザアップロード機能は新規作成しない
- Supabase secret/service role keyはクライアントへ公開しない
- LINE送信アプリやGAS自体は当面維持する

## 現在の構成（LINE API削除済み）

```text
GAS / LINE
  ├─ LINE回答同期 ── Supabase REST API（GAS側に処理を置く）
  ├─ 未使用画像一覧 ── Supabase REST / Storage API（GAS側で比較）
  └─ 画像アップロード ── ローカルCLI ── Supabase Storage

ブラウザ
  └─ 現行アプリを維持（Vercel SSR/loader/actionは別途移行が必要）

Vercel
  └─ React Router Webアプリ（GAS botの動作には不要）
```

GASは個人管理であることを踏まえ、移行初期は必要なSupabase管理キーをScript Propertiesに保管する案を採用する。これはEdge Functionより構成が簡単な一方、キー漏洩時の影響範囲が大きい。Edge Functionへ移す場合に備え、GASのLINE同期データ形式とSupabase側の処理契約を固定し、DB更新ロジックを小さな関数に分ける。

「Vercel APIを止める」と「Vercel上のアプリサーバー全体を止める」は別作業。後者にはReact RouterのSSR loader/actionを移行または静的化する必要があるため、LINE API移行後もVercelのアプリ配信が残る可能性がある。

### 現在の進捗

- oogiriLineBotの作業ツリーに、Supabase REST/Storageへの直接接続を実装済み
- 未使用画像一覧はStorage 282件・使用中97件・未使用185件を確認し、GASからシート更新済み
- LINE回答10件をGASからSupabaseへ直接登録し、topic作成・同期位置更新まで確認済み
- LINE APIを含むVercelルートと旧API専用コードは削除済み
- VercelはWebアプリ配信のために残存。Webを利用しない場合は別途、Vercelプロジェクトを停止できる

## 移行ルール

1. 移行前に本番データのバックアップを取る
2. 新旧経路を一時的に併存させ、切り替え後もロールバック可能にする
3. 移行対象ごとにテストを追加する
4. ブラウザへ秘密鍵を出さない。GASで管理キーを使う場合はScript Propertiesに保存し、ソース・ログ・レスポンスへ出さない
5. ブラウザコードから`SUPABASE_SECRET_KEY`を参照しない
6. 直接Supabase化はRLSと所有者関係の検証が完了してから行う

## フェーズ1: 現状固定と準備（完了）

### 作業

- Supabase接続先、GAS Script Properties、Storage bucket/folderを確認
- GASからSupabaseへの読み取り・書き込みの実動作を確認
- 画像ハッシュ方式と重複判定方式を確認

### 完了条件

- 画像一覧で使用中97件・未使用185件を確認し、GASのシート更新が成功
- LINE回答10件の直接同期が成功

## フェーズ2: 未使用画像一覧をGASへ移行（完了、Edge Functionなし）

実装・本番確認済み。`testSupabaseDirectConnection`の照合結果はStorage 282、使用中97、未使用185。`rebuildUnusedImageSheet`で185件を書き込み済み。

### 推奨実装

GASからSupabase REST APIで使用済みtopics画像とStorageオブジェクト一覧を取得し、既存と同じファイル名stem（ハッシュ）で比較する。GAS側で一覧取得・比較を行うため、この機能にはEdge FunctionやSQL関数を新設しない。

Storageと`topics.image`をファイル名stemで比較し、重複stemは主フォルダーを優先する。

### セキュリティ

- GASのSupabaseキーはScript Propertiesに保管し、ログやシートへ書き出さない
- Storage bucketを不必要に公開しない。公開画像の取得設定とStorage一覧権限は分けて確認する
- 現在の公開画像URLはアプリ表示に必要なため、読み取り用公開ポリシーは維持
- `topics`とStorageへの読み取り権限は必要最小限にする

### 完了条件

- GASのシート再構築がSupabase経由でも成功する
- Vercelのエンドポイント停止後も動作する
- Storage件数、使用中件数、未使用件数の集計が一致する

## フェーズ3: LINE回答同期をGASからSupabaseへ直接移行（完了、Edge Functionなし）

実装・本番同期を確認済み。実際のバッチで回答10件が登録され、同期位置も更新された。

### 推奨実装

GASはSupabase REST APIを直接呼ぶ。現行RLSではGASにSupabase Authのユーザーセッションがないため、Supabase secret keyをGASのScript Propertiesに保管する。キーはソース、ログ、ブラウザへ出さない。

移行手順:

1. GASからSupabase REST APIへ直接接続する
2. 実データ同期でtopic/profile/answer書き込みと同期位置更新を確認する
3. 不要になったVercelルートと専用コードを削除する

後日Edge Functionへ移す場合は、GASのHTTP呼び出し先を変え、同じリクエスト/レスポンス契約を維持する。GAS内に置いた処理をEdge Functionへ移す作業自体は必要だが、入力・出力と冪等性を先に固定すれば移行しやすい。

### 現在の注意点

- GAS同期処理はtopic/profile作成・更新と回答の重複判定を含む
- 画像トピックは既に登録済みのStorage公開URLのみを受け付ける
- サーバー側のservice roleを使う処理なので、ブラウザへ移さない
- GAS側の実行頻度とSupabase側制限を確認し、異常な再送に備えて冪等性を必須にする

### 完了条件

- 同一バッチを複数回送っても回答が重複しない
- テキスト・画像トピックの両方でtopic/profile/answerが正しく生成される
- 不正なAPIキー、不正JSON、巨大ペイロードが拒否される
- Vercel API削除後もGAS同期が継続できる

## フェーズ4: 画像アップロードをローカル運用として確定

### 継続する処理

- `pnpm upload:images`
- macOS `sips`
- 最大800px・JPEG・品質75
- SHA-256ベースのStorageパス
- `.env.local`からStorageにアップロード
- アップロード後は`local-images/done/`へ移動

### 完了条件

- サーバー側アップロードAPIを廃止しても画像登録ができる
- 重複アップロードが同じStorageオブジェクトを再利用する
- 外部URLではなくこのプロジェクトのStorage公開URLだけが画像トピックとして登録できる

## フェーズ5: 読み取り処理の直接Supabase化

### 対象

優先度順:

1. topics一覧
2. answers一覧
3. comments一覧
4. user/profile情報
5. favorite・voteなどのリアルタイム補助データ

### 実装方針

- ブラウザから公開Supabaseキーで読み取り
- 読み取りはRLSで制限
- SSR loaderが必要なSEOデータは最後に静的化またはSupabaseクライアント取得へ移行
- TanStack Queryのキャッシュを維持
- React Router loaderは移行完了後まで互換経路として残す

### 認証の前提

現在はREADME上、認証ユーザー強制ではなくローカルidentityを使う可能性がある。直接Supabaseで書き込みを許可する前に以下を決める。

- Supabase Authへ移行するか
- 匿名プロフィールを維持するか
- LINE IDをSupabase Authと紐付けるか
- main/subユーザーの所有関係をどこで検証するか

推奨は、ブラウザ書き込みを実装する前にSupabase Authへ移行し、既存のprofileを`auth.uid()`または`parent_id`へ接続すること。

## フェーズ6: 書き込み処理の移行

### 対象

- vote
- favorite
- comment
- user/profile更新
- answer更新・削除

### 方針

原則は次の通り。

- 認証済みユーザーの個人データはRLSで直接書き込み
- 複数テーブルを更新する処理はDatabase Function/RPCへ移す
- LINE同期など外部からの一括書き込みはEdge Functionを維持
- 管理系処理ではservice roleを使用し、ブラウザへ公開しない

移行前に、各テーブルのRLSポリシーをテストし、以下を確認する。

- 他ユーザーのanswer/comment/vote/favoriteを書き換えられない
- subユーザーを不正に親へ変更できない
- 匿名状態で不正なinsert/update/deleteをできない
- 読み取りだけはpublicポリシー通りにできる

## Vercelから削除したもの／今後の候補

LINE bot向けAPIルートと、それだけで使われていたコードは削除済み。Vercel Webアプリを停止する場合に限り、次の項目も検討する。

- LINE同期ルート `/api/line-ingest` — 削除済み
- 画像一覧ルート `/api/unused-image-urls` — 削除済み
- `api/index.js`が担うサーバーエントリーポイント
- `SUPABASE_SECRET_KEY`のVercel設定（現行WebアプリのSSRが使うため、Webを停止するまでは必要）
- Vercelレート制限依存の実装
- サーバー側React Router loader/action（静的化可能な範囲）
- `@vercel/react-router`依存（静的ホスティングへ切り替える場合）
- `vercel.json`のサーバー向け設定（静的ホスティングへ切り替える場合）

Webアプリを停止する前に、SSR/loader/actionを使わない代替構成と移行先を用意する。

## 推奨優先順位

| 優先度 | 項目 | 理由 |
|---|---|---|
| 1 | 画像アップロード運用の確定 | 現在ほぼローカル化済み、Vercel依存が小さい |
| 2 | 未使用画像一覧 | GASから呼ぶ単純なRead API |
| 3 | LINE回答同期 | 最も明確なサーバー処理だが、データ整合性が重要 |
| 4 | RLSと認証の整備 | ブラウザ直接書き込みの安全性に必要 |
| 5 | 読み取りLoaderの直接Supabase化 | Vercel SSR負荷を削減 |
| 6 | 個別書き込みの直接Supabase化 | RLSが完成してから実施 |

## 最初の実装スプリント（完了）

1. GAS Script Propertiesを設定
2. GASから未使用画像一覧を直接取得し、シート更新を確認
3. LINE回答同期がSupabaseへ直接登録されることを確認
4. Vercelの2 APIルートと不要なキー参照・コードを削除

## リスク

| リスク | 対策 |
|---|---|
| RLSの設定不足による不正書き込み | 移行前にallow/denyテストを作成 |
| service role keyのブラウザ漏洩 | クライアントビルドを静的解析し、サーバー専用に限定 |
| GASの管理キー漏洩 | Script Propertiesに限定し、非表示・非出力を徹底。漏洩時はキーをローテーション |
| GAS移行後にEdge Functionへ移す際の実装差 | リクエスト/レスポンス契約、冪等性、異常系テストを維持 |
| 回答重複・トピック重複 | 重複キーと冪等性テストを維持 |
| Storageキー変更 | 拡張子・フォルダー差を含めた互換判定を維持 |
| レート制限の形骸化 | Edge Function/DBで永続・共有制限を実装 |

## 最終ゲート

LINE関連API削除の確認は完了。Vercel Webアプリ自体も停止する場合は、以下を別途確認する。

- Webアプリを今後使わない判断が済んでいる
- Supabase DB・StorageとGAS botがVercelを使わず動作することを確認済み
- Web停止で影響する画面・利用者を確認済み
- 関連するSupabase project keysのローテーション要否を確認済み

Vercelのアプリサーバー全体を停止する場合は、別途SSR/loader/actionを廃止または移行し、静的ホスティング等へ切り替えた後に実施する。
