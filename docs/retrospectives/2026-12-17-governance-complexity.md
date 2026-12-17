# 工程反思报告：质量治理的复杂度从哪里来，又回到了哪里

- 反思对象：demo-project 母版
- 基线：`v1.0.0`（`5813d57`），初始提交 `bbfb4df`
- 分析范围：初始提交到 `v1.0.0`，重点复盘 PR #5（`98d8090`）到 PR #6（`5813d57`）的工程演进
- 执行依据：[`engineering-retrospective/SKILL.md`](../../.agents/skills/engineering-retrospective/SKILL.md)；设计初心以 [`design-principles.md`](../design-principles.md) 为准

## 1. 反思范围与证据

- 项目与规模：单 package 的小型 TypeScript 母版，`v1.0.0` 时 `src/` 下有 12 个 `.ts` 文件（4 个测试文件，非测试代码约 610 行），1 个生产依赖和 8 个开发依赖；业务领域是演示用的 `task` 模型。
- 母版版本：`v1.0.0` 指向 `5813d57`；初始基线是 `bbfb4df`，之后有 7 个提交，主要演进是 PR #1–#6。
- 已取得证据：
  - `git log bbfb4df..5813d57`、对应 Diff 及两个版本的文件内容。
  - PR #5 与 PR #6 的标题、正文、提交列表和 GitHub API 结果；`gh issue list --state all` 返回 0 条 Issue；两个 PR 的 review、review comment 与 conversation comment 均为 0 条。
  - GitHub Actions 记录：PR #5、PR #6 的最终 `verify` 检查通过；另见两次 Dependabot dependency update run 失败（`qs`/`minimatch`），随后 PR #4 用 overrides 修复并通过。没有发现 `verify` 失败记录。
  - 代码与配置的直接读取、计数与本地复现（见下文）。
  - PR #6 正文中的复杂度对比和本地耗时是 `reported` 数据；其中结构计数已独立复核，耗时未重新测量。
- 缺失信息：没有 Agent 会话/返工日志，没有缺陷频次统计，没有独立审查意见（两个 PR 的 review 都是 0），没有下游真实项目使用数据。因此不能声称某类错误“反复发生”、不能推断未记录的 Agent 行为，也不把 PR 自述当作独立复测。
- 证据强度：代码与计数为 `observed`；PR/CI 叙述为 `reported`；根因判断中无法直接验证的部分标为 `inferred`。

本报告是在 `v1.0.0` 这一真实演进上按 Skill 做的反思，不是对当前仓库强找问题。存在证据缺口的判断均保留为“证据不足”。

## 2. 设计初心符合度

