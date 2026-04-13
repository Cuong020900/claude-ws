import { NextRequest, NextResponse } from 'next/server';
import { readJiraConfig, isJiraConfigured } from '@/lib/jira-config';
import { JiraClient, JiraApiError } from '@/lib/jira-client';

// Prevent Next.js and browser from caching this route
export const dynamic = 'force-dynamic';

// GET /api/jira/search - Search Jira issues
// Query params:
//   ?jql=...              - Raw JQL query
//   ?text=...             - Text search (converted to JQL)
//   ?project=KEY          - Filter by Jira project key
//   ?status=...           - Filter by status
//   ?maxResults=50        - Max results (default 50)
//   ?nextPageToken=...    - Pagination token from previous response
export async function GET(request: NextRequest) {
  try {
    if (!isJiraConfigured()) {
      return NextResponse.json(
        { error: 'Jira is not configured' },
        { status: 400 }
      );
    }

    const searchParams = request.nextUrl.searchParams;
    const jql = searchParams.get('jql');
    const text = searchParams.get('text');
    const project = searchParams.get('project');
    const status = searchParams.get('status');
    const maxResults = parseInt(searchParams.get('maxResults') || '50', 10);
    const nextPageToken = searchParams.get('nextPageToken') || undefined;

    // Build JQL query
    let query: string;
    if (jql) {
      // Raw JQL
      query = jql;
    } else {
      // Build JQL from params
      const clauses: string[] = [];

      if (project) {
        clauses.push(`project = "${project}"`);
      }

      if (text) {
        clauses.push(`text ~ "${text.replace(/"/g, '\\"')}"`);
      }

      if (status) {
        if (status === 'open') {
          clauses.push('statusCategory != Done');
        } else {
          clauses.push(`status = "${status}"`);
        }
      }

      query = clauses.length > 0
        ? clauses.join(' AND ') + ' ORDER BY updated DESC'
        : 'ORDER BY updated DESC';
    }

    const config = readJiraConfig();
    const client = new JiraClient(config);
    const result = await client.searchIssues(query, maxResults, nextPageToken);

    // Transform to simplified format
    const domain = config.domain.replace(/\.atlassian\.net$/, '');
    const issues = result.issues.map((issue) => ({
      id: issue.id,
      key: issue.key,
      summary: issue.fields.summary,
      status: {
        name: issue.fields.status?.name || 'Unknown',
        categoryKey: issue.fields.status?.statusCategory?.key || 'undefined',
        colorName: issue.fields.status?.statusCategory?.colorName || 'default',
      },
      priority: {
        name: issue.fields.priority?.name || 'Medium',
        iconUrl: issue.fields.priority?.iconUrl || null,
      },
      issueType: {
        name: issue.fields.issuetype?.name || 'Task',
        iconUrl: issue.fields.issuetype?.iconUrl || null,
      },
      assignee: issue.fields.assignee
        ? {
            displayName: issue.fields.assignee.displayName,
            avatarUrl: issue.fields.assignee.avatarUrls?.['24x24'] || null,
          }
        : null,
      labels: issue.fields.labels || [],
      attachmentCount: issue.fields.attachment?.length || 0,
      url: `https://${domain}.atlassian.net/browse/${issue.key}`,
      updated: issue.fields.updated,
    }));

    return NextResponse.json(
      {
        issues,
        total: result.issues.length,
        nextPageToken: result.nextPageToken || null,
        isLast: result.isLast ?? true,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          'Pragma': 'no-cache',
        },
      }
    );
  } catch (error) {
    if (error instanceof JiraApiError) {
      return NextResponse.json(
        { error: `Jira search error: ${error.message}` },
        { status: error.statusCode }
      );
    }

    console.error('Failed to search Jira issues:', error);
    return NextResponse.json(
      { error: 'Failed to search Jira issues' },
      { status: 500 }
    );
  }
}
