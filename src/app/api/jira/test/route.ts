import { NextResponse } from 'next/server';
import { readJiraConfig } from '@/lib/jira-config';
import { JiraClient, JiraApiError } from '@/lib/jira-client';

// POST /api/jira/test - Test Jira connection
export async function POST() {
  try {
    const config = readJiraConfig();

    if (!config.domain || !config.email || !config.apiToken) {
      return NextResponse.json(
        { error: 'Jira is not configured. Please set domain, email, and API token.' },
        { status: 400 }
      );
    }

    const client = new JiraClient(config);
    const user = await client.getMyself();

    return NextResponse.json({
      success: true,
      user: {
        displayName: user.displayName,
        emailAddress: user.emailAddress,
        avatarUrl: user.avatarUrls?.['48x48'] || user.avatarUrls?.['32x32'] || null,
      },
    });
  } catch (error) {
    if (error instanceof JiraApiError) {
      if (error.statusCode === 401) {
        return NextResponse.json(
          { error: 'Authentication failed. Check your email and API token.' },
          { status: 401 }
        );
      }
      if (error.statusCode === 403) {
        return NextResponse.json(
          { error: 'Access denied. Check your permissions.' },
          { status: 403 }
        );
      }
      return NextResponse.json(
        { error: `Jira API error: ${error.message}` },
        { status: error.statusCode }
      );
    }

    console.error('Failed to test Jira connection:', error);
    return NextResponse.json(
      { error: 'Failed to connect to Jira. Check your domain.' },
      { status: 500 }
    );
  }
}
