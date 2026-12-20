export type Subject =
  | "物理"
  | "数学"
  | "化学"
  | "生物"
  | "英语"
  | "语文"
  | "政治"
  | "历史"
  | "地理"
  | "其他";

export type ErrorType =
  | "概念原理误解"
  | "知识/词汇记忆模糊"
  | "语法/固定搭配失误"
  | "思路方法缺失"
  | "审题/条件遗漏"
  | "计算/推导失误"
  | "图表/实验解读偏差"
  | "表达/书写不规范"
  | "粗心笔误"
  | "待确认";

export type MistakeStatus = "unreviewed" | "practicing" | "mastered";

export type ReviewSelfRating = "independent" | "hinted" | "stuck";

export type PracticeAnswerMode = "text" | "photo" | "self_check";

export type Difficulty = "基础巩固" | "同类变式" | "拔高迁移";

export type TutorMode = "step_by_step" | "direct_answer";

export type MainTab =
  | "home"
  | "mistakes"
  | "scan"
  | "paper"
  | "practice"
  | "profile"
  | "chat"
  | "english";

export type TeacherTab = "overview" | "review" | "assign" | "bank";

export type EnglishGradeTrack = "middle_school" | "high_school";

export type EnglishEssayType = "application" | "continuation" | "practical" | "general";

export type EnglishErrorCategory =
  | "时态语态"
  | "主谓一致"
  | "中式表达"
  | "固定搭配"
  | "词性拼写"
  | "从句结构"
  | "审题遗漏"
  | "衔接连贯";

export const ENGLISH_GRADE_TRACK_LABEL: Record<EnglishGradeTrack, string> = {
  middle_school: "初中 · 中考标准",
  high_school: "高中 · 高考标准",
};

export const ENGLISH_ESSAY_TYPE_LABEL: Record<EnglishEssayType, string> = {
  application: "应用文（书信/通知/邮件）",
  continuation: "读后续写（高中新高考）",
  practical: "中考书面表达",
  general: "通用话题/议论文",
};

export const ENGLISH_ERROR_CATEGORIES: EnglishErrorCategory[] = [
  "时态语态",
  "主谓一致",
  "中式表达",
  "固定搭配",
  "词性拼写",
  "从句结构",
  "审题遗漏",
  "衔接连贯",
];

export interface EnglishErrorMemoryItem {
  id: string;
  category: EnglishErrorCategory;
  pattern: string;
  correctionRule: string;
  occurrences: number;
  status: "active" | "improving" | "resolved";
  lastSeenAt: string;
  createdAt: string;
}

export interface EssayReviewSentenceIssue {
  original: string;
  issueType: string;
  explanation: string;
  corrected: string;
  upgraded?: string;
}

export interface EssayReviewRecord {
  id: string;
  gradeTrack: EnglishGradeTrack;
  essayType: EnglishEssayType;
  promptTitle: string;
  originalText: string;
  score: number;
  maxScore: number;
  bandLabel: string;
  summaryComment: string;
  recurringHits: string[];
  issues: EssayReviewSentenceIssue[];
  upgradedVersion: string;
  drillPrompt: string;
  drillSubmission?: string;
  drillFeedback?: string;
  drillPassed?: boolean;
  createdAt: string;
}

export interface EnglishAgentToolTrace {
  name: string;
  summary: string;
}

export interface EnglishAgentMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolTraces?: EnglishAgentToolTrace[];
  createdAt: string;
}

export interface PaperWeakPointItem {
  subject: Subject;
  topic: string;
  errorType: ErrorType;
  questionNumbers?: string;
  evidence: string;
  severity: "high" | "medium" | "low";
  suggestion: string;
}

export interface PaperAnalysisRecord {
  id: string;
  title: string;
  subject: Subject;
  gradeTrack?: EnglishGradeTrack;
  scoreNote?: string;
  studentNote?: string;
  summary: string;
  hasCorrectionMarks: boolean;
  warningNote?: string;
  weakPoints: PaperWeakPointItem[];
  nextActions: string[];
  createdAt: string;
}

export interface ProfileWeaknessStat {
  subject: Subject;
  topic: string;
  errorType: ErrorType;
  weight: number;
  sources: string[];
  recommendation: string;
}

export interface ProfileSubjectSummary {
  subject: Subject;
  weaknessCount: number;
  masteryRate: number;
  topTopics: string[];
}

export interface StudentProfile {
  updatedAt: string;
  gradeTrack: EnglishGradeTrack;
  overallSummary: string;
  englishFocusSummary: string;
  strengths: string[];
  weaknesses: ProfileWeaknessStat[];
  subjectScores: ProfileSubjectSummary[];
  weeklyStudyPlan: string[];
}

