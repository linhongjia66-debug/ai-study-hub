export type Subject = "物理" | "数学" | "化学" | "生物" | "英语" | "其他";

export type ErrorType = "概念误解" | "思路缺失" | "计算失误" | "审题偏差" | "未知";

export type MistakeStatus = "unreviewed" | "practicing" | "mastered";

export type Difficulty = "基础巩固" | "同类变式" | "拔高迁移";

export type TutorMode = "step_by_step" | "direct_answer";

export type MainTab = "scan" | "mistakes" | "practice" | "chat";

export type TeacherTab = "overview" | "review" | "assign";

export interface MistakeItem {
  id: string;
  subject: Subject;
  topic: string;
  stem: string;
  studentAnswer: string;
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
  selected: boolean;
  subject: Subject;
  topic: string;
  stem: string;
  studentAnswer: string;
  correctAnswer: string;
  analysis: string;
  errorType: ErrorType;
  errorReason: string;
  isWrong: boolean;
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

export interface StudyWorkspaceData {
  mistakes: MistakeItem[];
  practices: GeneratedQuestion[];
  threads: ChatThread[];
  settings: AiSettings;
}

export const SUBJECTS: Subject[] = ["物理", "数学", "化学", "生物", "英语", "其他"];

export const ERROR_TYPES: ErrorType[] = ["概念误解", "思路缺失", "计算失误", "审题偏差", "未知"];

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
