import { create } from "zustand";
import { persist } from "zustand/middleware";
import { createDefaultProviders } from "@/lib/providers";
import { DEFAULT_VOICE_RULES } from "@/lib/styleRules";
import type {
  AICollabMode,
  AIProviderId,
  AuthorProfile,
  ProviderConfig,
} from "@/types/workflow";

export interface SettingsState {
  collabMode: AICollabMode;
  activeProvider: AIProviderId;
  providers: Record<AIProviderId, ProviderConfig>;
  author: AuthorProfile;
  autoSave: boolean;
  setCollabMode: (mode: AICollabMode) => void;
  setActiveProvider: (provider: AIProviderId) => void;
  updateProvider: (
    provider: AIProviderId,
    patch: Partial<Pick<ProviderConfig, "apiKey" | "baseUrl" | "model" | "enabled">>
  ) => void;
  resetProvider: (provider: AIProviderId) => void;
  updateAuthor: (patch: Partial<AuthorProfile>) => void;
  setAutoSave: (autoSave: boolean) => void;
  resetAllSettings: () => void;
}

export const DEFAULT_AUTHOR: AuthorProfile = {
  handle: "@Tynric_carter",
  displayName: "作者",
  persona: "第一人称视角 只写核实过的内容 干练直接不废话",
  styleReference: "说人话 短句 有鲜明判断和争论点 不用间隔号 不写铺垫和互动式结尾",
  voiceRules: DEFAULT_VOICE_RULES,
  defaultLanguage: "zh-CN",
};

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      collabMode: "web",
      activeProvider: "google",
      providers: createDefaultProviders(),
      author: { ...DEFAULT_AUTHOR },
      autoSave: true,

      setCollabMode: (collabMode) => set({ collabMode }),

      setActiveProvider: (activeProvider) => set({ activeProvider }),

      updateProvider: (provider, patch) =>
        set((state) => ({
          providers: {
            ...state.providers,
            [provider]: {
              ...state.providers[provider],
              ...patch,
            },
          },
        })),

      resetProvider: (provider) =>
        set((state) => ({
          providers: {
            ...state.providers,
            [provider]: createDefaultProviders()[provider],
          },
        })),

      updateAuthor: (patch) =>
        set((state) => ({
          author: {
            ...state.author,
            ...patch,
          },
        })),

      setAutoSave: (autoSave) => set({ autoSave }),

      resetAllSettings: () =>
        set({
          collabMode: "web",
          activeProvider: "google",
          providers: createDefaultProviders(),
          author: { ...DEFAULT_AUTHOR },
          autoSave: true,
        }),
    }),
    {
      name: "x-workflow-settings-v1",
    }
  )
);
