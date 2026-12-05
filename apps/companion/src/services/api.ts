import {
  AssistantStyleMode,
  AvatarConfig,
  AvatarState,
  ConversationDetail,
  ConversationSummary,
  HealthInfo,
  JobsResponse,
  KnowledgeDocument,
  KnowledgeSearchHit,
  KnowledgeSourceCitation,
  QuickActionResult,
  SystemTelemetry,
  VisemeFrame,
} from '../types/companion';

export const API_BASE = import.meta.env.VITE_API_URL ?? '';

export function resolveAssetUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('blob:') || path.startsWith('data:')) {
    return path;
  }
  return `${API_BASE}${path}`;
}

export function getWebSocketUrl(): string {
  if (API_BASE) {
    const url = new URL(API_BASE);
    const proto = url.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${url.host}/voice`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/voice`;
}

export async function fetchHealth(): Promise<HealthInfo | null> {
  try {
    const res = await fetch(`${API_BASE}/health`);
    if (!res.ok) return null;
    return (await res.json()) as HealthInfo;
  } catch {
    return null;
  }
}

export interface ChatPayload {
  message: string;
  mode: 'companion' | 'agent';
  conversation_id?: string | null;
  tts?: boolean;
  voice?: string;
  auto_approve?: boolean;
  assistant_mode?: AssistantStyleMode;
  document_ids?: string[];
  use_web_search?: boolean;
}

export async function confirmAgentTool(payload: {
  tool_name: string;
  arguments: Record<string, unknown>;
  conversation_id?: string | null;
  tts?: boolean;
  voice?: string;
}, signal?: AbortSignal): Promise<ChatApiResponse> {
  const res = await fetch(`${API_BASE}/agent/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.detail?.message ?? err?.detail ?? `Confirm failed (${res.status})`);
  }
  return (await res.json()) as ChatApiResponse;
}

export interface ChatApiResponse {
  response: string;
  conversation_id: string;
  model: string;
  mode: 'companion' | 'agent';
  tool_used?: string | null;
  tool_result?: Record<string, unknown> | null;
  audio?: string | null;
  visemes?: VisemeFrame[];
  emotion?: AvatarState;
  assistant_mode?: string;
  sources?: KnowledgeSourceCitation[];
}

export async function sendChat(
  payload: ChatPayload,
  signal?: AbortSignal
): Promise<ChatApiResponse> {
  const res = await fetch(`${API_BASE}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    let detailMsg = `HTTP ${res.status}`;
    try {
      const errData = await res.json();
      detailMsg = errData?.detail?.message ?? errData?.detail ?? detailMsg;
    } catch {
      // ignore json parse failure
    }
    throw new Error(detailMsg);
  }
  return (await res.json()) as ChatApiResponse;
}

export async function fetchAvatarConfig(): Promise<AvatarConfig> {
  const res = await fetch(`${API_BASE}/avatar/config`);
  if (!res.ok) throw new Error('Failed to load avatar configuration');
  return (await res.json()) as AvatarConfig;
}

export async function saveAvatarConfig(config: AvatarConfig): Promise<AvatarConfig> {
  const res = await fetch(`${API_BASE}/avatar/config`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  });
  if (!res.ok) throw new Error('Failed to save avatar configuration');
  return (await res.json()) as AvatarConfig;
}

export async function uploadAvatarPhoto(file: File): Promise<AvatarConfig> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${API_BASE}/avatar/photo`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail ?? 'Photo upload failed');
  }
  return (await res.json()) as AvatarConfig;
}

export async function deleteAvatarPhoto(): Promise<AvatarConfig> {
  const res = await fetch(`${API_BASE}/avatar/photo`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to remove photo');
  return (await res.json()) as AvatarConfig;
}

export async function uploadAvatarModel(file: File): Promise<AvatarConfig> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${API_BASE}/avatar/model`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail ?? '3D model upload failed');
  }
  return (await res.json()) as AvatarConfig;
}

export async function fetchConversations(limit = 30): Promise<ConversationSummary[]> {
  const res = await fetch(`${API_BASE}/memory/conversations?limit=${limit}`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.conversations ?? [];
}

export async function fetchConversationDetail(id: string): Promise<ConversationDetail | null> {
  const res = await fetch(`${API_BASE}/memory/conversations/${id}`);
  if (!res.ok) return null;
  return (await res.json()) as ConversationDetail;
}

export async function deleteConversation(id: string): Promise<boolean> {
  const res = await fetch(`${API_BASE}/memory/conversations/${id}`, { method: 'DELETE' });
  return res.ok;
}

export async function fetchSystemTelemetry(): Promise<SystemTelemetry | null> {
  try {
    const res = await fetch(`${API_BASE}/system/telemetry`);
    if (!res.ok) return null;
    return (await res.json()) as SystemTelemetry;
  } catch {
    return null;
  }
}

export async function postQuickAction(
  action: string,
  params: Record<string, unknown> = {}
): Promise<QuickActionResult> {
  const res = await fetch(`${API_BASE}/system/quick-action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, params }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail ?? `Quick action '${action}' failed`);
  }
  return (await res.json()) as QuickActionResult;
}

export async function postProactiveSweep(): Promise<{ status: string; audit: Record<string, unknown> }> {
  const res = await fetch(`${API_BASE}/system/proactive/sweep`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail ?? 'Proactive sweep failed');
  }
  return await res.json();
}

export async function fetchJobs(): Promise<JobsResponse> {
  const res = await fetch(`${API_BASE}/jobs`);
  if (!res.ok) throw new Error('Failed to load jobs queue');
  return (await res.json()) as JobsResponse;
}

export async function approveJob(jobId: string): Promise<JobsResponse> {
  const res = await fetch(`${API_BASE}/jobs/${encodeURIComponent(jobId)}/approve`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error('Failed to approve job');
  return (await res.json()) as JobsResponse;
}

export async function skipJob(jobId: string): Promise<JobsResponse> {
  const res = await fetch(`${API_BASE}/jobs/${encodeURIComponent(jobId)}/skip`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error('Failed to skip job');
  return (await res.json()) as JobsResponse;
}

export async function scanJobs(): Promise<JobsResponse> {
  const res = await fetch(`${API_BASE}/jobs/scan`, { method: 'POST' });
  if (!res.ok) throw new Error('Failed to scan jobs');
  return (await res.json()) as JobsResponse;
}

export async function uploadKnowledgeFile(file: File): Promise<{
  status: string;
  backend: string;
  document: KnowledgeDocument;
}> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${API_BASE}/knowledge/upload`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.detail ?? `Upload failed (${res.status})`);
  }
  return await res.json();
}

export async function fetchKnowledgeDocuments(): Promise<{
  backend: string;
  documents: KnowledgeDocument[];
}> {
  const res = await fetch(`${API_BASE}/knowledge/documents`);
  if (!res.ok) return { backend: 'unavailable', documents: [] };
  return await res.json();
}

export async function searchKnowledge(
  query: string,
  documentIds?: string[],
  topK = 5
): Promise<{ backend: string; hits: KnowledgeSearchHit[] }> {
  const res = await fetch(`${API_BASE}/knowledge/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, document_ids: documentIds, top_k: topK }),
  });
  if (!res.ok) throw new Error('Knowledge search failed');
  return await res.json();
}

export async function deleteKnowledgeDocument(docId: string): Promise<boolean> {
  const res = await fetch(`${API_BASE}/knowledge/documents/${encodeURIComponent(docId)}`, {
    method: 'DELETE',
  });
  return res.ok;
}




