export type Subject = "物理" | "数学" | "化学" | "生物" | "英语" | "其他";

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

export type Difficulty = "基础巩固" | "同类变式" | "拔高迁移";

export type TutorMode = "step_by_step" | "direct_answer";

export type MainTab = "scan" | "mistakes" | "practice" | "chat";

export type TeacherTab = "overview" | "review" | "assign";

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
  teacherReviewed?: boolean;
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

export interface StudyWorkspaceData {
  mistakes: MistakeItem[];
  practices: GeneratedQuestion[];
  threads: ChatThread[];
  scanHistory?: ScanHistoryItem[];
  settings: AiSettings;
}

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  inviteCode: string;
  createdAt: string;
}

export interface BoundPeer {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  boundAt: string;
  mistakeCount?: number;
  pendingReviewCount?: number;
}

export const SUBJECTS: Subject[] = ["物理", "数学", "化学", "生物", "英语", "其他"];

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
};

export const QUICK_SYMBOLS = [
  { label: "v₀", value: "v₀" },
  { label: "Δt", value: "Δt" },
  { label: "Δx", value: "Δx" },
  { label: "m/s", value: " m/s" },
  { label: "m/s²", value: " m/s²" },
  { label: "≤", value: "≤" },
  { label: "≥", value: "≥" },
  { label: "±", value: "±" },
  { label: "√", value: "√" },
  { label: "²", value: "²" },
  { label: "→", value: " → " },
  { label: "∈", value: "∈" },
] as const;
