import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { GraphCanvas } from '../components/graph/GraphCanvas'

const nodes = [
  { id: 'disease-1', label: 'Disease', properties: { name: '疾病A' }, degree: 2 },
  { id: 'symptom-1', label: 'Symptom', properties: { name: '症状B' }, degree: 2 },
  { id: 'drug-1', label: 'Drug', properties: { name: '药物C' }, degree: 1 },
]

const edges = [
  { id: 'edge-1', from: 'disease-1', to: 'symptom-1', type: 'HAS_SYMPTOM' },
  { id: 'edge-2', from: 'symptom-1', to: 'drug-1', type: 'TREATED_BY' },
]

afterEach(() => {
  cleanup()
})

describe('GraphCanvas', () => {
  it('renders a canvas surface', () => {
    const { container } = render(<GraphCanvas nodes={nodes} edges={edges} />)

    expect(container.querySelector('canvas')).toBeInTheDocument()
  })

  it('keeps the context menu hidden on a plain click', () => {
    const { container } = render(<GraphCanvas nodes={nodes} edges={edges} />)

    fireEvent.click(container.querySelector('canvas') as Element)

    expect(document.body.textContent).not.toContain('展示相关联系')
  })

  it('accepts highlight and center updates without crashing', () => {
    const { container, rerender } = render(<GraphCanvas nodes={nodes} edges={edges} />)

    rerender(<GraphCanvas nodes={nodes} edges={edges} highlightedNodes={new Set(['disease-1'])} />)
    rerender(
      <GraphCanvas
        nodes={nodes}
        edges={edges}
        highlightedNodes={new Set(['disease-1'])}
        centerNodeId="disease-1"
      />
    )

    expect(container.querySelector('canvas')).toBeInTheDocument()
  })
})
