# Vercel依存削減・Supabase移行計画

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
- `/api/line-ingest`
- `/api/unused-image-urls`
- `LINE_SYNC_API_KEY`と`SUPABASE_SECRET_KEY`を使うサーバー処理
- レート制限のメモリ型プロセス内実装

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

## 当面の構成（Vercel APIを早く減らす）

```text
GAS / LINE
  ├─ LINE回答同期 ── Supabase REST API（GAS側に処理を置く）
  ├─ 未使用画像一覧 ── Supabase REST / Storage API（GAS側で比較）
  └─ 画像アップロード ── ローカルCLI ── Supabase Storage

ブラウザ
  └─ 現行アプリを維持（Vercel SSR/loader/actionは別途移行が必要）

Vercel
  └─ GAS移行後、LINE関連APIを停止。アプリ配信・SSRの停止は別段階
```

GASは個人管理であることを踏まえ、移行初期は必要なSupabase管理キーをScript Propertiesに保管する案を採用する。これはEdge Functionより構成が簡単な一方、キー漏洩時の影響範囲が大きい。Edge Functionへ移す場合に備え、GASのLINE同期データ形式とSupabase側の処理契約を固定し、DB更新ロジックを小さな関数に分ける。

「Vercel APIを止める」と「Vercel上のアプリサーバー全体を止める」は別作業。後者にはReact RouterのSSR loader/actionを移行または静的化する必要があるため、LINE API移行後もVercelのアプリ配信が残る可能性がある。

### 現在の進捗

- oogiriLineBotの作業ツリーに、Supabase REST/Storageへの直接接続を実装済み
- 未使用画像一覧とLINE回答同期のGASコードは直接接続を使う
- Supabase Script Property登録、GAS実行環境への反映、実データ確認は未完了
- Vercel APIはロールバック用に残し、GASでの確認後に停止する

## 移行ルール

1. 移行前に本番データのバックアップを取る
2. 新旧経路を一時的に併存させ、切り替え後もロールバック可能にする
3. 移行対象ごとにテストを追加する
4. ブラウザへ秘密鍵を出さない。GASで管理キーを使う場合はScript Propertiesに保存し、ソース・ログ・レスポンスへ出さない
5. ブラウザコードから`SUPABASE_SECRET_KEY`を参照しない
6. 直接Supabase化はRLSと所有者関係の検証が完了してから行う

## フェーズ1: 現状固定と準備

### 作業

- 現在のSupabaseスキーマ、RLS、Storageバケット設定をドキュメント化
- `line-sync`以外の既存Storageフォルダーを確認
- 本番・開発環境の環境変数一覧を整理
- `/api/line-ingest`と`/api/unused-image-urls`のE2Eテストを追加
- 秘密鍵のローテーション手順を確認
- 画像ハッシュ方式と重複判定方式を固定

### 完了条件

- 新旧環境で同じ結果が得られるテストケースがある
- 本番RLSとStorageポリシーが確認できる
- 移行時のロールバック手順が文書化されている

## フェーズ2: 未使用画像一覧をGASへ移行（Edge Functionなし）

実装済み（ワークスペース）。本番切替前に`SUPABASE_SECRET_KEY`をScript Propertiesへ設定し、`testSupabaseDirectConnection`と`rebuildUnusedImageSheet`を手動実行する。

### 推奨実装

GASからSupabase REST APIで使用済みtopics画像とStorageオブジェクト一覧を取得し、既存と同じファイル名stem（ハッシュ）で比較する。GAS側で一覧取得・比較を行うため、この機能にはEdge FunctionやSQL関数を新設しない。

既存の`app/lib/db/unusedImageUrls.ts`を仕様の基準とし、主フォルダー優先、追加フォルダー、重複stemの扱い、返却URLと件数を一致させる。

### セキュリティ

- GASのSupabaseキーはScript Propertiesに保管し、ログやシートへ書き出さない
- Storage bucketを不必要に公開しない。公開画像の取得設定とStorage一覧権限は分けて確認する
- 現在の公開画像URLはアプリ表示に必要なため、読み取り用公開ポリシーは維持
- `topics`とStorageへの読み取り権限は必要最小限にする

### 完了条件

- GASのシート再構築がSupabase経由でも成功する
- Vercelのエンドポイント停止後も動作する
- Storage件数、使用中件数、未使用件数の集計が一致する

## フェーズ3: LINE回答同期をGASからSupabaseへ直接移行（Edge Functionなし）

