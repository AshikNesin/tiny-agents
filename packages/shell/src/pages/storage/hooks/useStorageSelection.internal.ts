import { useState } from "react";
import type { StorageSelection } from "./useStorageBrowser";
import type { StorageFile } from "./useStorage";

export function useStorageSelection(path: string) {
  const [picked, setPicked] = useState<{ folder: string; keys: ReadonlySet<string> }>({
    folder: path,
    keys: new Set(),
  });

  if (picked.folder !== path) setPicked({ folder: path, keys: new Set() });

  const pick = (next: Iterable<string>) => setPicked({ folder: path, keys: new Set(next) });
  const forget = (gone: string[]) => {
    const goneKeys = new Set(gone);
    setPicked((prev) => ({
      folder: prev.folder,
      keys: new Set([...prev.keys].filter((key) => !goneKeys.has(key))),
    }));
  };

  const selectionIn = (
    files: StorageFile[],
    removeFiles: (keys: string[]) => Promise<unknown>,
  ): StorageSelection => {
    const fileKeys = files.flatMap((file) => (file.isDirectory ? [] : [file.key]));
    const keys = picked.folder === path ? fileKeys.filter((key) => picked.keys.has(key)) : [];
    const keySet = new Set(keys);
    return {
      keys,
      has: (key) => keySet.has(key),
      toggle: (key) => pick(keySet.has(key) ? keys.filter((k) => k !== key) : [...keys, key]),
      selectAll: () => pick(fileKeys),
      clear: () => pick([]),
      remove: async () => {
        if (keys.length > 0) await removeFiles(keys);
      },
      fileCount: fileKeys.length,
    };
  };

  return { selectionIn, forget };
}