export interface QuestionBankItem {
  id: string;
  subject: Subject;
  gradeTrack: EnglishGradeTrack | "all";
  topic: string;
  tags: string[];
  errorTypes?: ErrorType[];
  difficulty: Difficulty;
  questionType: string;
  stem: string;
  options?: string[];
  referenceAnswer: string;
  explanation: string;
  source?: string;
  createdBy?: string;
  createdAt: string;
}

export interface AssembledPaperQuestion {
  questionId: string;
  subject: Subject;
  topic: string;
  difficulty: Difficulty;
  questionType: string;
  stem: string;
  options?: string[];
  referenceAnswer: string;
  explanation: string;
  matchScore: number;
  matchedWeakness: string;
}

export interface AssembledPaper {
  id: string;
  title: string;
  targetSubject: Subject | "全科";
  gradeTrack: EnglishGradeTrack;
  targetWeakTopics: string[];
  questions: AssembledPaperQuestion[];
  bankEmptyOrInsufficient?: boolean;
  notice?: string;
  createdAt: string;
}

export type PenConvention =
  | "black_answer_red_correction"
  | "blue_answer_red_correction"
  | "no_color_distinction";

export type ScanScope = "wrong_only" | "cropped_focus" | "all";

export type UserRole = "student" | "teacher";

export interface NormalizedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DetectedQuestionRegion {
  id: string;
  indexLabel: string;
  bbox: NormalizedBox;
  summary: string;
  subject: Subject;
  statusGuess: "wrong" | "corrected" | "unanswered" | "correct" | "unknown";
  hasRedMark: boolean;
  hasOptions?: boolean;
  hasDiagram?: boolean;
  isManual?: boolean;
  ocrText?: string;
  source?: "aliyun_ocr" | "vision_llm" | "manual";
}

export interface MistakeItem {
  id: string;
  subject: Subject;
  topic: string;
  stem: string;
  studentAnswer: string;
  correctionNote?: string;
  correctAnswer: string;
  analysis: string;
  errorType: ErrorType;
  errorReason: string;
  sourceLabel: string;
  sourceImageDataUrl?: string;
  status: MistakeStatus;
  practiceCount: number;
  correctCount: number;
  teacherNote?: string;
  teacherNoteUpdatedAt?: string;
  teacherNoteReadAt?: string;
  teacherReviewed?: boolean;
  reviewStage?: number;
  nextReviewAt?: string;
  createdAt: string;
  lastReviewedAt?: string;
}

export interface ScannedCandidate {
  tempId: string;
  regionId?: string;
  selected: boolean;
  subject: Subject;
  topic: string;
  stem: string;
  studentAnswer: string;
  correctionNote?: string;
  correctAnswer: string;
  analysis: string;
  errorType: ErrorType;
  errorReason: string;
  isWrong: boolean;
  croppedImageDataUrl?: string;
  solveModeUsed?: "fast" | "deep";
}

export interface GeneratedQuestion {
  id: string;
  fromMistakeId?: string;
  subject: Subject;
  topic: string;
  difficulty: Difficulty;
  stem: string;
  hints: string[];
  referenceAnswer: string;
  explanation: string;
  userAnswer?: string;
  answerMode?: PracticeAnswerMode;
  userAnswerImageDataUrl?: string;
  aiFeedback?: string;
  isCorrect?: boolean | null;
  hintsUsed: number;
  assignedByTeacher?: boolean;
  createdAt: string;
  gradedAt?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  mode?: TutorMode;
  imageDataUrl?: string;
  createdAt: string;
}

export interface ChatThread {
  id: string;
  title: string;
  mode: TutorMode;
  linkedMistakeId?: string;
  subject?: Subject;
  messages: ChatMessage[];
  updatedAt: string;
}

export interface AiSettings {
  apiKey: string;
  baseUrl: string;
  visionModel: string;
  chatModel: string;
  penConvention?: PenConvention;
}

export interface ScanHistoryItem {
  id: string;
  subject: Subject;
  topic: string;
  stem: string;
  studentAnswer: string;
  correctionNote?: string;
  correctAnswer: string;
  analysis: string;
  errorType: ErrorType;
  errorReason: string;
  sourceLabel?: string;
  thumbnailDataUrl?: string;
  savedToMistake?: boolean;
  createdAt: string;
}

export interface ParentEncouragement {
  id: string;
  badge?: string;
  content: string;
  authorLabel: string;
  createdAt: string;
  readAt?: string;
}

