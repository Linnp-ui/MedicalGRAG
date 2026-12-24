# 关键指标与优化记录

本文件记录 MedicalGraphRAG 的核心指标、优化前的基线、已做的优化及优化后的结果。
运行环境：Windows + Neo4j（本机 17687）、Python 3.14 虚拟环境；嵌入模型 API 在当前网络区域被限制（403），因此依赖嵌入的端到端 RAG 评估无法在本环境运行。

## 指标清单

| 指标 | 含义 | 来源 |
|------|------|------|
| 图谱检索请求成功率 | text2Cypher 生成的查询能被执行的比例 | `POST /api/v1/retrieval/graph` |
| 图谱检索非空率 | 检索请求能返回至少一条结果的比例 | `POST /api/v1/retrieval/graph` |
| DRIFT 意图路由准确率 | 查询意图分类（global/local/hybrid）是否正确 | `tests/test_drift_search.py` |
| 分块质量综合分 | 语义完整性、边界、密度、重叠利用率、长度稳定性、检索召回 | `src/evaluation/chunk_quality_metrics.py` |
| 后端测试通过率 | `pytest tests` 的通过比例 | `backend/tests` |
| 前端测试通过率 | `vitest run` 的通过比例 | `frontend/src/test` |
| P95 响应延迟 | 服务端处理耗时（阈值 3000ms） | uvicorn 访问日志 |
| 回答忠实度 / 答案相关性 | RAG 答案质量 | `src/evaluation/ragas_evaluator.py`（本环境无法运行） |

## 结果汇总

| 指标 | 优化前 | 优化后 |
|------|--------|--------|
| 图谱检索请求成功率 | 0%（实测请求返回 500 语法错误） | 100%（3/3） |
| 图谱检索非空率 | 0/3 | 3/3 |
| DRIFT 意图路由测试 | 15/18 | 18/18 |
| 分块质量综合分（7 种策略平均） | 0.742 | 0.776 |
| 分块质量综合分（hybrid） | 0.735 | 0.798 |
| 混排代码文档分块数 | 77（含大量 1 字符块） | 2 |
| 后端测试 | 测试套件无法收集（INTERNALERROR）；修复后可运行基线 567 通过 / 19 失败 | 571 通过 / 16 失败 / 4 跳过 |
| 前端测试 | 34/34（此前已完成） | 34/34 |
| P95 延迟（graph/data） | 未测量 | 约 25ms（服务端日志） |

## 已做的优化

1. **清理 LLM 生成的 Cypher**（`src/chains/cypher_gen.py`）
   LLM 常把查询包在 ```` ```cypher ```` 代码块中，原样执行会导致 Neo4j 语法错误。新增 `clean_cypher()`，两个生成入口都经过它。
2. **图谱检索空结果回退**（`src/api/routes.py`）
   生成的查询因关系类型/方向与实际数据不符而返回空时，回退到实体名匹配查询（`Entity.name` 与问题互相包含，附带最多 3 个分块 ID）。
3. **DRIFT 意图判定优先级**（`src/retrieval/drift_search.py`）
   总结/概述类问题优先判定为 global；数量/统计/排名类优先判定为 local。
4. **分块器**（`src/ingestion/text_splitter.py`）
   - `_split_large_text` 在窗口末尾回退到最近的句子边界，并避免重叠大于前进量导致的退化；
   - 到达文本末尾后立即结束，不再产生 1 字符递增的垃圾块；
   - 递归切分保留被 `split` 丢弃的分隔符，句子不再丢失句号。
5. **测试基础设施**
   - `tests/test_retrieval.py`、`tests/test_ingestion_scripts.py` 是手动脚本，导入时会执行检索/入库，导致整套 pytest 无法收集；现在只在直接运行时执行。
   - 新增 `tests/test_cypher_gen.py`（5 个用例）、图谱检索回退测试（2 个）、分块边界测试（1 个）。

## 复现方式

```powershell
# 后端测试
cd backend; ..\.venv-py314\Scripts\python.exe -m pytest tests -q

# 前端测试
cd frontend; npx tsc --noEmit; npx vitest run

# 图谱检索
Invoke-RestMethod -Method Post "http://localhost:8000/api/v1/retrieval/graph?query=高血压"
```

## 已知问题（未处理）

- `tests/test_graph_api.py` 中 16 个失败是历史遗留的测试与实现不一致（例如测试 mock 了 `search_nodes`，端点实际调用 `search_nodes_with_score`；期望宽松参数校验，而端点已有严格边界），不是产品缺陷。
- 嵌入模型 API 受区域限制，回答忠实度、答案相关性等指标无法在本环境评估。
- 分块质量评估器本身有局限（例如把 `【` 开头的块判为不完整、重叠时切分点重建不准确），因此分数只用于同一评估器下的相对比较。
