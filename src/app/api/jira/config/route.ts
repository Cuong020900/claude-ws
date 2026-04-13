import { NextRequest, NextResponse } from 'next/server';
import { readJiraConfig, writeJiraConfig, getSafeJiraConfig } from '@/lib/jira-config';

// GET /api/jira/config - Get Jira config (masked token)
export async function GET() {
  try {
    const config = getSafeJiraConfig();
    return NextResponse.json(config);
  } catch (error) {
    console.error('Failed to read Jira config:', error);
    return NextResponse.json(
      { error: 'Failed to read Jira config' },
      { status: 500 }
    );
  }
}

// POST /api/jira/config - Save Jira config
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { domain, email, apiToken, defaultProject, enabled } = body;

    // Read current config to preserve existing apiToken if not provided
    const current = readJiraConfig();

    const config = writeJiraConfig({
      domain: domain ?? current.domain,
      email: email ?? current.email,
      // Only update apiToken if a new one is explicitly provided (not masked)
      apiToken: apiToken && !apiToken.startsWith('*') ? apiToken : current.apiToken,
      defaultProject: defaultProject ?? current.defaultProject,
      enabled: enabled ?? current.enabled,
    });

    // Return safe config (masked token)
    const safeConfig = getSafeJiraConfig();
    return NextResponse.json(safeConfig);
  } catch (error) {
    console.error('Failed to save Jira config:', error);
    return NextResponse.json(
      { error: 'Failed to save Jira config' },
      { status: 500 }
    );
  }
}
