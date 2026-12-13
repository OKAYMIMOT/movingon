import type { InventoryItem } from "./api";

export function readCachedItemImages(): Record<number, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem("movingon_item_images");
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveCachedItemImages(list: Array<{ id: number; image_url?: string }>) {
  if (typeof window === "undefined") return;
  try {
    const existing = readCachedItemImages();
    let changed = false;
    for (const it of list) {
      if (it.image_url && existing[it.id] !== it.image_url) {
        existing[it.id] = it.image_url;
        changed = true;
      }
    }
    if (!changed) return;
    const trimmed = Object.fromEntries(Object.entries(existing).slice(-40));
    window.localStorage.setItem("movingon_item_images", JSON.stringify(trimmed));
  } catch {
    // ignore quota errors
  }
}

export function readUnlistedIds(): Set<number> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem("movingon_unlisted_item_ids");
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is number => typeof x === "number") : []);
  } catch {
    return new Set();
  }
}

export function addUnlistedIds(ids: number[]) {
  if (typeof window === "undefined" || ids.length === 0) return;
  try {
    const next = readUnlistedIds();
    ids.forEach((id) => next.add(id));
    window.localStorage.setItem("movingon_unlisted_item_ids", JSON.stringify(Array.from(next).slice(-200)));
  } catch {
    // ignore
  }
}

export function removeUnlistedIds(ids: number[]) {
  if (typeof window === "undefined" || ids.length === 0) return;
  try {
    const next = readUnlistedIds();
    ids.forEach((id) => next.delete(id));
    window.localStorage.setItem("movingon_unlisted_item_ids", JSON.stringify(Array.from(next)));
  } catch {
    // ignore
  }
}

export function readSavedListings<T>(): T[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem("movingon_published_listings");
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function saveListingsToStorage<T>(next: T[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem("movingon_published_listings", JSON.stringify(next));
  } catch {
    // ignore
  }
}

export function readSavedItems(): Array<InventoryItem & { image_url?: string }> {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem("movingon_saved_items");
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    const cachedImages = readCachedItemImages();
    return parsed.map((it) => ({
      ...it,
      image_url: it.image_url || cachedImages[it.id],
    }));
  } catch {
    return [];
  }
}

export function saveItemsToStorage(list: Array<InventoryItem & { image_url?: string }>) {
  if (typeof window === "undefined") return;
  try {
    const slim = list.map(({ image_url: _img, ...rest }) => rest);
    window.localStorage.setItem("movingon_saved_items", JSON.stringify(slim));
  } catch {
    // ignore
  }
}
