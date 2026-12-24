import type { Json } from '../../lib/lowticket'
import { asObj, rotulo, texto } from './util'

const ORDEM = ['sinais', 'funil_provavel', 'quatro_perguntas', 'gap_persona', 'cross_language', 'riscos']

const ROTULOS_PERGUNTAS: Record<string, string> = {
  quiz_vsl: 'Quiz / VSL',
  '30d_20ads': '30 dias e 20 anúncios',
  idioma_alvo: 'Idioma-alvo',
  persona: 'Persona',
}

function Campo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-mono uppercase tracking-wider text-gray-500 mb-1">{titulo}</p>
      <div className="text-sm text-gray-300 leading-relaxed">{children}</div>
    </div>
  )
}

function Valor({ v }: { v: unknown }) {
  const o = asObj(v)
  if (o) {
    return (
      <ul className="flex flex-col gap-1">
        {Object.entries(o).map(([k, val]) => (
          <li key={k}>
            <span className="text-gray-500 font-mono text-xs">{ROTULOS_PERGUNTAS[k] ?? rotulo(k)}: </span>
            {texto(val)}
          </li>
        ))}
      </ul>
    )
  }
  if (Array.isArray(v)) {
    return (
      <ul className="list-disc pl-4">
        {v.map((item, i) => (
          <li key={i}>{texto(item)}</li>
        ))}
      </ul>
    )
  }
  return <>{texto(v)}</>
}

export function AnaliseView({ analise }: { analise: Json }) {
  const chaves = [
    ...ORDEM.filter(k => k in analise),
    ...Object.keys(analise).filter(k => !ORDEM.includes(k)),
  ]
  if (chaves.length === 0) return <p className="text-xs text-gray-600 font-mono">Sem análise registrada.</p>
  return (
    <div className="flex flex-col gap-3">
      {chaves.map(k => (
        <Campo key={k} titulo={rotulo(k)}>
          <Valor v={analise[k]} />
        </Campo>
      ))}
    </div>
  )
}
