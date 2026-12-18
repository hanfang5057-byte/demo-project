# demo-project

面向 AI Agent 持续开发和维护的小型 TypeScript 项目母版：单仓库、单 Package、少量文件与清晰模块边界，把最容易出错的规则交给编译器、Lint、依赖架构检查和自动化验证，不预建大型框架。

远程仓库：[hanfang5057-byte/demo-project](https://github.com/hanfang5057-byte/demo-project)。

## 文档与权威来源

- [`DESIGN.md`](DESIGN.md)：设计初心与关键取舍的唯一权威，也是工程反思和母版优化的基准。
- [`AGENTS.md`](AGENTS.md)：Agent 协作与验证约定。
- [`engineering-retrospective` Skill](.agents/skills/engineering-retrospective/SKILL.md)：按需执行的工程反思流程。
- 当前实现与工程约束以代码、Schema/类型、配置和测试为准；命令与质量阈值以 [`package.json`](package.json) 及对应配置文件为准。README 只负责介绍、使用指南与工程导航。

## 快速开始

需要 Node.js（版本见 [`.node-version`](.node-version)）和 Vite+ CLI（`vp`，安装方式见 [Vite+ 指南](https://viteplus.dev/guide)）。技术栈为 TypeScript、Zod、Vite+、dependency-cruiser 与 StrykerJS；具体版本由 `package.json`、锁文件和配置文件确定。

```bash
vp install --frozen-lockfile
vp run verify               # 日常质量门禁
vp run verify:guardrails    # 工程约束的正向/反向探针
vp run test:mutation        # 核心业务专项变异测试
```

其他常用入口：`vp test`（单次测试）、`vp check`（格式、Lint 与类型检查）、`vp run build` 与 `vp run start`（构建并启动示例 CLI）。完整脚本见 `package.json`。

## 模块开发

以 [`src/modules/task/`](src/modules/task/) 为参考：

- 数据契约、品牌类型和业务不变量放在模块的 `schema.ts`，类型从 Zod Schema 推导。
- 领域函数、状态转换和端口定义放在 `service.ts`，由模块的 `index.ts` 暴露公共接口。
- 系统时钟、存储等外部能力在 `src/adapters/` 实现端口，并在 `src/main.ts` 组装；业务模块不直接访问外部 IO。
- 不变量和状态转换只保留一份共享实现；运行时测试放在 `src/**/*.test.ts`，从需求和公共行为推导，覆盖正常、非法与边界路径；编译期约束用 `type-tests/` 中的类型测试表达。
- 架构边界由 `.dependency-cruiser.mjs` 强制，编码规则由 `tsconfig.json`、`vite.config.ts` 和 Oxlint 配置强制；改动这些约束时同步运行 `vp run verify:guardrails`。

## 复用为新项目

1. 复制母版并清理本地生成物（`node_modules/`、`.pnpm-store/`、`dist/`、`coverage/`、`.stryker-tmp/` 等）。
2. 按新项目用途调整 `package.json` 与 README；保留 `packageManager`、精确依赖固定与 `pnpm-workspace.yaml` 的 overrides，调整依赖后重新安装并更新锁文件。`DESIGN.md` 保留母版工程设计初心，项目特殊设计另行记录。
3. `AGENTS.md` 保留通用协作原则，按真实需求最小化扩展；`engineering-retrospective` Skill 保持可复用；产品需求及业务验收标准按项目实际需求建立。
4. 在新项目 README 中保留一条母版基线记录（如 `母版基线：demo-project@<commit>`），使用复制时源仓库的 Commit SHA 或 tag，不另建版本管理系统。
5. 先保留示例模块运行 `vp run verify`、`vp run verify:guardrails`、`vp run test:mutation` 作为基线；删除示例业务（如 task）时，同步替换相关适配器、入口、领域测试、类型测试和 `scripts/smoke.ts` 中的 CLI 验收用例，更新使用说明。通用 Guardrails 使用临时样例，无需跟随业务改名。
6. 不复制 demo-project 的历史整改材料；历史过程和决策留在原仓库的 Git History、PR 或 Issue 中。
7. 仅在真实需要时调整 `.dependency-cruiser.mjs`、`vite.config.ts` 与 `scripts/guardrails.ts`；新规则应同时验证合法代码通过与违规代码被拒绝。

## 能力边界

- **静态分析不是安全沙箱**：类型、Lint 与依赖规则提高 Agent 误写成本，但不能阻止通过反射、动态拼接等刻意绕过；边界输入仍由 Zod 等在运行时校验。
- **验证有明确范围**：覆盖率、变异测试与 Guardrails 只证明被纳入范围的行为，具体范围以相应配置与脚本为准，不能替代需求审查和独立复核。
- **存储与运行环境**：`MemoryTaskStore` 是单进程内存示例，不持久化、不提供并发事务；生产项目应通过端口注入持久化实现。`vp pack` 输出 Node ESM 示例应用，不生成 npm 库发布声明或跨平台二进制。
- **维护与远程门槛**：拥有仓库写权限的管理员仍可修改规则、测试或阈值；母版不交付独立可信的远程门禁，也不要求单人仓库启用无法满足的必需人工审批。

## CI 与可选的远程治理

仓库内的 CI 定义在 [`.github/workflows/`](.github/workflows/)：`ci.yml` 在 push/PR 时运行质量门禁，`audit.yml` 运行依赖审计；触发条件与命令以 workflow 文件为准。

远程身份与审批治理（GitHub App/Bot 身份、CODEOWNERS、分支规则集、必需审批等）需要部署方按真实团队自行接入。它们不属于母版的默认交付或已生效保证；不要将演示仓库的单人所有者写成所有新项目的默认审批人。

## 工程反思

在重要功能/版本完成、反复返工、错误代码通过门禁、规则误报或工程维护成本上升后，可按需调用 [`$engineering-retrospective`](.agents/skills/engineering-retrospective/SKILL.md)。它按问题范围选择完整或专项反思，以 [`DESIGN.md`](DESIGN.md) 为设计初心基准，默认只读分析并输出证据驱动的报告与提案，不修改代码、文档或门禁，不进入 `verify`/CI，也不用于普通开发任务。
