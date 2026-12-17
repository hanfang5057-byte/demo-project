# demo-project

面向 AI Agent 持续开发和维护的高约束、低复杂度 TypeScript 工程母版。它刻意保持单仓库、单 Package、少量文件和清晰的模块边界，把最容易出错的规则交给编译器、Lint、架构检查和自动化测试，而不是依赖 Agent 记忆。

远程仓库：[hanfang5057-byte/demo-project](https://github.com/hanfang5057-byte/demo-project)（public，`main` 分支；`protect-main` Ruleset 已启用）。

## 设计理念

- **让正确写法最省力**：外部数据只有一份 Zod 契约，类型由 `z.infer` 推导；状态转换只有一个入口；期望内的失败返回 `Result`，不需要猜异常。
- **让错误难以通过**：严格的 TypeScript 选项、类型感知 Oxlint、依赖方向检查、契约测试和统一门禁共同工作；关键规则全部是 `error`。
- **工具链精简但不降标准**：运行时与包管理、格式化、Lint、测试、构建、任务编排全部由 Vite+ 提供；额外只引入 dependency-cruiser（依赖架构）、官方 Vitest coverage provider 与 StrykerJS（测试有效性）。
- **业务副作用可替换**：`task` 模块只依赖 `TaskStore` 接口；内存实现位于适配器；`main.ts` 负责组装。业务规则可以用同步、确定性的测试完整覆盖。
- **测试也要被验证**：覆盖率、变异测试、构建产物冒烟测试和 PR 策略共同降低“不写测试”或“写不会失败的测试”的风险；独立验证流程补充工具无法判断的需求语义。
- **不预建框架**：没有 Monorepo、依赖注入容器、数据库、HTTP 或 UI 框架，也没有为了“以后可能用到”而增加的抽象。

## 技术栈与职责

直接依赖版本在 `package.json` 中精确固定，Node.js 与 pnpm 分别由 `.node-version` 和 `packageManager` 固定；Vite+ 内置工具版本随 `vite-plus` 版本确定（可用 `vp toolchain` 查看），完整依赖解析由 `pnpm-lock.yaml` 锁定。

| 组件                                                                   | 版本                                                                                                                                  | 职责                                                                            |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Node.js                                                                | `26.15.0`（LTS Lithium）                                                                                                              | 运行时；由 `.node-version` 固定，CI 读取同一文件                                |
| pnpm                                                                   | `11.28.5`                                                                                                                             | 包管理与确定性安装；由 `packageManager` 固定                                    |
| [Vite+](https://viteplus.dev/)                                         | `1.11.0`（内含 Vite `8.4.4`、Rolldown `1.5.0`、Vitest `5.1.2`、Oxlint `1.98.0`、Oxfmt `0.83.0`、tsrs `7.1.0-rc.5`、tsdown `0.23.10`） | 本地 `vp` CLI、任务编排、开发检查、测试运行、Node 应用打包                      |
| TypeScript                                                             | `6.0.3`                                                                                                                               | `tsc --noEmit` 类型检查；`@types/node` `26.6.12` 提供 Node 类型                 |
| [Oxlint](https://oxc.rs/docs/guide/usage/linter/type-aware)            | Vite+ 内置 `1.98.0`                                                                                                                   | 类型感知静态分析，不单独安装或配置第二套 Lint 工具                              |
| Oxfmt                                                                  | Vite+ 内置 `0.83.0`                                                                                                                   | 代码格式检查与格式化                                                            |
| [Vitest](https://vitest.dev/)                                          | Vite+ 内置 `5.1.2`，同时直接固定 `vitest` `5.1.2`                                                                                     | 自动化测试；直接依赖供 Stryker runner 解析，overrides 保证与 Vite+ 共用同一版本 |
| [@vitest/coverage-v8](https://vitest.dev/config/coverage)              | `5.1.2`                                                                                                                               | 官方 V8 覆盖率 provider；在 `vp test --coverage` 中执行 100% 门槛               |
| [StrykerJS](https://stryker-mutator.io/docs/stryker-js/vitest-runner/) | `@stryker-mutator/core` 与 `@stryker-mutator/vitest-runner` 均为 `10.1.1`                                                             | 对核心业务逻辑做变异测试，检查测试能否发现故意注入的缺陷                        |
| tsdown                                                                 | Vite+ 内置 `0.23.10`                                                                                                                  | `vp pack` 将 `src/main.ts` 打包为可直接运行的 ESM 文件                          |
| [dependency-cruiser](https://github.com/sverweij/dependency-cruiser)   | `18.9.1`                                                                                                                              | 静态依赖图与架构规则                                                            |
| [Zod](https://zod.dev/)                                                | `4.6.7`                                                                                                                               | 外部数据运行时契约及类型推导；生产依赖                                          |
| GitHub Actions                                                         | `actions/checkout` 与 `voidzero-dev/setup-vp` 均固定到提交 SHA                                                                        | 在 push 与 pull request 上执行与本地相同的门禁                                  |

**TypeScript 版本的实证选择**：调研时 npm 最新稳定版是 `7.0.2`，但 dependency-cruiser `18.9.1` 明确只接受 TypeScript `>=2.0.0 <7.0.0 || >=7.1.0 <8.0.0`，且实测在 `7.0.2` 下只巡游到 0 个模块并继续返回成功，存在假绿风险。因此项目将直接使用的 `typescript` 固定为兼容且最新的 `6.0.3`，让依赖图检查真实生效；Vite+ 自身的类型感知后端仍使用其内置 `tsrs 7.1.0-rc.5`。待 dependency-cruiser 支持稳定版 `7.1+` 后再同步升级，并重新运行全部探针。

## 项目结构

```text
demo-project/
├── .github/
│   ├── CODEOWNERS            # 治理文件与测试的质量所有者（待规则集启用，见治理文档）
│   ├── workflows/
│   │   ├── audit.yml
│   │   └── ci.yml
│   └── pull_request_template.md
├── .dependency-cruiser.cjs
├── .gitignore
├── .node-version
├── AGENTS.md
├── README.md
├── package.json
├── pnpm-lock.yaml
├── pnpm-workspace.yaml        # 仅承载 pnpm 配置；没有多 Package workspace
├── docs/
│   ├── complexity-review.md   # 测试治理复杂度评估与精简建议
│   ├── governance-trust-boundary.md # P0 信任边界阻塞与最小人工操作
│   └── remediation-traceability.md # 第二阶段整改追踪表
├── scripts/
│   ├── check-business-boundaries.ts # 业务代码动态加载/随机数 AST 补充检查
│   ├── check-ignore-directives.ts   # 禁止类型与 Lint 忽略指令
│   ├── check-pr-quality.ts    # PR 测试变更与改动行覆盖率策略
│   ├── coverage-policy.ts     # 覆盖率 include/exclude 单一配置
│   ├── guardrails.ts          # verify:guardrails（34 个独立探针）
│   └── smoke.ts               # 构建产物 CLI 冒烟测试
├── stryker.config.json        # 变异测试范围与阈值
├── tsconfig.json
├── type-tests/                # 仅允许带说明的 @ts-expect-error 负向类型测试
├── vite.config.ts
└── src/
    ├── main.ts                # 组合入口：内存适配器 + 业务服务 + CLI 适配器，并运行示例
    ├── adapters/
    │   ├── cli.ts             # argv → Zod 校验 → 调用业务服务 → JSON/退出码
    │   ├── cli.test.ts
    │   └── memory-task-store.ts
    ├── modules/
    │   └── task/
    │       ├── index.ts       # 业务模块唯一公共入口
    │       ├── schema.ts      # Zod 契约与 z.infer 推导的全部任务类型
    │       ├── service.ts     # 状态机、业务错误、Result、TaskStore 端口、任务服务
    │       └── service.test.ts
    └── shared/
        └── result.ts          # 通用 Result<T, E> 与 ok/err
```

`pnpm-workspace.yaml` 仅承载 pnpm 配置（供应链策略例外 `minimumReleaseAgeExclude`、让 Vite+ 与 Stryker 共用同一份 Vite/Vitest 的 `overrides`，以及把 Stryker 传递依赖 `qs`/`minimatch` 固定到已修复版本的安全覆盖），不代表拆分了多个业务 Package。`node_modules/`、`.pnpm-store/`、`dist/`、`coverage/` 和 `.stryker-tmp/` 均被忽略；`dist/` 与 `coverage/` 是可重建产物。

## 工程硬约束

### TypeScript

`tsconfig.json` 同时覆盖 `src/**/*.ts`（包括测试与适配器）、`scripts/**/*.ts`、`type-tests/**/*.ts` 和 `vite.config.ts`，启用：

- `strict`
- `noUncheckedIndexedAccess`
- `exactOptionalPropertyTypes`
- `noImplicitReturns`
- `noImplicitOverride`
- `noFallthroughCasesInSwitch`
- `noUnusedLocals`、`noUnusedParameters`
- `forceConsistentCasingInFileNames`
- `allowUnreachableCode: false`、`allowUnusedLabels: false`
- `verbatimModuleSyntax`、`isolatedModules`、`noUncheckedSideEffectImports`、`erasableSyntaxOnly`（允许 Node.js 直接运行 `scripts/` 中的 TypeScript）、`allowImportingTsExtensions`

### Oxlint（Vite+ `lint` 块，全部关键规则为 `error`）

- `typeAware: true`、`typeCheck: true`、`denyWarnings: true`；`reportUnusedDisableDirectives: 'error'`，并关闭对 `eslint-disable*` 的尊重，避免用另一种忽略注释绕过。
- 显式 `any`：`typescript/no-explicit-any`。
- 不安全的赋值、调用、成员访问、返回、参数和类型断言：`typescript/no-unsafe-assignment`、`no-unsafe-call`、`no-unsafe-member-access`、`no-unsafe-return`、`no-unsafe-argument`、`no-unsafe-type-assertion`；另启用 `no-unsafe-function-type`、`no-unsafe-unary-minus`、`no-unsafe-declaration-merging`。
- 非空断言：`typescript/no-non-null-assertion`。
- TypeScript 忽略注释：`typescript/ban-ts-comment` 在常规源码中禁止 `@ts-ignore`、`@ts-nocheck` 与 `@ts-expect-error`；仅 `type-tests/**/*.ts` 可通过覆盖配置使用带至少 10 字符说明的 `@ts-expect-error`。`scripts/check-ignore-directives.ts` 另行封堵 `oxlint-disable*` 与 `eslint-disable*`，并对不在允许范围的类型指令给出具体文件/行诊断。
- Promise 与异步：`typescript/no-floating-promises`（同时禁止用 `void` 或 IIFE 掩盖，`checkThenables: true`）、`typescript/no-misused-promises`、`typescript/await-thenable`、`typescript/require-await`、`no-async-promise-executor`。
- 状态分支：`typescript/switch-exhaustiveness-check`，不把 `default` 当作联合类型已穷尽的理由；tsc 的 `noImplicitReturns` 同时兜底。
- 无效代码与未使用项：`no-unused-vars`、`no-unreachable`、`no-unused-labels`、`no-constant-condition`、`no-constant-binary-expression`、`no-unused-expressions`、`no-useless-catch` 等；`correctness` 与 `suspicious` 类别整体设为 `error`。
- 测试质量：对 `src/**/*.test.ts` 启用 Vitest 插件，`vitest/expect-expect`、`vitest/no-disabled-tests`、`vitest/no-focused-tests`、`vitest/no-conditional-expect`、`vitest/no-standalone-expect`、`vitest/no-commented-out-tests`、`vitest/no-identical-title`、`vitest/valid-expect` 全部为 `error`。
- 业务副作用隔离：对 `src/modules/**/*.ts` 与 `src/shared/**/*.ts` 启用 `no-restricted-imports`、`no-restricted-globals`（含 `globalThis` 访问检查）、`no-restricted-properties`、`no-eval`、`no-new-func`、`no-implied-eval`，禁止文件系统/网络/子进程/环境变量/系统时间/随机数/动态加载相关能力。`scripts/check-business-boundaries.ts` 用 TypeScript AST 补齐动态 `import()`、`require()`、`eval`、`Function` 与 `random` 别名。它们只是静态护栏，不是运行时沙箱；业务能力由参数或端口注入（如 `systemClock` 在适配器层读取系统时间）。
- 其他基础约束：`eqeqeq`、`prefer-const`、`no-var`、`no-console`。

已通过探针确认这些规则确实由 Oxlint 报错，而不是只存在于配置中。当前 Oxlint 官方文档说明类型感知规则覆盖 `60/62` 个 typescript-eslint 类型感知规则；本项目的必选清单全部有实现。Oxlint 的 `no-fallthrough` 对“`case` 内 `return` 后紧跟下一个 `case`”存在误报，所以没有启用它；fallthrough 由强制开启的 tsc `noFallthroughCasesInSwitch` 负责。`typescript/consistent-return` 同样关闭：它不理解已穷尽的 `switch` 必然返回，而 `noImplicitReturns` 与穷尽性规则已覆盖该风险。

### 架构约束（dependency-cruiser，全部 `severity: 'error'`）

| 规则                                        | 强制内容                                                              |
| ------------------------------------------- | --------------------------------------------------------------------- |
| `no-circular`                               | 禁止循环依赖                                                          |
| `modules-cannot-import-adapters`            | `src/modules/` 不得依赖 `src/adapters/`                               |
| `shared-cannot-import-modules-or-adapters`  | `src/shared/` 不得依赖 `modules` 或 `adapters`                        |
| `main-is-not-a-library`                     | 除入口自身外，`src/` 不得导入 `src/main.ts`                           |
| `module-public-entry-only`                  | 非 `modules/` 代码只能经 `src/modules/<name>/index.ts` 使用业务模块   |
| `cross-module-public-entry-only`            | 业务模块之间只能经目标模块的 `index.ts` 使用；模块内部文件仅自己可用  |
| `production-cannot-import-tests`            | 非 `*.test.ts` 的生产代码不得依赖测试文件                             |
| `no-undeclared-dependencies`                | 第三方导入必须声明在 `package.json`                                   |
| `no-unresolvable-dependencies`              | 所有导入必须能解析                                                    |
| `production-cannot-import-dev-dependencies` | 生产代码不得导入 `devDependencies`（类型专用导入除外）                |
| `business-cannot-import-side-effect-core`   | 业务模块与 shared 不得导入 fs/网络/进程/模块加载/随机数等相关内建模块 |
| `business-cannot-import-network-client`     | 业务代码不得直接依赖常见 HTTP/WebSocket 客户端，改为端口注入          |

`tsConfig` 指向 `tsconfig.json` 且启用 `tsPreCompilationDeps`，包括对类型导入和测试导入的跟踪。规则不依赖逐个模块手工登记：新建标准目录 `src/modules/<name>/` 后，公共入口与内部实现规则自动适用。

依赖图只能看到模块导入；`Date.now`、`Math.random`、`process.env` 等全局能力由 Oxlint 与轻量 AST 检查补齐。静态护栏不能阻止通过拼接字符串、`Reflect` 或外部代码实现的刻意规避，本项目将其明确记录为能力边界，而不是运行时安全证明。

## 示范业务：task

### 状态、契约与不变量

`src/modules/task/schema.ts` 是状态与领域值的唯一事实源：用 `z.discriminatedUnion('status', ...)` 定义 `pending`、`running`、`completed`、`failed` 四种载荷；`TaskId`、`TaskTitle`、`Timestamp`、`FailureReason` 通过 Zod `.brand()` 生成品牌类型，`z.input`/`z.output` 区分原始输入与校验后的领域值。`z.object(...).strict()` 拒绝多余字段；每个状态分支和 `TaskSchema` 使用 `.readonly()`，`TaskSchema.superRefine` 与 `transition` 共用唯一的 `isTimestampOrderValid(startedAt, finishedAt)` 判断终态时间不得早于开始时间。

```text
pending ──start──▶ running ──complete──▶ completed
                       └─────fail──────▶ failed
```

- `transition(task, action)` 是唯一状态转换函数，统一拒绝其余所有路径；终态没有出边。
- `start` 记录 `startedAt`；`complete` 记录 `completedAt`；`fail` 记录 `failedAt` 与 `reason`。
- 时间戳为自 epoch 起的非负安全整数毫秒（`Timestamp` 品牌类型）；同一毫秒完成允许，完成/失败时间早于 `startedAt` 返回 `task/invalid-time-order` 且不改变任务。系统时钟封装在 `src/adapters/system-clock.ts`，`parseTimestamp` 是唯一构造入口。
- `createTask` 只生成 `pending`，不伪造后续字段。状态字段只存在于对应分支，使“completed 没有 startedAt”等状态在类型上或运行时契约上都不可成立。
- 构造与转换通过 `Object.freeze` 返回冻结对象；只读类型由 Schema 推导。`type-tests/task-domain.type-test.ts` 验证普通 string/number 不能直接作为品牌值或只读字段被重新赋值。

### Result、错误与存储端口

`src/shared/result.ts` 提供显式 `Result<T, E>`；可预期失败不使用异常控制流。`TaskError` 是结构化可辨识联合：

| `code`                    | 含义                                                  |
| ------------------------- | ----------------------------------------------------- |
| `task/already-exists`     | 任务 ID 重复，原任务不被覆盖                          |
| `task/not-found`          | 查询或变更的目标不存在                                |
| `task/invalid-transition` | 非法状态转换，带 `from` 与 `to`                       |
| `task/invalid-time-order` | 终态时间早于开始时间，带 `startedAt` 与 `attemptedAt` |
| `task/storage-failed`     | 存储端口失败，带失败的 `operation`；适配器错误不外泄  |

`TaskStore` 是定义在业务模块内的同步端口，三个方法都返回 `Result`。`createTaskService(store)` 返回 `create`、`get`、`list`、`apply`；`apply` 先查任务，再调用 `transition`，只有成功转换才写回。`src/adapters/memory-task-store.ts` 实现该端口，不包含业务判断：`save` 和每次 `get`/`list` 都创建并冻结防御性快照，调用方持有的对象引用无法改变已存储任务。存储当前是单进程内存实现，不是生产级持久化。

### CLI 边界与行为

`src/adapters/cli.ts` 用 Zod 校验命令行参数，再调用具备类型保证的业务接口。多条命令用 `--` 分隔，全部在同一个进程、同一个内存存储上执行；失败立即停止。退出码为 `0` 成功、`1` 业务/存储错误、`2` 外部输入不合法（stderr 输出错误，stdout 无输出）。

```bash
vp run build
node dist/main.mjs
# create <id> <title> -- start <id> -- complete <id> -- show <id> -- list
node dist/main.mjs create demo-3 "Write docs" -- start demo-3 -- complete demo-3 -- show demo-3 -- list
# fail <id> <reason> 同样可用；以下调用返回退出码 2，不进入业务层
node dist/main.mjs create 'BAD ID' '   '
```

不带参数运行会执行内置的完整生命周期演示（两个任务分别走完成与失败路径）；每次新进程都会得到全新的内存存储。

## 安装、开发与验证

### 前置条件

1. 安装 Vite+ 全局 CLI（[官方安装文档](https://viteplus.dev/guide/global-cli)）：

   ```bash
   curl -fsSL https://vite.plus | bash
   vp --version # 1.11.0
   ```

   Vite+ CLI 负责选择 `.node-version` 中的 Node.js 与 `packageManager` 中的 pnpm。项目本地也会安装精确版本的 `vite-plus`；全局 CLI 会委托给本地版本。Windows 安装方式见官方文档。

2. 安装锁定依赖：

   ```bash
   vp install --frozen-lockfile
   ```

   没有全局 `vp` 时，也可在依赖安装后使用 `pnpm exec vp <命令>`。

### 常用命令

```bash
vp run verify          # 日常质量与业务正确性门禁：11 项检查，任一失败即非零退出
vp run verify:guardrails # 独立工程约束验证：34 个正向/反向探针
vp run build           # vp pack → dist/main.mjs + sourcemap
vp run start           # node dist/main.mjs，运行内置示范
vp test                # 单次测试（非 watch，不收集覆盖率）
vp run test:coverage   # vp test --coverage，执行 100% 覆盖率门槛并写 coverage/
vp run test:mutation   # stryker run，对核心业务逻辑做变异测试
vp run smoke           # 运行构建产物 dist/main.mjs 的冒烟测试
vp run quality:policy  # 生产变更/测试变更与改动行覆盖率检查（需要 DIFF_BASE）
vp test watch          # 开发时监听测试
vp check               # Vite+ 原生组合：格式检查 + Lint + 类型检查（不带 --fix）
vp fmt                 # 主动格式化并写回文件（开发时显式使用）
vp run typecheck       # tsc --noEmit
vp run lint            # vp lint，含类型感知规则
vp run format:check    # vp fmt --check
vp run arch:check      # depcruise src --config .dependency-cruiser.cjs
vp run check:directives # 禁止未授权的忽略指令
vp run check:boundaries # 业务代码动态加载/随机数等轻量 AST 边界检查
```

`vp run verify` 的顺序固定为：

1. `vp run typecheck` → `tsc --noEmit`
2. `vp run lint` → `vp lint`
3. `vp run format:check` → `vp fmt --check`
4. `vp run arch:check` → `depcruise ...`
5. `vp run check:directives` → 禁止忽略指令的源码检查
6. `vp run check:boundaries` → 业务动态加载与随机数 AST 检查
7. `vp run test:coverage` → `vp test --coverage`
8. `vp run test:mutation` → `stryker run`
9. `vp pack`
10. `vp run smoke` → 实际执行 `dist/main.mjs` 的生命周期、自定义批量和非法输入路径
11. `vp run quality:policy` → 在 `DIFF_BASE` 已设置时执行 PR 差异策略；本地未设置时明确打印 skipped

`vp run verify` 不包含 `verify:guardrails`；后者单独执行并在 CI 中作为单独步骤运行。Guardrails 优先在隔离临时目录中注入违规代码并断言具体诊断，验证的是约束本身而非业务覆盖率。

命令串使用 `&&`，Vite Task 会拆成独立步骤并在首个失败处停止。整个过程只读取源码并写入可重建的 `dist/` 与 `coverage/`，不会格式化、自动修复或改写源文件；Stryker 的临时副本目录在运行后清理。`vp check --fix`、`vp fmt`、`vp lint --fix` 会修改文件，因此不用于验证门禁。CI 在 PR 事件下为 `verify` 设置 `DIFF_BASE`、`GITHUB_TOKEN`（只读）、`PR_NUMBER` 与当前 `PR_HEAD_SHA`；本地想近似复现 PR 策略可执行 `DIFF_BASE=origin/main vp run verify`。

## 创建新业务模块

以 `billing` 为例，按以下最小步骤执行：

1. 新建 `src/modules/billing/`，按需放置 `schema.ts`、`service.ts`、`index.ts`、`service.test.ts`。从第一天起把 `index.ts` 当作唯一公共入口。
2. 在 `schema.ts` 中定义外部契约和状态（Zod），通过 `z.infer` 导出 TypeScript 类型；不要手写第二份等价接口。
3. 在 `service.ts` 中定义结构化错误、显式 `Result`、纯业务函数、所需能力端口（如 `InvoiceStore`）和注入端口的服务函数。业务规则只在这一层出现。
4. 在 `service.test.ts` 中从模块公共入口导入，覆盖正常路径、所有禁止路径和边界条件；测试内的测试替身不要从 `adapters/` 导入。
5. 在 `src/adapters/` 中实现端口或外部输入边界。适配器只从 `../modules/billing/index.js` 导入公共类型与函数；外部数据在适配器入口校验。
6. 在 `src/main.ts` 中组装新适配器与服务；只在确实需要新的外部能力或跨模块流程时修改入口。

标准模块目录不需要新增 dependency-cruiser 规则：公共入口与内部实现规则会自动覆盖。若新增 `src/` 下的顶层目录、引入新的消息中间件或改变“谁能依赖谁”的职责边界，则必须同时更新 `.dependency-cruiser.cjs` 和架构探针，不能只靠文档约定。

## 测试与工程约束验证

截至 2026-12-17，仓库有 4 个测试文件共 19 个 Vitest 测试、1 个构建产物冒烟脚本，以及 `scripts/guardrails.ts` 的 34 个工程约束探针。三层职责明确区分：

1. `vp run verify`：日常代码质量与业务正确性。
2. `vp run verify:guardrails`：验证类型、领域模型、状态机、异步、编码、架构、副作用、存储、统一门禁与本地治理规则本身是否真实生效。
3. 独立可信治理门禁：**当前 BLOCKED**，原因与最小人工操作见 [治理信任边界](docs/governance-trust-boundary.md)。本地 `verify` 与 `verify:guardrails` 的规则、Workflow 和脚本仍由持有仓库所有者凭据的 Agent 可直接修改，不能宣称为第三层硬门禁。

### 日常自动化门禁

- **覆盖率（100%）**：`vp run test:coverage` 使用 `@vitest/coverage-v8 5.1.2`，include/exclude 定义在 `scripts/coverage-policy.ts` 并被 `vite.config.ts` 与 PR 策略共同引用。统计 `src/**/*.ts`，排除 `*.test.ts`、`src/main.ts`、`src/modules/*/index.ts`；全局与每文件 statements、branches、functions、lines 都必须达到 `100%`。未被执行的新源文件也会被计入并失败。
- **变异测试（95% 门槛）**：`vp run test:mutation` 使用 StrykerJS `10.1.1` 与官方 Vitest runner，变异范围为 `src/modules/**/service.ts` 与 `src/shared/**/*.ts`（排除测试文件）。`stryker.config.json` 设置 `high: 100`、`low: 95`、`break: 95`，报告写入 `coverage/mutation.json`。
- **构建产物冒烟测试**：`vp run smoke` 实际启动 `dist/main.mjs`，验证默认演示、自定义完成路径和非法输入的输出/退出码。
- **PR 差异策略（`vp run quality:policy`）**：
  1. 如果非测试的 `src/**/*.ts` 变化而没有新增/修改测试文件，策略要求**可信维护者在当前 PR Head SHA 提交的 GitHub `APPROVED` review**。脚本通过只读 GitHub API 读取 reviews，校验登录名、review 状态、最新决定和精确 `commit_id`；Label、评论、PR 描述、旧 SHA 的批准、其他账号与随后 `CHANGES_REQUESTED`/`DISMISSED` 均不能豁免。测试文件存在变动只是辅助信号，不是测试充分性的证明。
  2. 基于 `coverage/coverage-final.json` 检查新增/修改可执行行覆盖率必须达到 `90%`。如果变更的生产文件未被明确排除却缺失覆盖率证据，直接失败；经配置明确排除的文件会在输出中列出；纯注释/类型-only 改动输出“无可执行改动行”，不会把 `0/0` 折算成 `100%`。
  3. 本地未设置 `DIFF_BASE` 时策略明确打印 skipped；CI 仅在 `pull_request` 事件设置它。`tests-not-needed` Label 豁免已删除（标签也已从仓库移除）。
- **Vitest 测试质量 Lint**：禁用空测试、跳过/聚焦测试、条件断言、独立于测试块的 `expect`、注释测试和重复标题。
- **忽略指令检查**：`scripts/check-ignore-directives.ts` 扫描源码、脚本、`type-tests` 与根配置，禁止 `oxlint-disable*`、`eslint-disable*`、`@ts-ignore`、`@ts-nocheck`、`@ts-expect-error`。仅 `type-tests/**/*.ts` 允许带至少 10 字符说明的 `@ts-expect-error`，并由 `tsc` 验证它确实抑制了一个真实类型错误。常规源码同时受 Oxlint `typescript/ban-ts-comment` 保护。

### 领域约束与静态护栏

- **领域值**：`TaskId`、`TaskTitle`、`Timestamp`、`FailureReason` 都是 Zod 品牌类型；`z.input` 与 `z.output` 区分外部输入和校验后的领域值。CLI 入口、系统时钟适配器和测试夹具只能通过 Schema 解析进入领域层；`type-tests` 验证未校验值不能直接赋值、不能通过普通类型断言伪造。
- **单一业务不变量**：`isTimestampOrderValid` 同时被任务 Schema 与转换函数使用；状态集合与字段约束只在 Zod Schema 中定义一次；状态转换只由 `transition` 决定。测试预期用独立字面量，不调用被测判定函数生成期望值。
- **不可变与引用隔离**：状态分支和 `TaskSchema` 使用 `.readonly()`，构造/转换冻结新对象；`MemoryTaskStore` 保存和返回冻结快照，`get`/`list` 不泄漏内部引用。字段都是原始值，因此浅冻结足以覆盖当前领域模型。
- **副作用隔离**：dependency-cruiser 禁止业务模块导入 Node 文件系统/网络/子进程/模块加载/随机数等内建模块及常见网络客户端；Oxlint 限制全局 `fetch`/`WebSocket`/`process`/`Date`/`performance`/`crypto`/`require`、`Math.random`、`eval`/`Function`；轻量 AST 脚本补齐动态 `import()`、`require()`、`Function`/`eval` 与随机数别名。`systemClock` 位于适配器，系统时间通过参数注入业务代码。**这些是静态防线，不是运行时安全沙箱**；通过字符串拼接、反射或生成代码的刻意绕过不在保证范围内。

### Guardrails 与流程保障

- `vp run verify:guardrails` 覆盖 34 个可单独执行的探针（`--list`、`--probe <id>`），优先在 `mkdtemp` 临时工作区运行并清理，不修改原始工作区。每个反向探针断言预期诊断文本，同时有合法对照（纯函数业务代码、允许的类型负向测试、可信维护者批准模拟）；工具链或治理配置变化必须运行全部探针。CI 在 `verify` 之后运行它。
- **红-绿修复与独立验证**：修复缺陷先确认新增/调整测试在旧实现上失败，再改实现；非平凡逻辑变更需要不同上下文的验证者按需求、公共契约和 diff 审查。PR 模板记录这些检查。
- **基线（本轮）**：`19/19` 测试通过，受测文件四项覆盖率均为 `100%`，Stryker `116/116` 变异体被杀死（mutation score `100%`），构建产物冒烟通过；本地 `verify:guardrails` 为 `34/34`（含 9 个治理策略探针：5 个审批模拟 + 4 个覆盖率证据策略）。真实 GitHub 上的可信审批正向路径因缺少独立第二身份无法执行，P0 仍为 BLOCKED。

## CI 与 GitHub Rulesets

### 仓库内工作流

`.github/workflows/ci.yml` 在 `push` 与 `pull_request` 上运行，只有一个 `verify` Job：

- `actions/checkout` 固定到提交 `3d3c42e5aac5ba805825da76410c181273ba90b1`（v7.0.1），不持久化凭据；使用 `fetch-depth: 0` 获取完整历史，以便 PR 中计算 `merge-base` 与差异行。
- `voidzero-dev/setup-vp` 固定到提交 `18364cd6654b7cbd8e66ce9e864c858e19681f28`（v1.23.1），从 `.node-version` 选择 Node.js `26.15.0`，并从 `package.json` 的精确版本自动解析 Vite+ `1.11.0`；启用依赖缓存但不替我们安装依赖。
- 显式执行 `vp install --frozen-lockfile`；锁文件不一致或安装失败都会使对应步骤失败。
- 执行统一入口 `vp run verify`；在 `pull_request` 事件中由环境变量注入 `DIFF_BASE=origin/<base>`、只读 `GITHUB_TOKEN`、`PR_NUMBER` 与 `PR_HEAD_SHA`，触发差异测试策略与可信 review 校验。随后执行 `vp run verify:guardrails`。没有 `continue-on-error`、`|| true` 或可选步骤。任一步失败，Job 与工作流失败。

**当前仓库状态**：项目已发布为 [公开仓库](https://github.com/hanfang5057-byte/demo-project)（`main` 为默认分支）。GitHub Actions 的 `CI / verify` 已实际运行并通过（[首次运行 49954612807](https://github.com/hanfang5057-byte/demo-project/actions/runs/49954612807)，`conclusion: success`）。公开仓库上生效的 [`protect-main` 分支规则集](https://github.com/hanfang5057-byte/demo-project/rules/29760270) 已启用，`bypass_actors` 为空，强制执行：

- 所有变更必须通过 pull request 合入，禁止直接推送到 `main`；
- 必须通过 `verify` 状态检查，并且分支必须基于最新基线通过检查；
- 禁止删除 `main`、禁止非快进式推送。

实测从临时克隆直接向 `main` 推送空提交被 GitHub 拒绝（`GH013`：必须通过 pull request，且缺少 `verify`）。当前仓库只有一名所有者/协作者 `hanfang5057-byte`，而 Agent 运行环境使用的 `gh` 身份正是该账号；因此必需批准数为 `0`、未启用 `require_code_owner_review`，也没有独立可信状态检查。**P0-01 信任边界未建立**；`.github/CODEOWNERS` 只是待启用的配置，不代表当前受到强制保护。阻塞证据和最小人工步骤见 [治理信任边界](docs/governance-trust-boundary.md)。

仓库安全方面已开启 Secret scanning、Push protection、Dependabot alerts 与 Dependabot security updates；另有每周执行的依赖漏洞审计工作流，详见下文。

### 将 CI 设为合并前置条件（仓库管理员操作）

本仓库已经启用 `protect-main`；以下步骤用于复核配置或在其他仓库复现：

1. 确认 `CI / verify` 已成功运行。本仓库是公开仓库，GitHub Free 已支持 Rulesets；若复制到私有仓库，需要 Pro、Team 或 Enterprise 等支持 Rulesets 的套餐。
2. 打开 **Settings → Rules → Rulesets → New branch ruleset**，名称例如 `protect-main`，将 Enforcement status 设为 **Active**。
3. 在 Target branches 中添加默认分支（如 `main`），或按团队分支策略选择需要保护的分支。
4. Bypass list 保持为空（或只允许极少数的治理应急角色/团队）；启用 **Restrict deletions**、**Block force pushes**。
5. 启用 **Require a pull request before merging**。单维护者仓库可将必需批准数设为 `0`，仍强制 PR 与绿色 `verify`；有第二位可信维护者后再提高批准数，并开启新提交时撤销过期批准。
6. 启用 **Require status checks to pass before merging**，搜索并添加 `verify`；勾选 **Require branches to be up to date before merging**，避免未包含基线新提交的旧绿灯被合并。如界面允许指定期望来源，将来源限制为 GitHub Actions。
7. 点击 **Create** 激活。之后用 `gh ruleset check main --repo <owner>/<repo>` 确认规则生效，再从临时克隆尝试直接向 `main` 推送一个空提交，应被拒绝。

### 保护质量治理配置

质量治理文件至少包括：`.github/**`、`package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`、`.node-version`、`tsconfig.json`、`vite.config.ts`、`stryker.config.json`、`.dependency-cruiser.cjs`、`.gitignore`、`scripts/**`、`type-tests/**`、`AGENTS.md`、`README.md`、`docs/**` 以及 `src/**/*.test.ts`。修复后的任务追踪与阻塞说明见 [第二阶段整改追踪表](docs/remediation-traceability.md)。

本仓库当前已对 `main` 强制 PR、`verify`、防删除和防强推，但尚未启用治理文件专用的路径限制或强制 Code Owner 审核。Agent 使用所有者凭据时，任何由它创建的标签、评论、审批或提交都不可信；需要先增加一个独立可信身份并启用 GitHub 原生 CODEOWNERS/审批，或迁入支持 push rulesets 的组织套餐。仅增加 `.github/CODEOWNERS` 文件不构成强制保护。

- 在支持 **push rulesets** 的仓库（官方文档当前说明为 GitHub Team 的私有/内部仓库），创建第二个规则集：**Settings → Rules → Rulesets → New push ruleset**，使用 **Restrict file paths** 限制上述路径；Bypass list 只保留负责治理的团队或所有者，且将变更流程规定为：先提 PR，由治理负责人审阅后再合并。注意 push ruleset 的绕过权限会覆盖整个 fork 网络。
- 在不支持 push rulesets 的仓库，使用 `.github/CODEOWNERS` 给上述路径指定真实的质量治理团队/所有者，并在分支规则集中要求 Code Owners 审批。必须确保审批人不是 PR 作者；仓库管理员通常仍拥有绕过能力，因此还应通过组织层面的权限与审计约束管理员。
- 无论采用哪种方式，都不要允许普通 `write` 角色直接绕过必需检查；更改门槛配置本身必须走与业务代码相同的 review 流程。

参考：[GitHub Rulesets 可用规则](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)、[创建仓库 Rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository)。

### 依赖与仓库安全

- 已在 GitHub 仓库启用 **Secret scanning** 与 **Push protection**：前者扫描仓库与提交历史中可识别的密钥，后者在推送前拦截包含已知格式密钥的提交。识别范围受 GitHub 支持的密钥模式限制，不能替代“不要把真实密钥写入仓库”的纪律。
- 已启用 **Dependabot alerts** 与 **Dependabot security updates**：有安全公告影响依赖时产生告警，并可创建安全升级 PR。当前**没有**启用 Dependabot version updates，也没有 `.github/dependabot.yml`，因此不会对每个普通新版本自动创建 PR；Vite+ 工具链升级仍需维护者按升级流程显式处理。
- [.github/workflows/audit.yml](.github/workflows/audit.yml) 每周一 `02:23 UTC`（北京时间 `10:23`）自动执行，也可在 GitHub Actions 的 **Dependency audit → Run workflow** 手动触发。它在锁定安装后运行 `pnpm audit --audit-level high`；出现 high 或 critical 级别公告时工作流失败，但不会自动修改文件。该工作是独立的安全巡检，不属于同步阻塞 PR 的 `vp run verify`。
- 截至 2026-12-17，本地 `pnpm audit --audit-level high` 的基线结果为 `No known vulnerabilities found`。
- 引入 Stryker 后首次审计发现其传递依赖 `qs@6.15.1` 与 `minimatch@10.2.6` 含 6 个 moderate 公告；`pnpm-workspace.yaml` 现通过 `qs@* → 6.17.2`、`minimatch@* → 11.0.13` 覆盖到已修复版本，重新审计为 `No known vulnerabilities found`。其中 `minimatch 11` 超出 Stryker 声明的 `~10.2.4` 范围，当前 116 个变异体的 Stryker 运行仍正常；升级 Stryker 时优先移除超出声明范围的覆盖并重新验证审计与变异测试。
- 当前未启用 SFW 安装防火墙、CodeQL 或 Dependency Review，也未配置部署审批。SFW 需要调整安装流程并额外信任第三方校验程序；CodeQL/Dependency Review 会增加 CI 负担。等出现相应安全需求时再引入。

## 实证验收（2026-12-17）

先在基线上执行 `vp run verify` 得到全绿结果，再分别注入临时探针并执行对应工具。探针文件、测试与依赖变更全部在 `finally` 中清理，`service.ts` 的变异通过原始内容恢复并校验哈希；完整验收结束后重新执行 `vp run verify`。下表是实际观察到的结果，不是预期声明。

| 反向场景             | 临时违规方式                                                                       | 实际结果                                                                                                                    |
| -------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 非法类型赋值         | 给 `number` 赋字符串                                                               | `vp run typecheck` 退出 `2`；`error TS2322: Type 'string' is not assignable to type 'number'`                               |
| 显式 `any`           | 函数参数标注 `any`                                                                 | `vp lint` 对探针退出 `1`；`typescript(no-explicit-any)`                                                                     |
| 非空断言             | `value!.length`                                                                    | `vp lint` 退出 `1`；`typescript(no-non-null-assertion)`                                                                     |
| 未处理 Promise       | 调用 `async` 函数但不 `await`、不返回、不使用 `void`                               | `vp lint` 退出 `1`；`typescript(no-floating-promises)`                                                                      |
| 遗漏业务状态分支     | 对 `TaskStatus` 的 `switch` 只处理 `pending/running/completed`，末尾有兜底返回     | `vp lint` 退出 `1`；`typescript(switch-exhaustiveness-check)` 报告 `Cases not matched: "failed"`                            |
| 非法模块依赖         | `src/modules/task/` 临时导入 `src/adapters/` 的模块                                | `vp run arch:check` 退出 `1`；`modules-cannot-import-adapters`                                                              |
| 循环依赖             | `src/shared/cycle-a.ts` 与 `cycle-b.ts` 互相导入                                   | `vp run arch:check` 退出 `1`；`no-circular`                                                                                 |
| 跨模块访问内部实现   | 新增 `audit` 模块；先导入 `../audit/index.js` 作对照，再改为 `../audit/service.js` | 公共入口对照退出 `0`；内部实现被 `cross-module-public-entry-only` 拦截并退出 `1`                                            |
| 非法业务状态转换     | 临时修改 `transition`，让 `pending` 可直接 `complete`，然后运行测试                | `vp test` 退出 `1`；`rejects every disallowed transition without mutating the task` 失败，报告收到了 `completed` 而不是错误 |
| 不符合契约的外部输入 | 运行构建产物 `node dist/main.mjs create 'BAD ID' '   '`                            | 退出 `2`；stderr 为 `Invalid command: ...`，stdout 为空；没有调用业务服务                                                   |
| 失败的自动化测试     | 加入一个断言 `expect(1).toBe(2)` 的临时测试                                        | `vp test` 退出 `1`；`Test Files 1 failed / 2 passed`，`AssertionError: expected 1 to be 2`                                  |

另外，将上述临时失败测试直接送入完整的 `vp run verify`，统一入口退出 `1` 并在测试阶段停止，没有继续执行后续构建步骤，证明门禁会向下传播失败而不是只靠分项命令自行检查。

额外执行的同类探针也都实际失败：`no-unsafe-assignment`、`no-unsafe-call`、`no-unsafe-member-access`、`no-unsafe-return`、`no-unsafe-type-assertion`、`ban-ts-comment`、`no-misused-promises`、`await-thenable`、`require-await`、`no-unused-vars` / `no-unreachable`；`shared` 导入业务模块被拦截；`production-cannot-import-tests` 拦截生产代码导入测试；未声明第三方包被 `no-undeclared-dependencies` 拦截。

首轮探针还揭示了一个配置缺陷：`.dependency-cruiser.cjs` 最初把 `node_modules` 放进 `exclude`，同时排除了已解析的第三方依赖，导致合成包没有被检查；修正为仅 `doNotFollow node_modules` 后，未声明依赖被正确拦截。这个例子也说明反向探针必须实际执行，不能只看规则名称是否存在。TypeScript 7.0 与 dependency-cruiser 的不兼容同样是在实际运行中发现的，随后通过固定兼容版本解决。

测试质量、领域约束与治理策略的反向验证在上一轮与本轮分别执行：

| 探针                                                                       | 实际观察                                                                                                           |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 新增未被任何测试引用的 `src/shared/untested-probe.ts`                      | `vp test --coverage` 退出 `1`；每文件 thresholds 报告该文件行/函数/语句均为 `0%`，低于 `100%`                      |
| 上一轮（`b944d6d`）把非法转换测试弱化为只检查 `.ok === false`              | 14 个测试仍全部通过，覆盖率仍为 `100%`；`vp run test:mutation` 退出 `1`，10 个变异体存活，分数 `91.45% < 95%`      |
| 临时测试包含无断言、`.skip`、`.only`、条件/测试块外 `expect`               | `vp lint` 退出 `1`，五类 Vitest 规则均报错                                                                         |
| 在隔离临时工作区伪造多个治理违规                                           | 本轮 `vp run verify:guardrails` 共 34 个探针全部通过：每个违规用例断言具体诊断，合法对照通过                       |
| 仅设置 `PR_LABELS=tests-not-needed`、没有可信批准                          | `quality:policy` 退出 `1`；Label 不是授权，旧标签已删除                                                            |
| 非可信账号批准 / 批准旧提交 SHA / 批准后又被 `CHANGES_REQUESTED`           | 均退出 `1`，报告缺少可信维护者针对当前 PR Head SHA 的 `APPROVED` review                                            |
| 可信维护者在当前 Head SHA 上 `APPROVED`（本地 mock GitHub API 的正向路径） | `quality:policy` 通过，输出豁免绑定到当前 Head SHA；真实 GitHub 正向审批因缺少第二身份未执行，见 P0 阻塞           |
| 改动生产文件但缺失覆盖率记录                                               | `quality:policy` 退出 `1`：`Missing coverage evidence for changed production file src/shared/result.ts`            |
| 改动明确排除的 `src/main.ts`                                               | 策略通过并打印 `Explicitly excluded changes: src/main.ts.`，不伪造覆盖率证据                                       |
| 仅修改注释、覆盖率记录存在但该行无可执行代码                               | 输出 `Changed-line coverage: no executable changed lines in 1 coverage-tracked file(s).`，不输出 `100.0%` 或 `0/0` |
| 改动可执行生产行但覆盖率为 0                                               | `quality:policy` 退出 `1`，报告 `0/3 (0.0%; required 90%)` 与 `Changed-line executable coverage is below 90%`      |

覆盖率能挡住“没写/没执行”，变异测试能挡住“执行了但断言不强”，Guardrails 验证工程规则自身的可执行性；但这些都由当前 PR 可编辑的仓库内脚本实现时，仍不是独立的第三层门禁。只有引入与 Agent 凭据隔离的可信维护者身份并启用服务端规则后，才能把这些机制视为不可被同一凭据单方面削弱的硬约束。

## 当前能力边界与剩余风险

- **远程门禁已启用，但 P0 独立信任边界 BLOCKED**：公开仓库的 `protect-main` Ruleset 已要求 PR、`verify`、最新基线并禁止删除与强推，直接推送已被实测拒绝。但当前 `gh` 与仓库所有者是同一账号 `hanfang5057-byte`（唯一协作者、无待处理邀请），必需批准数为 `0` 且未启用强制 Code Owner 审核；`.github/CODEOWNERS` 只是准备文件。没有独立第二身份，Agent 可修改本 PR 中的验证脚本、阈值、Workflow 或测试后再通过 CI，因此不能把仓库内检查宣传为独立可信门禁。
- **类型系统只覆盖编译期**：运行时外部输入仍必须经过 Zod；不要把 `as`、`any` 或 JSON 解析结果直接传入内部接口。OpenAPI、JSON Schema 等外部 schema 若将来出现，应从同一 Zod 源导出，避免双份定义。
- **Oxlint 并非全覆盖**：它不是完整的 ESLint 插件生态替代品；当前类型感知规则覆盖并非 100%，本项目只启用并实证了上列规则。`typescript/consistent-return` 与 `no-fallthrough` 由前述编译器选项替代。自定义规则没有引入，除非确实需要且官方插件机制值得增加复杂度。
- **忽略指令已显式封堵**：`check:directives` 扫描五种禁用指令，Oxlint `ban-ts-comment` 配合覆盖配置；仅 `type-tests` 允许带说明的真实 `@ts-expect-error`。但该扫描器与配置本身仍是仓库内脚本，在 P0 未解决前可由同一 Owner 凭据修改。
- **静态检查不是安全沙箱**：架构依赖、Oxlint 与 AST 扫描无法阻止运行时通过字符串拼接、`Reflect`、`globalThis[...]` 或生成代码刻意绕过；本项目不使用这些方式。静态限制提高误用成本，不构成恶意代码隔离保证。
- **依赖版本兼容窗口**：`typescript` 在 dependency-cruiser 支持稳定 `7.1+` 前保持 `6.0.3`。升级 TypeScript、dependency-cruiser、Vite+ 或 Node.js 时必须重新运行 `vp run verify` 与全部反向探针；不要只依赖 Renovate/Dependabot 自动合并。
- **内存存储**：`MemoryTaskStore` 不持久化、不跨进程共享，也不为并发写提供事务或隔离；它现在通过防御性快照/冻结防止持有引用导致的状态泄漏，但示例仍在单进程内完成生命周期。推广到真实项目时应新写适配器并通过 `TaskStore` 注入。
- **测试质量已自动化，但不是证明一切**：当前 4 个测试文件共 19 个测试、100% 覆盖率门槛、116 个变异体（Stryker threshold 95%，当前 100%）和构建产物冒烟测试；变异范围只覆盖 `src/modules/**/service.ts` 与 `src/shared/**/*.ts`。100% 覆盖率只针对受测 `src/` 文件，不替代断言质量和需求审查。
- **独立验收仍受单维护者限制**：测试变更存在性检查现在要求可信维护者在当前 PR Head SHA 上提交真实 `APPROVED` review，不再接受 Label/评论/PR 描述；但仓库只有一个 GitHub 身份且 Agent 使用其 Owner 凭据，无法产生可核验的独立批准。隐藏验收测试、强制独立审批和服务端治理路径保护需要用户提供第二位可信维护者或组织级权限，当前仅是 `BLOCKED`，不是已完成的硬约束。
- **构建与发布**：`vp pack` 输出的是面向 Node 的 ESM 示例应用（`dist/main.mjs`），不生成 npm 发布包声明或跨平台二进制；如将来发布库，应明确公共导出、声明文件与版本策略。
- **安全治理不是绝对保障**：已开启 Secret scanning、Push protection、Dependabot alerts/security updates 与每周 `pnpm audit`，但没有部署审批、SFW 安装防火墙、CodeQL 或 Dependency Review。漏洞公告库可能延迟或误报，Secret scanning 只能识别受支持的模式；安全仍依赖锁定安装、最小权限和审阅变更。

## 复用为其他 TypeScript 项目母版

1. 复制仓库内容（保留 `.github/`、`scripts/`、`stryker.config.json`、`src/modules/task/` 与所有配置文件）到新目录，删除生成目录 `.pnpm-store/`、`dist/`、`coverage/`、`.stryker-tmp/` 与 `node_modules/`。
2. 将 `package.json` 和 `README.md` 中的名称、描述与包名替换为目标项目；保留精确版本、`packageManager`、`pnpm-workspace.yaml` 的 Vite/Vitest overrides 与 `test:coverage` 共享配置，运行 `vp install` 生成新的锁文件。
3. 先保留 `task` 作为可运行基线并执行 `vp run verify` 与 `vp run verify:guardrails`（覆盖 19 个示例测试、100% 覆盖率、116 个变异体 100% 杀死与 34 个工程约束探针）；再按“创建新业务模块”的方式添加目标领域模块，最后才删除示例模块及其独占测试/适配器。
4. 参照 `.dependency-cruiser.cjs`、`vite.config.ts` 的副作用限制和 `scripts/check-business-boundaries.ts` 调整规则，并为每类新规则增加 Guardrail 探针；确认违规诊断和合法对照后再清理。新增模块的 `service.ts` 自动进入变异范围；若核心逻辑放在其他命名文件，必须同步调整 `stryker.config.json` 并保留或提高阈值。
5. 根据目标领域收紧 Zod 契约、品牌类型、不变量、状态机与测试；不要复制第二份规则或专用类型，也不要在模块里直接实例化新的适配器。任何覆盖率排除项、阈值变化、变异范围缩小或信任边界调整都按治理配置变更处理。
6. 接入真实 GitHub 仓库后，按 [治理信任边界](docs/governance-trust-boundary.md) 将 CODEOWNERS、独立可信维护者身份、必需审批与规则集一起启用；`tests-not-needed` 标签不再是授权手段。让 PR 模板、Guardrails 和独立验证流程真正进入日常协作。
7. 每次依赖工具升级都重新执行正反向验证，记录实际命令与结果；没有新的证据就不要沿用旧的“通过”结论。`@vitest/coverage-v8` 与直接依赖的 `vitest` 必须与 Vite+ 内置的 Vitest 版本保持一致，升级时一起更新。

## 官方资料

- [Vite+ 入门](https://viteplus.dev/guide) · [Check](https://viteplus.dev/guide/check) · [Lint](https://viteplus.dev/guide/lint) · [Format](https://viteplus.dev/guide/fmt) · [Test](https://viteplus.dev/guide/test) · [Pack](https://viteplus.dev/guide/pack) · [Run](https://viteplus.dev/guide/run) · [CI](https://viteplus.dev/guide/ci)
- [Oxlint 类型感知 Lint](https://oxc.rs/docs/guide/usage/linter/type-aware) 与 [规则目录](https://oxc.rs/docs/guide/usage/linter/rules)
- [Vitest Coverage 配置](https://vitest.dev/config/coverage) · [StrykerJS Vitest Runner](https://stryker-mutator.io/docs/stryker-js/vitest-runner/) · [StrykerJS 配置](https://stryker-mutator.io/docs/stryker-js/configuration/)
- [dependency-cruiser 规则参考](https://github.com/sverweij/dependency-cruiser/blob/master/doc/rules-reference.md)
- [GitHub Rulesets：可用规则](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets) · [创建 Rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository)
- [Zod 文档](https://zod.dev/)
