import { NextRequest, NextResponse } from 'next/server';
import { db, schema } from '@/lib/db';
import { eq, desc, and, asc, isNull, isNotNull, or } from 'drizzle-orm';
import type { ClaudeOutput } from '@/types';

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

/**
 * GET /api/playground/sessions?projectId=xxx
 * Lists sessions for a project (both task-based and playground).
 * If no projectId, returns sessions across all projects.
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const projectId = searchParams.get('projectId');

    // Get all attempts that have a sessionId
    let attempts;
    if (projectId) {
      // For a specific project: get playground attempts directly + task-based attempts via tasks
      const playgroundAttempts = await db.query.attempts.findMany({
        where: and(
          eq(schema.attempts.projectId, projectId),
          isNull(schema.attempts.taskId),
        ),
        orderBy: [desc(schema.attempts.createdAt)],
      });

      // Get task-based attempts for this project (via tasks table)
      const tasks = await db.query.tasks.findMany({
        where: eq(schema.tasks.projectId, projectId),
      });
      const taskIds = tasks.map(t => t.id);
      const taskMap = new Map(tasks.map(t => [t.id, t]));

      let taskAttempts: typeof playgroundAttempts = [];
      if (taskIds.length > 0) {
        // Get attempts with a sessionId that belong to tasks in this project
        const allTaskAttempts = await db.query.attempts.findMany({
          where: isNotNull(schema.attempts.sessionId),
          orderBy: [desc(schema.attempts.createdAt)],
        });
        // Filter to only task attempts belonging to this project
        taskAttempts = allTaskAttempts.filter(a => a.taskId && taskIds.includes(a.taskId));
      }

      // Dedupe by sessionId - keep most recent attempt per session
      // For playground attempts without sessionId, use attemptId as unique key
      const sessionMap = new Map<string, typeof playgroundAttempts[0]>();
      for (const attempt of [...taskAttempts, ...playgroundAttempts]) {
        const key = attempt.sessionId || attempt.id; // Use attemptId if no sessionId
        if (!sessionMap.has(key)) {
          sessionMap.set(key, attempt);
        }
      }

      // Get project info
      const project = await db.query.projects.findFirst({
        where: eq(schema.projects.id, projectId),
      });

      const sessions: PlaygroundSession[] = [];
      for (const [, attempt] of sessionMap) {
        const task = attempt.taskId ? taskMap.get(attempt.taskId) : null;
        sessions.push({
          sessionId: attempt.sessionId || attempt.id, // Use attemptId as sessionId if none exists
          attemptId: attempt.id,
          prompt: attempt.prompt,
          displayPrompt: attempt.displayPrompt,
          status: attempt.status,
          createdAt: attempt.createdAt,
          completedAt: attempt.completedAt,
          projectId: projectId,
          projectName: project?.name || 'Unknown',
          taskId: attempt.taskId,
          taskTitle: task?.title || null,
          isPlayground: !attempt.taskId,
        });
      }

      // Sort by createdAt desc
      sessions.sort((a, b) => b.createdAt - a.createdAt);

      return NextResponse.json({ sessions });
    } else {
      // All projects - get all attempts (playground and task-based)
      const allAttempts = await db.query.attempts.findMany({
        orderBy: [desc(schema.attempts.createdAt)],
      });

      // Dedupe by sessionId (or attemptId for new playground sessions)
      const sessionMap = new Map<string, typeof allAttempts[0]>();
      for (const attempt of allAttempts) {
        const key = attempt.sessionId || attempt.id;
        if (!sessionMap.has(key)) {
          sessionMap.set(key, attempt);
        }
      }

      // Get all projects and tasks for labels
      const projects = await db.query.projects.findMany();
      const projectMap = new Map(projects.map(p => [p.id, p]));
      const tasks = await db.query.tasks.findMany();
      const taskMap = new Map(tasks.map(t => [t.id, t]));

      const sessions: PlaygroundSession[] = [];
      for (const [, attempt] of sessionMap) {
        const task = attempt.taskId ? taskMap.get(attempt.taskId) : null;
        const resolvedProjectId = attempt.projectId || task?.projectId || '';
        const project = resolvedProjectId ? projectMap.get(resolvedProjectId) : null;

        sessions.push({
          sessionId: attempt.sessionId || attempt.id, // Use attemptId as sessionId if none exists
          attemptId: attempt.id,
          prompt: attempt.prompt,
          displayPrompt: attempt.displayPrompt,
          status: attempt.status,
          createdAt: attempt.createdAt,
          completedAt: attempt.completedAt,
          projectId: resolvedProjectId,
          projectName: project?.name || 'Unknown',
          taskId: attempt.taskId,
          taskTitle: task?.title || null,
          isPlayground: !attempt.taskId,
        });
      }

      sessions.sort((a, b) => b.createdAt - a.createdAt);

      return NextResponse.json({ sessions });
    }
  } catch (error) {
    console.error('Error fetching playground sessions:', error);
    return NextResponse.json(
      { error: 'Failed to fetch sessions' },
      { status: 500 }
    );
  }
}
