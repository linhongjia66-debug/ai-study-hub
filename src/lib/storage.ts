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
    version: 1,
    mistakes: data.mistakes,
    practices: data.practices,
    threads: data.threads,
    scanHistory: Array.isArray(data.scanHistory) ? data.scanHistory : [],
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
    settings: {
      ...DEFAULT_SETTINGS,
      ...(parsed.settings || {}),
      apiKey: currentSettings.apiKey || "",
    },
  };
}
