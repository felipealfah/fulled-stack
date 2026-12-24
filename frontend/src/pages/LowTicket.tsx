import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchPropostasPendentes, fetchSwipeOfertas, fetchPropostasDecididas } from '../lib/lowticket'
import { GateTab } from './lowticket/GateTab'
import { CuradoriaTab } from './lowticket/CuradoriaTab'
import { DecididasTab } from './lowticket/DecididasTab'
import { LimpezaTab } from './lowticket/LimpezaTab'

type Aba = 'gate' | 'curadoria' | 'decididas' | 'limpeza'

const TABS: { key: Aba; label: string }[] = [
  { key: 'gate', label: 'Gate' },
  { key: 'curadoria', label: 'Curadoria' },
  { key: 'decididas', label: 'Decididas' },
  { key: 'limpeza', label: 'Limpeza' },
]

export function LowTicket() {
  const [aba, setAba] = useState<Aba>('gate')

  const pendentes = useQuery({ queryKey: ['lt-propostas-pendentes'], queryFn: () => fetchPropostasPendentes() })
  const ofertas = useQuery({ queryKey: ['lt-swipe-ofertas'], queryFn: () => fetchSwipeOfertas() })
  const decididas = useQuery({ queryKey: ['lt-propostas-decididas'], queryFn: () => fetchPropostasDecididas() })

  const contagens: Partial<Record<Aba, number | undefined>> = {
    gate: pendentes.data?.length,
    curadoria: ofertas.data?.length,
    decididas: decididas.data?.length,
  }

  return (
    <div className="min-h-screen bg-gray-950">
      <header className="border-b border-gray-800 px-6 py-5 bg-gray-900/40">
        <div className="max-w-7xl mx-auto">
          <div className="flex items-baseline gap-3 mb-1">
            <h1 className="font-mono font-semibold tracking-tight text-gray-100">Curadoria de Ofertas</h1>
            <span className="text-xs font-mono text-gray-600">LowTicket · SwipeOffers</span>
          </div>
          <p className="text-xs text-gray-600 font-mono">
            Propostas por rodada, curadoria aprovada e limpeza com backup
          </p>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-6 flex flex-col gap-4">
        <div className="flex gap-1 border-b border-gray-800 -mx-1 px-1" role="tablist">
          {TABS.map(t => (
            <button
              key={t.key}
              role="tab"
              aria-selected={aba === t.key}
              onClick={() => setAba(t.key)}
              className={`px-4 py-2.5 text-sm font-mono transition-colors rounded-t-lg -mb-px border-b-2 ${
                aba === t.key
                  ? 'text-cyan-400 border-cyan-400 bg-cyan-500/5'
                  : 'text-gray-500 border-transparent hover:text-gray-300 hover:border-gray-700'
              }`}
            >
              {t.label}
              {contagens[t.key] !== undefined && (
                <span className="ml-2 text-xs text-gray-600">{contagens[t.key]}</span>
              )}
            </button>
          ))}
        </div>

        {aba === 'gate' && <GateTab />}
        {aba === 'curadoria' && <CuradoriaTab />}
        {aba === 'decididas' && <DecididasTab />}
        {aba === 'limpeza' && <LimpezaTab />}
      </main>
    </div>
  )
}
