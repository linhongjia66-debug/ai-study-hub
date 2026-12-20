# AI Study Hub（析点 · Dot）项目总览与路线图

> **仓库**：`linhongjia66-debug/ai-study-hub`（主分支 `main`，基准提交 `482a954` + 本次入口重构）  
> **线上域名**：`aistudyhub.dpdns.org`（Cloudflare Workers / OpenNext）  
> **当前产品主线**：**以「综合错题管理与间隔重复闭环」为核心主干，英语提分 Agent、全科试卷分析、题库组卷作为按需进入的专项引擎。**

---

## 1. 系统整体架构

AI Study Hub 已演进为面向**学生、教师、家长**三端的 AI 个性化学习平台，基于 Next.js 15 App Router 构建，支持本地 JSON 演示模式与云端 PostgreSQL 跨端实时同步。

```mermaid
flowchart TD
    Root["统一入口门户 / (PortalGate)"] --> Student["学生端 /student (StudyApp)"]
    Root --> Teacher["教师端 /teacher (TeacherApp)"]
    Root --> Parent["家长端 /parent (ParentApp)"]

    Student --> M1["默认首页: 综合错题本 (MistakeBook)"]
    Student --> M2["今日攻克复习流 (TodayReviewFlow)"]
    Student --> M3["全科试卷分析 (PaperAnalyzer)"]
    Student --> M4["AI 精准出题 (PracticeStudio)"]
    Student --> M5["学情画像与组卷 (StudentProfileHub)"]
    Student --> M6["AI 导师问答 (TutorChat)"]
    Student --> M7["专项引擎: 英语提分 Agent (EnglishAgentWorkspace)"]

    Teacher --> T1["学情画像与简报 (OverviewReport)"]
    Teacher --> T2["错题复核与批注"]
    Teacher --> T3["靶向派发练习"]
    Teacher --> T4["标准题库管理 (QuestionBankManager)"]
    Teacher --> T5["学生准入与账号管理 (TeacherStudentsModal)"]

    Parent --> P1["8位查看码只读周报"]
    Parent --> P2["周末错题重做卷打印 (MistakePrintModal)"]
    Parent --> P3["家长轻鼓励留言"]

    Student --> API["Next.js API Routes (/api/*)"]
    Teacher --> API
    Parent --> API

    API --> AI["AI 与 OCR 引擎 (DashScope Qwen / DeepSeek / 阿里云读光 OCR)"]
    API --> DB["持久化层 (PostgreSQL / 本地文件兜底)"]
```

---

## 2. 技术栈与目录结构

### 核心技术栈
| 层级 | 选型 | 说明 |
| --- | --- | --- |
| 前端框架 | Next.js 15.3 + React 19 + TypeScript 5.8 | App Router、客户端交互工作台、Liquid Glass 深浅双主题 |
| 样式与公式 | Tailwind CSS v4 + KaTeX + `lucide-react` | 完整数学公式渲染 + 自定义 SVG / 坐标系原理图 |
| 校验与接口 | Zod + Next.js Route Handlers | 全接口 Schema 校验，带无 Key 演示模式兜底 |
| AI 与 OCR | DashScope 千问（`qwen3-vl-plus` / `qwen-plus`）、DeepSeek、阿里云读光 OCR | 支持视觉识题、整卷分析、双模式辅导与 Tool Calling |
| 存储与部署 | PostgreSQL（`pg`）+ 本地文件回退 / `@opennextjs/cloudflare` + Wrangler | 兼顾本地零配置体验与 Cloudflare Workers 线上部署 |
| 自动化测试 | Node 内置测试运行器（`node --test tests/*.test.mjs`） | 覆盖提示词、OCR、邀请门禁、组卷、家长报告、复习调度、鉴权与教师准入 |

### 核心模块清单
- **页面路由（`src/app/`）**
  - `src/app/page.tsx`：统一身份门户（`PortalGate`），区分学生/教师邀请制登录与家长 8 位查看码只读入口。
  - `src/app/student/page.tsx`：独立学生学习台（`StudyApp`），默认打开**综合错题本**，支持 `/student?tab=mistakes|paper|practice|profile|chat|english` 直达。
  - `src/app/teacher/page.tsx`：独立教师工作台（`TeacherApp`）。
  - `src/app/parent/page.tsx`：家长陪伴与学情周报页（`ParentApp`）。
