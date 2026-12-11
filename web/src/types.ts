export const statuses = ['Uploaded', 'Processing', 'Completed', 'Needs Review', 'Failed'] as const;
export type Status = typeof statuses[number];
export type Digest = 'off' | 'daily' | 'weekly';
export type Permission = 'owner' | 'editor' | 'viewer';
export type Role = 'admin' | 'user';

export interface Profile {
  id: string;
  name: string;
  email: string;
  verified: boolean;
  role: Role;
  email_updates: boolean;
  digest: Digest;
}

export interface AuthConfig {
  google: boolean;
  email: boolean;
  development_links: boolean;
}

export interface ApiMessage {
  message: string;
  development_link?: string;
}

export interface DocumentRecord {
  id: string;
  filename: string;
  extension: string;
  status: Status;
  size: number;
  created: number;
  error?: string | null;
  permission: Permission;
  duplicate?: boolean;
}

export interface DocumentList {
  items: DocumentRecord[];
  total: number;
}

export interface Source {
  id: string;
  label: string;
  text?: string;
}

export interface Fact {
  kind: 'metric' | 'highlight' | 'task' | 'milestone' | 'risk' | 'opportunity' | 'decision';
  source: string;
  quote: string;
  label: string;
  value: string;
  owner: string;
  due: string;
  priority: string;
  status: string;
}

export interface Extraction {
  title: string;
  category: string;
  summary: string;
  summary_sources: string[];
  facts: Fact[];
  warnings: string[];
  recommendations: string[];
  mode: string;
}

export interface ChartPoint {
  label: string;
  value: number;
  display: string;
}

export interface ChartWidget {
  type: 'chart';
  kind: 'line' | 'donut' | 'progress' | 'bar';
  title: string;
  source: string;
  unit: string;
  points: ChartPoint[];
}

interface FactWidget {
  type: 'metrics' | 'facts' | 'timeline';
  title: string;
  items: Fact[];
}

interface TableWidget {
  type: 'table';
  title: string;
  columns: string[];
  rows: string[][];
}

export type Widget = ChartWidget | FactWidget | TableWidget;

export interface DocumentDetail extends DocumentRecord {
  extraction?: Extraction;
  revision?: number;
  dashboard?: { widgets: Widget[] };
  sources?: Source[];
}

export interface Activity {
  id: string;
  document_id: string | null;
  message: string;
  kind: string;
  created: number;
  read: boolean;
}

export interface Grant {
  id: string;
  email: string | null;
  permission: 'viewer' | 'editor';
  expires: number;
}

export interface ChatAnswer {
  answer: string;
  citations: { document: string; label: string; quote: string }[];
}

export interface ChatMessage extends ChatAnswer {
  question: string;
}

export interface AdminStats {
  documents: Partial<Record<Status, number>>;
  accounts: Pick<Profile, 'id' | 'name' | 'email' | 'role' | 'verified'>[];
}
