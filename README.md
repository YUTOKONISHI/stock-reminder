# ストック管理システム

食品や日用品のストックを管理し、買い忘れを防ぐWebアプリケーションである。

- **どんなアプリか**：夫婦や同居人のいる世帯向けのストック管理アプリ
- **何ができるか**：商品ごとに消費日数とストック数を登録すると、次回購入予定日を自動で割り出し、当日の朝にPush通知で知らせる
- **アピールポイント**：スマホのホーム画面に追加して使えるPWA。予定日を過ぎても、買うまで毎朝通知し続ける

## 画面

| 1. トップ | 2. ログイン | 3. ダッシュボード | 4. ストック管理 |
|:---:|:---:|:---:|:---:|
| <img src="doc/screenshots/1.png" width="200"> | <img src="doc/screenshots/2.png" width="200"> | <img src="doc/screenshots/3.png" width="200"> | <img src="doc/screenshots/4.png" width="200"> |

5. 管理者用マスタ画面

<img src="doc/screenshots/5.png" width="820">

## 使用技術

| 層 | 採用 |
|---|---|
| バックエンド | PHP 8.4、Laravel 13 |
| フロントエンド | React 19、TypeScript、Inertia 3、Tailwind CSS 4 |
| DB | PostgreSQL 18（本番は Neon） |
| 認証 | Laravel Fortify |
| 開発環境 | Laravel Sail（Docker） |
| インフラ | Fly.io、Neon（DB）、Cloudflare（DNS、プロキシ、メールの転送）、Resend（メール送信）、Tigris（バックアップ） |
| CI/CD | GitHub Actions |

## インフラ構成

本番は、アプリを Fly.io、DB を Neon（サーバーレスの PostgreSQL）で動かしている（https://stock.deployshelf.dev/ ）。
どちらもシンガポールリージョンに置く。
Fly.io を選んだ理由は [計画書](doc/plans/20261018-deploy-flyio.md)、DB を Neon に移した経緯は [計画書](doc/plans/20261227-neon-singapore.md) にある。
Cloudflare のプロキシを挟んだ経緯は [計画書](doc/plans/20261108-cloudflare-proxy.md) にある。

```mermaid
flowchart LR
    user["ブラウザ / PWA"]

    subgraph cf["Cloudflare"]
        dns["DNS"]
        cdn["プロキシ<br>HTTPS"]
    end

    subgraph fly["Fly.io（シンガポール）"]
        proxy["Fly Proxy<br>HTTPS"]
        app["app<br>FrankenPHP + Laravel"]
        scheduler["scheduler<br>9〜12時に通知、3時に古いデータを削除、4時にバックアップ"]
    end

    subgraph neon["Neon（シンガポール）"]
        db[("PostgreSQL 18<br>アクセスが無い間は停止")]
    end

    tigris[("Tigris<br>バックアップ")]
    resend["Resend<br>メール送信"]
    push["ブラウザの Push サービス"]
    gha["GitHub Actions"]
    admin["管理者"]

    user -->|名前解決| dns
    user -->|HTTPS| cdn -->|HTTPS| proxy --> app --> db
    scheduler --> db
    scheduler -->|pg_dump| tigris
    scheduler -->|Web Push| push --> user
    app -->|SMTP| resend
    scheduler -->|SMTP| resend
    resend -->|登録確認、パスワード再設定など| user
    resend -->|通知の失敗、2段階認証の解除依頼| admin
    gha -->|tests が通ったら deploy| fly
```

開発環境は Laravel Sail（Docker Compose）で、Web、スケジューラ、キューのワーカー、PostgreSQL を動かす。

## 機能一覧

- **ストック管理**：商品ごとに消費日数とストック数を登録する。消費日数の初期値は世帯人数から決まる
- **ダッシュボード**：購入予定日をカレンダーと一覧で出す。購入ボタンで次回購入予定日を進める
- **Push通知**：毎朝9時に、購入予定日を迎えたものと過ぎたものを知らせる。送れなかった分は12時まで毎時送り直す
- **管理画面**：商品マスタとカテゴリのCRUD

## 非機能一覧

- **テスト**：Pest、Vitest
- **静的解析**：PHPStan（level 7）、ESLint、TypeScript
- **CI**：GitHub Actions で静的解析とテストを実行する

## ドキュメント

- [要件定義書](AGENTS.md)
- [基本設計書](doc/design/README.md)
- [計画書](doc/plans/)：設計を決めた理由と、採らなかった案

## 素材の帰属

| 素材 | 出所 | ライセンス |
|---|---|---|
| 画面内のアイコン | [Font Awesome Free](https://fontawesome.com/) 7 | アイコンは CC BY 4.0、コードは MIT |
| PWAアイコンと favicon | [lucide](https://lucide.dev/) の `shopping-basket` を改変 | ISC |
| 和文書体 | [Zen 角ゴシック New](https://fonts.google.com/specimen/Zen+Kaku+Gothic+New) | SIL OFL 1.1 |
| 欧文書体 | [Roboto](https://fonts.google.com/specimen/Roboto) | SIL OFL 1.1 |
