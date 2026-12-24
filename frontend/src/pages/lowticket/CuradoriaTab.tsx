import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  fetchAdsHistorico,
  fetchSwipeOfertas,
  mudarStatusCuradoria,
  SWIPE_DOSSIE_URL,
  TRANSICOES_CURADORIA,
  type CuradoriaStatus,
  type SwipeOferta,
} from '../../lib/lowticket'
import { Carregando, Erro, Minigrafico, Vazio } from './comum'
import { msgErro } from './util'

const STATUS_CLS: Record<CuradoriaStatus, string> = {
  novo: 'bg-gray-600/20 text-gray-400 border-gray-600/30',
  alerta: 'bg-amber-500/20 text-amber-400 border-amber-500/40',
  candidata: 'bg-violet-500/10 text-violet-400 border-violet-500/30',
  monitorando: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30',
  modelar: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
  descartada: 'bg-gray-700/20 text-gray-500 border-gray-700/30',
}

function LinhaOferta({ o, serie }: { o: SwipeOferta; serie: number[] }) {
  const qc = useQueryClient()
  const [destino, setDestino] = useState<CuradoriaStatus | ''>('')
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const transicoes = TRANSICOES_CURADORIA[o.status] ?? []

  const mudar = useMutation({
    mutationFn: (s: CuradoriaStatus) => mudarStatusCuradoria(o.id, s, s === 'descartada' ? motivo.trim() : null),
    onSuccess: () => {
      setErro(null)
      setDestino('')
      setMotivo('')
      void qc.invalidateQueries({ queryKey: ['lt-swipe-ofertas'] })
      void qc.invalidateQueries({ queryKey: ['lt-swipe-historico'] })
    },
    onError: e => setErro(msgErro(e)),
  })

  function handleAplicar() {
    if (!destino) return
    if (destino === 'descartada' && !motivo.trim()) {
      setErro('Informe o motivo do descarte.')
      return
    }
    mudar.mutate(destino)
  }

  const var7 = o.ads_var_7d
  return (
    <tr className="border-t border-gray-800 align-top">
      <td className="px-3 py-2.5 max-w-[260px]">
        <a href={`${SWIPE_DOSSIE_URL}${o.id}`} target="_blank" rel="noreferrer" className="text-gray-100 hover:text-cyan-300">
          {o.titulo}
        </a>
        {o.observacoes && <p className="text-[11px] text-gray-600 mt-0.5 line-clamp-2">{o.observacoes}</p>}
      </td>
      <td className="px-3 py-2.5 font-mono text-xs text-gray-300">{o.persona ?? '—'}</td>
      <td className="px-3 py-2.5 font-mono text-xs text-violet-400">{o.celula ?? '—'}</td>
      <td className="px-3 py-2.5">
        <span className={`px-2 py-0.5 rounded-full text-xs font-mono border ${STATUS_CLS[o.status]}`}>{o.status}</span>
      </td>
      <td className="px-3 py-2.5 font-mono text-xs text-gray-300 text-right">{o.ads_ativos ?? '—'}</td>
      <td
        className={`px-3 py-2.5 font-mono text-xs text-right ${
          var7 === null ? 'text-gray-600' : var7 > 0 ? 'text-emerald-400' : var7 < 0 ? 'text-red-400' : 'text-gray-400'
        }`}
      >
        {var7 === null ? '—' : `${var7 > 0 ? '+' : ''}${var7}`}
      </td>
      <td className="px-3 py-2.5"><Minigrafico valores={serie} /></td>
      <td className="px-3 py-2.5 min-w-[220px]">
        {transicoes.length === 0 ? (
          <span className="text-xs font-mono text-gray-700">—</span>
        ) : (
          <div className="flex flex-col gap-1.5">
            <div className="flex gap-1.5">
              <select
                aria-label="Novo status"
                value={destino}
                onChange={e => setDestino(e.target.value as CuradoriaStatus | '')}
                className="bg-gray-950 border border-gray-700 rounded-lg px-2 py-1 text-xs font-mono text-gray-200"
              >
                <option value="">Mudar para…</option>
                {transicoes.map(t => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
              <button
                disabled={!destino || mudar.isPending}
                onClick={handleAplicar}
                className={`px-2 py-1 rounded-lg text-xs font-mono border disabled:opacity-40 ${
                  destino === 'descartada'
                    ? 'bg-red-500/10 text-red-400 border-red-500/30'
                    : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                }`}
              >
                Aplicar
              </button>
            </div>
            {destino === 'descartada' && (
              <input
                type="text"
                aria-label="Motivo do descarte"
                placeholder="Motivo (obrigatório)"
                value={motivo}
                onChange={e => setMotivo(e.target.value)}
                className="bg-gray-950 border border-red-500/40 rounded-lg px-2 py-1 text-xs text-gray-200 placeholder:text-gray-600"
              />
            )}
            {erro && <Erro>{erro}</Erro>}
          </div>
        )}
      </td>
    </tr>
  )
}

export function CuradoriaTab() {
  const ofertas = useQuery({ queryKey: ['lt-swipe-ofertas'], queryFn: () => fetchSwipeOfertas() })
  const historico = useQuery({ queryKey: ['lt-swipe-historico'], queryFn: () => fetchAdsHistorico() })
  const [persona, setPersona] = useState('')
  const [status, setStatus] = useState('')

  const lista = useMemo(() => ofertas.data ?? [], [ofertas.data])
  const personas = useMemo(() => [...new Set(lista.map(o => o.persona).filter((p): p is string => !!p))].sort(), [lista])
  const filtradas = useMemo(
    () => lista.filter(o => (!persona || o.persona === persona) && (!status || o.status === status)),
    [lista, persona, status]
  )

  if (ofertas.isLoading) return <Carregando />
  if (ofertas.error) return <Erro>{msgErro(ofertas.error)}</Erro>

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2 items-center">
        <select
          aria-label="Filtrar por persona"
          value={persona}
          onChange={e => setPersona(e.target.value)}
          className="bg-gray-900 border border-gray-700 rounded-lg px-2 py-1.5 text-xs font-mono text-gray-200"
        >
          <option value="">Todas as personas</option>
          {personas.map(p => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
        <select
          aria-label="Filtrar por status"
          value={status}
          onChange={e => setStatus(e.target.value)}
          className="bg-gray-900 border border-gray-700 rounded-lg px-2 py-1.5 text-xs font-mono text-gray-200"
        >
          <option value="">Todos os status</option>
          {(Object.keys(STATUS_CLS) as CuradoriaStatus[]).map(s => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <span className="text-xs font-mono text-gray-600">{filtradas.length} oferta(s)</span>
      </div>
      {historico.error && <Erro>Série de anúncios indisponível: {msgErro(historico.error)}</Erro>}

      {filtradas.length === 0 ? (
        <Vazio>Curadoria vazia. As ofertas entram aqui quando o Board aprova uma proposta na aba Gate.</Vazio>
      ) : (
        <div className="bg-gray-900 border border-gray-800 rounded-2xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] font-mono uppercase tracking-wider text-gray-500">
                <th className="px-3 py-2">Título</th>
                <th className="px-3 py-2">Persona</th>
                <th className="px-3 py-2">Célula</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Anúncios</th>
                <th className="px-3 py-2 text-right">Var 7d</th>
                <th className="px-3 py-2">Série</th>
                <th className="px-3 py-2">Ação</th>
              </tr>
            </thead>
            <tbody>
              {filtradas.map(o => (
                <LinhaOferta key={o.id} o={o} serie={(historico.data?.[o.id] ?? []).map(p => p.ads_ativos)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
