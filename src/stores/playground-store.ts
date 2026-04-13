import { create } from 'zustand';

export interface PlaygroundSession {
  sessionId: string;
  attemptId: string;
  prompt: string;
  displayPrompt: string | null;
  status: string;
  createdAt: number;
  completedAt: number | null;
  projectId: string;
  projectName: string;
  taskId: string | null;
  taskTitle: string | null;
  isPlayground: boolean;
}

interface PlaygroundState {
  // Active session state
  activeProjectId: string | null;
  activeSessionId: string | null;
  activeAttemptId: string | null;

  // Sessions data (grouped by project)
  sessions: PlaygroundSession[];
  isLoadingSessions: boolean;

  // Actions
  setActiveProject: (id: string | null) => void;
  setActiveSession: (sessionId: string | null, attemptId: string | null) => void;
  clearSession: () => void;
  fetchSessions: (projectId?: string) => Promise<void>;
  addSession: (session: PlaygroundSession) => void;
}

export const usePlaygroundStore = create<PlaygroundState>()((set, get) => ({
  activeProjectId: null,
  activeSessionId: null,
  activeAttemptId: null,
  sessions: [],
  isLoadingSessions: false,

  setActiveProject: (id) => {
    set({ activeProjectId: id });
    // Fetch sessions for this project
    if (id) {
      get().fetchSessions(id);
    }
  },

  setActiveSession: (sessionId, attemptId) => {
    set({ activeSessionId: sessionId, activeAttemptId: attemptId });
  },

  clearSession: () => {
    set({ activeSessionId: null, activeAttemptId: null });
  },

  fetchSessions: async (projectId?: string) => {
    set({ isLoadingSessions: true });
    try {
      const url = projectId
        ? `/api/playground/sessions?projectId=${projectId}`
        : '/api/playground/sessions';
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        set({ sessions: data.sessions || [] });
      }
    } catch (error) {
      console.error('Failed to fetch playground sessions:', error);
    } finally {
      set({ isLoadingSessions: false });
    }
  },

  addSession: (session) => {
    set((state) => ({
      sessions: [session, ...state.sessions],
    }));
  },
}));
