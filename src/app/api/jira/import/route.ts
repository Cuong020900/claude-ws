import { NextRequest, NextResponse } from 'next/server';
import { readJiraConfig, isJiraConfigured } from '@/lib/jira-config';
import { JiraClient, JiraApiError } from '@/lib/jira-client';
import { db, schema } from '@/lib/db';
import { nanoid } from 'nanoid';
import { eq, and, desc } from 'drizzle-orm';
import type { TaskStatus } from '@/types';

// POST /api/jira/import - Import Jira issues as local tasks
// Body: { issueKeys: ["PROJ-123"], projectId: "local-project-id", status?: TaskStatus }
export async function POST(request: NextRequest) {
  try {
    if (!isJiraConfigured()) {
      return NextResponse.json(
        { error: 'Jira is not configured' },
        { status: 400 }
      );
    }

    const body = await request.json();
    const { issueKeys, projectId, status: targetStatus } = body;

    if (!issueKeys || !Array.isArray(issueKeys) || issueKeys.length === 0) {
      return NextResponse.json(
        { error: 'issueKeys array is required' },
        { status: 400 }
      );
    }

    if (!projectId) {
      return NextResponse.json(
        { error: 'projectId is required' },
        { status: 400 }
      );
    }

    // Verify project exists
    const project = await db.query.projects.findFirst({
      where: eq(schema.projects.id, projectId),
    });

    if (!project) {
      return NextResponse.json(
        { error: 'Project not found' },
        { status: 404 }
      );
    }

    const config = readJiraConfig();
    const client = new JiraClient(config);
    const domain = config.domain.replace(/\.atlassian\.net$/, '');

    const taskStatus: TaskStatus = targetStatus || 'todo';

    // Get highest position for target status in this project
    const existingTasks = await db
      .select()
      .from(schema.tasks)
      .where(
        and(
          eq(schema.tasks.projectId, projectId),
          eq(schema.tasks.status, taskStatus)
        )
      )
      .orderBy(desc(schema.tasks.position))
      .limit(1);

    let nextPosition = existingTasks.length > 0 ? existingTasks[0].position + 1 : 0;

    const imported: Array<{ taskId: string; jiraKey: string; title: string }> = [];
    const skipped: Array<{ jiraKey: string; reason: string }> = [];
    const errors: Array<{ jiraKey: string; error: string }> = [];

    for (const issueKey of issueKeys) {
      try {
        // Check if already imported (globally unique — same Jira issue cannot exist in multiple projects)
        const existing = await db.query.tasks.findFirst({
          where: eq(schema.tasks.jiraKey, issueKey),
        });

        if (existing) {
          skipped.push({ jiraKey: issueKey, reason: 'Already imported' });
          continue;
        }

        // Fetch issue from Jira
        const issue = await client.getIssue(issueKey);
        const taskData = JiraClient.issueToTaskData(issue, `https://${domain}.atlassian.net`);

        const newTask = {
          id: nanoid(),
          projectId,
          title: taskData.title,
          description: taskData.description,
          status: taskStatus,
          position: nextPosition++,
          chatInit: true, // Jira description is context, not a message to send
          jiraKey: taskData.jiraKey,
          jiraUrl: taskData.jiraUrl,
          jiraStatus: taskData.jiraStatus,
          jiraPriority: taskData.jiraPriority,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };

        await db.insert(schema.tasks).values(newTask);

        imported.push({
          taskId: newTask.id,
          jiraKey: issueKey,
          title: taskData.title,
        });
      } catch (error) {
        const message = error instanceof JiraApiError
          ? `Jira API: ${error.statusCode} - ${error.message}`
          : error instanceof Error
            ? error.message
            : 'Unknown error';
        errors.push({ jiraKey: issueKey, error: message });
      }
    }

    return NextResponse.json({
      imported,
      skipped,
      errors,
      total: issueKeys.length,
    });
  } catch (error) {
    console.error('Failed to import Jira issues:', error);
    return NextResponse.json(
      { error: 'Failed to import Jira issues' },
      { status: 500 }
    );
  }
}
