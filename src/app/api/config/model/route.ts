import { NextRequest, NextResponse } from 'next/server';
import { verifyApiKey, unauthorizedResponse } from '@/lib/api-auth';
import { readPreferences, writePreferences } from '@/lib/workspace-preferences';
import { AGENT_MODEL_CATALOG, isAllowedAgentModel } from '@/lib/agent-model-catalog';

/** GET /api/config/model — saved agent model id */
export async function GET(request: NextRequest) {
  try {
    if (!verifyApiKey(request)) {
      return unauthorizedResponse();
    }
    const { agentModel } = readPreferences();
    return NextResponse.json({ model: agentModel });
  } catch (error) {
    console.error('[api/config/model] GET error:', error);
    return NextResponse.json({ error: 'Failed to read model preference' }, { status: 500 });
  }
}

/** POST /api/config/model — body: { model: string } (must be in catalog or legacy shorthand) */
export async function POST(request: NextRequest) {
  try {
    if (!verifyApiKey(request)) {
      return unauthorizedResponse();
    }

    const body = await request.json();
    const { model } = body;

    if (typeof model !== 'string' || !isAllowedAgentModel(model)) {
      return NextResponse.json(
        {
          error: 'Invalid model',
          catalogIds: AGENT_MODEL_CATALOG.map((m) => m.id),
        },
        { status: 400 }
      );
    }

    writePreferences({ agentModel: model });
    return NextResponse.json({ model });
  } catch (error) {
    console.error('[api/config/model] POST error:', error);
    return NextResponse.json({ error: 'Failed to save model preference' }, { status: 500 });
  }
}
