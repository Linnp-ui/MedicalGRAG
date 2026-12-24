import React, { useEffect, useState, useRef } from 'react';
import { Upload, File, CheckCircle2, AlertCircle, Loader2, X, Trash2, RefreshCw } from 'lucide-react';
import { api, IngestResponse, StoredDocument } from '../lib/api';
import { cn } from '../lib/utils';
import SwipeToast from './ui/SwipeToast';

const SPLIT_STRATEGIES = [
  { id: 'auto', label: '自动' },
  { id: 'paragraph', label: '段落' },
  { id: 'sentence', label: '句子' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'hybrid', label: '混合' },
  { id: 'medical', label: '医疗' },
  { id: 'semantic', label: '语义' },
  { id: 'hierarchical', label: '层级' },
  { id: 'recursive', label: '递归' },
];

export function IngestView() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [extractEntities, setExtractEntities] = useState(true);
  const [createEmbeddings, setCreateEmbeddings] = useState(true);
  const [chunkSize, setChunkSize] = useState(512);
  const [chunkOverlap, setChunkOverlap] = useState(75);
  const [softMax, setSoftMax] = useState(384);
  const [splitStrategy, setSplitStrategy] = useState('auto');
  
  const [isIngesting, setIsIngesting] = useState(false);
  const [result, setResult] = useState<IngestResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ title: string; description: string; kind: 'success' | 'error' } | null>(null);
  const [documents, setDocuments] = useState<StoredDocument[]>([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refreshDocuments = async () => {
    setDocsLoading(true);
    try {
      setDocuments(await api.listDocuments());
    } catch (err: any) {
      setToast({ title: '加载失败', description: err.message || '无法获取已入库文件。', kind: 'error' });
    } finally {
      setDocsLoading(false);
    }
  };

  useEffect(() => {
    void refreshDocuments();
  }, []);

  const handleDeleteDocument = async (doc: StoredDocument) => {
    const name = doc.title || doc.id;
    if (!window.confirm(`确定删除「${name}」？其分块与仅被它引用的实体也会被删除。`)) return;

    setDeletingId(doc.id);
    try {
      await api.deleteDocument(doc.id);
      setToast({ title: '已删除', description: name, kind: 'success' });
      await refreshDocuments();
    } catch (err: any) {
      setToast({ title: '删除失败', description: err.message || '删除文件失败。', kind: 'error' });
    } finally {
      setDeletingId(null);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
      setResult(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;

    setIsIngesting(true);
    setError(null);
    setResult(null);
    setToast(null);

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('extract_entities', String(extractEntities));
      formData.append('create_embeddings', String(createEmbeddings));
      formData.append('chunk_size', String(chunkSize));
      formData.append('chunk_overlap', String(chunkOverlap));
      formData.append('soft_max', String(softMax));
      formData.append('split_strategy', splitStrategy);

      const token = localStorage.getItem('medicalgraph_token');
      const response = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1'}/ingest/upload`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });
      
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || '上传失败');
      }
      
      const data = await response.json();
      setResult(data);
      setToast({ title: '入库完成', description: `处理了 ${data.documents_processed} 个文档`, kind: 'success' });
      await refreshDocuments();
    } catch (err: any) {
      setError(err.message || '文档入库失败。');
      setToast({ title: '入库失败', description: err.message || '文档入库失败。', kind: 'error' });
    } finally {
      setIsIngesting(false);
    }
  };

  const clearFile = () => {
    setSelectedFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-8">
      <div className="max-w-3xl mx-auto space-y-8">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">知识管理</h1>
          <p className="text-slate-500 mt-1">上传文档以构建知识图谱和向量数据库，并管理已入库文件。</p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="p-6">
            <form onSubmit={handleSubmit} className="space-y-6">
              {/* File Input */}
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  选择文件
                </label>
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileChange}
                  accept=".pdf,.docx,.doc,.txt,.csv"
                  className="hidden"
                />
                {!selectedFile ? (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full flex flex-col items-center justify-center gap-3 px-4 py-8 bg-slate-50 border-2 border-dashed border-slate-200 rounded-lg hover:border-indigo-400 hover:bg-slate-100 transition-all cursor-pointer"
                  >
                    <Upload className="w-10 h-10 text-slate-400" />
                    <div className="text-center">
                      <p className="text-sm font-medium text-slate-700">点击上传文件</p>
                      <p className="text-xs text-slate-500 mt-1">PDF, DOCX, TXT, CSV (最大 10MB)</p>
                    </div>
                  </button>
                ) : (
                  <div className="flex items-center justify-between px-4 py-3 bg-indigo-50 border border-indigo-200 rounded-lg">
                    <div className="flex items-center gap-3">
                      <File className="w-5 h-5 text-indigo-600" />
                      <span className="text-sm font-medium text-slate-700">{selectedFile.name}</span>
                      <span className="text-xs text-slate-500">({(selectedFile.size / 1024).toFixed(1)} KB)</span>
                    </div>
                    <button
                      type="button"
                      onClick={clearFile}
                      className="p-1 text-slate-400 hover:text-slate-600 transition-colors"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Processing Options */}
              <div className="space-y-3 pt-4 border-t border-slate-100">
                <h3 className="text-sm font-medium text-slate-900">处理选项</h3>
                
                <label className="flex items-start gap-3 cursor-pointer group">
                  <div className="flex items-center h-5">
                    <input
                      type="checkbox"
                      checked={extractEntities}
                      onChange={(e) => setExtractEntities(e.target.checked)}
                      className="w-4 h-4 text-indigo-600 border-slate-300 rounded focus:ring-indigo-500"
                    />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-sm font-medium text-slate-700 group-hover:text-slate-900">提取实体与关系</span>
                    <span className="text-xs text-slate-500">使用LLM构建知识图谱结构。（较慢，质量更高）</span>
                  </div>
                </label>

                <label className="flex items-start gap-3 cursor-pointer group">
                  <div className="flex items-center h-5">
                    <input
                      type="checkbox"
                      checked={createEmbeddings}
                      onChange={(e) => setCreateEmbeddings(e.target.checked)}
                      className="w-4 h-4 text-indigo-600 border-slate-300 rounded focus:ring-indigo-500"
                    />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-sm font-medium text-slate-700 group-hover:text-slate-900">创建向量嵌入</span>
                    <span className="text-xs text-slate-500">生成向量用于相似度搜索。（较快，混合搜索必需）</span>
                  </div>
                </label>

                <div className="grid grid-cols-4 gap-4 pt-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">分块大小</label>
                    <input
                      type="number"
                      min={50}
                      max={4000}
                      step={32}
                      value={chunkSize}
                      onChange={(e) => {
                        const size = parseInt(e.target.value) || 512;
                        setChunkSize(size);
                        setChunkOverlap(prev => Math.min(prev, Math.max(0, size - 1)));
                      }}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">分块重叠</label>
                    <input
                      type="number"
                      min={0}
                      max={Math.max(0, chunkSize - 1)}
                      step={5}
                      value={chunkOverlap}
                      onChange={(e) => setChunkOverlap(parseInt(e.target.value) || 0)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">软阈值</label>
                    <input
                      type="number"
                      min={16}
                      max={4000}
                      step={32}
                      value={softMax}
                      onChange={(e) => setSoftMax(parseInt(e.target.value) || 384)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">分块策略</label>
                    <select
                      value={splitStrategy}
                      onChange={(e) => setSplitStrategy(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500"
                    >
                      {SPLIT_STRATEGIES.map(s => (
                        <option key={s.id} value={s.id}>{s.label}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="pt-4">
                <button
                  type="submit"
                  disabled={isIngesting || !selectedFile}
                  className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-3 rounded-xl font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
                >
                  {isIngesting ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      处理中...
                    </>
                  ) : (
                    <>
                      <Upload className="w-5 h-5" />
                      开始入库
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Stored Documents */}
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
            <h2 className="text-sm font-semibold text-slate-900">
              已入库文件 <span className="text-slate-400 font-normal">({documents.length})</span>
            </h2>
            <button
              type="button"
              onClick={() => void refreshDocuments()}
              disabled={docsLoading}
              className="p-1.5 text-slate-400 hover:text-slate-600 transition-colors disabled:opacity-50"
              title="刷新"
            >
              <RefreshCw className={cn('w-4 h-4', docsLoading && 'animate-spin')} />
            </button>
          </div>

          {documents.length === 0 ? (
            <p className="px-6 py-8 text-sm text-slate-500 text-center">
              {docsLoading ? '加载中...' : '暂无已入库文件'}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {documents.map((doc) => (
                <li key={doc.id} className="flex items-center gap-3 px-6 py-3 hover:bg-slate-50/50">
                  <File className="w-5 h-5 text-indigo-500 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-800 truncate">{doc.title || doc.id}</p>
                    <p className="text-xs text-slate-500 truncate">
                      {doc.chunks} 分块 · {doc.entities} 实体
                      {doc.created_at ? ` · ${new Date(doc.created_at).toLocaleString()}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteDocument(doc)}
                    disabled={deletingId === doc.id}
                    className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors disabled:opacity-50"
                    title="删除"
                  >
                    {deletingId === doc.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Results Area */}
        {result && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-3 text-emerald-800">
              <h3 className="text-lg font-semibold">入库完成</h3>
            </div>
            
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-white rounded-lg p-4 border border-emerald-100 shadow-sm">
                <div className="text-sm text-slate-500 mb-1">状态</div>
                <div className="font-medium text-slate-900 capitalize">{result.status}</div>
              </div>
              <div className="bg-white rounded-lg p-4 border border-emerald-100 shadow-sm">
                <div className="text-sm text-slate-500 mb-1">处理文档数</div>
                <div className="font-medium text-slate-900">{result.documents_processed}</div>
              </div>
            </div>

            {result.results && result.results.length > 0 && (
              <div className="mt-6">
                <h4 className="text-sm font-medium text-slate-900 mb-3">详细结果</h4>
                <div className="bg-white rounded-lg border border-emerald-100 overflow-hidden shadow-sm">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-4 py-3 font-medium">文档ID</th>
                        <th className="px-4 py-3 font-medium text-center">分块数</th>
                        <th className="px-4 py-3 font-medium text-center">实体数</th>
                        <th className="px-4 py-3 font-medium text-center">关系数</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {result.results.map((item, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/50">
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 max-w-[180px] truncate">{item.document_id}</td>
                          <td className="px-4 py-3 text-center text-slate-700">{item.chunks_created}</td>
                          <td className="px-4 py-3 text-center text-slate-700">{item.entities_extracted}</td>
                          <td className="px-4 py-3 text-center text-slate-700">{item.relationships_created}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {toast && (
        <SwipeToast
          open
          onClose={() => setToast(null)}
          title={toast.title}
          description={toast.description}
          icon={
            toast.kind === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            ) : (
              <AlertCircle className="w-5 h-5 text-rose-600" />
            )
          }
          fuseColor={toast.kind === 'success' ? '#22c55e' : '#ef4444'}
          background={toast.kind === 'success' ? '#f0fdf4' : '#fef2f2'}
          color={toast.kind === 'success' ? '#14532d' : '#991b1b'}
          dismissible
          duration={4000}
        />
      )}
    </div>
  );
}
