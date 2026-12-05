import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import {
  answerQuestionWithRAG,
  formatVectorLiteral,
  generateEmbedding,
  isGeminiConfigured,
  type RetrievedChunk,
} from '@/lib/ai/gemini';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import { cannedAnswer } from '@/lib/demo-data';
import { getDemoStore } from '@/lib/demo/server-store';

const querySchema = z.object({
  question: z.string().trim().min(3, 'Question must be at least 3 characters.').max(2000),
  conversationId: z.string().uuid().optional().nullable(),
  projectId: z.string().uuid().optional().nullable(),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = querySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid assistant query.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const auth = await requireApiAuth(
    request,
    parsed.data.projectId ? { projectId: parsed.data.projectId } : undefined
  );
  if (!auth.ok) return auth.response;

  if (!isSupabaseServerConfigured()) {
    const store = getDemoStore();
    const convId = parsed.data.conversationId || `conv-demo-${Date.now()}`;
    const canned = cannedAnswer(parsed.data.question);
    const assistantMsg = {
      id: canned.id,
      role: 'assistant' as const,
      content: canned.text,
      citations: (canned.sources ?? []).map((s) => ({
        chunkId: s.ref,
        documentId: s.ref,
        projectName: 'Demo Workspace',
        documentTitle: s.title,
        excerpt: canned.text.slice(0, 140),
        score: 0.9,
      })),
      follow_ups: canned.followUps ?? [],
      documented_facts: [],
      ai_interpretation: canned.isAiGeneratedNote ?? null,
      missing_evidence: null,
    };
    if (!store.conversations[convId]) {
      store.conversations[convId] = {
        id: convId,
        userId: auth.user.id,
        title: parsed.data.question.slice(0, 80),
        updated_at: new Date().toISOString(),
        messages: [],
      };
    }
    store.conversations[convId].messages.push(
      { id: `u-${Date.now()}`, role: 'user', content: parsed.data.question },
      assistantMsg
    );
    return NextResponse.json({
      conversationId: convId,
      message: assistantMsg,
      retrievedCount: assistantMsg.citations.length,
    });
  }

  if (!isGeminiConfigured()) {
    return NextResponse.json(
      {
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
        code: 'AI_NOT_CONFIGURED',
      },
      { status: 503 }
    );
  }

  const { question, projectId } = parsed.data;
  let conversationId = parsed.data.conversationId ?? null;

  // Ensure or create conversation owned by the authenticated user
  if (conversationId) {
    const { data: existingConv } = await auth.supabase
      .from('ai_conversations')
      .select('id')
      .eq('id', conversationId)
      .eq('user_id', auth.user.id)
      .maybeSingle();
    if (!existingConv) {
      return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });
    }
  } else {
    const { data: createdConv, error: convErr } = await auth.supabase
      .from('ai_conversations')
      .insert({
        organization_id: auth.user.organizationId,
        user_id: auth.user.id,
        title: question.slice(0, 80),
      })
      .select('id')
      .single();
    if (convErr || !createdConv) {
      return NextResponse.json(
        { error: convErr?.message || 'Unable to create conversation.' },
        { status: 500 }
      );
    }
    conversationId = createdConv.id;
  }

  // Load recent conversation turns for context
  const { data: priorMessages } = await auth.supabase
    .from('ai_messages')
    .select('role, content')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true })
    .limit(8);

  // Store user question
  await auth.supabase.from('ai_messages').insert({
    conversation_id: conversationId,
    organization_id: auth.user.organizationId,
    user_id: auth.user.id,
    role: 'user',
    content: question,
  });

  try {
    const queryVec = await generateEmbedding(question);
    const scopedProjectIds = projectId ? [projectId] : auth.user.projectIds;
    const isAdminScope = auth.user.role === 'ADMIN' && !projectId;

    const { data: matched, error: rpcErr } = await auth.supabase.rpc(
      'match_knowledge_chunks',
      {
        p_query_embedding: formatVectorLiteral(queryVec),
        p_query_text: question,
        p_organization_id: auth.user.organizationId,
        p_project_ids: scopedProjectIds.length > 0 ? scopedProjectIds : null,
        p_is_admin: isAdminScope,
        p_match_count: 8,
        p_min_similarity: 0.25,
      }
    );

    if (rpcErr) {
      throw new Error(`Retrieval error: ${rpcErr.message}`);
    }

    const retrievedChunks = (matched ?? []) as RetrievedChunk[];
    const rag = await answerQuestionWithRAG({
      question,
      retrievedChunks,
      conversationHistory: (priorMessages ?? []) as {
        role: 'user' | 'assistant';
        content: string;
      }[],
    });

    const { data: assistantMsg, error: msgErr } = await auth.supabase
      .from('ai_messages')
      .insert({
        conversation_id: conversationId,
        organization_id: auth.user.organizationId,
        user_id: auth.user.id,
        role: 'assistant',
        content: rag.answer,
        citations: rag.citations,
        follow_ups: rag.followUps,
        documented_facts: rag.documentedFacts,
        ai_interpretation: rag.aiInterpretation,
        missing_evidence: rag.missingEvidence,
      })
      .select('*')
      .single();

    if (msgErr || !assistantMsg) {
      throw new Error(msgErr?.message || 'Unable to store assistant message.');
    }

    await auth.supabase
      .from('ai_conversations')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', conversationId);

    await writeAuditLog({
      organizationId: auth.user.organizationId,
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.user.role,
      action: 'assistant.query',
      resourceType: 'ai_conversation',
      resourceId: conversationId,
      projectId: projectId ?? null,
      metadata: {
        retrievedChunks: retrievedChunks.length,
        citationsReturned: rag.citations.length,
      },
    });

    return NextResponse.json({
      conversationId,
      message: assistantMsg,
      retrievedCount: retrievedChunks.length,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Assistant query failed.';
    return NextResponse.json({ error: message, conversationId }, { status: 500 });
  }
}
