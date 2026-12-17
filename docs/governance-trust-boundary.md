# P0-01 治理信任边界现状

状态：**BLOCKED（待人工提供独立身份与服务端审批）**。本文件不是完成声明；在下列人工操作完成前，`README`、`verify`、`verify:guardrails`、CI Workflow、规则脚本与阈值仍可由同一 Owner 凭据修改后再通过 CI。

## 已核实的证据（2026-12-17）

- `gh api user`：登录账号 `hanfang5057-byte`，id `230938498`。
- `gh api repos/hanfang5057-byte/demo-project`：owner 同为 `hanfang5057-byte`，id `230938498`；Agent 的 `gh` 使用该账号的 token（`repo`、`workflow` 等 scope）。
- 协作者查询 `collaborators?affiliation=all` 仅返回 `hanfang5057-byte`（admin）；待处理邀请为空。仓库是 public，仓库级权限为 admin/maintain/push/triage/pull。
- `gh ruleset check main`：生效规则为 `deletion`、`non_fast_forward`、`pull_request` 与 `required_status_checks`。其中 `required_approving_review_count: 0`、`require_code_owner_review: false`、`require_last_push_approval: false`；必需的唯一状态检查是 `verify`。`bypass_actors` 为空。
- Agent 既不能也不应使用所有者账号“批准”自己创建的 PR；由该账号生成的 Label、评论、提交或授权文件没有身份独立性。若 Agent 持有 Owner 凭据，任何纯仓库内检查都可被修改后重新运行，独立门禁不成立。

## 本轮已做的准备工作（均不等于已启用）

- `.github/CODEOWNERS` 将 `.github/**`、`package.json`、锁文件、工具链/测试/覆盖率配置、`scripts/**`、`type-tests/**`、`AGENTS.md`、`README.md`、`docs/**` 与测试文件映射到 `@hanfang5057-byte`。只有启用分支规则集的 Code Owner 审批后才有强制力。
- P1-09 的测试变更豁免不再接受 Label/评论/PR 描述；脚本读取 GitHub reviews API，要求可信维护者（当前常量 `hanfang5057-byte`）在当前 `PR_HEAD_SHA` 上有最新决定为 `APPROVED` 的 review。它验证的是 GitHub 的身份与提交绑定；由于当前审批人与 PR 作者同为 owner 账号，真实正向审批无法执行，只能由 Guardrails 的本地 mock API 验证逻辑。
- 已删除仓库上旧的 `tests-not-needed` 标签；该标签不再参与任何逻辑。
- 本轮未修改远程 Ruleset、未合并整改 PR、未创建独立审批者或新身份。未启用 CODEOWNERS 必审或必需批准，因为当前没有能批准 Owner 所开 PR 的第二身份，擅自启用只会阻塞所有合并，而且由同一 Owner token 修改规则不构成独立授权。

## 最小人工操作（需仓库所有者完成）

1. 为 Agent 创建并交付一个**独立身份**（独立 GitHub bot 账号或 GitHub App installation token），不要把它与 owner 账号共用凭据；将 owner 账号的长期 PAT/SSH/签名密钥从 Agent 可访问环境中移除。后续 Agent 只使用该身份开 PR、推送和维护分支，owner 身份保留给人工审查/审批。
2. 由 owner 确认/审批 `.github/CODEOWNERS`，并在仓库分支规则集 `protect-main`（或 MFA/紧急团队）中启用：
   - Require a pull request before merging；
   - Require review from Code Owners；
   - 必需批准数至少 `1`，保持 `dismiss_stale_reviews_on_push: true`，建议同时启用 `require_last_push_approval`；
   - 保持必需状态检查 `verify` 与最新基线要求；`verify:guardrails` 已是同一 `verify` Job 的后续步骤，任何步骤失败都会使 `verify` 失败。若验收强制要求独立的 status check 名称，应在独立身份就绪后由 owner 审查合入一个从默认分支运行、具有只读 token、不检出/执行 PR 代码的治理 job，再把它加入 Ruleset；本轮没有伪造这项检查。
3. 限制管理员绕过：owner 不应让 Agent 使用其管理员 token；若组织套餐允许，按团队/角色约束管理员与 bypass 权限，并要求所有治理文件变更走 owner 审批。
4. 完成上述步骤后，用独立 bot 身份分别创建/更新测试 PR，核验：
   - 修改 `verify`、`strict_required_status_checks_policy`、`.dependency-cruiser.cjs`、`scripts/check-*.ts`、`scripts/guardrails.ts`、`vite.config.ts` 或 CI Workflow 的 PR 在 owner 当前 Head SHA 批准前不能合并；
   - owner 批准当前 Head SHA 后同一治理 PR 可按 `verify` 成功合并；
   - 追加提交后旧批准自动失效并重新要求审批；
   - `tests-not-needed` 标签、PR 描述、评论与非 Owner 账号批准均不能替代审批。
5. 将该次真实结果写入本文件与 `docs/remediation-traceability.md`，然后才可把 P0-01 从 `BLOCKED` 改为 `PASS`。在此之前第三层仍是阻塞状态，仓库内 `verify` 与 Guardrails 不能被宣传为独立可信门禁。
