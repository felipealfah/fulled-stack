import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  aprovarProposta,
  descartarProposta,
  fetchPropostasPendentes,
  SWIPE_DOSSIE_URL,
  type SwipeProposta,
  type Veredito,
} from '../../lib/lowticket'
import { AnaliseView } from './AnaliseView'
import { Carregando, Erro, Vazio, VereditoBadge } from './comum'
import { asObj, msgErro, num, texto } from './util'

const chave = (p: SwipeProposta) => `${p.rodada}|${p.oferta_id}`

type ResultadoLote = { acao: 'aprovar' | 'descartar'; ok: string[]; falhas: { titulo: string; msg: string }[] }
type Lote = { acao: 'aprovar' | 'descartar'; motivo: string } | null

export function GateTab() {
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({
    queryKey: ['lt-propostas-pendentes'],
    queryFn: () => fetchPropostasPendentes(),
  })

  const [expandidos, setExpandidos] = useState<Set<string>>(new Set())
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set())
  const [vereditos, setVereditos] = useState<Record<string, Veredito>>({})
  const [comentarios, setComentarios] = useState<Record<string, string>>({})
  const [descartando, setDescartando] = useState<Record<string, string>>({})
  const [erros, setErros] = useState<Record<string, string>>({})
  const [lote, setLote] = useState<Lote>(null)
  const [loteBusy, setLoteBusy] = useState(false)
  const [resultadoLote, setResultadoLote] = useState<ResultadoLote | null>(null)

  const propostas = useMemo(() => data ?? [], [data])
  const rodadas = useMemo(() => {
    const m = new Map<string, SwipeProposta[]>()
    for (const p of propostas) m.set(p.rodada, [...(m.get(p.rodada) ?? []), p])
    return [...m.entries()]
  }, [propostas])

  function veredito(p: SwipeProposta): Veredito {
    return vereditos[chave(p)] ?? p.veredito_proposto
  }

  function setErro(k: string, msg: string | null) {
    setErros(prev => {
      const n = { ...prev }
      if (msg) n[k] = msg
      else delete n[k]
      return n
    })
  }

  function toggle(set: Set<string>, k: string): Set<string> {
    const n = new Set(set)
    if (n.has(k)) n.delete(k)
    else n.add(k)
    return n
  }

  function invalidarTudo() {
    for (const k of ['lt-propostas-pendentes', 'lt-propostas-decididas', 'lt-swipe-ofertas', 'lt-swipe-historico'])
      void qc.invalidateQueries({ queryKey: [k] })
  }

  const aprovar = useMutation({
    mutationFn: (p: SwipeProposta) =>
      aprovarProposta(p.rodada, p.oferta_id, veredito(p), comentarios[chave(p)]?.trim() || null),
    onSuccess: (_s, p) => {
      setErro(chave(p), null)
      invalidarTudo()
    },
    onError: (e, p) => setErro(chave(p), msgErro(e)),
  })

  const descartar = useMutation({
    mutationFn: (p: SwipeProposta) => descartarProposta(p.rodada, p.oferta_id, (descartando[chave(p)] ?? '').trim()),
    onSuccess: (_s, p) => {
      setErro(chave(p), null)
      invalidarTudo()
    },
    onError: (e, p) => setErro(chave(p), msgErro(e)),
  })

  function handleConfirmarDescarte(p: SwipeProposta) {
    if (!(descartando[chave(p)] ?? '').trim()) {
      setErro(chave(p), 'Informe o motivo do descarte.')
      return
    }
    descartar.mutate(p)
  }

  async function handleExecutarLote() {
    if (!lote) return
    const alvo = propostas.filter(p => selecionados.has(chave(p)))
    if (lote.acao === 'descartar' && !lote.motivo.trim()) return
    setLoteBusy(true)
    const feitos = new Set<string>()
    const ok: string[] = []
    const falhas: { titulo: string; msg: string }[] = []
    const tituloDe = (p: SwipeProposta) => texto(p.snapshot.titulo) || p.oferta_id
    for (const p of alvo) {
      try {
        if (lote.acao === 'aprovar') {
          await aprovarProposta(p.rodada, p.oferta_id, veredito(p), comentarios[chave(p)]?.trim() || null)
        } else {
          await descartarProposta(p.rodada, p.oferta_id, lote.motivo.trim())
        }
        feitos.add(chave(p))
        ok.push(tituloDe(p))
        setErro(chave(p), null)
      } catch (e) {
        falhas.push({ titulo: tituloDe(p), msg: msgErro(e) })
        setErro(chave(p), msgErro(e))
      }
    }
    setSelecionados(prev => new Set([...prev].filter(k => !feitos.has(k))))
    setLoteBusy(false)
    setLote(null)
    setResultadoLote({ acao: lote.acao, ok, falhas })
    invalidarTudo()
  }

  const painelLote = resultadoLote && (
    <div role="status" className="bg-gray-900 border border-gray-700 rounded-xl px-4 py-3 flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <h3 className="font-mono font-semibold text-gray-100 text-sm">
          Resultado do lote ({resultadoLote.acao === 'aprovar' ? 'aprovação' : 'descarte'})
        </h3>
        <span className="text-xs font-mono text-emerald-400">{resultadoLote.ok.length} ok</span>
        <span className="text-xs font-mono text-red-400">{resultadoLote.falhas.length} falha(s)</span>
        <button onClick={() => setResultadoLote(null)} className="ml-auto text-xs font-mono text-gray-500 hover:text-gray-300">
          Fechar
        </button>
      </div>
      {resultadoLote.ok.length > 0 && (
        <ul className="text-xs font-mono text-emerald-400 list-disc pl-5">
          {resultadoLote.ok.map(t => <li key={t}>{t}</li>)}
        </ul>
      )}
      {resultadoLote.falhas.length > 0 && (
        <ul className="text-xs font-mono text-red-400 list-disc pl-5">
          {resultadoLote.falhas.map(f => <li key={f.titulo}>{f.titulo}: {f.msg}</li>)}
        </ul>
      )}
    </div>
  )

  if (isLoading) return <Carregando />
  if (error) return <Erro>{msgErro(error)}</Erro>
  if (propostas.length === 0) {
    return (
      <div className="flex flex-col gap-4">
      {painelLote}
      <Vazio>
        Nenhuma proposta pendente. As propostas entram pelo agente <span className="text-gray-300">/analista-ofertas P0x</span>{' '}
        (ex.: <span className="text-gray-300">/analista-ofertas P04</span>), ao fim de cada garimpo.
      </Vazio>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      {painelLote}
      {selecionados.size > 0 && (
        <div className="sticky top-0 z-10 flex items-center gap-3 bg-gray-900 border border-gray-700 rounded-xl px-4 py-3">
          <span className="text-sm font-mono text-gray-300">{selecionados.size} selecionada(s)</span>
          <button
            onClick={() => setLote({ acao: 'aprovar', motivo: '' })}
            className="px-3 py-1.5 rounded-lg text-xs font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/20"
          >
            Aprovar selecionadas
          </button>
          <button
            onClick={() => setLote({ acao: 'descartar', motivo: '' })}
            className="px-3 py-1.5 rounded-lg text-xs font-mono bg-red-500/10 text-red-400 border border-red-500/30 hover:bg-red-500/20"
          >
            Descartar selecionadas
          </button>
          <button onClick={() => setSelecionados(new Set())} className="text-xs font-mono text-gray-500 hover:text-gray-300 ml-auto">
            Limpar seleção
          </button>
        </div>
      )}

      {rodadas.map(([rodada, itens]) => (
        <section key={rodada} className="flex flex-col gap-2">
          <div className="flex items-baseline gap-3">
            <h2 className="font-mono font-semibold text-gray-200">{rodada}</h2>
            <span className="text-xs font-mono text-gray-600">{itens.length} proposta(s)</span>
            {itens[0]?.relatorio && (
              <span className="text-xs font-mono text-gray-500">
                Relatório (arquivo local do Mac):{' '}
                <code className="text-gray-400 select-all">{itens[0].relatorio}</code>
              </span>
            )}
          </div>

          {itens.map(p => {
            const k = chave(p)
            const aberto = expandidos.has(k)
            const snap = p.snapshot
            const ads = num(snap.ads_ativos)
            const ocupado =
              (aprovar.isPending && aprovar.variables && chave(aprovar.variables) === k) ||
              (descartar.isPending && descartar.variables && chave(descartar.variables) === k)
            return (
              <article key={k} className="bg-gray-900 border border-gray-800 rounded-2xl p-4 flex flex-col gap-3">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    aria-label={`Selecionar ${texto(snap.titulo) || p.oferta_id}`}
                    checked={selecionados.has(k)}
                    onChange={() => setSelecionados(prev => toggle(prev, k))}
                    className="mt-1.5 accent-emerald-500"
                  />
                  <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-semibold text-gray-100">{texto(snap.titulo) || p.oferta_id}</h3>
                      <VereditoBadge veredito={p.veredito_proposto} />
                      <span className="text-xs font-mono text-gray-500">{p.persona}</span>
                      {p.celula && <span className="text-xs font-mono text-violet-400">{p.celula}</span>}
                    </div>
                    <div className="flex gap-4 text-xs font-mono text-gray-500 flex-wrap">
                      <span>idioma: <span className="text-gray-300">{texto(snap.idioma) || '—'}</span></span>
                      <span>nicho: <span className="text-gray-300">{texto(snap.nicho) || '—'}</span></span>
                      <span>anúncios ativos: <span className="text-gray-300">{ads ?? '—'}</span></span>
                    </div>
                    <p className="text-sm text-gray-400 leading-relaxed">{p.tese}</p>
                    <button
                      onClick={() => setExpandidos(prev => toggle(prev, k))}
                      className="self-start text-xs font-mono text-violet-400 hover:text-violet-300"
                    >
                      {aberto ? '▾ Ocultar análise' : '▸ Ver análise completa'}
                    </button>
                  </div>
                </div>

                {aberto && (
                  <div className="border-t border-gray-800 pt-3 flex flex-col gap-3">
                    <AnaliseView analise={asObj(p.analise) ?? {}} />
                    <div className="flex gap-4 text-xs font-mono">
                      <a
                        href={`${SWIPE_DOSSIE_URL}${p.oferta_id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-cyan-400 hover:text-cyan-300 underline"
                      >
                        Dossiê no SwipeOffers ↗
                      </a>
                    </div>
                  </div>
                )}

                <div className="border-t border-gray-800 pt-3 flex flex-col gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <label className="text-xs font-mono text-gray-500" htmlFor={`v-${k}`}>Veredito</label>
                    <select
                      id={`v-${k}`}
                      value={veredito(p)}
                      onChange={e => setVereditos(prev => ({ ...prev, [k]: e.target.value as Veredito }))}
                      className="bg-gray-950 border border-gray-700 rounded-lg px-2 py-1.5 text-xs font-mono text-gray-200"
                    >
                      <option value="MODELAR">MODELAR</option>
                      <option value="ACOMPANHAR">ACOMPANHAR</option>
                    </select>
                    <input
                      type="text"
                      aria-label="Comentário"
                      placeholder="Comentário (opcional)"
                      value={comentarios[k] ?? ''}
                      onChange={e => setComentarios(prev => ({ ...prev, [k]: e.target.value }))}
                      className="flex-1 min-w-[200px] bg-gray-950 border border-gray-700 rounded-lg px-3 py-1.5 text-xs text-gray-200 placeholder:text-gray-600"
                    />
                    <button
                      disabled={!!ocupado}
                      onClick={() => aprovar.mutate(p)}
                      className="px-3 py-1.5 rounded-lg text-xs font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/20 disabled:opacity-40"
                    >
                      Aprovar
                    </button>
                    <button
                      disabled={!!ocupado}
                      onClick={() => setDescartando(prev => (k in prev ? Object.fromEntries(Object.entries(prev).filter(([x]) => x !== k)) : { ...prev, [k]: '' }))}
                      className="px-3 py-1.5 rounded-lg text-xs font-mono bg-red-500/10 text-red-400 border border-red-500/30 hover:bg-red-500/20 disabled:opacity-40"
                    >
                      Descartar
                    </button>
                  </div>

                  {k in descartando && (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        aria-label="Motivo do descarte"
                        placeholder="Motivo do descarte (obrigatório)"
                        value={descartando[k]}
                        onChange={e => setDescartando(prev => ({ ...prev, [k]: e.target.value }))}
                        className="flex-1 bg-gray-950 border border-red-500/40 rounded-lg px-3 py-1.5 text-xs text-gray-200 placeholder:text-gray-600"
                      />
                      <button
                        disabled={!!ocupado}
                        onClick={() => handleConfirmarDescarte(p)}
                        className="px-3 py-1.5 rounded-lg text-xs font-mono bg-red-500/20 text-red-300 border border-red-500/40 hover:bg-red-500/30 disabled:opacity-40"
                      >
                        Confirmar descarte
                      </button>
                    </div>
                  )}

                  {erros[k] && <Erro>{erros[k]}</Erro>}
                </div>
              </article>
            )
          })}
        </section>
      ))}

      {lote && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-gray-900 border border-gray-700 rounded-2xl p-6 max-w-md w-full flex flex-col gap-4">
            <h3 className="font-mono font-semibold text-gray-100">
              {lote.acao === 'aprovar' ? 'Aprovar' : 'Descartar'} {selecionados.size} proposta(s)?
            </h3>
            <p className="text-sm text-gray-400">
              {lote.acao === 'aprovar'
                ? 'Cada item entra na Curadoria com o veredito e o comentário que estão no cartão dele.'
                : 'Os itens saem do Gate e nada vai para a Curadoria. O mesmo motivo vale para todos.'}
            </p>
            {lote.acao === 'descartar' && (
              <input
                type="text"
                aria-label="Motivo do descarte em lote"
                placeholder="Motivo (obrigatório)"
                value={lote.motivo}
                onChange={e => setLote({ ...lote, motivo: e.target.value })}
                className="bg-gray-950 border border-red-500/40 rounded-lg px-3 py-2 text-sm text-gray-200 placeholder:text-gray-600"
              />
            )}
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setLote(null)}
                disabled={loteBusy}
                className="px-3 py-1.5 rounded-lg text-xs font-mono text-gray-400 border border-gray-700 hover:bg-gray-800"
              >
                Cancelar
              </button>
              <button
                onClick={() => void handleExecutarLote()}
                disabled={loteBusy || (lote.acao === 'descartar' && !lote.motivo.trim())}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono border disabled:opacity-40 ${
                  lote.acao === 'aprovar'
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-red-500/20 text-red-300 border-red-500/40'
                }`}
              >
                {loteBusy ? 'Processando…' : 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