- **核心后端 API（`src/app/api/`）**
  - **AI 能力**：`ai/detect`、`ai/scan`、`ai/analyze-paper`、`ai/generate`、`ai/grade`、`ai/chat`、`ai/profile`、`ai/english-agent`、`ai/test`。
  - **认证与准入**：`auth/login`、`auth/register`、`auth/logout`、`auth/me`、`bindings`、`teacher/students`、`teacher/students/[studentId]`。
  - **数据与题库**：`workspace`、`question-bank`、`question-bank/assemble`。
  - **家长协作**：`parent/code`、`parent/view`、`parent/encourage`。
- **核心领域逻辑（`src/lib/`）**
  - `src/lib/review-scheduler.ts`：艾宾浩斯间隔重复与今日攻克队列调度。
  - `src/lib/paper-assembler.ts`：学生薄弱点画像聚合与题库智能组卷。
  - `src/lib/invite-gate.ts`：邀请码校验与入班准入逻辑。
  - `src/lib/parent-report.ts`：家长端周报汇总与数据脱敏。
  - `src/lib/deepseek-client.ts` / `src/lib/ai-prompts.ts` / `src/lib/aliyun-ocr.ts`：模型客户端（含 `runToolCallingLoop`）、全套提示词与读光 OCR 切题适配。

---

## 3. 近期重要更新记录

### A. 本次架构与视觉升级：ChatGPT 对话框首页 + Liquid Glass × Gemini 柔光 + 教师端视觉同步
此前大版本将学生端默认首页和侧栏标题全部切换为了“英语提分台”，偏离了全科综合错题学习的主线。本次已完成以下重构与升级：
1. **学生端首页升级为 ChatGPT 极简对话框舞台（`HomeLaunchpad`）**：新增 `src/components/HomeLaunchpad.tsx` 作为 `/student` 默认视图（`tab = "home"`），保留极简居中标题与底部停靠圆角对话框（支持 `Ctrl+V` 贴图、附图提问、`拍照录错`、`传整张试卷` 与「一步一步教 / 一键解答」切换，直通 `TutorChat` 自动解析）。
2. **引入真实光学折射引擎（`LiquidGlassSurface`）与 Gemini 柔光场**：新增 `src/components/LiquidGlassSurface.tsx`（移植 `archisvaze/liquid-glass` 的 `convex_squircle` 曲面 + 斯涅耳定律 SVG 位移贴图与高光边缘算法，非 Chromium 自动平滑降级），配合 `src/app/globals.css` 中的 Gemini 四色呼吸柔光背景，实现光影穿透玻璃边框的折射质感。
3. **恢复整页拍题切题（`ScanWorkspace`）与全科导航优先级**：重新将 `ScanWorkspace`（`tab = "scan"`）接回 `StudyApp.tsx`，侧栏标题恢复为 **「综合错题台」**，主导航顺序为 **拍题/问 AI → 综合错题本 → 今日攻克 → 拍照录错 → 全科试卷分析 → AI 精准出题 → 学情画像与组卷 → AI 导师问答 → 英语提分 Agent**，并支持 `/student?tab=...` 直达。
4. **教师端同步 Liquid Glass × Gemini 柔光，家长端保留高定画册风格**：在 `TeacherApp.tsx` 与 `globals.css` 同步应用 Gemini 柔光与 Liquid Glass 玻璃卡片/光学折射工具栏；家长端（`ParentApp.tsx`）保持原有「黑曜石封面 × 象牙白周报画册」风格不变。

### B. 上一里程碑大更新（`482a954`，涉及 70 个文件）
- **三端闭环成型**：上线 `PortalGate` 统一门禁、家长端只读周报与轻鼓励、教师端直接建号与入班审批。
- **全科能力扩展**：新增全科整卷分析（`PaperAnalyzer`）、标准题库管理与相似卷组卷（`QuestionBankManager` / `paper-assembler.ts`）、错题打印导出（`MistakePrintModal`）与今日复习流（`TodayReviewFlow`）。
- **初高中英语提分 Agent**：完整实现拍照原样转写（`ocr_essay`）、考纲 5 档精批（`review_essay`）、闭卷仿写验收（`check_drill`）和带 3 个工具调用的英语对话记忆循环（`chat`）。
- **测试补齐**：新增 5 个测试文件（邀请门禁、组卷、家长报告、复习调度、教师准入），核心无外依赖单测 43/43 全部通过。