実装済み（ワークスペース）。テスト用お題・回答で成功と再実行時の重複防止を確認してから本番トリガーを切り替える。

### 推奨実装

`app/lib/db/lineSync.ts`と`/api/line-ingest`を仕様の基準にし、GASがSupabase REST APIを直接呼ぶ。現行RLSではGASにSupabase Authのユーザーセッションがないため、匿名キーだけでの書き込みはできない。初期移行ではSupabase管理キーをGASのScript Propertiesに保管する。管理キーはブラウザへ絶対に出さず、GASのログにも出力しない。

移行手順:

1. GAS側でリクエスト検証・重複判定・topic/profile/answer更新を実装する
2. 可能なら複数テーブル更新をSupabase Database Function/RPCにまとめ、部分更新を防ぐ
3. 現行の入力形式、戻り値、重複判定を維持する
4. GASのテスト用設定で既存Vercelエンドポイントと結果を比較する
5. 本番GASの送信先をSupabaseへ切り替える
6. 問題がないことを確認して`/api/line-ingest`を停止する

後日Edge Functionへ移す場合は、GASのHTTP呼び出し先を変え、同じリクエスト/レスポンス契約を維持する。GAS内に置いた処理をEdge Functionへ移す作業自体は必要だが、入力・出力と冪等性を先に固定すれば移行しやすい。

### 現在の注意点

- `lineSync.ts`はトピック作成、プロフィール作成、回答重複判定を含む
- 画像トピックは既に登録済みのStorage公開URLのみを受け付ける
- サーバー側のservice roleを使う処理なので、ブラウザへ移さない
- GAS側の実行頻度とSupabase側制限を確認し、異常な再送に備えて冪等性を必須にする

### 完了条件

- 同一バッチを複数回送っても回答が重複しない
- テキスト・画像トピックの両方でtopic/profile/answerが正しく生成される
- 不正なAPIキー、不正JSON、巨大ペイロードが拒否される
- Vercelの`/api/line-ingest`停止後にGAS同期が継続できる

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

## Vercelから削除できるもの

移行完了後に順番に削除する。

- `/api/line-ingest`
- `/api/unused-image-urls`
- `api/index.js`が担うサーバーエントリーポイント
- `SUPABASE_SECRET_KEY`をVercelへ設定する処理
- Vercelレート制限依存の実装
- サーバー側React Router loader/action（静的化可能な範囲）
- `@vercel/react-router`依存（静的ホスティングへ切り替える場合）
- `vercel.json`のサーバー向け設定（静的ホスティングへ切り替える場合）

完全削除前に、読み取り・書き込み・LINE同期・画像一覧の回帰テストを完了する。

## 推奨優先順位

| 優先度 | 項目 | 理由 |
|---|---|---|
| 1 | 画像アップロード運用の確定 | 現在ほぼローカル化済み、Vercel依存が小さい |
| 2 | 未使用画像一覧 | GASから呼ぶ単純なRead API |
| 3 | LINE回答同期 | 最も明確なサーバー処理だが、データ整合性が重要 |
| 4 | RLSと認証の整備 | ブラウザ直接書き込みの安全性に必要 |
| 5 | 読み取りLoaderの直接Supabase化 | Vercel SSR負荷を削減 |
| 6 | 個別書き込みの直接Supabase化 | RLSが完成してから実施 |

## 最初の実装スプリント（Vercel API停止を優先）

1. Supabaseのバックアップ、RLS、Storage一覧権限、GAS Script Propertiesを確認
2. GASで未使用画像一覧を直接取得・比較し、既存APIの出力と照合
3. GASでLINE同期をSupabase REST APIへ移し、冪等性と部分失敗を検証
4. GASを切り替え、正常動作を確認した後にVercelの2 APIを停止
5. React Router SSR/loader/actionの依存を別途調査し、アプリサーバー停止計画を立てる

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

以下を満たしてからVercelのLINE関連APIを停止する。

- LINE回答同期が連続実行で成功する
- 画像プールの未使用一覧が正しい
- 読み取り・書き込みを本番相当のRLSで検証済み
- 秘密鍵がブラウザバンドル・GASログ・スプレッドシートへ含まれない
- ロールバック手順をテスト済み
- unit/typecheck/build/E2Eがすべて成功する

Vercelのアプリサーバー全体を停止する場合は、別途SSR/loader/actionを廃止または移行し、静的ホスティング等へ切り替えた後に実施する。