export interface StudyWorkspaceData {
  mistakes: MistakeItem[];
  practices: GeneratedQuestion[];
  threads: ChatThread[];
  scanHistory?: ScanHistoryItem[];
  studyActivityDates?: string[];
  parentMessages?: ParentEncouragement[];
  englishGradeTrack?: EnglishGradeTrack;
  englishErrorMemory?: EnglishErrorMemoryItem[];
  essayReviews?: EssayReviewRecord[];
  englishAgentMessages?: EnglishAgentMessage[];
  paperAnalyses?: PaperAnalysisRecord[];
  studentProfile?: StudentProfile;
  assembledPapers?: AssembledPaper[];
  settings: AiSettings;
}

export type UserStatus = "active" | "pending" | "rejected" | "disabled";

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  inviteCode: string;
  createdAt: string;
  status?: UserStatus;
}

export interface BoundPeer {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  boundAt: string;
  status?: UserStatus;
  mistakeCount?: number;
  pendingReviewCount?: number;
}

export interface PendingStudentRequest {
  id: string;
  username: string;
  displayName: string;
  createdAt: string;
  status: UserStatus;
}

export const SUBJECTS: Subject[] = [
  "物理",
  "数学",
  "化学",
  "生物",
  "英语",
  "语文",
  "政治",
  "历史",
  "地理",
  "其他",
];

export const ERROR_TYPES: ErrorType[] = [
  "概念原理误解",
  "知识/词汇记忆模糊",
  "语法/固定搭配失误",
  "思路方法缺失",
  "审题/条件遗漏",
  "计算/推导失误",
  "图表/实验解读偏差",
  "表达/书写不规范",
  "粗心笔误",
  "待确认",
];

const SUBJECT_PRIORITY_ERRORS: Partial<Record<Subject, ErrorType[]>> = {
  英语: [
    "语法/固定搭配失误",
    "知识/词汇记忆模糊",
    "审题/条件遗漏",
    "表达/书写不规范",
    "粗心笔误",
  ],
  物理: [
    "概念原理误解",
    "思路方法缺失",
    "审题/条件遗漏",
    "计算/推导失误",
    "图表/实验解读偏差",
  ],
  数学: [
    "思路方法缺失",
    "概念原理误解",
    "计算/推导失误",
    "审题/条件遗漏",
    "表达/书写不规范",
  ],
  化学: [
    "知识/词汇记忆模糊",
    "概念原理误解",
    "图表/实验解读偏差",
    "表达/书写不规范",
    "计算/推导失误",
  ],
  生物: [
    "知识/词汇记忆模糊",
    "概念原理误解",
    "图表/实验解读偏差",
    "表达/书写不规范",
    "审题/条件遗漏",
  ],
  语文: [
    "审题/条件遗漏",
    "表达/书写不规范",
    "知识/词汇记忆模糊",
    "概念原理误解",
    "思路方法缺失",
  ],
  政治: [
    "概念原理误解",
    "知识/词汇记忆模糊",
    "审题/条件遗漏",
    "表达/书写不规范",
    "思路方法缺失",
  ],
  历史: [
    "知识/词汇记忆模糊",
    "审题/条件遗漏",
    "概念原理误解",
    "表达/书写不规范",
    "思路方法缺失",
  ],
  地理: [
    "图表/实验解读偏差",
    "概念原理误解",
    "审题/条件遗漏",
    "知识/词汇记忆模糊",
    "表达/书写不规范",
  ],
};

/**
 * 按当前学科把最高频错因排到前面，降低选错因成本
 */
export function getOrderedErrorTypes(subject?: Subject): ErrorType[] {
  const priority = (subject && SUBJECT_PRIORITY_ERRORS[subject]) || [];
  const rest = ERROR_TYPES.filter((t) => !priority.includes(t));
  return [...priority, ...rest];
}

export const PEN_CONVENTION_LABEL: Record<PenConvention, string> = {
  black_answer_red_correction: "黑笔原答 · 红/蓝笔订正",
  blue_answer_red_correction: "蓝笔原答 · 红笔订正",
  no_color_distinction: "不按颜色区分",
};

export const DIFFICULTIES: Difficulty[] = ["基础巩固", "同类变式", "拔高迁移"];

export const STATUS_LABEL: Record<MistakeStatus, string> = {
  unreviewed: "待复习",
  practicing: "巩固中",
  mastered: "已独立攻克",
};

