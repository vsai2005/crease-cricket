import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/** Graphics tier: 'low' = Performance, 'balanced' = Balanced, 'high' = High (phone), 'ultra' = Ultra (stored keys kept for saved settings). */
export type GraphicsQuality = 'low' | 'balanced' | 'high' | 'ultra';
export type GraphicsPreference = GraphicsQuality | 'auto';

interface Settings {
  sound: boolean;
  quality: GraphicsPreference;
  batterySaver: boolean;
  large: boolean;
  autoBowl: boolean;
  /** Spoken commentary (browser speech synthesis, on device). */
  commentary: boolean;
  /** Automatic running between the wickets (off: Manual Running with the Run / Stay controls). */
  autoRun: boolean;
}

interface SettingsStore extends Settings {
  setSound(sound: boolean): void;
  setQuality(quality: GraphicsPreference): void;
  setBatterySaver(batterySaver: boolean): void;
  setLarge(large: boolean): void;
  setAutoBowl(autoBowl: boolean): void;
  setCommentary(commentary: boolean): void;
  setAutoRun(autoRun: boolean): void;
}

const defaults: Settings = { sound: true, quality: 'auto', batterySaver: false, large: false, autoBowl: true, commentary: true, autoRun: true };

export const useSettingsStore = create<SettingsStore>()(persist((set) => ({
  ...defaults,
  setSound: (sound) => set({ sound }),
  setQuality: (quality) => set({ quality }),
  setBatterySaver: (batterySaver) => set({ batterySaver }),
  setLarge: (large) => set({ large }),
  setAutoBowl: (autoBowl) => set({ autoBowl }),
  setCommentary: (commentary) => set({ commentary }),
  setAutoRun: (autoRun) => set({ autoRun }),
}), {
  name: 'crease-settings',
  storage: createJSONStorage(() => localStorage),
  partialize: ({ sound, quality, batterySaver, large, autoBowl, commentary, autoRun }) => ({ sound, quality, batterySaver, large, autoBowl, commentary, autoRun }),
  merge: (persisted, current) => {
    const saved = persisted as Partial<Settings> | undefined;
    return {
      ...current,
      sound: typeof saved?.sound === 'boolean' ? saved.sound : current.sound,
      quality: saved?.quality === 'low' || saved?.quality === 'balanced' || saved?.quality === 'high' || saved?.quality === 'ultra' || saved?.quality === 'auto' ? saved.quality : current.quality,
      batterySaver: typeof saved?.batterySaver === 'boolean' ? saved.batterySaver : current.batterySaver,
      large: typeof saved?.large === 'boolean' ? saved.large : current.large,
      autoBowl: typeof saved?.autoBowl === 'boolean' ? saved.autoBowl : current.autoBowl,
      commentary: typeof saved?.commentary === 'boolean' ? saved.commentary : current.commentary,
      autoRun: typeof saved?.autoRun === 'boolean' ? saved.autoRun : current.autoRun,
    };
  },
}));
