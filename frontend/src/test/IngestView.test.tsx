import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { IngestView } from '../components/IngestView'
import * as api from '../lib/api'

vi.mock('../lib/api', () => ({
  api: {
    listDocuments: vi.fn(),
    deleteDocument: vi.fn(),
  },
}))

vi.mock('../components/ui/SwipeToast', () => ({ default: () => null }))

const doc = {
  id: 'doc-1',
  title: '病历一.txt',
  created_at: 1700000000000,
  updated_at: 1700000000000,
  chunks: 3,
  entities: 8,
}

describe('IngestView 已入库文件管理', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
  })

  it('应列出已入库文件及其分块、实体数量', async () => {
    vi.mocked(api.api.listDocuments).mockResolvedValue([doc])

    render(<IngestView />)

    expect(await screen.findByText('病历一.txt')).toBeInTheDocument()
    expect(screen.getByText(/3 分块 · 8 实体/)).toBeInTheDocument()
  })

  it('无文件时显示空状态', async () => {
    vi.mocked(api.api.listDocuments).mockResolvedValue([])

    render(<IngestView />)

    expect(await screen.findByText('暂无已入库文件')).toBeInTheDocument()
  })

  it('确认后删除文件并刷新列表', async () => {
    vi.mocked(api.api.listDocuments)
      .mockResolvedValueOnce([doc])
      .mockResolvedValueOnce([])
    vi.mocked(api.api.deleteDocument).mockResolvedValue({
      document_id: 'doc-1',
      success: true,
      message: '文档删除成功',
    })

    render(<IngestView />)
    await screen.findByText('病历一.txt')

    await userEvent.click(screen.getByTitle('删除'))

    await waitFor(() => expect(api.api.deleteDocument).toHaveBeenCalledWith('doc-1'))
    await waitFor(() => expect(screen.queryByText('病历一.txt')).not.toBeInTheDocument())
    expect(window.confirm).toHaveBeenCalled()
  })

  it('取消确认时不删除', async () => {
    vi.mocked(window.confirm).mockReturnValue(false)
    vi.mocked(api.api.listDocuments).mockResolvedValue([doc])

    render(<IngestView />)
    await screen.findByText('病历一.txt')

    await userEvent.click(screen.getByTitle('删除'))

    expect(api.api.deleteDocument).not.toHaveBeenCalled()
  })
})