export const DEFAULT_SETTINGS: AiSettings = {
  apiKey: "",
  baseUrl: "https://api.deepseek.com",
  visionModel: "deepseek-flash",
  chatModel: "deepseek-v4-pro",
  penConvention: "black_answer_red_correction",
};

export interface QuickSymbolItem {
  readonly label: string;
  readonly value: string;
}

export const SUBJECT_QUICK_SYMBOLS: Record<Subject, readonly QuickSymbolItem[]> = {
  数学: [
    { label: "∞", value: "∞" },
    { label: "∪", value: "∪" },
    { label: "∩", value: "∩" },
    { label: "∅", value: "∅" },
    { label: "∈", value: "∈" },
    { label: "≤", value: "≤" },
    { label: "≥", value: "≥" },
    { label: "≠", value: "≠" },
    { label: "±", value: "±" },
    { label: "√", value: "√" },
    { label: "π", value: "π" },
    { label: "²", value: "²" },
    { label: "³", value: "³" },
    { label: "′", value: "′" },
    { label: "→", value: " → " },
  ],
  物理: [
    { label: "v₀", value: "v₀" },
    { label: "Δt", value: "Δt" },
    { label: "Δx", value: "Δx" },
    { label: "m/s", value: " m/s" },
    { label: "m/s²", value: " m/s²" },
    { label: "θ", value: "θ" },
    { label: "μ", value: "μ" },
    { label: "Ω", value: "Ω" },
    { label: "≤", value: "≤" },
    { label: "≥", value: "≥" },
    { label: "±", value: "±" },
    { label: "√", value: "√" },
    { label: "²", value: "²" },
    { label: "→", value: " → " },
  ],
  化学: [
    { label: "⇌", value: " ⇌ " },
    { label: "→", value: " → " },
    { label: "↑", value: "↑" },
    { label: "↓", value: "↓" },
    { label: "Δ", value: "Δ" },
    { label: "⁺", value: "⁺" },
    { label: "⁻", value: "⁻" },
    { label: "²⁺", value: "²⁺" },
    { label: "²⁻", value: "²⁻" },
    { label: "mol/L", value: " mol/L" },
    { label: "pH", value: "pH" },
    { label: "·", value: "·" },
  ],
  生物: [
    { label: "→", value: " → " },
    { label: "×", value: "×" },
    { label: "♀", value: "♀" },
    { label: "♂", value: "♂" },
    { label: "∶", value: "∶" },
    { label: "≥", value: "≥" },
    { label: "≤", value: "≤" },
    { label: "±", value: "±" },
    { label: "%", value: "%" },
    { label: "℃", value: "℃" },
  ],
  英语: [],
  语文: [],
  政治: [],
  历史: [],
  地理: [
    { label: "°N", value: "°N" },
    { label: "°S", value: "°S" },
    { label: "°E", value: "°E" },
    { label: "°W", value: "°W" },
    { label: "℃", value: "℃" },
    { label: "%", value: "%" },
    { label: "→", value: " → " },
  ],
  其他: [
    { label: "≤", value: "≤" },
    { label: "≥", value: "≥" },
    { label: "≠", value: "≠" },
    { label: "±", value: "±" },
    { label: "√", value: "√" },
    { label: "²", value: "²" },
    { label: "³", value: "³" },
    { label: "π", value: "π" },
    { label: "∞", value: "∞" },
    { label: "→", value: " → " },
  ],
};

export function getQuickSymbolsForSubject(subject?: Subject): readonly QuickSymbolItem[] {
  if (!subject) return SUBJECT_QUICK_SYMBOLS.其他;
  return SUBJECT_QUICK_SYMBOLS[subject] ?? SUBJECT_QUICK_SYMBOLS.其他;
}

/**
 * 在文本框当前选区/光标处精准插入符号并返回新的文本与光标位置
 */
export function insertTextAtCursor(
  currentValue: string,
  insertion: string,
  selectionStart?: number | null,
  selectionEnd?: number | null
): { nextValue: string; nextCaret: number } {
  const len = currentValue.length;
  const start =
    typeof selectionStart === "number" && Number.isFinite(selectionStart)
      ? Math.max(0, Math.min(len, selectionStart))
      : len;
  const end =
    typeof selectionEnd === "number" && Number.isFinite(selectionEnd)
      ? Math.max(start, Math.min(len, selectionEnd))
      : start;
  const nextValue = currentValue.slice(0, start) + insertion + currentValue.slice(end);
  const nextCaret = start + insertion.length;
  return { nextValue, nextCaret };
}

export const QUICK_SYMBOLS = SUBJECT_QUICK_SYMBOLS.物理;
