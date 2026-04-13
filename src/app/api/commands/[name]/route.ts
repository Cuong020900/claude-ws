import { NextRequest, NextResponse } from 'next/server';
import { readFileSync, existsSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';
import { db, schema } from '@/lib/db';
import { eq } from 'drizzle-orm';

interface CommandParams {
  params: Promise<{ name: string }>;
}

// Parse frontmatter and get body content
function parseCommand(content: string): { frontmatter: Record<string, string>; body: string } {
  const fmMatch = content.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)/);
  if (!fmMatch) return { frontmatter: {}, body: content };

  const fm: Record<string, string> = {};
  for (const line of fmMatch[1].split('\n')) {
    const colon = line.indexOf(':');
    if (colon > 0) {
      const key = line.slice(0, colon).trim();
      const val = line.slice(colon + 1).trim();
      fm[key] = val;
    }
  }
  return { frontmatter: fm, body: fmMatch[2]?.trim() || '' };
}

// Resolve the project path from a projectId
async function resolveProjectPath(projectId: string | null): Promise<string | null> {
  if (!projectId) return null;
  const project = await db.query.projects.findFirst({
    where: eq(schema.projects.id, projectId),
  });
  return project?.path ?? null;
}

// Find a command or skill file: check project dir first, then global
function findCommandFile(name: string, projectPath: string | null): string | null {
  const candidates: string[] = [];

  if (projectPath) {
    candidates.push(
      join(projectPath, '.claude', 'commands', `${name}.md`),
      join(projectPath, '.claude', 'commands', name, 'index.md'),
      join(projectPath, '.claude', 'skills', name, 'SKILL.md'),
    );
  }

  candidates.push(
    join(homedir(), '.claude', 'commands', `${name}.md`),
    join(homedir(), '.claude', 'commands', name, 'index.md'),
    join(homedir(), '.claude', 'skills', name, 'SKILL.md'),
  );

  // Direct path matches
  for (const path of candidates) {
    if (existsSync(path)) return path;
  }

  // Skill name might differ from folder name (e.g., name: "ck:plan" in folder "plan")
  // Scan skill directories to find by frontmatter name field
  const skillDirs: string[] = [];
  if (projectPath) {
    skillDirs.push(join(projectPath, '.claude', 'skills'));
  }
  skillDirs.push(join(homedir(), '.claude', 'skills'));

  for (const skillsDir of skillDirs) {
    if (!existsSync(skillsDir)) continue;
    try {
      for (const entry of readdirSync(skillsDir)) {
        const skillFile = join(skillsDir, entry, 'SKILL.md');
        if (!existsSync(skillFile)) continue;
        try {
          const content = readFileSync(skillFile, 'utf-8');
          const fmMatch = content.match(/^---\n([\s\S]*?)\n---/);
          if (!fmMatch) continue;
          // Check if name field matches
          const nameMatch = fmMatch[1].match(/^name:\s*(.+)$/m);
          if (nameMatch && nameMatch[1].trim() === name) {
            return skillFile;
          }
        } catch { /* skip */ }
      }
    } catch { /* skip */ }
  }

  return null;
}

// GET /api/commands/[name]?projectId=...
export async function GET(request: NextRequest, { params }: CommandParams) {
  const { name } = await params;
  const projectId = request.nextUrl.searchParams.get('projectId');
  const projectPath = await resolveProjectPath(projectId);

  const filePath = findCommandFile(name, projectPath);
  if (!filePath) {
    return NextResponse.json({ error: 'Command not found' }, { status: 404 });
  }

  try {
    const content = readFileSync(filePath, 'utf-8');
    const { frontmatter, body } = parseCommand(content);

    return NextResponse.json({
      name,
      description: frontmatter.description || `Run /${name} command`,
      argumentHint: frontmatter.argument_hint || frontmatter.argumentHint,
      allowedTools: frontmatter.allowed_tools || frontmatter.allowedTools,
      body,
    });
  } catch {
    return NextResponse.json({ error: 'Failed to read command' }, { status: 500 });
  }
}

// POST /api/commands/[name] — Execute a command with arguments
export async function POST(request: NextRequest, { params }: CommandParams) {
  const { name } = await params;

  try {
    const body = await request.json();
    const { argument, arguments: args, projectId } = body;
    const projectPath = await resolveProjectPath(projectId);

    const filePath = findCommandFile(name, projectPath);
    if (!filePath) {
      return NextResponse.json({ error: 'Command not found' }, { status: 404 });
    }

    const content = readFileSync(filePath, 'utf-8');
    const { frontmatter, body: commandBody } = parseCommand(content);

    // Replace $ARGUMENTS placeholder, or append arguments if no placeholder exists
    let processedBody = commandBody;
    const argValue = argument || args || '';
    if (argValue) {
      if (commandBody.includes('$ARGUMENTS')) {
        processedBody = processedBody.replace(/\$ARGUMENTS/g, argValue);
      } else {
        // No placeholder — append user arguments after the skill/command body
        processedBody = `${processedBody}\n\n## Task\n${argValue}`;
      }
    }

    return NextResponse.json({
      name,
      description: frontmatter.description || `Run /${name} command`,
      prompt: processedBody,
      allowedTools: frontmatter.allowed_tools || frontmatter.allowedTools,
    });
  } catch {
    return NextResponse.json({ error: 'Failed to execute command' }, { status: 500 });
  }
}
