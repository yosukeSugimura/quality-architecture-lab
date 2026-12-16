# Architecture

Status: Proposed

## Boundaries

```mermaid
flowchart TD
    Client[HTTP client / optional UI] --> API[HTTP adapter]
    API --> Auth[Authentication port]
    API --> UseCase[Read / update use case]
    UseCase --> Policy[Authorization policy]
    UseCase --> Repo[Membership / resource repository ports]
    Repo --> PG[(Isolated PostgreSQL)]
```

| Component | Responsibility | Not responsible for |
| --- | --- | --- |
| HTTP adapter | 認証済み主体取得、入力境界、HTTP status/body変換 | DBクエリ、権限の独自判定 |
| Authentication port | 信頼できる主体を返す | role決定 |
| Use case | 所属・対象取得、判定順、更新の調整 | HTTP、SQL詳細 |
| Authorization policy | role/actionの許否を純粋関数で判定（default deny） | DB・HTTP・I/O |
| Repository | tenantId付き取得・更新、トランザクション | 権限方針の発明 |
| PostgreSQL | 複合キー、一意性、永続化 | アプリケーションの認可全体 |

## Data flow

主体は認証アダプタから取得する。membershipをtenantId/userIdで取得し、同じtenantIdのresourceだけを参照する。更新のWHEREにもtenantId/resourceIdを含める。更新結果が0件なら成功としない。書き込みの成功応答はcommit後。例外は内部ログと固定エラーに分離する。

DBは専用の一時環境のみ。実際のSQLと制約はIntegrationで確認する。認証、並行権限変更、DB障害中のcommit結果不明などの限界は[Contract](product-contract.md)を参照。

## Technology choices

TypeScript / Node.js、PostgreSQL、Vitest、GitHub Actionsを候補とする。HTTP framework、DB driver、バージョン、package managerはPhase 2で選定し固定する。DockerはローカルDBの再現性が必要な場合に使用。UI / Playwrightは条件付き。現段階では依存追加なし。

## Dependency direction

domainは外部依存なし、applicationはdomainとportに依存、infrastructureはportを実装。単純な境界のための分離であり、抽象化や層を追加すること自体を目的としない。
