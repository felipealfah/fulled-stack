import type { Json } from '../../lib/lowticket'

export function fmtData(iso: string | null | undefined): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' })
}

/** Extrai mensagem legível de erro do PostgREST/axios/Error. */
export function msgErro(e: unknown): string {
  if (typeof e === 'object' && e !== null) {
    const o = e as {
      message?: unknown
      response?: { status?: number; data?: { detail?: unknown } }
    }
    const detail = o.response?.data?.detail
    if (typeof detail === 'string') return detail
    if (o.response?.status === 409) return 'A quantidade digitada não bate com a contagem atual.'
    if (o.response?.status === 503) return 'Limpeza indisponível: a API não está configurada para o Supabase do LowTicket.'
    if (typeof o.message === 'string') return o.message
  }
  return 'Erro inesperado'
}

export function texto(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  return JSON.stringify(v)
}

export function num(v: unknown): number | null {
  return typeof v === 'number' ? v : null
}

export function asObj(v: unknown): Json | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Json) : null
}

export function rotulo(chave: string): string {
  const s = chave.replace(/_/g, ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}
