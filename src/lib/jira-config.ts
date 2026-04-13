/**
 * Jira configuration storage
 * Stores Jira credentials in ~/.claude-ws/jira-config.json
 */

import fs from 'fs';
import path from 'path';
import os from 'os';
import type { JiraConfig } from './jira-client';

const CONFIG_DIR = path.join(os.homedir(), '.claude-ws');
const CONFIG_PATH = path.join(CONFIG_DIR, 'jira-config.json');

const DEFAULT_CONFIG: JiraConfig = {
  domain: '',
  email: '',
  apiToken: '',
  defaultProject: '',
  enabled: false,
};

/**
 * Read Jira config from disk
 */
export function readJiraConfig(): JiraConfig {
  try {
    const raw = fs.readFileSync(CONFIG_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<JiraConfig>;
    return {
      domain: parsed.domain || '',
      email: parsed.email || '',
      apiToken: parsed.apiToken || '',
      defaultProject: parsed.defaultProject || '',
      enabled: parsed.enabled ?? false,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

/**
 * Write Jira config to disk
 */
export function writeJiraConfig(config: Partial<JiraConfig>): JiraConfig {
  const current = readJiraConfig();
  const next: JiraConfig = {
    ...current,
    ...config,
  };

  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), 'utf-8');
  return next;
}

/**
 * Check if Jira is configured (has domain, email, and apiToken)
 */
export function isJiraConfigured(): boolean {
  const config = readJiraConfig();
  return !!(config.domain && config.email && config.apiToken && config.enabled);
}

/**
 * Mask the API token for safe display (show last 4 chars only)
 */
export function maskApiToken(token: string): string {
  if (!token || token.length <= 4) return '****';
  return '*'.repeat(token.length - 4) + token.slice(-4);
}

/**
 * Get a safe version of config (with masked token) for frontend
 */
export function getSafeJiraConfig(): Omit<JiraConfig, 'apiToken'> & { apiToken: string; isConfigured: boolean } {
  const config = readJiraConfig();
  return {
    ...config,
    apiToken: maskApiToken(config.apiToken),
    isConfigured: isJiraConfigured(),
  };
}
