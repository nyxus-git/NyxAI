export type AvatarState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'happy'
  | 'excited'
  | 'confused'
  | 'concerned';

export type AvatarMode = 'photo' | 'vrm' | 'stylized';

export type VisemeKind = 'closed' | 'slight' | 'open' | 'wide';

export interface VisemeFrame {
  time_seconds: number;
  mouth_open: number;
  viseme: VisemeKind;
}

export interface LandmarkPoint {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

export interface AvatarLandmarks {
  left_eye: LandmarkPoint;
  right_eye: LandmarkPoint;
  mouth: LandmarkPoint;
  chin_y: number;
}

export interface VoiceOption {
  id: string;
  label: string;
}

export interface AvatarConfig {
  mode: AvatarMode;
  name: string;
  tagline: string;
  voice: string;
  photo_url: string | null;
  model_url: string | null;
  landmarks: AvatarLandmarks;
  available_voices?: VoiceOption[];
}

export interface KnowledgeDocument {
  id: string;
  filename: string;
  file_type: 'pdf' | 'image' | 'text' | string;
  content_type: string;
  file_size: number;
  page_count: number;
  chunk_count: number;
  summary: string;
  preview: string;
  asset_url?: string | null;
  backend?: string;
  created_at: string;
}

export interface KnowledgeSourceCitation {
  kind: 'document' | 'web';
  document_id?: string;
  title: string;
  file_type?: string;
  page?: number;
  section?: string;
  snippet?: string;
  url?: string;
  score?: number;
}

export interface KnowledgeSearchHit {
  document_id: string;
  filename: string;
  file_type: string;
  chunk_index: number;
  page_number: number;
  section_title: string;
  content: string;
  score: number;
}

export type AssistantStyleMode = 'auto' | 'companion' | 'expert';

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  toolUsed?: string | null;
  toolResult?: Record<string, unknown> | null;
  audio?: string | null;
  visemes?: VisemeFrame[];
  emotion?: AvatarState;
  assistantMode?: string;
  sources?: KnowledgeSourceCitation[];
  attachments?: KnowledgeDocument[];
  timestamp: string;
}

export interface HealthInfo {
  status: string;
  version: string;
  model: string;
  ollama_connected: boolean;
}

export interface ConversationSummary {
  id: string;
  mode: string;
  title: string | null;
  created_at: string;
  updated_at: string;
  message_count: number;
}

export interface ConversationMessageDTO {
  id: number;
  conversation_id: string;
  role: string;
  content: string;
  tool_name: string | null;
  created_at: string;
}

export interface ConversationDetail {
  id: string;
  mode: string;
  title: string | null;
  created_at: string;
  updated_at: string;
  messages: ConversationMessageDTO[];
}

export interface AgentTelemetryInfo {
  id: string;
  name: string;
  status: 'active' | 'ready' | 'busy' | string;
  role: string;
}

export interface SystemTelemetry {
  cpu: {
    percent: number;
    core_count?: number;
  };
  ram: {
    used_gb: number;
    total_gb: number;
    percent: number;
    available_gb?: number;
  };
  battery: {
    percent: number;
    plugged_in: boolean;
    status: string;
  };
  gpu: {
    name?: string;
    temperature_c?: number;
    memory_used_mb?: number;
    memory_total_mb?: number;
    gpu_utilization_percent?: number;
    available?: boolean;
  };
  uptime: string;
  agents: AgentTelemetryInfo[];
}

export interface QuickActionResult {
  success: boolean;
  action: string;
  message: string;
  data: Record<string, unknown>;
}

export type StitchTab =
  | 'companion'
  | 'hud'
  | 'jobs'
  | 'memory'
  | 'system'
  | 'settings';

export interface JobItem {
  id: string;
  title: string;
  company: string;
  location: string;
  salary: string;
  match_score: number;
  resume: string;
  cover_note: string;
  status: 'pending_approval' | 'applied' | 'skipped' | string;
  applied_at?: string | null;
  tags: string[];
}

export interface JobStats {
  matched_today: number;
  waiting_approval: number;
  submitted_week: number;
}

export interface JobsResponse {
  stats: JobStats;
  jobs: JobItem[];
}

export interface AgentLogEntry {
  id: string;
  timestamp: string;
  agent: 'PLANNER' | 'ARCH' | 'JOBS' | 'MEMORY' | 'VOICE' | 'SYSTEM';
  colorClass: string;
  message: string;
}



