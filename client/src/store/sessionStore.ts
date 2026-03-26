import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Role = "teacher" | "student";

export interface SessionState {
  name: string;
  role: Role;
  uid: number;
  channelName: string;
  appId: string | null;
  /** Last known RTC token (ephemeral — refresh via API when joining) */
  rtcToken: string | null;
  rtmToken: string | null;
  setSession: (p: Partial<Omit<SessionState, "setSession" | "clear">>) => void;
  clear: () => void;
}

const initial = {
  name: "",
  role: "student" as Role,
  uid: 0,
  channelName: "",
  appId: null as string | null,
  rtcToken: null as string | null,
  rtmToken: null as string | null,
};

export const useSessionStore = create<SessionState>()(
  persist(
    (set) => ({
      ...initial,
      setSession: (p) => set((s) => ({ ...s, ...p })),
      clear: () => set({ ...initial }),
    }),
    {
      name: "agora-teaching-demo-session",
      partialize: (s) => ({
        name: s.name,
        role: s.role,
        uid: s.uid,
        channelName: s.channelName,
      }),
    }
  )
);
