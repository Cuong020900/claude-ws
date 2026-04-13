import { create } from 'zustand';

// Jira config (safe version with masked token)
export interface JiraSafeConfig {
  domain: string;
  email: string;
  apiToken: string; // masked
  defaultProject: string;
  enabled: boolean;
  isConfigured: boolean;
}

// Jira project from API
export interface JiraProjectItem {
  id: string;
  key: string;
  name: string;
  avatarUrl: string | null;
  type: string;
}

// Jira issue from search API
export interface JiraIssueItem {
  id: string;
  key: string;
  summary: string;
  status: {
    name: string;
    categoryKey: string;
    colorName: string;
  };
  priority: {
    name: string;
    iconUrl: string | null;
  };
  issueType: {
    name: string;
    iconUrl: string | null;
  };
  assignee: {
    displayName: string;
    avatarUrl: string | null;
  } | null;
  labels: string[];
  attachmentCount: number;
  url: string;
  updated: string;
}

// Import result
export interface JiraImportResult {
  imported: Array<{ taskId: string; jiraKey: string; title: string }>;
  skipped: Array<{ jiraKey: string; reason: string }>;
  errors: Array<{ jiraKey: string; error: string }>;
  total: number;
}

// Connection test result
export interface JiraTestResult {
  success: boolean;
  user?: {
    displayName: string;
    emailAddress?: string;
    avatarUrl: string | null;
  };
  error?: string;
}

interface JiraStore {
  // Config state
  config: JiraSafeConfig | null;
  isConfigLoading: boolean;

  // Projects state
  projects: JiraProjectItem[];
  isProjectsLoading: boolean;

  // Search state
  searchResults: JiraIssueItem[];
  searchTotal: number;
  isSearching: boolean;
  searchError: string | null;

  // Import state
  isImporting: boolean;
  lastImportResult: JiraImportResult | null;

  // Connection test state
  isTesting: boolean;
  testResult: JiraTestResult | null;

  // Selected issues for import
  selectedIssueKeys: Set<string>;

  // Actions
  fetchConfig: () => Promise<void>;
  saveConfig: (config: {
    domain?: string;
    email?: string;
    apiToken?: string;
    defaultProject?: string;
    enabled?: boolean;
  }) => Promise<void>;
  testConnection: () => Promise<JiraTestResult>;
  fetchProjects: () => Promise<void>;
  searchIssues: (params: {
    jql?: string;
    text?: string;
    project?: string;
    status?: string;
    maxResults?: number;
    nextPageToken?: string;
  }) => Promise<void>;
  importIssues: (issueKeys: string[], projectId: string) => Promise<JiraImportResult>;
  toggleIssueSelection: (key: string) => void;
  selectAllIssues: () => void;
  clearSelection: () => void;
  clearSearchResults: () => void;
}

export const useJiraStore = create<JiraStore>((set, get) => ({
  config: null,
  isConfigLoading: false,
  projects: [],
  isProjectsLoading: false,
  searchResults: [],
  searchTotal: 0,
  isSearching: false,
  searchError: null,
  isImporting: false,
  lastImportResult: null,
  isTesting: false,
  testResult: null,
  selectedIssueKeys: new Set(),

  fetchConfig: async () => {
    try {
      set({ isConfigLoading: true });
      const res = await fetch('/api/jira/config');
      if (!res.ok) throw new Error('Failed to fetch Jira config');
      const config = await res.json();
      set({ config, isConfigLoading: false });
    } catch (error) {
      console.error('Error fetching Jira config:', error);
      set({ isConfigLoading: false });
    }
  },

  saveConfig: async (configUpdate) => {
    try {
      set({ isConfigLoading: true });
      const res = await fetch('/api/jira/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(configUpdate),
      });
      if (!res.ok) throw new Error('Failed to save Jira config');
      const config = await res.json();
      set({ config, isConfigLoading: false });
    } catch (error) {
      console.error('Error saving Jira config:', error);
      set({ isConfigLoading: false });
      throw error;
    }
  },

  testConnection: async () => {
    try {
      set({ isTesting: true, testResult: null });
      const res = await fetch('/api/jira/test', { method: 'POST' });
      const result = await res.json();

      if (!res.ok) {
        const testResult: JiraTestResult = { success: false, error: result.error || 'Connection failed' };
        set({ isTesting: false, testResult });
        return testResult;
      }

      const testResult: JiraTestResult = { success: true, user: result.user };
      set({ isTesting: false, testResult });
      return testResult;
    } catch (error) {
      const testResult: JiraTestResult = {
        success: false,
        error: error instanceof Error ? error.message : 'Connection failed',
      };
      set({ isTesting: false, testResult });
      return testResult;
    }
  },

  fetchProjects: async () => {
    try {
      set({ isProjectsLoading: true });
      const res = await fetch('/api/jira/projects');
      if (!res.ok) throw new Error('Failed to fetch Jira projects');
      const projects = await res.json();
      set({ projects, isProjectsLoading: false });
    } catch (error) {
      console.error('Error fetching Jira projects:', error);
      set({ isProjectsLoading: false });
    }
  },

  searchIssues: async (params) => {
    try {
      set({ isSearching: true, searchError: null });

      const searchParams = new URLSearchParams();
      if (params.jql) searchParams.set('jql', params.jql);
      if (params.text) searchParams.set('text', params.text);
      if (params.project) searchParams.set('project', params.project);
      if (params.status) searchParams.set('status', params.status);
      if (params.maxResults) searchParams.set('maxResults', String(params.maxResults));
      if (params.nextPageToken) searchParams.set('nextPageToken', params.nextPageToken);

      const res = await fetch(`/api/jira/search?${searchParams.toString()}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Search failed');
      }

      const data = await res.json();
      set({
        searchResults: data.issues || [],
        searchTotal: data.total || 0,
        isSearching: false,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Search failed';
      set({ isSearching: false, searchError: message, searchResults: [], searchTotal: 0 });
    }
  },

  importIssues: async (issueKeys, projectId) => {
    try {
      set({ isImporting: true, lastImportResult: null });
      const res = await fetch('/api/jira/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ issueKeys, projectId }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Import failed');
      }

      const result: JiraImportResult = await res.json();
      set({ isImporting: false, lastImportResult: result, selectedIssueKeys: new Set() });
      return result;
    } catch (error) {
      set({ isImporting: false });
      throw error;
    }
  },

  toggleIssueSelection: (key) => {
    set((state) => {
      const newSet = new Set(state.selectedIssueKeys);
      if (newSet.has(key)) {
        newSet.delete(key);
      } else {
        newSet.add(key);
      }
      return { selectedIssueKeys: newSet };
    });
  },

  selectAllIssues: () => {
    set((state) => ({
      selectedIssueKeys: new Set(state.searchResults.map((i) => i.key)),
    }));
  },

  clearSelection: () => {
    set({ selectedIssueKeys: new Set() });
  },

  clearSearchResults: () => {
    set({ searchResults: [], searchTotal: 0, searchError: null, selectedIssueKeys: new Set() });
  },
}));
