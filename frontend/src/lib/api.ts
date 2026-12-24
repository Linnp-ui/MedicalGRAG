const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1';

function getAuthHeaders(): Record<string, string> {
  const token = localStorage.getItem('medicalgraph_token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export interface HealthResponse {
  status: string;
  neo4j_connected: boolean;
  version: string;
}

export interface SchemaResponse {
  schema: string;
  node_labels: string[];
  relationship_types: string[];
}

export interface QueryRequest {
  question: string;
  use_hybrid?: boolean;
  history?: Array<{ role: string; content: string }>;
}

export interface QueryResponse {
  question: string;
  answer: string;
  routing: string;
  documents_count: number;
  sources: Array<{ content: string; score: number }>;
}

export interface IngestRequest {
  file_path?: string | null;
  directory?: string | null;
  extract_entities?: boolean;
  create_embeddings?: boolean;
}

export interface IngestResponse {
  status: string;
  documents_processed: number;
  results: Array<{
    document_id: string;
    chunks_created: number;
    entities_extracted: number;
    relationships_created: number;
  }>;
}

export interface StoredDocument {
  id: string;
  title: string | null;
  created_at: number | null;
  updated_at: number | null;
  chunks: number;
  entities: number;
}

export interface RetrievalVectorResponse {
  results: Array<{
    id: string;
    content: string;
    score: number;
    metadata: any;
  }>;
}

export interface RetrievalGraphResponse {
  cypher: string;
  results: Array<{ d: any }>;
}

export interface RetrievalHybridResponse {
  vector_results: any[];
  graph_results: any[];
  combined_score: number;
}

export interface GraphData {
  nodes: any[];
  edges: any[];
  stats: any;
}

export interface GraphSearchResponse {
  results: GraphSearchResult[];
  total: number;
}

export interface GraphSearchResult {
  id: string;
  label: string;
  properties: Record<string, any>;
  score?: number;
}

export interface NodeDetail {
  node: any;
  relationships: any;
  neighbors: any[];
}

class ApiClient {
  private baseUrl: string;

  constructor(baseUrl?: string) {
    this.baseUrl = baseUrl || BASE_URL;
  }

  private async request<T>(endpoint: string, options?: RequestInit): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    const headers = {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
      ...options?.headers,
    };

    try {
      const response = await fetch(url, { ...options, headers });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        if (response.status === 401) {
          // Token expired/invalid - clear and redirect to login
          localStorage.removeItem('medicalgraph_token');
          localStorage.removeItem('medicalgraph_user');
          window.location.reload();
        }
        throw new Error(errorData.detail || `HTTP error! status: ${response.status}`);
      }
      return response.json();
    } catch (error) {
      console.error(`API Error (${endpoint}):`, error);
      throw error;
    }
  }

  async checkHealth(): Promise<HealthResponse> {
    return this.request<HealthResponse>('/health');
  }

  async getSchema(): Promise<SchemaResponse> {
    return this.request<SchemaResponse>('/schema');
  }

  async query(data: QueryRequest): Promise<QueryResponse> {
    return this.request<QueryResponse>('/query', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async queryStream(
    data: QueryRequest,
    onSentence: (sentence: string) => void,
    onMeta: (meta: any) => void,
    onDone: () => void,
    onError: (err: Error) => void,
  ): Promise<void> {
    const url = `${this.baseUrl}/query/stream`;
    const headers = {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    };

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(data),
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.detail || `HTTP ${response.status}`);
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error('No response body');

      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const payload = JSON.parse(line.slice(6));
              if (payload.type === 'meta') onMeta(payload);
              else if (payload.type === 'sentence') onSentence(payload.content);
              else if (payload.type === 'done') onDone();
              else if (payload.type === 'error') onError(new Error(payload.message));
            } catch {}
          }
        }
      }
    } catch (err: any) {
      onError(err);
    }
  }

  async submitFeedback(data: {
    question: string;
    answer: string;
    rating: number;
    corrected_answer?: string;
    session_id?: string;
    metadata?: any;
  }): Promise<{ feedback_id: string; status: string }> {
    return this.request('/feedback', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async listConversations(): Promise<{ conversations: any[] }> {
    return this.request('/conversations');
  }

  async createConversation(title: string): Promise<{ conversation_id: string; title: string }> {
    return this.request('/conversations', {
      method: 'POST',
      body: JSON.stringify({ title }),
    });
  }

  async getMessages(convId: string): Promise<{ messages: any[] }> {
    return this.request(`/conversations/${convId}/messages`);
  }

  async addMessage(convId: string, role: string, content: string, metadata?: any): Promise<{ message_id: string }> {
    return this.request(`/conversations/${convId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ role, content, metadata }),
    });
  }

  async deleteConversation(convId: string): Promise<{ deleted: boolean }> {
    return this.request(`/conversations/${convId}`, { method: 'DELETE' });
  }

  async ingest(data: IngestRequest): Promise<IngestResponse> {
    return this.request<IngestResponse>('/ingest', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async listDocuments(): Promise<StoredDocument[]> {
    return this.request<StoredDocument[]>('/documents');
  }

  async deleteDocument(documentId: string): Promise<{ document_id: string; success: boolean; message: string }> {
    return this.request(`/documents/${encodeURIComponent(documentId)}`, {
      method: 'DELETE',
    });
  }

  async retrieveVector(query: string, topK: number = 5): Promise<RetrievalVectorResponse> {
    return this.request<RetrievalVectorResponse>(`/retrieval/vector?query=${encodeURIComponent(query)}&top_k=${topK}`, {
      method: 'POST',
    });
  }

  async retrieveGraph(query: string): Promise<RetrievalGraphResponse> {
    return this.request<RetrievalGraphResponse>(`/retrieval/graph?query=${encodeURIComponent(query)}`, {
      method: 'POST',
    });
  }

  async retrieveHybrid(query: string, alpha: number = 0.5, topK: number = 5): Promise<RetrievalHybridResponse> {
    return this.request<RetrievalHybridResponse>('/retrieval/hybrid', {
      method: 'POST',
      body: JSON.stringify({ query, alpha, top_k: topK }),
    });
  }

  async retrieveDrift(query: string, strategy?: string): Promise<any> {
    const params = new URLSearchParams({ query });
    if (strategy) params.append('strategy', strategy);
    return this.request<any>(`/retrieval/drift?${params}`, {
      method: 'POST',
    });
  }

  async getGraphData(params?: {
    node_label?: string;
    limit?: number;
    offset?: number;
  }): Promise<GraphData> {
    const queryParams = new URLSearchParams();
    if (params?.node_label) queryParams.append('node_label', params.node_label);
    if (params?.limit) queryParams.append('limit', params.limit.toString());
    if (params?.offset) queryParams.append('offset', params.offset.toString());
    
    return this.request<GraphData>(`/graph/data?${queryParams}`);
  }

  async searchNodes(query: string, params?: {
    node_label?: string;
    limit?: number;
  }): Promise<GraphSearchResponse> {
    const queryParams = new URLSearchParams();
    queryParams.append('query', query);
    if (params?.node_label) queryParams.append('node_label', params.node_label);
    if (params?.limit) queryParams.append('limit', params.limit.toString());
    
    return this.request<GraphSearchResponse>(`/graph/search?${queryParams}`);
  }

  async getNodeDetail(nodeId: string): Promise<NodeDetail> {
    return this.request<NodeDetail>(`/graph/node/${nodeId}`);
  }

  async getNodeNeighbors(nodeId: string, params?: {
    depth?: number;
    relationship_type?: string;
  }): Promise<GraphData> {
    const queryParams = new URLSearchParams();
    if (params?.depth) queryParams.append('depth', params.depth.toString());
    if (params?.relationship_type) queryParams.append('relationship_type', params.relationship_type);
    
    return this.request<GraphData>(`/graph/node/${nodeId}/neighbors?${queryParams}`);
  }

  async getQueryResultGraph(request: {
    query: string;
    node_ids: string[];
    max_depth?: number;
  }): Promise<GraphData> {
    return this.request<GraphData>('/graph/query-result', {
      method: 'POST',
      body: JSON.stringify(request),
    });
  }
}

export const api = new ApiClient();
export { ApiClient };
