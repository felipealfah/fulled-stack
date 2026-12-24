import type { Veredito } from '../../lib/lowticket'

export function VereditoBadge({ veredito }: { veredito: Veredito | null }) {
  if (!veredito) return <span className="text-gray-600 font-mono text-xs">—</span>
  const cls =
    veredito === 'MODELAR'
      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
      : 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
  return <span className={`px-2 py-0.5 rounded-full text-xs font-mono ${cls}`}>{veredito}</span>
}

export function Erro({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="text-xs font-mono text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
      {children}
    </p>
  )
}

export function Vazio({ children }: { children: React.ReactNode }) {
  return (
    <div className="border border-dashed border-gray-800 rounded-2xl px-6 py-12 text-center text-sm text-gray-500 font-mono">
      {children}
    </div>
  )
}

export function Carregando() {
  return <p className="text-sm font-mono text-gray-600">Carregando…</p>
}

/** Minigráfico SVG simples da série de anúncios ativos. */
export function Minigrafico({ valores }: { valores: number[] }) {
  if (valores.length < 2) return <span className="text-gray-700 font-mono text-xs">—</span>
  const w = 80
  const h = 24
  const min = Math.min(...valores)
  const max = Math.max(...valores)
  const span = max - min || 1
  const pts = valores
    .map((v, i) => `${((i / (valores.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - min) / span) * (h - 4)).toFixed(1)}`)
    .join(' ')
  const subiu = valores[valores.length - 1] >= valores[0]
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label="série de anúncios ativos">
      <polyline fill="none" stroke={subiu ? '#34D399' : '#F87171'} strokeWidth="1.5" points={pts} />
    </svg>
  )
}
