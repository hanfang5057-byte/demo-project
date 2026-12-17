# demo-project

面向 AI Agent 持续开发和维护的小型 TypeScript 项目母版。它保持单仓库、单 Package、少量文件与清晰模块边界，把最容易出错的规则交给编译器、Lint、依赖架构检查和自动化验证，不预建大型框架。

远程仓库：[hanfang5057-byte/demo-project](https://github.com/hanfang5057-byte/demo-project)。

## 设计初心

工程演进、反思和母版优化统一以 [`docs/design-principles.md`](docs/design-principles.md) 的十条设计初心为基准；日常开发中工具无法完全强制的关键约定见 [`AGENTS.md`](AGENTS.md)。

## 技术栈

版本由 `package.json`、`pnpm-lock.yaml`、`.node-version` 与 `packageManager` 固定。

| 组件                                                                   | 版本                                                                                             | 职责                                                                            |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| Node.js                                                                | `26.15.0`                                                                                        | 运行时与脚本执行；由 `.node-version` 固定                                       |
| pnpm                                                                   | `11.28.5`                                                                                        | 包管理与锁定安装                                                                |
| [Vite+](https://viteplus.dev/)                                         | `1.11.0`（内置 Vite `8.4.4`、Vitest `5.1.2`、Oxlint `1.98.0`、Oxfmt `0.83.0`、tsdown `0.23.10`） | `vp` CLI、`vp check`、任务编排、测试、打包                                      |
| TypeScript                                                             | `6.0.3`                                                                                          | 严格类型检查；`@types/node` `26.6.12`                                           |
| Zod                                                                    | `4.6.7`                                                                                          | 外部数据契约、品牌类型与只读类型推导；唯一生产依赖                              |
| [dependency-cruiser](https://github.com/sverweij/dependency-cruiser)   | `18.9.1`                                                                                         | 模块依赖图与架构规则                                                            |
| [Vitest](https://vitest.dev/)                                          | `5.1.2`                                                                                          | 测试与 V8 覆盖率；内置版本同时由直接 devDependency 固定，供 Stryker runner 解析 |
| [@vitest/coverage-v8](https://vitest.dev/config/coverage)              | `5.1.2`                                                                                          | 覆盖率 provider                                                                 |
| [StrykerJS](https://stryker-mutator.io/docs/stryker-js/vitest-runner/) | `@stryker-mutator/core` / `@stryker-mutator/vitest-runner` `10.1.1`                              | 核心业务逻辑变异测试                                                            |

`pnpm-workspace.yaml` 仅承载 pnpm 配置，不是多 Package workspace：包含 Vite/Vitest 去重 overrides，以及针对 Stryker 传递依赖 `qs`/`minimatch` 的已修复版本安全覆盖。未启用新的依赖或框架。

## 项目结构

```text
demo-project/
├── .agents/
│   └── skills/
│       └── engineering-retrospective/
│           └── SKILL.md            # 按需工程反思与母版优化分析
├── .github/
│   ├── workflows/
│   │   ├── ci.yml
│   │   └── audit.yml
│   └── pull_request_template.md
├── docs/
│   ├── design-principles.md        # 设计初心的唯一权威定义
│   └── retrospectives/
│       └── 2026-12-17-governance-complexity.md
├── .dependency-cruiser.cjs
├── .gitignore
├── .node-version
├── AGENTS.md
├── README.md
├── package.json
├── pnpm-lock.yaml
├── pnpm-workspace.yaml
├── stryker.config.json
├── tsconfig.json
├── vite.config.ts
├── scripts/
│   ├── check-ignore-directives.ts  # 仅解析真实注释中的忽略指令
│   ├── guardrails.ts               # 27 个工程约束探针
│   └── smoke.ts                    # 构建产物冒烟测试
├── type-tests/
│   └── task-domain.type-test.ts    # 允许带说明 @ts-expect-error 的负向类型测试
└── src/
    ├── main.ts                     # 唯一组合入口
    ├── adapters/
    │   ├── cli.ts                  # argv → Zod → 任务服务
    │   ├── cli.test.ts
    │   ├── memory-task-store.ts    # 防御性快照的内存端口实现
    │   ├── memory-task-store.test.ts
    │   ├── system-clock.ts         # 系统时钟适配器
    │   └── system-clock.test.ts
    ├── modules/task/
    │   ├── index.ts                # 模块公共入口
    │   ├── schema.ts               # 品牌类型、只读、契约与业务不变量
    │   ├── service.ts              # 状态转换、错误、端口、任务服务
    │   └── service.test.ts
    └── shared/
        └── result.ts               # Result<T, E> / ok / err
```

`node_modules/`、`.pnpm-store/`、`dist/`、`coverage/`、`.vite-task/` 与 `.stryker-tmp/` 不入库。

## 快速开始与验证命令

```bash
vp install --frozen-lockfile
vp run verify               # 日常质量门禁
vp run verify:guardrails    # 工程约束正反向探针
vp run test:mutation        # 核心业务专项变异测试
```

其他常用命令：

```bash
vp test                     # 单次测试
vp test --coverage          # 覆盖率（等同 vp run test:coverage）
vp test src/modules/task/service.test.ts -t '部分测试名'  # 定向测试
vp run build                # vp pack → dist/main.mjs
vp run start                # node dist/main.mjs
vp check                    # Vite+ 统一：格式 + Oxlint + 类型检查
vp run typecheck            # tsc --noEmit
vp run lint                 # Oxlint 类型感知检查
vp run format:check         # vp fmt --check
vp fmt                      # 主动格式化（会修改文件）
vp run arch:check           # depcruise src --config .dependency-cruiser.cjs
vp run check:directives     # 忽略指令检查
vp run smoke                # 构建产物 CLI Smoke Test
node scripts/guardrails.ts --list          # 列出 27 个探针
node scripts/guardrails.ts --probe <id>    # 单独运行探针
```

`vp run verify` 固定顺序（6 步，首个失败即停止）：

1. `vp check`：Vite+ 统一的格式检查、Oxlint 类型感知检查和 TypeScript 类型检查，不带 `--fix`。
2. `vp run arch:check`：dependency-cruiser 模块与副作用导入规则。
3. `vp run check:directives`：忽略指令检查。
4. `vp run test:coverage`：全部测试与 100% 全局/逐文件覆盖率门槛。
5. `vp pack`：打包 `src/main.ts` 到 `dist/main.mjs`。
6. `vp run smoke`：运行构建产物并验证生命周期、批量命令和非法输入。

`verify` 不运行变异测试，不自动格式化或修复源码。`verify:guardrails` 单独执行，在隔离临时工作区注入违规代码并断言具体诊断，同时验证合法对照；工具链、规则或检查配置变化时必须运行。

### 覆盖率与变异测试

- 覆盖率统计 `src/**/*.ts`，排除 `*.test.ts`、`src/main.ts` 与模块重导出 `src/modules/*/index.ts`。全局及每文件的 statements、branches、functions、lines 都必须达到 `100%`；`src/main.ts` 由 Smoke Test 实际执行。未引用的新源文件仍会被计入并导致失败。
- `vp run test:mutation` 使用 StrykerJS，变异范围为 `src/modules/**/service.ts` 与 `src/shared/**/*.ts`（排除测试），`high: 100`、`low: 95`、`break: 95`。报告写入 `coverage/mutation.json`。
- PR 级增量覆盖率、强制测试文件变更检查及其豁免/审批机制已删除；质量判断依赖上面的通用门禁、测试和代码评审，而不是自定义 PR 治理系统。

## 工程反思

重要功能/版本完成、反复返工、错误代码通过门禁、规则误报或工具成本上升后，可按需使用 [`.agents/skills/engineering-retrospective/SKILL.md`](.agents/skills/engineering-retrospective/SKILL.md)。它只输出证据驱动的《工程反思报告》与优化提案，默认不修改代码或门禁，不进入 `verify`/CI；普通开发任务无需调用。真实示例见 [`docs/retrospectives/2026-12-17-governance-complexity.md`](docs/retrospectives/2026-12-17-governance-complexity.md)。

## 核心工程约束

### 类型与领域模型

`tsconfig.json` 覆盖 `src/**/*.ts`、`scripts/**/*.ts`、`type-tests/**/*.ts` 与 `vite.config.ts`，启用 `strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`、`noImplicitReturns`、`noFallthroughCasesInSwitch`、`noUnusedLocals`/`noUnusedParameters`、`verbatimModuleSyntax`、`isolatedModules` 与 `erasableSyntaxOnly`。

`src/modules/task/schema.ts` 是任务契约的唯一来源：

- `TaskId`、`TaskTitle`、`Timestamp`、`FailureReason` 是 Zod `.brand()` 生成的领域值；`z.input` 表示外部原始输入，`z.output` 表示校验后的领域类型。CLI 与 `systemClock` 通过 Schema 解析进入领域层。
- `TaskSchema` 是 `pending`、`running`、`completed`、`failed` 的只读 discriminated union；`Object.freeze` 在构造与转换时冻结对象。
- `isTimestampOrderValid` 同时被 Schema `superRefine` 和 `transition` 使用，业务时间顺序不变量只有一份实现。
- `transition` 是唯一状态转换函数；`TaskStore` 是业务模块定义的端口；`MemoryTaskStore` 保存和返回冻结快照，调用方引用不能改变已存储任务；`systemClock` 是读取系统时间的适配器。
- `type-tests/task-domain.type-test.ts` 验证普通 string/number 不能直接作为品牌字段、只读字段不能被赋值。类型断言、`any` 与非空断言被编译器和 Oxlint 禁止。

### 忽略指令与副作用隔离

- `scripts/check-ignore-directives.ts` 使用 TypeScript 解析器只检查真实注释中的有效指令：`oxlint-disable*`、`eslint-disable*`、`@ts-ignore`、`@ts-nocheck`、`@ts-expect-error`。字符串、模板字符串与普通标识符不会误报。仅 `type-tests/**/*.ts` 允许带至少 10 字符说明的 `@ts-expect-error`，并由 `tsc` 验证其确实抑制真实错误；Oxlint `typescript/ban-ts-comment` 同时约束源码。
- `vite.config.ts` 对 `src/modules/**/*.ts` 和 `src/shared/**/*.ts` 启用 Oxlint 限制：禁止直接导入 `fs`/网络/子进程/环境/模块加载/随机数相关内建模块和常见网络客户端；禁止全局 `fetch`、`WebSocket`、`process`、`Date`、`performance`、`crypto`、`require`；禁止 `Math.random`、`eval`、`Function` 构造等。允许注入接口的方法，例如 `interface RandomSource { random(): number }` 中的 `source.random()`。
- `.dependency-cruiser.cjs` 补充模块边界与副作用导入检查：禁止循环依赖、模块导入适配器、跨模块访问内部文件、未声明依赖、生产代码导入测试或开发依赖，以及业务代码导入副作用内建模块/网络客户端。新增外部能力时，在业务模块定义端口，在适配器实现，在 `main.ts` 组装。
- 这些规则是静态护栏，提高 Agent 误写成本；不能阻止通过反射、生成代码或运行时字符串拼接刻意绕过，也不是恶意代码安全沙箱。

### 测试、Guardrails 与构建

- 业务测试（4 个文件、19 个测试）覆盖契约、状态机、错误映射、存储隔离、时钟适配和 CLI 边界；测试使用独立期望值，不依赖被测判定函数生成预期。
- `scripts/guardrails.ts` 保持表驱动与统一临时工作区/命令/诊断检查，仅保留核心反向验证：类型安全、领域品牌与只读、状态分支（非法转换复用现有业务测试）、异步、忽略指令与字符串/依赖注入合法对照、架构及副作用隔离、以及完整 `verify` 对失败测试/非法类型/非法架构的拦截。它不重复编写已经由业务测试覆盖的完整领域测试，也不包含远程审批或 PR 差异策略。
- 构建产物 `dist/main.mjs` 由 `scripts/smoke.ts` 实际运行；CLI 支持 `create`、`start`、`complete`、`fail`、`show`、`list`，`--` 分隔同一批次的命令，退出码 `0` 成功、`1` 业务/存储错误、`2` 非法输入。

## 复用为新项目

1. 复制仓库内容到新目录，删除 `.pnpm-store/`、`dist/`、`coverage/`、`.stryker-tmp/` 与 `node_modules/`。
2. 替换 `package.json` 与 README 中的名称/描述；保留精确版本、`packageManager`、`pnpm-workspace.yaml` 的版本 overrides 和 `test:coverage` 配置，运行 `vp install` 生成锁文件。保留 `docs/design-principles.md`、`.agents/skills/engineering-retrospective/SKILL.md` 与 AGENTS 的按需使用说明。
3. 先保留 `task` 示例并运行 `vp run verify`、`vp run verify:guardrails` 与 `vp run test:mutation` 作为基线；再按业务模块约定新增模块，最后删除示例模块及专属适配器/测试。
4. 按目标领域修改 `.dependency-cruiser.cjs`、`vite.config.ts` 和 `scripts/guardrails.ts` 的规则与探针；扩展或收紧规则时验证合法代码通过、违规代码产生预期诊断。
5. 用 Zod 设定期望的品牌类型、只读模型、不变量与状态机；不要复制规则、第二份领域类型或绕过端口直接引入 IO。核心状态机/不变量变化后运行 `vp run test:mutation`。
6. 仅在真实项目需要时接入部署治理：为 Agent 配置独立 GitHub 身份/App，使用自己的维护者团队配置 CODEOWNERS 与分支规则集审批；不要把演示仓库的单人所有者写成所有新项目的默认审批人。现有母版仓库只要求 PR、`verify` 和新基线，不声称启用了独立远程审批。
7. 工具链升级后重新运行全部三个验证入口，并确认安全审计基线（`pnpm audit --audit-level high`）与 `minimatch`/`qs` 覆盖仍适用。

## CI 与可选的部署治理

`.github/workflows/ci.yml` 在每个 push/PR 上运行一个 `verify` Job：锁定安装依赖后执行 `vp run verify`，再执行 `vp run verify:guardrails`。没有针对 PR 差异的自定义策略、GitHub Review API 查询、审批身份校验或额外 Token 传递；需要更高保证的团队可在自己的真实项目中按需增加 GitHub App/Bot 身份、CODEOWNERS 和必需审批，这些不属于本母版的默认交付或已生效保证。

`.github/workflows/audit.yml` 每周一 `02:23 UTC` 运行 `pnpm audit --audit-level high`，也支持手动触发；它不自动修改依赖。仓库安全设置可在 GitHub 仓库中按需启用 Secret scanning、Push protection 与 Dependabot。

## 能力边界与已知限制

- **运行时隔离**：Oxlint 与 dependency-cruiser 是静态限制，不是运行时沙箱；动态值拼接、反射等刻意绕过不在保证范围。领域品牌类型在编译期约束 Agent，运行时仍由 Zod 在边界校验。
- **测试与变异范围**：100% 覆盖率只针对纳入统计的 `src/` 文件；Stryker 范围是 `src/modules/**/service.ts` 与 `src/shared/**/*.ts`，不覆盖 Zod 配置字符串或 CLI 展示层，也不替代需求审查。变异测试是专项命令，日常 `verify` 不强制运行它。
- **维护与单维护者限制**：`verify:guardrails` 依赖仓库内脚本，拥有仓库写权限/管理员凭据的人仍可修改规则、测试或阈值；母版不交付独立可信远程门禁，也不要求单人仓库启用无法满足的必需人工审批。真实部署治理由使用方按需接入。
- **存储与运行环境**：`MemoryTaskStore` 是单进程内存示例，不持久化、不提供并发事务；生产项目应实现持久化适配器并通过端口注入。`vp pack` 输出 Node ESM 示例应用，不生成 npm 库发布声明或跨平台二进制。
- **依赖兼容性**：直接固定的 `vitest` 与 `@vitest/coverage-v8` 必须跟随 Vite+ 内置 Vitest 版本；`minimatch 11` 与 `qs` overrides 在升级 Stryker 后应优先移除超出声明范围的覆盖并重新运行审计、变异测试与 Guardrails。

## 官方资料

- [Vite+ 指南](https://viteplus.dev/guide)（Check、Lint、Format、Test、Pack、Run、CI）
- [Oxlint 类型感知规则](https://oxc.rs/docs/guide/usage/linter/type-aware)与[规则目录](https://oxc.rs/docs/guide/usage/linter/rules)
- [Vitest 覆盖率配置](https://vitest.dev/config/coverage) · [StrykerJS Vitest Runner](https://stryker-mutator.io/docs/stryker-js/vitest-runner/)
- [dependency-cruiser 规则参考](https://github.com/sverweij/dependency-cruiser/blob/master/doc/rules-reference.md)
