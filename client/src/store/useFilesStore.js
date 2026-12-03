import { create } from 'zustand';

function arrayMove(list, from, to) {
  const next = list.slice();
  const [item] = next.splice(from, 1);
  if (item !== undefined) {
    next.splice(to, 0, item);
  }
  return next;
}

export const useFilesStore = create((set) => ({
  files: [],

  addFiles: (incoming) =>
    set((state) => {
      const normalized = incoming.map((f) => ({
        id: f.id || crypto.randomUUID(),
        name: f.name,
        size: f.size,
        bytes: f.bytes,
        pageCount: f.pageCount ?? null,
        error: f.error ?? null,
      }));
      return { files: [...state.files, ...normalized] };
    }),

  updateFile: (id, patch) =>
    set((state) => ({
      files: state.files.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    })),

  removeFile: (id) =>
    set((state) => ({
      files: state.files.filter((f) => f.id !== id),
    })),

  reorderFiles: (from, to) =>
    set((state) => {
      if (from === to || from < 0 || to < 0 || from >= state.files.length || to >= state.files.length) {
        return state;
      }
      return { files: arrayMove(state.files, from, to) };
    }),

  setFiles: (files) => set({ files }),

  clear: () => set({ files: [] }),
}));
