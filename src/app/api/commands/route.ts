import { NextRequest, NextResponse } from 'next/server';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';
import { db, schema } from '@/lib/db';
import { eq } from 'drizzle-orm';
import { existsSync } from 'fs';

interface CommandInfo {
  name: string;
  description: string;
  argumentHint?: string;
  isBuiltIn?: boolean;
  isInteractive?: boolean;
  isSkill?: boolean;
  source?: 'project' | 'global';
}

// Built-in commands always available
const BUILT_IN_COMMANDS: CommandInfo[] = [
  {
    name: 'usage',
    description: 'View token usage & cost statistics',
    isBuiltIn: true,
    isInteractive: true,
  },
];

// Parse frontmatter from .md file
function parseFrontmatter(content: string): Record<string, string> {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return {};

  const fm: Record<string, string> = {};
  for (const line of match[1].split('\n')) {
    const colon = line.indexOf(':');
    if (colon > 0) {
      const key = line.slice(0, colon).trim();
      const val = line.slice(colon + 1).trim();
      fm[key] = val;
    }
  }
  return fm;
}

// Scan a commands directory and return CommandInfo[]
function scanCommandsDir(dir: string, source: 'project' | 'global'): CommandInfo[] {
  if (!existsSync(dir)) return [];

  const commands: CommandInfo[] = [];

  try {
    const entries = readdirSync(dir);
    for (const entry of entries) {
      const fullPath = join(dir, entry);
      let name: string;
      let content: string;

      const s = statSync(fullPath);

      if (s.isFile() && entry.endsWith('.md')) {
        name = entry.replace(/\.md$/, '');
        content = readFileSync(fullPath, 'utf-8');
      } else if (s.isDirectory()) {
        // Directory command: look for index.md inside
        const indexPath = join(fullPath, 'index.md');
        if (existsSync(indexPath)) {
          name = entry;
          content = readFileSync(indexPath, 'utf-8');
        } else {
          continue;
        }
      } else {
        continue;
      }

      const fm = parseFrontmatter(content);
      commands.push({
        name,
        description: fm.description || `Run /${name} command`,
        argumentHint: fm.argument_hint || fm.argumentHint,
        source,
      });
    }
  } catch {
    // Directory read error — skip
  }

  return commands;
}

// Scan a skills directory and return CommandInfo[]
function scanSkillsDir(dir: string, source: 'project' | 'global'): CommandInfo[] {
  if (!existsSync(dir)) return [];

  const skills: CommandInfo[] = [];

  try {
    const entries = readdirSync(dir);
    for (const entry of entries) {
      const fullPath = join(dir, entry);
      const s = statSync(fullPath);

      if (!s.isDirectory()) continue;

      // Look for SKILL.md in the skill folder
      const skillFile = join(fullPath, 'SKILL.md');
      if (!existsSync(skillFile)) continue;

      try {
        const content = readFileSync(skillFile, 'utf-8');
        const fm = parseFrontmatter(content);
        // Use name field from SKILL.md frontmatter (must match Claude CLI skill registry)
        skills.push({
          name: fm.name || entry,
          description: fm.description || `Run ${entry} skill`,
          isSkill: true,
          source,
        });
      } catch {
        // Skip unreadable skills
      }
    }
  } catch {
    // Directory read error — skip
  }

  return skills;
}

// GET /api/commands?projectId=...
export async function GET(request: NextRequest) {
  try {
    const projectId = request.nextUrl.searchParams.get('projectId');

    // Collect commands: project-specific first, then global
    const commandMap = new Map<string, CommandInfo>();

    // 1. Global commands (lower priority)
    const globalDir = join(homedir(), '.claude', 'commands');
    for (const cmd of scanCommandsDir(globalDir, 'global')) {
      commandMap.set(cmd.name, cmd);
    }

    // 2. Global skills (lower priority than commands)
    const globalSkillsDir = join(homedir(), '.claude', 'skills');
    for (const skill of scanSkillsDir(globalSkillsDir, 'global')) {
      if (!commandMap.has(skill.name)) {
        commandMap.set(skill.name, skill);
      }
    }

    // 3. Project commands (override global)
    if (projectId) {
      const project = await db.query.projects.findFirst({
        where: eq(schema.projects.id, projectId),
      });

      if (project?.path) {
        const projectDir = join(project.path, '.claude', 'commands');
        for (const cmd of scanCommandsDir(projectDir, 'project')) {
          commandMap.set(cmd.name, cmd);
        }

        // 4. Project skills (override global skills, but not commands)
        const projectSkillsDir = join(project.path, '.claude', 'skills');
        for (const skill of scanSkillsDir(projectSkillsDir, 'project')) {
          const existing = commandMap.get(skill.name);
          if (!existing || existing.isSkill) {
            commandMap.set(skill.name, skill);
          }
        }
      }
    }

    // 3. Built-in commands (always present, lowest priority — don't override user commands)
    for (const cmd of BUILT_IN_COMMANDS) {
      if (!commandMap.has(cmd.name)) {
        commandMap.set(cmd.name, cmd);
      }
    }

    const commands = Array.from(commandMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    return NextResponse.json(commands);
  } catch (error) {
    console.error('Failed to list commands:', error);
    return NextResponse.json(BUILT_IN_COMMANDS);
  }
}
