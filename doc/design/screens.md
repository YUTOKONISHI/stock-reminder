# 画面とルート

## 画面一覧

一般ユーザーの画面は `/app/*` に、管理者の画面は `/admin/*` に置く。
「ページ部品」は `resources/js/pages/` からの相対パスで、`Inertia::render` の第1引数に対応する。

### 一般ユーザー

| 画面 | URL | ページ部品 | 認証 |
|---|---|---|---|
| トップページ | `/app/welcome` | `welcome` | 不要 |
| ログイン | `/app/login` | `auth/login` | 不要 |
| 新規登録 | `/app/register` | `auth/register` | 不要 |
| パスワード忘却 | `/app/forgot-password` | `auth/forgot-password` | 不要 |
| パスワード再設定 | `/app/reset-password` | `auth/reset-password` | 不要 |
| メール確認待ち | `/app/email/verify` | `auth/verify-email` | 要（未確認でも開ける） |
| 2段階認証のコード入力 | `/app/two-factor-challenge` | `auth/two-factor-challenge` | 不要（パスワードを通った後に開く） |
| パスワード確認 | `/app/user/confirm-password` | `auth/confirm-password` | 要（未確認でも開ける） |
| ダッシュボード | `/app/dashboard` | `dashboard` | 要 |
| ストック一覧 | `/app/stocks` | `stocks/index` | 要 |
| ストック新規登録 | `/app/stocks/create` | `stocks/form` | 要 |
| ストック編集 | `/app/stocks/{stock}/edit` | `stocks/form` | 要 |
| Push通知 | `/app/notifications` | `notifications` | 要 |
| 設定メニュー | `/app/settings` | `settings/index` | 要 |
| 個人情報の変更 | `/app/settings/profile` | `settings/profile` | 要 |
| 2段階認証の設定 | `/app/settings/two-factor` | `settings/two-factor` | 要（パスワード確認も求める） |

認証が「要」の画面は、メールアドレスの確認が済んでいることも求める。

ストックの新規登録と編集は同じページ部品を使う。
`stock` プロップが `null` なら新規、値が入っていれば編集として描く。

設定メニューは `Route::inertia` で直に描いており、コントローラを通らない。

### 管理者

| 画面 | URL | ページ部品 | 認証 |
|---|---|---|---|
| 管理者ログイン | `/admin/login` | `admin/login` | 不要 |
| マスタ管理 | `/admin/dashboard` | `admin/dashboard` | 要（`admin` ガード） |

管理者の操作（商品とカテゴリの追加、編集、削除、パスワード変更）はすべてマスタ管理画面の上で完結する。
追加と編集はモーダルで、専用の URL を持たない。

## 画面遷移

### 一般ユーザー

```
/  ──▶ /app/welcome
/app ──▶ /app/dashboard（未ログインなら /app/login）
            │
            ├─▶ /app/login ──(成功)──▶ /app/dashboard
            │        │
            │        ├─(2段階認証が有効)──▶ /app/two-factor-challenge ──(コードが合う)──▶ /app/dashboard
            │        │
            │        └─▶ /app/forgot-password ──(仮パスワード送信)──▶ /app/reset-password
            │                                                              │
            │                                                    (再設定)──▶ /app/login
            └─▶ /app/register ──(成功)──▶ /app/email/verify ──(メールのリンク)──▶ /app/dashboard

/app/dashboard ─┬─▶ /app/stocks ─┬─▶ /app/stocks/create
                │                └─▶ /app/stocks/{id}/edit
                ├─▶ /app/notifications
                └─▶ /app/settings ─┬─▶ /app/settings/profile ──(アカウント削除)──▶ /app/login
                                   └─▶ /app/settings/two-factor
```

`/app/settings/two-factor` は、パスワードの確認が3時間以内に済んでいなければ、先に `/app/user/confirm-password` を経る。

ダッシュボード、ストック一覧、通知、設定の行き来は共通レイアウト `AppShell` のナビゲーションが担う。
画面幅が広いときはヘッダーに、狭いときは下部のタブに出る。
ストックが0件のときは、ダッシュボードにもストック新規登録への導線を出す。
トップページからは、新規登録とログインに進める。