### C. 前序基础设施里程碑（12 月 6 日–10 日）
- 接入阿里云读光 OCR `RecognizeEduPaperCut` 切题与中文学科枚举映射；
- 配置 DashScope 千问（`qwen3-vl-plus` / `qwen-plus`）默认链路与一键预设；
- 拍题历史持久化、降低 AI Token 消耗、修复移动端长公式撑宽与题目粘连；
- 完成 Cloudflare Worker 自定义域名 `aistudyhub.dpdns.org` 绑定。

---

## 4. 现状诊断与待修复隐患（基于代码实查）

在梳理代码过程中发现 **4 个需要优先收口的问题**：
1. **云端同步漏字段（高优先级）**：`src/components/StudyApp.tsx` 中的 `scheduleCloudSync` 调用 `PUT /api/workspace` 时，仅同步了 `mistakes`、`practices`、`threads`、`scanHistory`、`studyActivityDates`、`parentMessages`；虽然服务端 `src/app/api/workspace/route.ts` 已支持接收 `paperAnalyses`、`studentProfile`、`assembledPapers`、`englishGradeTrack`、`englishErrorMemory`、`essayReviews`、`englishAgentMessages`，但前端尚未把这 7 个字段发往云端，跨设备登录时会丢失新模块记录。
2. **拍题切题入口断链（中优先级）**：整页拍题聚光灯组件 `src/components/ScanWorkspace.tsx`（2340 行）目前未挂载到 `StudyApp.tsx` 中，综合错题本里的“拍题录入”目前跳转到的是整卷分析 `PaperAnalyzer`。需要明确是把「拍题搜题」重新挂回侧栏，还是把单题拍录能力融进 `PaperAnalyzer`。
3. **测试与文档滞后**：
   - `tests/` 中缺少 `english-agent`、`analyze-paper`、`question-bank` 的接口与逻辑单测；
   - `README.md` 仍停留在旧版 2.0 介绍，尚未反映三端门户、家长端、题库组卷与英语 Agent。
4. **本地依赖与全量构建校验**：当前云端沙箱尚未安装 `node_modules`，`npm run typecheck`、`npm run build` 及依赖 `katex` 的 `tests/math-markdown.test.mjs` 需在有依赖环境（或本地推送后 CI）中执行一次全量验证。

---

## 5. 后续演进路线图（Roadmap）

### P0 · 夯实「综合错题」主干闭环（当下最高优先）
- **打通全字段云端同步**：补齐 `StudyApp.tsx` 中 `scheduleCloudSync` 的 7 个新增工作区字段，确保学生/教师/家长三端数据完全一致。
- **恢复或整合“拍题录错”主路径**：评估重新挂载 `ScanWorkspace`（单题/整页拍照快录错题），让「拍照录错 → 自动归档错因 → 今日攻克 → 变式巩固 → 错题打印」一步打通。
- **错题本首页总览增强**：在综合错题本顶部增加精简的**今日待攻克 / 本周新增 / 薄弱学科 Top3** 看板卡片，让一进首页既有全局态势又能立刻动手刷题。

### P1 · 全科试卷分析、题库组卷与教师协作联动
- **试卷分析一键转入错题本**：在 `PaperAnalyzer` 识别出失分题后，支持一键批量沉淀进 `MistakeBook`，自动带上学科、错因与首次复习时间。
- **薄弱点直驱组卷与打印**：打通 `MistakeBook` → `StudentProfileHub` → `QuestionBankManager` → `MistakePrintModal` 链路，支持一键导出“本周薄弱专项重做卷”。
- **教师批注与回执闭环**：强化教师端对学生新错题、试卷分析结果与英语错因档案的联动查看与一键派题。

### P2 · 专项 Agent 扩展与工程化完善
- **专项 Agent 插件化**：将「英语提分 Agent」沉淀为可复用的学科专项 Agent 范式（记忆黑名单 + Tool Calling + 闭卷验收），后续按需扩展数理压轴题或语文作文专项，而非抢占主首页。
- **补全自动化测试与 CI**：补充新接口单元测试，建立 GitHub Actions 自动跑 `typecheck` + `test` + `build`，并同步更新 `README.md`。
