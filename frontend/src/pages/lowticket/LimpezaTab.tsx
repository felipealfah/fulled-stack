import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  executarLimpeza,
  fetchLimpezaContagens,
  fetchLimpezaExport,
  type AlvoLimpeza,
  type LimpezaResultado,
} from '../../lib/lowticket'
import { Carregando, Erro } from './comum'
import { msgErro } from './util'

const ALVOS: { alvo: AlvoLimpeza; titulo: string; desc: string }[] = [
  { alvo: 'legado_ofertas', titulo: 'Legado: ofertas', desc: 'Ofertas da mineração Meta e suas observações diárias.' },
  { alvo: 'legado_rastros', titulo: 'Legado: rastros', desc: 'Rastros de busca da mineração Meta.' },
  { alvo: 'legado_blocklist', titulo: 'Legado: blocklist', desc: 'Anunciantes bloqueados na mineração Meta.' },
  { alvo: 'legado_anuncios', titulo: 'Legado: anúncios', desc: 'Anúncios coletados da Ad Library.' },
  { alvo: 'propostas_decididas', titulo: 'Propostas decididas', desc: 'Propostas aprovadas ou descartadas há mais de N dias. Pendentes nunca são apagadas.' },
  { alvo: 'curadoria_descartadas', titulo: 'Curadoria descartada', desc: 'Ofertas descartadas da curadoria, com o histórico de anúncios delas.' },
]

function baixarBlob(nome: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  a.click()
  URL.revokeObjectURL(url)
}

function CardAlvo({ alvo, titulo, desc, contagem, dias }: { alvo: AlvoLimpeza; titulo: string; desc: string; contagem: number; dias: number }) {
  const qc = useQueryClient()
  const [backupBaixado, setBackupBaixado] = useState(false)
  const [digitado, setDigitado] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [resultado, setResultado] = useState<LimpezaResultado | null>(null)
  const usaDias = alvo === 'propostas_decididas'

  const baixar = useMutation({
    mutationFn: () => fetchLimpezaExport(alvo, dias),
    onSuccess: blob => {
      baixarBlob(`lowticket-${alvo}-${new Date().toISOString().slice(0, 10)}.json`, blob)
      setBackupBaixado(true)
      setErro(null)
    },
    onError: e => setErro(msgErro(e)),
  })

  const apagar = useMutation({
    mutationFn: () => executarLimpeza(alvo, Number(digitado), usaDias ? dias : undefined),
    onSuccess: r => {
      setResultado(r)
      setErro(null)
      setDigitado('')
      setBackupBaixado(false)
      void qc.invalidateQueries({ queryKey: ['lt-limpeza-contagens'] })
      for (const k of ['lt-propostas-decididas', 'lt-propostas-pendentes', 'lt-swipe-ofertas', 'lt-swipe-historico'])
        void qc.invalidateQueries({ queryKey: [k] })
    },
    onError: e => setErro(msgErro(e)),
  })

  const confere = digitado.trim() !== '' && Number(digitado) === contagem

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-2xl p-4 flex flex-col gap-3">
      <div>
        <div className="flex items-baseline justify-between">
          <h3 className="font-mono font-semibold text-gray-100">{titulo}</h3>
          <span className="font-mono font-bold text-xl text-amber-400">{contagem}</span>
        </div>
        <p className="text-xs text-gray-500 mt-1">{desc}</p>
      </div>

      <div className="flex flex-col gap-2">
        <button
          disabled={contagem === 0 || baixar.isPending}
          onClick={() => baixar.mutate()}
          className="self-start px-3 py-1.5 rounded-lg text-xs font-mono bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 hover:bg-cyan-500/20 disabled:opacity-40"
        >
          {baixar.isPending ? 'Baixando…' : backupBaixado ? '1. Backup baixado ✓' : '1. Baixar backup'}
        </button>
        <div className="flex gap-2 items-center">
          <input
            type="text"
            inputMode="numeric"
            aria-label={`Digite a quantidade (${contagem})`}
            placeholder={`digite a quantidade (${contagem})`}
            disabled={!backupBaixado}
            value={digitado}
            onChange={e => setDigitado(e.target.value)}
            className="flex-1 bg-gray-950 border border-gray-700 rounded-lg px-3 py-1.5 text-xs font-mono text-gray-200 placeholder:text-gray-600 disabled:opacity-40"
          />
          <button
            disabled={!backupBaixado || !confere || apagar.isPending}
            onClick={() => apagar.mutate()}
            className="px-3 py-1.5 rounded-lg text-xs font-mono bg-red-500/10 text-red-400 border border-red-500/30 hover:bg-red-500/20 disabled:opacity-40"
          >
            {apagar.isPending ? 'Apagando…' : '2. Apagar'}
          </button>
        </div>
      </div>

      {erro && <Erro>{erro}</Erro>}
      {resultado && (
        <p className="text-xs font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2">
          {resultado.apagadas} linha(s) apagada(s). Backup em disco na VPS:{' '}
          <code className="select-all text-emerald-300">{resultado.backup}</code>
        </p>
      )}
    </div>
  )
}

export function LimpezaTab() {
  const [diasTxt, setDiasTxt] = useState('30')
  const diasNum = Number(diasTxt)
  const diasOk = diasTxt.trim() !== '' && Number.isInteger(diasNum) && diasNum >= 1
  const [dias, setDias] = useState(30)
  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ['lt-limpeza-contagens', dias],
    queryFn: () => fetchLimpezaContagens(dias),
  })

  function handleDias(v: string) {
    setDiasTxt(v)
    const n = Number(v)
    if (v.trim() !== '' && Number.isInteger(n) && n >= 1) setDias(n)
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs font-mono text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
        A exclusão é definitiva. O backup (JSON baixado agora e cópia gravada na VPS antes do DELETE) é a única volta.
      </p>
      <div className="flex items-center gap-2 text-xs font-mono text-gray-400">
        <label htmlFor="lt-dias">Propostas decididas há mais de</label>
        <input
          id="lt-dias"
          type="number"
          min={1}
          step={1}
          value={diasTxt}
          onChange={e => handleDias(e.target.value)}
          aria-invalid={!diasOk}
          className="w-20 bg-gray-900 border border-gray-700 rounded-lg px-2 py-1 text-gray-200"
        />
        <span>dias</span>
        {!diasOk && <span className="text-red-400">Informe um número inteiro maior ou igual a 1.</span>}
      </div>
      {isLoading ? (
        <Carregando />
      ) : error ? (
        <Erro>{msgErro(error)}</Erro>
      ) : (
        <div className={`grid gap-4 md:grid-cols-2 xl:grid-cols-3 ${isFetching || !diasOk ? 'opacity-60 pointer-events-none' : ''}`}>
          {ALVOS.map(a => (
            <CardAlvo key={`${a.alvo}-${a.alvo === 'propostas_decididas' ? dias : ''}`} {...a} contagem={data?.[a.alvo] ?? 0} dias={dias} />
          ))}
        </div>
      )}
    </div>
  )
}