未ログインで認証が要る画面を開くと、`/app/*` は `/app/login` に、`/admin/*` は `/admin/login` に転送する。
メールアドレスの確認が済んでいない利用者が `/app/*` の画面を開くと、`/app/email/verify` に転送する。

### 管理者

```
/admin/login ──(成功)──▶ /admin/dashboard
```

ログアウトすると `/admin/login` に戻る。

## ルート一覧

`routes/web.php` に定義するもの。
ルート名は `route()` ヘルパと Wayfinder の生成物が使う。

### 一般ユーザー

| メソッド | URL | ルート名 | 処理 |
|---|---|---|---|
| GET | `/app` | なし | `/app/dashboard` へリダイレクト |
| GET | `/app/welcome` | `welcome` | トップページ |
| GET | `/app/forgot-password` | `forgot-password` | パスワード忘却画面 |
| POST | `/app/forgot-password` | `forgot-password.store` | 仮パスワードの発行とメール送信 |
| GET | `/app/reset-password` | `reset-password` | パスワード再設定画面 |
| POST | `/app/reset-password` | `reset-password.store` | パスワードの再設定 |
| POST | `/app/two-factor-challenge/recovery-request` | `two-factor-challenge.recovery` | 2段階認証の解除を管理者へ依頼する |
| GET | `/app/dashboard` | `dashboard` | ダッシュボード |
| GET | `/app/stocks` | `stocks.index` | ストック一覧 |
| GET | `/app/stocks/create` | `stocks.create` | ストック新規登録画面 |
| POST | `/app/stocks` | `stocks.store` | ストックの登録 |
| GET | `/app/stocks/{stock}/edit` | `stocks.edit` | ストック編集画面 |
| PUT | `/app/stocks/{stock}` | `stocks.update` | ストックの更新 |
| DELETE | `/app/stocks/{stock}` | `stocks.destroy` | ストックの削除 |
| PATCH | `/app/stocks/{stock}/purchase` | `stocks.purchase` | 購入済みの記録 |
| GET | `/app/notifications` | `notifications.index` | Push通知画面 |
| PATCH | `/app/notifications/{notificationLog}/read` | `notifications.read` | 通知を既読にする |
| PATCH | `/app/notifications/{notificationLog}/unread` | `notifications.unread` | 通知を未読に戻す |
| PATCH | `/app/notifications/read-all` | `notifications.read-all` | 未読の通知をすべて既読にする |
| PATCH | `/app/notifications/unread` | `notifications.unread-many` | 指定した通知をまとめて未読に戻す |
| GET | `/app/settings` | `settings.index` | 設定メニュー |
| GET | `/app/settings/profile` | `profile.edit` | 個人情報の変更画面 |
| PUT | `/app/settings/profile` | `profile.update` | 個人情報の更新 |
| DELETE | `/app/settings/profile` | `profile.destroy` | アカウントの削除 |
| GET | `/app/settings/two-factor` | `two-factor.settings` | 2段階認証の設定画面 |
| POST | `/app/push-subscriptions` | `push-subscriptions.store` | Push購読の登録 |
| DELETE | `/app/push-subscriptions` | `push-subscriptions.destroy` | Push購読の削除 |

`/app/dashboard` 以降は `auth` と `verified` ミドルウェアの下にある。

パスワード忘却と再設定の POST には `throttle:6,1`（同一IPから毎分6回まで）を掛けている。

2段階認証の設定画面には `password.confirm` も掛けている。
解除の依頼は回数をコントローラで数えるため、ミドルウェアの制限を掛けていない（`doc/design/auth.md`）。

### Fortify が登録するもの

`config/fortify.php` の `prefix` を `app` にしているため、いずれも `/app/` の下に出る。

