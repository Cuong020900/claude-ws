import { NextResponse } from 'next/server';
import { readJiraConfig, isJiraConfigured } from '@/lib/jira-config';
import { JiraClient, JiraApiError } from '@/lib/jira-client';

// GET /api/jira/projects - List Jira projects
export async function GET() {
  try {
    if (!isJiraConfigured()) {
      return NextResponse.json(
        { error: 'Jira is not configured' },
        { status: 400 }
      );
    }

    const config = readJiraConfig();
    const client = new JiraClient(config);
    const projects = await client.getProjects();

    // Return simplified project list
    const result = projects.map((p) => ({
      id: p.id,
      key: p.key,
      name: p.name,
      avatarUrl: p.avatarUrls?.['48x48'] || null,
      type: p.projectTypeKey,
    }));

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof JiraApiError) {
      return NextResponse.json(
        { error: `Jira API error: ${error.message}` },
        { status: error.statusCode }
      );
    }

    console.error('Failed to fetch Jira projects:', error);
    return NextResponse.json(
      { error: 'Failed to fetch Jira projects' },
      { status: 500 }
    );
  }
}
