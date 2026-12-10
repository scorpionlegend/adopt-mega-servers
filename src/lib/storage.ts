import type { Auth, Prefs, ServerStatus, Thread } from "./types";

const STORE_KEY = "ams-app-v1";

export interface StoredState {
  auth?: Auth | null;
  alerts?: boolean;
  prefs?: Partial<Prefs>;
  threads?: Thread[];
  statuses?: Record<string, ServerStatus>;
}

export function loadStore(): StoredState {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as StoredState) : {};
  } catch {
    return {};
  }
}

export function saveStore(patch: Partial<StoredState>): void {
  try {
    const cur = loadStore();
    Object.assign(cur, patch);
    localStorage.setItem(STORE_KEY, JSON.stringify(cur));
  } catch {
    // private mode
  }
}
