# Architecture

Status: Reviewed / owner accepted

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
| Authentication port | authenticated(userId) / unauthenticated / unavailable を返す | role決定 |
| Use case | 所属・対象取得、判定順、更新の調整 | HTTP、SQL詳細 |
| Authorization policy | role/actionの許否を純粋関数で判定（default deny） | DB・HTTP・I/O |
| Repository | tenantId付き取得・更新、トランザクション | 権限方針の発明 |
| PostgreSQL | 複合キー、一意性、永続化 | アプリケーションの認可全体 |

## Data flow

主体は認証アダプタから取得する。認証ポートが主体を返さない場合はDBへ到達させない。任意のリクエスト入力で主体やroleを上書きしない。membershipをtenantId/userIdで取得し、同じtenantIdのresourceだけを参照する。更新のWHEREにもtenantId/resourceIdを含める。更新結果が0件なら404。1件のみ更新を許可し、異常な件数はcommit前にrollbackする。書き込みの成功応答はcommit成功確認後。Repositoryは確定失敗とcommit結果不明を区別し、Use caseが結果を受け、HTTP adapterがContractの応答へ変換する。結果不明なら自動再試行せず、成功を返さない。例外は秘密情報を除いた内部ログと固定エラーに分離する。

DBは専用の一時環境のみ。実際のSQLと制約はIntegrationで確認する。本番認証、並行権限変更、commit結果不明時の結果確定などの限界は[Contract](product-contract.md)を参照。

## Technology choices

採用済み: Node.js 22.24.0、TypeScript 5.8.3、node:http、pg 8.16.3、PostgreSQL 16.16（digest固定）、npm lockfile、Docker、GitHub Actions。詳細は[ADR 0004](decisions/0004-minimal-implementation.md)。Phase 3は既存のnode:test / node:assertを優先し、Vitest等の追加は必要性が確認された場合のみ。UI / Playwrightは条件付き。

## Dependency direction

domainは外部依存なし、applicationはdomainとportに依存、infrastructureはportを実装。単純な境界のための分離であり、抽象化や層を追加すること自体を目的としない。
