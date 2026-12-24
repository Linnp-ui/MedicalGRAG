# MedicalGraph 面试知识库

> Runtime Agent 按需检索，不全部携带。

---

## 1. 项目概述

**项目名**: MedicalGraph — 医疗知识图谱问答系统  
**角色**: 技术负责人  
**周期**: 2026 Q1-Q2  
**仓库**: [github.com/medicalgraph/GRAPHRAG](https://github.com/medicalgraph/GRAPHRAG)

从通用知识图谱系统转型为专业医疗知识图谱问答平台。整合 FastAPI、Neo4j、LangChain/LangGraph、DashScope Qwen 等技术栈，实现医疗实体识别、关系抽取、知识融合、混合检索问答、图谱可视化等核心能力。

### 关键数据

| 指标 | 优化前 | 优化后 | 提升 |
|------|--------|--------|------|
| 意图识别准确率 | 75% | 87.5% | +12.5% |
| 平均响应时间 | 6.71s | 3.14s | 53% |
| 系统吞吐量 | 基线 | +113% | 2.13x |
| 错误率 | — | <1% | 稳定 |

---

## 2. 架构分层

```
Frontend (React 19 + TypeScript + Tailwind CSS 4 + Vis Network)
  │  ChatView  │  GraphView  │  IngestView  │
  └────────────┴─────────────┴──────────────┘
                     │
Backend (FastAPI)
  ┌─ API Routes (REST, Pydantic schemas)
  ├─ Middleware (Error, Timing, Concurrency, RateLimit, RequestID)
  ├─ Workflow (LangGraph: DRIFT Retrieval → Generate Answer)
  ├─ Retrieval (Vector + Graph + Hybrid + DRIFT Search)
  ├─ Ingestion (Loader → Chunker → NER → KG Builder → Embedder)
  ├─ Chains (QA, CypherGen, Medical Intent)
  └─ Core (Neo4j Client, Cache, Circuit Breaker, Metrics, Config)
                     │
          ┌──────────┴──────────┐
       Neo4j (图谱)         Vector DB (向量)
```

### 核心设计原则

- **分层隔离**: API → Workflow → Retrieval → Persistence，单向依赖
- **熔断降级**: LLM 调用超过 20 次失败则熔断 60s，期间返回缓存摘要
- **动态意图**: 查询时基于关键词/LangChain 分类器识别 10 种医疗意图，动态调整向量/图谱权重 α
- **双缓存**: LLCache + 查询缓存，装饰器统一接入
- **可观测**: Prometheus 指标 + 结构化日志 + 请求追踪

---

## 3. 技术选型与理由

| 技术 | 用途 | 选型理由 |
|------|------|----------|
| FastAPI | API 框架 | 类型安全(Pydantic)、异步支持、自动文档 |
| Neo4j | 图数据库 | 实体关系原生存储、Cypher 灵活查询、全文索引 |
| LangChain | LLM 集成 | 统一 LLM 调用接口、Prompt 管理 |
| LangGraph | 工作流编排 | 有状态图编排、易于扩展节点 |
| DashScope Qwen | LLM | 中文能力强、成本低于 GPT-4 |
| React 19 + TS | 前端 | 类型安全、并发模式支持 |
| Vis Network | 图谱可视化 | 交互式节点/边渲染，支持悬停/聚焦/缩放 |
| CrossEncoder | 重排序 | 精排提升检索结果相关性 |

### LLM 供应商迁移（OpenAI → DashScope）

- **原因**: 成本降低约 60%，中文医疗场景响应更稳定
- **兼容层**: 使用 `langchain-openai` 的 ChatOpenAI 类，仅替换 base_url 和 api_key
- **结果**: 零代码侵入切换，响应速度提升约 30%

---

## 4. 核心模块详解

### 4.1 知识融合引擎 (Knowledge Fusion Engine)

**文件**: `backend/src/ingestion/knowledge_fusion.py` (1804 行)

构成三模块：

1. **EntityDisambiguator** — 实体消歧
   - 同义词规则（ICD-10/UMLS 标准）："高血压"↔"HTN"↔"high blood pressure"
   - 缩写映射（"DM"→"糖尿病", "CHD"→"冠心病"）
   - 与 TerminologyService 集成实现 ICD-10 编码映射

2. **RelationAligner** — 关系对齐
   - 标准化关系类型到 `MedicalRelationshipType` 枚举
   - 过滤低置信度关系

3. **KnowledgeFusionEngine** — 融合引擎
   - 优先级策略：LLM > NER > 规则匹配
   - 冲突解决：保留最近时间戳或最高置信度
   - 增量更新：MERGE 语句避免重复

### 4.2 DRIFT 搜索 (动态检索策略)

**文件**: `backend/src/retrieval/drift_search.py` (532 行)

根据查询意图自动选择策略：

| 策略 | 触发条件 | Alpha | 数据源 |
|------|----------|-------|--------|
| Global | 总结/概述/对比类关键词 | 0.2 (偏图谱) | 社区摘要 |
| Local | 具体实体/症状/治疗类 | 0.7 (偏向量) | 实体邻居+摘要 |
| Hybrid | 边界/不明确情况 | 0.5 (均衡) | 向量+图谱融合 |

- **查询扩展**: 用同义词变体补充检索，最多 3 个变体，合并去重
- **重排序**: CrossEncoder 对融合结果精排
- **缓存**: `@cached` 装饰器，LRU + TTL

### 4.3 医疗意图识别

**文件**: `backend/src/chains/medical_intent.py` (557 行)

两层分类器：

1. **基于规则** (优先，~80% 命中)
   - 关键词匹配 + 优先级排序
   - 药物名 → Drug Query，症状+"怎么办" → Symptom Query
   - 以"我"开头 + 症状 → Diagnosis Assist

2. **LLM 兜底** (规则未命中时)
   - 使用 DashScope Qwen，few-shot prompt
   - 返回 JSON 格式 (intent, confidence, entities, slots)

10 种意图：symptom_query, disease_query, drug_query, treatment_query, diagnosis_assist, prevention_query, examination_query, health_advice, medical_knowledge, unknown

### 4.4 混合检索 (HybridRetriever)

**文件**: `backend/src/retrieval/hybrid.py` (323 行)

核心机制：
- **并行执行**: ThreadPoolExecutor 并行调用 vector + graph 检索
- **IntentAwareAlpha**: 根据意图动态调参（disease_query α=0.6, drug_interaction α=0.3）
- **结果融合**: chunk_id 去重，归一化评分加权合并
- **CrossEncoder 重排**: 用 cross-encoder/ms-marco-MiniLM-L-6-v2 精排 top_k

### 4.5 文档处理管道

**文件**: `backend/src/ingestion/pipeline.py`

- 支持格式: PDF, DOCX, TXT, CSV
- 切分策略: recursive + semantic hybrid
- 上下文增强 (Contextual Retrieval): 用 LLM 为每个 chunk 生成上下文摘要
- 延迟分块 (Late Chunking): 先编码全文再 pooling（Jina AI 方案，接口预留）
- 批量处理: ThreadPoolExecutor 并行，最大 4 线程

### 4.6 医疗 NER (实体识别)

**文件**: `backend/src/ingestion/medical_ner.py`

- 主模型: `bert-base-chinese-medical-ner` (约 388MB)
- 7 大实体类型: 疾病、症状、药物、检查、治疗、解剖部位、科室
- 降级策略: 模型不可用时回退到基于规则的关键词匹配（精度较低但始终可用）
- 自动下载: 首次启动自动从 HuggingFace / hf-mirror 下载

### 4.7 分层社区检测

**文件**: `backend/src/core/community_detector.py`, `leiden_detector.py`

- 算法: Leiden（替代 Louvain，社区检测质量提升 20-30%）
- 层级: 3 级分层（实体 → 社区 → 全局）
- 分辨率: 可配置 (默认 1.0)
- 社区摘要: LLM 自动为每个社区生成摘要

---

## 5. 熔断与降级

**文件**: `backend/src/core/circuit_breaker.py`

- **配置**: 20 次失败熔断 → 60s 恢复窗口 → 10 次半开成功则关闭
- **两个熔断器**: `llm_qa` (问答链), `llm_cypher` (Cypher 生成)
- **降级响应**: 尝试从缓存获取实体/文档片段返回简化答案
- **线程安全**: 使用 threading.Lock 保护状态

---

## 6. 缓存体系

| 缓存 | 后端 | TTL | 用途 |
|------|------|-----|------|
| LLM Cache | 内存/Redis | 7 天 | 降低 LLM API 调用成本 40% |
| 查询缓存 | 内存 LRU | 1 小时 | 加速重复查询 |
| Schema 缓存 | 内存 | 5 分钟 | 减少 Neo4j db.labels() 查询 |
| 图谱数据缓存 | 内存 LRU | 5 分钟 | 图谱可视化数据 |

- **装饰器统一接入**: `@cached(get_query_cache)` 一行开启
- **标签失效**: 摄入新数据后按实体类型标签批量失效

---

## 7. API 端点

| 端点 | 方法 | 说明 |
|------|------|------|
| `/api/v1/health` | GET | 健康检查 |
| `/api/v1/query` | POST | 问答接口 |
| `/api/v1/search` | POST | 搜索接口 |
| `/api/v1/ingest/upload` | POST | 文档上传+实体提取+嵌入 |
| `/api/v1/graph/data` | GET | 图谱节点/边/统计数据 |
| `/api/v1/graph/search` | GET | 节点搜索 (全文→属性回退) |
| `/api/v1/graph/node/{id}` | GET | 节点详情+邻居 |
| `/api/v1/graph/node/{id}/neighbors` | GET | 邻居展开 (depth/type) |
| `/api/v1/schema` | GET | 数据库 Schema |
| `/api/v1/metrics` | GET | 运行时指标 |
| `/api/v1/metrics/prometheus` | GET | Prometheus 格式指标 |
| `/api/v1/community/stats` | GET | 社区统计 |
| `/api/v1/community/level/{level}` | GET | 指定层级社区 |
| `/api/v1/cache/stats` | GET | 缓存统计 |

---

## 8. 性能优化历程

### 8.1 响应时间优化 (6.71s → 3.14s)

| 优化手段 | 效果 |
|----------|------|
| 并行向量+图谱检索 | 串行→并行，节省约 40% 检索时间 |
| LLM 缓存 | 重复查询命中缓存，减少 40% LLM 调用 |
| 动态 Alpha | 减少不必要的双通道检索 |
| CrossEncoder 重排仅 top_k | 避免全量重排 |
| Neo4j 连接池 (200) | 减少连接建立开销 |
| 查询超时控制 (30s) | 防止慢查询阻塞 |
| Uvicorn workers=4 + uvloop | 充分利用多核 |

### 8.2 意图识别优化 (75% → 87.5%)

| 优化手段 | 效果 |
|----------|------|
| 规则优先→LLM 兜底 | 80% 请求 O(1) 完成 |
| 优先级排序 | 消除意图歧义 |
| 集成 MedicalNER | 实体信息辅助分类 |
| ICD-10/UMLS 编码映射 | 标准化的同义词覆盖 |

---

## 9. 关键架构决策与权衡

### 为什么用 LangGraph 而不是直接写 Python 逻辑？

LangGraph 提供有状态图编排，抽象了节点间的数据传递和条件路由。当需要添加新检索策略（如未来加 web search node）或并行执行多个 agent 时，只需添加节点和边，不需要改主流程。但引入了对 langgraph 包的依赖和版本升级风险。

### 为什么用 Neo4j 向量索引而不是专用向量数据库？

Neo4j 5.x 原生支持向量索引，技术上对于百万级以下实体足够用。省去了维护 Milvus/Pinecone 额外基础设施的成本。缺点是向量搜索性能不如专用 DB（特别是 >100 万级别），且升级 Neo4j 版本可能带来向量 API 变动。

### 规则 vs LLM 意图分类的取舍？

规则优先 (O(1)，~80% 覆盖)，LLM 兜底 (O(LLM)，~20% 覆盖)。规则优势是零延迟、零成本、可调试。LLM 优势是泛化能力强。核心原则：高频路径尽量不走 LLM。

---

## 10. 面试高频 Q&A

### Q: 这个项目最大的技术挑战是什么？

医疗实体消歧。同一个实体有多种表述（"高血压"、"HTN"、"high blood pressure"、"原发性高血压"），如果直接作为不同节点存入 Neo4j，会导致图谱碎片化，检索召回率低。解决方案是构建基于 ICD-10/UMLS 标准的同义词映射表，在知识融合阶段做实体对齐，相同标准化名称的实体合并为同一节点。

### Q: 为什么从 OpenAI 迁移到 DashScope，迁移过程遇到什么问题？

成本原因，DashScope 的 Qwen 系列在中文场景下成本约为 GPT-4 的 40%。迁移过程比预期简单：因为 langchain-openai 的 ChatOpenAI 类兼容 OpenAI API 格式，只需改 base_url 和 api_key。唯一坑点是 DashScope 的 streaming 接口响应格式与 OpenAI 略有差异，需要做兼容处理。

### Q: 混合检索的 alpha 参数怎么调的？

我们设计了 IntentAwareAlpha 机制：先用意图分类器识别查询意图（10 种），每种意图绑定预设 alpha 值。比如 disease_query 偏图谱 (α=0.6)，symptom_query 偏向量 (α=0.7)，drug_interaction 偏图谱 (α=0.3)。这个映射表通过实验迭代确定，评估指标是 NDCG@5。

### Q: 系统在高并发下表现如何？瓶颈在哪？

目前的瓶颈在 LLM API 调用（Qwen 接口延迟约 1-3s）。解决方案：1) 熔断器 — 连续 20 次失败后自动降级 60s；2) LLM 缓存 — 重复查询直接命中；3) 异步工作流 — async/await 非阻塞调用。Neo4j 连接池配置 200，当前峰值 100 并发未见瓶颈。

### Q: 前端图谱可视化实现方案？大数据量性能如何？

使用 vis-network (vis.js)，支持 WebGL 渲染。对 <1000 节点的图谱交互流畅。大图谱 (>5000 节点) 做了懒加载：初始只加载高 degree 节点，用户右键展开时增量加载邻居。悬停高亮使用了自定义 highlight 事件处理，避免全量重绘。

### Q: 测试覆盖率和质量如何？

后端 31 个 pytest 测试，前端 27 个 Vitest 测试。覆盖了 API 端点、边界输入验证（非法 node_id、标签注入）、并发请求、缓存逻辑。不足：缺少 Neo4j/LLM 故障注入测试和生产级压力测试。

---
