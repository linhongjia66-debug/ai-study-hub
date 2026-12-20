import { createInitialWorkspace } from "./seed-data";
import { DEFAULT_SETTINGS, type StudyWorkspaceData } from "@/types/study";

const DB_NAME = "ai_study_hub_db";
const DB_VERSION = 1;
const STORE_NAME = "workspace";
const WORKSPACE_KEY = "main_v1";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !("indexedDB" in window)) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
  });
}

export async function loadWorkspace(): Promise<StudyWorkspaceData> {
  try {
    const db = await openDb();
    const saved = await new Promise<StudyWorkspaceData | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(WORKSPACE_KEY);
      req.onsuccess = () => resolve(req.result as StudyWorkspaceData | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (saved && Array.isArray(saved.mistakes)) {
      return {
        mistakes: saved.mistakes,
        practices: Array.isArray(saved.practices) ? saved.practices : [],
        threads: Array.isArray(saved.threads) ? saved.threads : [],
        scanHistory: Array.isArray(saved.scanHistory) ? saved.scanHistory : [],
        studyActivityDates: Array.isArray(saved.studyActivityDates) ? saved.studyActivityDates : [],
        parentMessages: Array.isArray(saved.parentMessages) ? saved.parentMessages : [],
        englishGradeTrack: saved.englishGradeTrack || "high_school",
        englishErrorMemory: Array.isArray(saved.englishErrorMemory) ? saved.englishErrorMemory : [],
        essayReviews: Array.isArray(saved.essayReviews) ? saved.essayReviews : [],
        englishAgentMessages: Array.isArray(saved.englishAgentMessages)
          ? saved.englishAgentMessages
          : [],
        paperAnalyses: Array.isArray(saved.paperAnalyses) ? saved.paperAnalyses : [],
        studentProfile: saved.studentProfile,
        assembledPapers: Array.isArray(saved.assembledPapers) ? saved.assembledPapers : [],
        settings: { ...DEFAULT_SETTINGS, ...(saved.settings || {}) },
      };
    }
  } catch {
    // 浏览器隐私模式或环境不支持 IndexedDB 时回退到初始数据
  }
  const initial = createInitialWorkspace();
  await saveWorkspace(initial);
  return initial;
}

export async function saveWorkspace(data: StudyWorkspaceData): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put(data, WORKSPACE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // 忽略存储配额或无痕模式写入错误，保留内存态
  }
}

export async function resetWorkspace(): Promise<StudyWorkspaceData> {
  const initial = createInitialWorkspace();
  await saveWorkspace(initial);
  return initial;
}

export function exportWorkspaceJson(data: StudyWorkspaceData): string {
  // 导出备份时默认剥离 apiKey，避免误发给他人泄露密钥
  const safePayload = {
    exportedAt: new Date().toISOString(),
    version: 2,
    mistakes: data.mistakes,
    practices: data.practices,
    threads: data.threads,
    scanHistory: Array.isArray(data.scanHistory) ? data.scanHistory : [],
    studyActivityDates: Array.isArray(data.studyActivityDates) ? data.studyActivityDates : [],
    parentMessages: Array.isArray(data.parentMessages) ? data.parentMessages : [],
    englishGradeTrack: data.englishGradeTrack || "high_school",
    englishErrorMemory: Array.isArray(data.englishErrorMemory) ? data.englishErrorMemory : [],
    essayReviews: Array.isArray(data.essayReviews) ? data.essayReviews : [],
    englishAgentMessages: Array.isArray(data.englishAgentMessages)
      ? data.englishAgentMessages
      : [],
    paperAnalyses: Array.isArray(data.paperAnalyses) ? data.paperAnalyses : [],
    studentProfile: data.studentProfile,
    assembledPapers: Array.isArray(data.assembledPapers) ? data.assembledPapers : [],
    settings: {
      ...data.settings,
      apiKey: "",
    },
  };
  return JSON.stringify(safePayload, null, 2);
}

export function parseImportedWorkspace(
  rawText: string,
  currentSettings: StudyWorkspaceData["settings"]
): StudyWorkspaceData {
  const parsed = JSON.parse(rawText) as Partial<StudyWorkspaceData>;
  if (!parsed || !Array.isArray(parsed.mistakes)) {
    throw new Error("备份文件格式不正确：缺少 mistakes 数组");
  }
  return {
    mistakes: parsed.mistakes,
    practices: Array.isArray(parsed.practices) ? parsed.practices : [],
    threads: Array.isArray(parsed.threads) ? parsed.threads : [],
    scanHistory: Array.isArray(parsed.scanHistory) ? parsed.scanHistory : [],
    studyActivityDates: Array.isArray(parsed.studyActivityDates) ? parsed.studyActivityDates : [],
    parentMessages: Array.isArray(parsed.parentMessages) ? parsed.parentMessages : [],
    englishGradeTrack: parsed.englishGradeTrack || "high_school",
    englishErrorMemory: Array.isArray(parsed.englishErrorMemory) ? parsed.englishErrorMemory : [],
    essayReviews: Array.isArray(parsed.essayReviews) ? parsed.essayReviews : [],
    englishAgentMessages: Array.isArray(parsed.englishAgentMessages)
      ? parsed.englishAgentMessages
      : [],
    paperAnalyses: Array.isArray(parsed.paperAnalyses) ? parsed.paperAnalyses : [],
    studentProfile: parsed.studentProfile,
    assembledPapers: Array.isArray(parsed.assembledPapers) ? parsed.assembledPapers : [],
    settings: {
      ...DEFAULT_SETTINGS,
      ...(parsed.settings || {}),
      apiKey: currentSettings.apiKey || "",
    },
  };
}
