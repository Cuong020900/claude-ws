import fs from 'fs';
import path from 'path';
import os from 'os';
import { getDefaultCatalogModelId, isAllowedAgentModel } from '@/lib/agent-model-catalog';

const PREFS_DIR = path.join(os.homedir(), '.claude-ws');
const PREFS_PATH = path.join(PREFS_DIR, 'preferences.json');

interface Preferences {
  /** Model id from catalog, Claude Code shorthand, or env override source value */
  agentModel: string;
}

const DEFAULT_PREFERENCES: Preferences = {
  agentModel: getDefaultCatalogModelId(),
};

function readPreferencesFile(): Preferences {
  try {
    const raw = fs.readFileSync(PREFS_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && 'agentModel' in parsed) {
      const m = (parsed as { agentModel: unknown }).agentModel;
      if (typeof m === 'string' && isAllowedAgentModel(m)) {
        return { agentModel: m };
      }
    }
  } catch {
    // missing or invalid file
  }
  return { ...DEFAULT_PREFERENCES };
}

export function readPreferences(): Preferences {
  return readPreferencesFile();
}

export function writePreferences(partial: Partial<Preferences>): Preferences {
  const next: Preferences = { ...readPreferencesFile(), ...partial };
  if (!isAllowedAgentModel(next.agentModel)) {
    next.agentModel = DEFAULT_PREFERENCES.agentModel;
  }
  fs.mkdirSync(PREFS_DIR, { recursive: true });
  fs.writeFileSync(PREFS_PATH, JSON.stringify(next, null, 2), 'utf-8');
  return next;
}

/**
 * Model passed to the Agent SDK for each run.
 * `CLAUDE_WS_AGENT_MODEL` overrides file prefs (any non-empty string).
 */
export function getAgentModel(): string {
  const fromEnv = process.env.CLAUDE_WS_AGENT_MODEL?.trim();
  if (fromEnv) {
    return fromEnv;
  }
  return readPreferencesFile().agentModel;
}