| メソッド | URL | ルート名 | 処理 |
|---|---|---|---|
| GET | `/app/login` | `login` | ログイン画面 |
| POST | `/app/login` | `login.store` | ログイン |
| POST | `/app/logout` | `logout` | ログアウト |
| GET | `/app/register` | `register` | 新規登録画面 |
| POST | `/app/register` | `register.store` | アカウント作成 |
| GET | `/app/email/verify` | `verification.notice` | メール確認待ち画面 |
| GET | `/app/email/verify/{id}/{hash}` | `verification.verify` | メールアドレスの確認（署名付き） |
| POST | `/app/email/verification-notification` | `verification.send` | 確認メールの再送 |
| GET | `/app/two-factor-challenge` | `two-factor.login` | 2段階認証のコード入力画面 |
| POST | `/app/two-factor-challenge` | `two-factor.login.store` | コードかリカバリーコードでログインする |
| GET | `/app/user/confirm-password` | `password.confirm` | パスワード確認画面 |
| POST | `/app/user/confirm-password` | `password.confirm.store` | パスワードの確認 |
| POST | `/app/user/two-factor-authentication` | `two-factor.enable` | 2段階認証を設定中にする |
| POST | `/app/user/confirmed-two-factor-authentication` | `two-factor.confirm` | コードを確かめて有効にする |
| DELETE | `/app/user/two-factor-authentication` | `two-factor.disable` | 2段階認証を外す |
| POST | `/app/user/two-factor-recovery-codes` | `two-factor.regenerate-recovery-codes` | リカバリーコードの作り直し |

`/app/user/two-factor-*` と `/app/user/confirm-password` は、`password.confirm` を含めて Fortify がミドルウェアを掛ける。
画像、秘密の文字列、リカバリーコードを JSON で返すルート（`two-factor.qr-code`、`two-factor.secret-key`、`two-factor.recovery-codes`）と、`password.confirmation` も登録されるが、画面からは使わない。
設定画面は、これらを Inertia の値として受け取る。

### 管理者

| メソッド | URL | ルート名 | 処理 |
|---|---|---|---|
| GET | `/admin/login` | `admin.login` | 管理者ログイン画面 |
| POST | `/admin/login` | `admin.login.store` | 管理者ログイン |
| GET | `/admin/dashboard` | `admin.dashboard` | マスタ管理画面 |
| POST | `/admin/logout` | `admin.logout` | ログアウト |
| POST | `/admin/password` | `admin.admin-password` | 管理者パスワードの変更 |
| POST | `/admin/categories` | `admin.categories.store` | カテゴリの追加 |
| PUT | `/admin/categories/{category}` | `admin.categories.update` | カテゴリの更新 |
| DELETE | `/admin/categories/{category}` | `admin.categories.destroy` | カテゴリの削除 |
| POST | `/admin/products` | `admin.products.store` | 商品の追加 |
| PUT | `/admin/products/{product}` | `admin.products.update` | 商品の更新 |
| DELETE | `/admin/products/{product}` | `admin.products.destroy` | 商品の削除 |

`/admin/login` 以外は `auth:admin` ミドルウェアの下にある。

## 全画面で共有する props

`HandleInertiaRequests::share` が、すべての Inertia 応答に次を載せる。

| 名前 | 中身 |
|---|---|
| `name` | アプリケーション名（`config('app.name')`） |
| `auth.user` | ログイン中の `User`。未ログインなら `null` |
| `errors` | バリデーションエラー（Inertia の既定） |

`auth.user` は `$request->user()` すなわち `web` ガードのユーザーであり、管理者は載らない。

## レイアウト

一般ユーザーの認証後の画面は `shared/layouts/AppShell.tsx` で囲む。
`AppShell` はヘッダー、下部ナビゲーション、トースト表示枠を持ち、`title` と現在位置を表す `active` を受け取る。
レスポンシブ対応はここに集約している。

認証まわりの画面（ログイン、新規登録、パスワード忘却、パスワード再設定、メール確認待ち、2段階認証のコード入力、パスワード確認）は `shared/components/AuthCard.tsx` を使う。

管理画面は `features/admin/components/AdminHeader.tsx` を持つが、レスポンシブ対応の対象外である。