| 设计原则           | 实际表现                                                                            | 证据                                                                                                                                                        | 偏差                                                                                 |
| ------------------ | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 架构即约束         | 当前用 dependency-cruiser、Oxlint 和类型系统约束模块边界与副作用                    | [`vite.config.ts`](../../vite.config.ts) 的 side-effect 规则；[`.dependency-cruiser.cjs`](../../.dependency-cruiser.cjs)                                    | #5 曾用 111 行自定义 AST 检查重复同一职责；#6 已删除                                 |
| 代码库即上下文     | 有可读 Schema、正确实现与合法对照，但 Agent 理解成本没有量化数据                    | [`src/modules/task/schema.ts`](../../src/modules/task/schema.ts)；[`scripts/guardrails.ts`](../../scripts/guardrails.ts#L400-L420)                          | 证据不足，不评分                                                                     |
| 强类型优于文字约束 | 当前领域值使用品牌类型，任务对象只读，并有负向类型测试                              | [`src/modules/task/schema.ts`](../../src/modules/task/schema.ts#L3-L40)；[`type-tests/task-domain.type-test.ts`](../../type-tests/task-domain.type-test.ts) | 初始模板的 `TaskId`/`Timestamp` 只是普通 string/number；#5 已补，历史偏差已修复      |
| 硬约束优于软约束   | 当前质量门禁是可自动执行的命令与配置                                                | [`package.json`](../../package.json#L21)；[`.github/workflows/ci.yml`](../../.github/workflows/ci.yml)                                                      | #5 预置的 CODEOWNERS 在当前规则集下没有强制审批；#6 已删除，不把未生效机制宣传成约束 |
| 单一事实源         | 时间顺序不变量已合并为共享函数；自定义检查不再重复 Oxlint                           | `isTimestampOrderValid`（`schema.ts:38`）被 Schema 与 `service.ts:118` 共用                                                                                 | 初始模板有两份时间比较和手写 AST 规则；已在 #5/#6 修复                               |
| 重客观验证         | `verify`、27 个 Guardrails 探针和 CI 实际运行；本次还复现了旧检查器误报             | `verify` 6 步（`package.json:21`）、`scripts/guardrails.ts --list` 为 27 项、Actions 结果                                                                   | PR #6 的耗时和“有效行数”未独立复测，只能按 `reported` 引用                           |
| 错误驱动工程进化   | #6 依据实际误报和治理成本删除检查，而不是继续加规则                                 | PR #6 的删除 Diff；旧检查器误报复现（下节）                                                                                                                 | #5 在可取得的 Issue/审查/Agent 记录中未见重复失败证据，却先扩张治理；#6 已回收       |
| 最小必要复杂度     | 自定义治理脚本 5→2，`guardrails` 1446→586 行，`verify` 11→6 步，直接依赖数不变（9） | `git diff 98d8090 5813d57`；[PR #6](https://github.com/hanfang5057-byte/demo-project/pull/6)                                                                | 历史治理明显偏重；当前已改善，仍需观察                                               |
| 合理约束边界       | 文档明确静态检查不是安全沙箱，不声称已有独立可信审批                                | [`README.md`](../../README.md) 的“能力边界”；仓库 `protect-main` 规则集查询                                                                                 | #5 曾准备一套单 owner 无法执行的远程审批；#6 明确删除并延后                          |
| 减法与加法同等重要 | #6 删除 3 个治理脚本、CODEOWNERS 和历史治理文档，并减少约 2431 行代码               | `git diff --shortstat 98d8090 5813d57`：16 files changed, 699 insertions, 2431 deletions                                                                    | 无当前偏差；建议保持“先问能否删”                                                     |

## 3. 问题与根因

| 问题                                                                       | 证据                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 根因                                                                                                                                                     | 现有约束为何未生效                                                                                                                                                                                | 影响                                                                                                       |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **【已在 #6 修复】自定义检查器误报合法依赖注入与字符串中的指令文本**       | 旧 [`check-business-boundaries.ts`](https://github.com/hanfang5057-byte/demo-project/blob/98d8090/scripts/check-business-boundaries.ts#L85-L90) 把任何名为 `random` 的 Identifier 都报为违规；旧 [`check-ignore-directives.ts`](https://github.com/hanfang5057-byte/demo-project/blob/98d8090/scripts/check-ignore-directives.ts#L75-L90) 用 `line.includes` 扫描指令。本地在 `98d8090` 的隔离副本上复现：合法 `RandomSource.random()` 报 2 个违规，字符串 `'// @ts-ignore'` 报 1 个违规（均 exit 1）。当前[合法对照](../../scripts/guardrails.ts#L400-L420)通过                                                                                                                             | 用简单 AST/字符串包含重新实现 Oxlint 已有语义，匹配范围过宽；只验证非法样例，没有覆盖“合法代码不得被拦截”的对照                                          | 旧 Guardrails 的 legal control 只有纯数学函数，没有注入接口方法或字符串字面量；误报只有在合法用法出现时才暴露                                                                                     | 合法代码被门禁阻断，可能诱导加豁免或拆掉正确接口，降低对 Guardrail 的信任                                  |
| **【已在 #6 收回】治理机制膨胀、重复验证、引入不可执行的自定义 PR 审批层** | #5 的 [`package.json`](https://github.com/hanfang5057-byte/demo-project/blob/98d8090/package.json#L21-L23) 有 11 步 `verify`（含 mutation、boundary、PR policy）；[`check-pr-quality.ts`](https://github.com/hanfang5057-byte/demo-project/blob/98d8090/scripts/check-pr-quality.ts) 399 行、`coverage-policy.ts` 24 行、`check-business-boundaries.ts` 111 行、Guardrails 1446 行/34 探针；CI 采集 Token、PR 元数据和完整 diff。PR #5 自己的[复杂度评估](https://github.com/hanfang5057-byte/demo-project/blob/98d8090/docs/complexity-review.md#L8-L10)也说 90% 增量覆盖率与 100% 覆盖率基本冗余、单 owner 的豁免不可用。PR #6 后为 2 个治理脚本、Guardrails 586 行/27 探针、6 步 `verify` | 把假设中的风险直接做成新脚本/审批层，而不是先复用已有 100% 覆盖率、变异测试、GitHub 规则；缺少对治理自身成本-收益的例行反思，也缺少“先删/合并”的默认动作 | `verify` 只验证代码结果，不检查新增检查是否重复或有证据；仓库规则集 `required_approving_review_count=0`、`require_code_owner_review=false`，唯一必需检查是 `verify`，因此自定义审批链没有生效条件 | 维护面、失败模式和审查成本上升；Agent 需要理解更多自定义规则；删除后 CI 仍通过，证明多余的复杂度可以被移除 |
| **【已在 #5 修复】领域不变量存在双份实现，只读类型和存储引用边界有缺口**   | #5 前 [`schema.ts`](https://github.com/hanfang5057-byte/demo-project/blob/b944d6d2e812a88a46f811d3db5f367cad704bb4/src/modules/task/schema.ts#L3-L14) 的领域值没有 brand，时间顺序分别在 `schema.ts:65-79` 与 `service.ts:117` 重复；旧 [`memory-task-store.ts`](https://github.com/hanfang5057-byte/demo-project/blob/b944d6d2e812a88a46f811d3db5f367cad704bb4/src/adapters/memory-task-store.ts#L7-L18) 直接返回和保存对象引用。现在有品牌类型、共享 `isTimestampOrderValid`、`snapshotTask` 与类型测试                                                                                                                                                                                    | 编译期只约束笼统的 string/number；领域只读停留在口头约定，适配器没有防御性复制；业务不变量被复制到两个地方                                               | 旧测试只有 CLI 与 service 两个文件，没有覆盖调用方修改引用或负向类型场景；100% 覆盖率只证明旧测试执行过，未验证这些状态边界                                                                       | 可能出现绕过 `transition` 的状态、共享引用污染和两处不变量漂移；修复后新旧测试与类型测试通过               |

**复现记录（`observed`）**：把 `98d8090` 的两个脚本原样复制到隔离目录，仅加入一个包含 `interface RandomSource { random(): number }` 和字符串 `'// @ts-ignore'` 的合法文件，运行分别得到 2 个 `random` 相关报错和 1 个 directive 报错。`5813d57` 已删除第一个脚本、把第二个改为 TypeScript AST 仅扫描真实注释，并把上述合法写法加入 Guardrails 合法对照。

## 4. 优化建议

| 建议                                                                                                                      | 归属                      | 预期收益                                                            | 实施成本                                        | 维护成本                  | 优先级 |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------- | ----------------------------------------------- | ------------------------- | ------ |
| 删除 PR 级自定义治理脚本、CODEOWNERS 和 PR 审批 Token 参数，保留 100% 覆盖率、变异测试与 GitHub 必需 `verify`             | `TEMPLATE_SIMPLIFICATION` | 自定义治理脚本 5→2；`verify` 11→6 步；消除不可用的单 owner 审批路径 | 中：删除文件并调整脚本/CI（已在 #6 做）         | 低：显著下降              | 高     |
| 删除 `check-business-boundaries` 的手写 AST 扫描，复用 Oxlint 与 dependency-cruiser；忽略指令检查改用 TypeScript 注释 AST | `TEMPLATE_SIMPLIFICATION` | 去掉重复语义与误报；规则由维护成熟的原生工具承载                    | 中：调整 Oxlint 配置与 Guardrails（已在 #6 做） | 低                        | 高     |
| 将变异测试移出日常 `verify`，保留 `vp run test:mutation` 专项入口                                                         | `TEMPLATE_SIMPLIFICATION` | 日常门禁聚焦；核心业务迁移仍可单独验证                              | 低：调整一条脚本（已在 #6 做）                  | 低                        | 中     |
| 为收紧的规则补合法对照：`RandomSource.random()` 与字符串中的 `@ts-ignore` 必须通过；Guardrails 改为表驱动去重             | `TEMPLATE_CANDIDATE`      | 防止收紧规则误杀合法代码和依赖注入；34→27 探针                      | 中：维护探针数据                                | 低                        | 高     |
| 新增按需 `engineering-retrospective` Skill 与唯一的设计初心文档；不加入 `verify`/CI                                       | `TEMPLATE_CANDIDATE`      | 把真实演进转成有证据的提案，减少无证据扩张                          | 低：Skill + 文档 + 引用                         | 低：纯 Markdown，无运行时 | 中     |
| 无新证据前不再增加治理规则；观察规则数量、误报和 `verify` 时长是否再次上升                                                | `OBSERVE`                 | 避免用假设风险制造新复杂度                                          | 无                                              | 无                        | —      |

## 5. 母版优化提案

### 提案：按需引入 `engineering-retrospective` Skill（本 PR，待审计）

- **问题及真实证据**：PR #5→#6 说明工程治理会膨胀又回收（`98d8090` 的 5 个治理脚本、1446 行 Guardrails、11 步 `verify` → `5813d57` 的 2 个脚本、586 行、6 步），但 `5813d57` 的树中没有留下可用于后续复用的反思 Skill、设计初心单一来源或结构化报告；PR #6 的结论只存在于 PR 描述与提交信息中，复制模板后不会继承。搜索当时仓库只找到 README 的“工程理念”和 AGENTS 的“开发原则”两份表述，没有统一的 10 条基准。
- **对应设计初心**：错误驱动工程进化、最小必要复杂度、减法与加法同等重要、单一事实源。
- **当前约束缺口**：`verify`/Guardrails 能证明代码是否满足现有规则，却没有按需流程判断“这条规则是否有必要、是否重复、是否误报”；也没有统一证据规则来区分观察、PR 自述和推测。把反思硬塞进 CI 会增加复杂度，故应保持按需。
- **建议修改的母版文件或机制**：新增 [`.agents/skills/engineering-retrospective/SKILL.md`](../../.agents/skills/engineering-retrospective/SKILL.md) 与 [`docs/design-principles.md`](../design-principles.md)；README/AGENTS 只做引用和一条按需使用说明；在 docs 留一份真实反思示例。沿用 Codex 官方 `.agents/skills/<name>/SKILL.md` 约定，仅使用 `name`/`description` 两个必需 frontmatter 字段。
- **最小实现方案**：只增加 Markdown；不新增脚本、npm 依赖、运行时、配置或 CI 步骤。Skill 固定七节报告格式、证据强度、“先删再加”的改进优先级、五类归属和提案的十项内容；写清只读边界和授权要求。
- **正向验收条件**：Codex 0.178.0-alpha.5 的 `codex debug prompt-input` 把该 Skill 根目录加入 `REPO` 扫描并列出 `engineering-retrospective: (file: .../.agents/skills/engineering-retrospective/SKILL.md)`（见附录 B）；`name` 与目录一致；7 个行为案例按预期分类；现有 `verify` 6 步、Guardrails 27 探针、独立 `test:mutation` 均不受影响，直接依赖仍为 9 个。
- **反向验收条件**：重复类型或明文业务 ID 的案例不能只得到“请记得复用”的文字提醒，必须提出单一事实源或品牌类型/契约方案；合法依赖注入误报应删除或收紧规则，而非扩大豁免；项目特例不能被升为通用母版规则；已有约束充分时必须允许“本次不建议修改母版”；缺少历史证据时必须写“证据不足”；治理代码复杂时必须给出减法方案。
- **可能的误报、副作用**：反思可能在普通任务中被过度触发、报告过长或被人为拔高优先级。缓解方式是只在这些真实触发条件出现时按需运行、证据不足就 `OBSERVE`、报告保持七节；默认只读避免把建议直接变成代码。
- **新增或减少的维护成本**：新增一个 Skill、一个原则文档和一个示例报告，无运行时成本；AGENTS 仅增加一条说明。没有降低现有门禁；收益是未来减少重复治理和无证据新增规则。
- **是否需要用户授权**：本次任务已明确授权创建该 Skill、文档、示例与 PR；任何进一步改动母版或门禁仍需独立授权。此提案已随本 PR 提交审计，不自行合并。

## 6. 减法建议

- #6 已经删除且不建议恢复：`scripts/check-pr-quality.ts`（399 行）、`scripts/coverage-policy.ts`（24 行）、`scripts/check-business-boundaries.ts`（111 行）、`.github/CODEOWNERS`、三份历史治理文档、PR 审批环境变量，并把 mutation 移出日常 `verify`（保留独立命令）。它们被 100% 覆盖率、变异测试、原生 Oxlint、dependency-cruiser 和 GitHub 必需检查替代或证明冗余。
- 本次没有发现 `5813d57` 上还可安全删除的额外有效约束：`check-ignore-directives.ts` 仍承载 Oxlint 不能完整覆盖的指令检查，27 个 Guardrails 探针有实际正反例；删除它们缺少证据。继续观察规则数量、误报和耗时。
- 新增的 `docs/design-principles.md` 替换了 README 中重复的“工程理念”长列表，README 只保留链接；这是把原则收敛为单一事实源，不做第二份维护。

## 7. 最终决策建议

- **建议立即反馈母版**：将 `engineering-retrospective` Skill 和设计初心单一来源纳入母版（本 PR 即提案）；不新增门禁，等待独立审计。
- **建议在当前项目解决**：无。这里分析的是母版自身，没有发现需要为该示例业务单独修改的缺陷。
- **建议继续观察**：未来若再次出现无证据扩张、规则误报或 CI 成本的证据，再按 Skill 产出新提案；现在不恢复已删除的 PR 治理。
- **不建议采取行动**：不要为这次历史案例新增更多 lint、脚本、监控或 CI 强制流程，也不要给现有约束加更多文字提醒。除本 PR 的 Skill 提案外，当前证据不支持再改母版；本报告不把任何未复测的耗时、未记录的历史说成事实。

## 附录 A：Skill 行为验收（轻量示例）

以下是用 `SKILL.md` 的判断规则做的七个轻量演练，不新增测试框架，也不把这些假设案例写成当前仓库的缺陷记录。

| 案例                            | 预期判断与验收结果                                                                                                                                       |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 同一领域类型在多个文件重复定义  | 提出单一事实源方案：只保留 Schema 导出的 `z.output` 类型，删除第二份定义，必要时补类型测试；不是加“记得复用”的文字提醒。`TEMPLATE_CANDIDATE`             |
| Agent 直接传入未经校验的业务 ID | 检查已有 Schema/品牌类型：在边界解析为 `TaskId` 品牌类型并让内部只接收该类型；若当前只能靠文字约定，建议 `.brand()` + 负向类型测试。`TEMPLATE_CANDIDATE` |
| 合法依赖注入被规则误报          | 先复现 `RandomSource.random()`（本项目旧 AST 检查的真实案例），提出收紧匹配范围或删除重复检查；复用 Oxlint，并加入合法对照。`TEMPLATE_SIMPLIFICATION`    |
| 当前项目特有的业务错误          | 归为 `PROJECT_ONLY`，只改当前项目的 Schema/业务规则，不动通用母版                                                                                        |
| 已有约束充分有效                | 允许输出 `NO_ACTION`，明确写“本次不建议修改母版”，不强行制造提案                                                                                         |
| 工程治理代码过于复杂            | 以 5 个治理脚本/1446 行 Guardrails 为例，输出删除、合并或简化方案，并列出风险与维护收益。`TEMPLATE_SIMPLIFICATION`                                       |
| 缺少历史错误证据                | 明确写“证据不足”，不推测失败次数、历史原因或重复频率；最多给观察项或最小验证方法。`OBSERVE`                                                              |

## 附录 B：Codex 发现与调用验证记录（2026-12-17）

- 规范核对：OpenAI 官方 [Build skills](https://learn.chatgpt.com/docs/build-skills) 说明 `REPO` 范围从当前工作目录向上扫描到仓库根，每一层的 `.agents/skills` 都会被检查；`SKILL.md` 必须包含 `name` 与 `description`；Codex CLI 0.176.0 起默认只列名称与路径；支持 `/skills` 或 `$` 显式调用。格式遵循 [Agent Skills 规范](https://agentskills.io/specification)：`name` 为 1–64 字符的小写字母/数字/连字符，`description` 不超过 1024 字符，名称与父目录一致。
- 本机验证：Codex CLI `0.178.0-alpha.5` 在项目根执行 `CODEX_HOME=$(mktemp -d /tmp/codexhome.XXXXXX) TMPDIR=/tmp codex debug prompt-input 'run skill check'`，输出包含：
  - `r2 = <repo>/.agents/skills`
  - `- engineering-retrospective: (file: r2/engineering-retrospective/SKILL.md)`
    说明项目级 Skill 被正确发现。本会话的可用 Skill 目录也在文件创建后出现了 `engineering-retrospective`，并通过本会话的 `skill` 工具成功加载了全文（这是当前 harness 的交叉验证，不替代 Codex 验证）。
- frontmatter 核对：`name: engineering-retrospective` 与目录一致（25 字符）；`description` 描述触发条件、非触发场景与只读边界，长度小于 1024 字符；只使用 `name`/`description`。
- 调用限制：尝试用 `codex exec` 以只读 sandbox 显式提及 `$engineering-retrospective` 进行模型调用，CLI 在模型响应前返回账号 quota 用尽（提示 2026-12-20 后重试）；因此“Codex 模型实际读取 SKILL.md 并按要求执行”的限制只能记为外部验证缺口，不能写成已通过。发现机制与 prompt 注入已验证，行为由附录 A 的七项轻量演练和本次真实报告验证。
