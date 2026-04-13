import { NextRequest, NextResponse } from 'next/server';
import { readJiraConfig, isJiraConfigured } from '@/lib/jira-config';

// Simple in-memory cache for attachment content (per-process, cleared on restart)
const attachmentCache = new Map<string, { data: ArrayBuffer; contentType: string; cachedAt: number }>();
const CACHE_TTL = 30 * 60 * 1000; // 30 minutes

// GET /api/jira/attachment/[id] - Proxy Jira attachment content
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const filename = request.nextUrl.searchParams.get('filename');

    if (!isJiraConfigured()) {
      return NextResponse.json({ error: 'Jira is not configured' }, { status: 400 });
    }

    // Check cache
    const cached = attachmentCache.get(id);
    if (cached && Date.now() - cached.cachedAt < CACHE_TTL) {
      const cacheHeaders: Record<string, string> = {
        'Content-Type': cached.contentType,
        'Cache-Control': 'public, max-age=1800',
        'X-Cache': 'HIT',
      };
      if (!cached.contentType.startsWith('image/') && filename) {
        cacheHeaders['Content-Disposition'] = `attachment; filename="${encodeURIComponent(filename)}"`;
      }
      return new NextResponse(cached.data, { status: 200, headers: cacheHeaders });
    }

    const config = readJiraConfig();
    const domain = config.domain.replace(/\.atlassian\.net$/, '');
    const authHeader = 'Basic ' + Buffer.from(`${config.email}:${config.apiToken}`).toString('base64');

    // Fetch attachment content from Jira
    const jiraUrl = `https://${domain}.atlassian.net/rest/api/3/attachment/content/${id}`;
    const response = await fetch(jiraUrl, {
      headers: {
        'Authorization': authHeader,
        'Accept': '*/*',
      },
      redirect: 'follow',
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: `Failed to fetch attachment: ${response.status}` },
        { status: response.status }
      );
    }

    const contentType = response.headers.get('Content-Type') || 'application/octet-stream';
    const data = await response.arrayBuffer();

    // Cache the response
    attachmentCache.set(id, { data, contentType, cachedAt: Date.now() });

    // Clean old cache entries (keep cache manageable)
    if (attachmentCache.size > 100) {
      const now = Date.now();
      for (const [key, value] of attachmentCache.entries()) {
        if (now - value.cachedAt > CACHE_TTL) {
          attachmentCache.delete(key);
        }
      }
    }

    // Build response headers
    const headers: Record<string, string> = {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=1800',
      'X-Cache': 'MISS',
    };

    // For non-image files, suggest download with filename
    if (!contentType.startsWith('image/') && filename) {
      headers['Content-Disposition'] = `attachment; filename="${encodeURIComponent(filename)}"`;
    }

    return new NextResponse(data, { status: 200, headers });
  } catch (error) {
    console.error('Failed to proxy Jira attachment:', error);
    return NextResponse.json(
      { error: 'Failed to proxy attachment' },
      { status: 500 }
    );
  }
}
