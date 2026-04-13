import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema';
import path from 'path';
import fs from 'fs';
import os from 'os';

// Database file path - stored in user's home directory for persistence across npx runs
const DB_DIR = path.join(os.homedir(), '.claude-ws');
const DB_PATH = path.join(DB_DIR, 'claude-ws.db');

// Ensure data directory exists
const dataDir = path.dirname(DB_PATH);
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

// Create SQLite connection
const sqlite = new Database(DB_PATH);

// Enable WAL mode for better concurrency
sqlite.pragma('journal_mode = WAL');

// Create Drizzle ORM instance
export const db = drizzle(sqlite, { schema });

// Initialize database tables
export function initDb() {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      path TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT,
      status TEXT NOT NULL DEFAULT 'todo' CHECK(status IN ('todo', 'in_progress', 'in_review', 'done', 'cancelled')),
      position INTEGER NOT NULL,
      chat_init INTEGER NOT NULL DEFAULT 0,
      rewind_session_id TEXT,
      rewind_message_uuid TEXT,
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
      updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id, status, position);

    CREATE TABLE IF NOT EXISTS attempts (
      id TEXT PRIMARY KEY,
      task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
      prompt TEXT NOT NULL,
      display_prompt TEXT,
      status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running', 'completed', 'failed', 'cancelled')),
      session_id TEXT,
      branch TEXT,
      diff_additions INTEGER NOT NULL DEFAULT 0,
      diff_deletions INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      cache_creation_tokens INTEGER NOT NULL DEFAULT 0,
      cache_read_tokens INTEGER NOT NULL DEFAULT 0,
      total_cost_usd TEXT NOT NULL DEFAULT '0',
      num_turns INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      context_used INTEGER NOT NULL DEFAULT 0,
      context_limit INTEGER NOT NULL DEFAULT 200000,
      context_percentage INTEGER NOT NULL DEFAULT 0,
      baseline_context INTEGER NOT NULL DEFAULT 0,
      project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
      completed_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_attempts_task ON attempts(task_id, created_at);

    CREATE TABLE IF NOT EXISTS attempt_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN ('stdout', 'stderr', 'json')),
      content TEXT NOT NULL,
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );

    CREATE INDEX IF NOT EXISTS idx_logs_attempt ON attempt_logs(attempt_id, created_at);

    CREATE TABLE IF NOT EXISTS checkpoints (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
      session_id TEXT NOT NULL,
      message_count INTEGER NOT NULL,
      summary TEXT,
      git_commit_hash TEXT,
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );

    CREATE INDEX IF NOT EXISTS idx_checkpoints_task ON checkpoints(task_id, created_at);

    CREATE TABLE IF NOT EXISTS attempt_files (
      id TEXT PRIMARY KEY,
      attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );

    CREATE INDEX IF NOT EXISTS idx_attempt_files_attempt ON attempt_files(attempt_id);

    CREATE TABLE IF NOT EXISTS shells (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      attempt_id TEXT REFERENCES attempts(id) ON DELETE SET NULL,
      command TEXT NOT NULL,
      cwd TEXT NOT NULL,
      pid INTEGER,
      status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running', 'stopped', 'crashed')),
      exit_code INTEGER,
      exit_signal TEXT,
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
      stopped_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_shells_project ON shells(project_id, status);
  `);

  // Migration: Add session_id column if it doesn't exist (for existing databases)
  try {
    sqlite.exec(`ALTER TABLE attempts ADD COLUMN session_id TEXT`);
  } catch {
    // Column already exists, ignore error
  }

  // Migration: Add display_prompt column for showing original user input
  try {
    sqlite.exec(`ALTER TABLE attempts ADD COLUMN display_prompt TEXT`);
  } catch {
    // Column already exists, ignore error
  }

  // Migration: Add chat_init column to tasks for tracking if chat has been initialized
  try {
    sqlite.exec(`ALTER TABLE tasks ADD COLUMN chat_init INTEGER NOT NULL DEFAULT 0`);
  } catch {
    // Column already exists, ignore error
  }

  // Migration: Add git_commit_hash column to checkpoints for file rewind
  try {
    sqlite.exec(`ALTER TABLE checkpoints ADD COLUMN git_commit_hash TEXT`);
  } catch {
    // Column already exists, ignore error
  }

  // Migration: Add rewind columns to tasks for conversation context rewind
  try {
    sqlite.exec(`ALTER TABLE tasks ADD COLUMN rewind_session_id TEXT`);
  } catch {
    // Column already exists, ignore error
  }
  try {
    sqlite.exec(`ALTER TABLE tasks ADD COLUMN rewind_message_uuid TEXT`);
  } catch {
    // Column already exists, ignore error
  }

  // Usage / cost / context columns on attempts (must match src/lib/db/schema.ts)
  const attemptUsageMigrations = [
    `ALTER TABLE attempts ADD COLUMN total_tokens INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE attempts ADD COLUMN input_tokens INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE attempts ADD COLUMN output_tokens INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE attempts ADD COLUMN cache_creation_tokens INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE attempts ADD COLUMN cache_read_tokens INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE attempts ADD COLUMN total_cost_usd TEXT NOT NULL DEFAULT '0'`,
    `ALTER TABLE attempts ADD COLUMN num_turns INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE attempts ADD COLUMN duration_ms INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE attempts ADD COLUMN context_used INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE attempts ADD COLUMN context_limit INTEGER NOT NULL DEFAULT 200000`,
    `ALTER TABLE attempts ADD COLUMN context_percentage INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE attempts ADD COLUMN baseline_context INTEGER NOT NULL DEFAULT 0`,
  ];
  for (const sql of attemptUsageMigrations) {
    try {
      sqlite.exec(sql);
    } catch {
      // Column already exists, ignore error
    }
  }

  // Agent Factory tables
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS agent_factory_plugins (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL CHECK(type IN ('skill', 'command', 'agent', 'agent_set')),
      name TEXT NOT NULL,
      description TEXT,
      source_path TEXT,
      storage_type TEXT NOT NULL DEFAULT 'local' CHECK(storage_type IN ('local', 'imported', 'external')),
      agent_set_path TEXT,
      metadata TEXT,
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
      updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );

    CREATE TABLE IF NOT EXISTS project_plugins (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      plugin_id TEXT NOT NULL REFERENCES agent_factory_plugins(id) ON DELETE CASCADE,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );

    CREATE INDEX IF NOT EXISTS idx_project_plugins ON project_plugins(project_id, plugin_id);

    CREATE TABLE IF NOT EXISTS plugin_dependencies (
      id TEXT PRIMARY KEY,
      plugin_id TEXT NOT NULL REFERENCES agent_factory_plugins(id) ON DELETE CASCADE,
      dependency_type TEXT NOT NULL CHECK(dependency_type IN ('python', 'npm', 'system', 'skill', 'agent')),
      spec TEXT NOT NULL,
      plugin_dependency_id TEXT REFERENCES agent_factory_plugins(id) ON DELETE SET NULL,
      installed INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );

    CREATE INDEX IF NOT EXISTS idx_plugin_deps ON plugin_dependencies(plugin_id);
    CREATE INDEX IF NOT EXISTS idx_plugin_depends_on ON plugin_dependencies(plugin_dependency_id);

    CREATE TABLE IF NOT EXISTS plugin_dependency_cache (
      id TEXT PRIMARY KEY,
      plugin_id TEXT REFERENCES agent_factory_plugins(id) ON DELETE CASCADE,
      source_path TEXT,
      source_hash TEXT,
      type TEXT NOT NULL CHECK(type IN ('skill', 'command', 'agent')),
      library_deps TEXT,
      plugin_deps TEXT,
      install_script_npm TEXT,
      install_script_pnpm TEXT,
      install_script_yarn TEXT,
      install_script_pip TEXT,
      install_script_poetry TEXT,
      install_script_cargo TEXT,
      install_script_go TEXT,
      dockerfile TEXT,
      depth INTEGER NOT NULL DEFAULT 0,
      has_cycles INTEGER NOT NULL DEFAULT 0,
      resolved_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );

    CREATE INDEX IF NOT EXISTS idx_cache_plugin ON plugin_dependency_cache(plugin_id);
    CREATE INDEX IF NOT EXISTS idx_cache_source ON plugin_dependency_cache(source_path);
  `);

  // Migration: Add project_id column to attempts for playground sessions
  try {
    sqlite.exec(`ALTER TABLE attempts ADD COLUMN project_id TEXT REFERENCES projects(id) ON DELETE CASCADE`);
  } catch {
    // Column already exists, ignore error
  }

  // Migration: Make task_id nullable on attempts (for playground sessions)
  // SQLite cannot ALTER COLUMN, so we rebuild the table if task_id is still NOT NULL
  try {
    const tableInfo = sqlite.pragma('table_info(attempts)') as Array<{ name: string; notnull: number }>;
    const taskIdCol = tableInfo.find((col) => col.name === 'task_id');
    if (taskIdCol && taskIdCol.notnull === 1) {
      console.log('[DB Migration] Rebuilding attempts table to make task_id nullable...');
      sqlite.exec('PRAGMA foreign_keys = OFF');
      sqlite.exec('BEGIN TRANSACTION');
      try {
        // Get current column list dynamically from table_info
        const cols = (tableInfo as Array<{ name: string }>).map((c) => c.name);
        // Ensure project_id is in the column list (it was just added above)
        if (!cols.includes('project_id')) {
          cols.push('project_id');
        }
        const colList = cols.join(', ');

        sqlite.exec(`
          CREATE TABLE attempts_new (
            id TEXT PRIMARY KEY,
            task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
            prompt TEXT NOT NULL,
            display_prompt TEXT,
            status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running', 'completed', 'failed', 'cancelled')),
            session_id TEXT,
            branch TEXT,
            diff_additions INTEGER NOT NULL DEFAULT 0,
            diff_deletions INTEGER NOT NULL DEFAULT 0,
            total_tokens INTEGER NOT NULL DEFAULT 0,
            input_tokens INTEGER NOT NULL DEFAULT 0,
            output_tokens INTEGER NOT NULL DEFAULT 0,
            cache_creation_tokens INTEGER NOT NULL DEFAULT 0,
            cache_read_tokens INTEGER NOT NULL DEFAULT 0,
            total_cost_usd TEXT NOT NULL DEFAULT '0',
            num_turns INTEGER NOT NULL DEFAULT 0,
            duration_ms INTEGER NOT NULL DEFAULT 0,
            context_used INTEGER NOT NULL DEFAULT 0,
            context_limit INTEGER NOT NULL DEFAULT 200000,
            context_percentage INTEGER NOT NULL DEFAULT 0,
            baseline_context INTEGER NOT NULL DEFAULT 0,
            project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
            created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
            completed_at INTEGER
          )
        `);
        sqlite.exec(`INSERT INTO attempts_new (${colList}) SELECT ${colList} FROM attempts`);
        sqlite.exec('DROP TABLE attempts');
        sqlite.exec('ALTER TABLE attempts_new RENAME TO attempts');
        sqlite.exec('CREATE INDEX IF NOT EXISTS idx_attempts_task ON attempts(task_id, created_at)');
        sqlite.exec('COMMIT');
        console.log('[DB Migration] Successfully rebuilt attempts table.');
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      } finally {
        sqlite.exec('PRAGMA foreign_keys = ON');
      }
    }
  } catch (e) {
    console.error('[DB Migration] Failed to make task_id nullable:', e);
  }

  // Migration: Add Jira integration columns to tasks
  const jiraMigrations = [
    `ALTER TABLE tasks ADD COLUMN jira_key TEXT`,
    `ALTER TABLE tasks ADD COLUMN jira_url TEXT`,
    `ALTER TABLE tasks ADD COLUMN jira_status TEXT`,
    `ALTER TABLE tasks ADD COLUMN jira_priority TEXT`,
  ];
  for (const sql of jiraMigrations) {
    try {
      sqlite.exec(sql);
    } catch {
      // Column already exists, ignore error
    }
  }

  // Migration: Enforce unique jira_key across all projects
  try {
    sqlite.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_jira_key ON tasks(jira_key)`);
  } catch {
    // Index already exists or duplicate jira_key values — clean up first
    try {
      // Remove duplicates keeping the newest per jira_key
      sqlite.exec(`
        DELETE FROM tasks WHERE id IN (
          SELECT id FROM tasks t
          WHERE t.jira_key IS NOT NULL
            AND t.id != (SELECT id FROM tasks t2 WHERE t2.jira_key = t.jira_key ORDER BY created_at DESC LIMIT 1)
        )
      `);
      sqlite.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_jira_key ON tasks(jira_key)`);
    } catch {
      // Best effort — index creation may still fail if something else is wrong
    }
  }
}

// Initialize on first import
initDb();

export { schema };
