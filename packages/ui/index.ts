import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type GraphicsQuality = 'balanced' | 'low';

interface Settings {
  sound: boolean;
  quality: GraphicsQuality;
  large: boolean;
  autoBowl: boolean;
}

interface SettingsStore extends Settings {
  setSound(sound: boolean): void;
  setQuality(quality: GraphicsQuality): void;
  setLarge(large: boolean): void;
  setAutoBowl(autoBowl: boolean): void;
}

const defaults: Settings = { sound: true, quality: 'balanced', large: false, autoBowl: true };

export const useSettingsStore = create<SettingsStore>()(persist((set) => ({
  ...defaults,
  setSound: (sound) => set({ sound }),
  setQuality: (quality) => set({ quality }),
  setLarge: (large) => set({ large }),
  setAutoBowl: (autoBowl) => set({ autoBowl }),
}), {
  name: 'crease-settings',
  storage: createJSONStorage(() => localStorage),
  partialize: ({ sound, quality, large, autoBowl }) => ({ sound, quality, large, autoBowl }),
  merge: (persisted, current) => {
    const saved = persisted as Partial<Settings> | undefined;
    return {
      ...current,
      sound: typeof saved?.sound === 'boolean' ? saved.sound : current.sound,
      quality: saved?.quality === 'low' || saved?.quality === 'balanced' ? saved.quality : current.quality,
      large: typeof saved?.large === 'boolean' ? saved.large : current.large,
      autoBowl: typeof saved?.autoBowl === 'boolean' ? saved.autoBowl : current.autoBowl,
    };
  },
}));
