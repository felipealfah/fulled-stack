import { createClient } from '@supabase/supabase-js'
import { api } from './api'

// ── Supabase client (projeto LowTicket — separado do Supabase CRM) ──────────
const SUPABASE_URL = import.meta.env.VITE_LOWTICKET_SUPABASE_URL as string
const SUPABASE_PB_KEY = import.meta.env.VITE_LOWTICKET_SUPABASE_PB_KEY as string

export const supabaseLT = createClient(SUPABASE_URL, SUPABASE_PB_KEY)

// ── Tipos ─────────────────────────────────────────────────────────────────────

export type Veredito = 'MODELAR' | 'ACOMPANHAR'
export type PropostaStatus = 'pendente' | 'aprovada' | 'descartada'
export type CuradoriaStatus =
  | 'novo'
  | 'alerta'
  | 'candidata'
  | 'monitorando'
  | 'modelar'
  | 'descartada'

export type Json = Record<string, unknown>

export interface SwipeProposta {
  rodada: string
  oferta_id: string
  persona: string
  celula: string | null
  veredito_proposto: Veredito
  veredito_final: Veredito | null
  tese: string
  analise: Json
  snapshot: Json
  relatorio: string | null
  status: PropostaStatus
  comentario: string | null
  motivo_descarte: string | null
  decidido_em: string | null
  criado_em: string
}

export interface SwipeOferta {
  id: string
  titulo: string
  nicho: string | null
  idioma: string | null
  persona: string | null
  celula: string | null
  tese: string | null
  status: CuradoriaStatus
  ads_ativos: number | null
  ads_var_7d: number | null
  observacoes: string | null
  decidido_em: string | null
}

export interface SwipeAdsPonto {
  oferta_id: string
  data: string
  ads_ativos: number
}

export const SWIPE_DOSSIE_URL = 'https://www.swipeoffers.com.br/swipe-files/'

/** Transições válidas da Curadoria (spec: regras de domínio). */
export const TRANSICOES_CURADORIA: Partial<Record<CuradoriaStatus, CuradoriaStatus[]>> = {
  monitorando: ['modelar', 'descartada'],
  modelar: ['descartada'],
  descartada: ['monitorando'],
}

// ── Leituras ──────────────────────────────────────────────────────────────────

export async function fetchPropostasPendentes(): Promise<SwipeProposta[]> {
  const { data, error } = await supabaseLT
    .from('swipe_propostas')
    .select('*')
    .eq('status', 'pendente')
    .order('rodada', { ascending: false })
    .order('criado_em', { ascending: true })
  if (error) throw error
  return (data ?? []) as SwipeProposta[]
}

export async function fetchPropostasDecididas(): Promise<SwipeProposta[]> {
  const { data, error } = await supabaseLT
    .from('swipe_propostas')
    .select('*')
    .in('status', ['aprovada', 'descartada'])
    .order('decidido_em', { ascending: false, nullsFirst: false })
  if (error) throw error
  return (data ?? []) as SwipeProposta[]
}

export async function fetchSwipeOfertas(): Promise<SwipeOferta[]> {
  const { data, error } = await supabaseLT
    .from('swipe_ofertas')
    .select(
      'id, titulo, nicho, idioma, persona, celula, tese, status, ads_ativos, ads_var_7d, observacoes, decidido_em'
    )
    .not('persona', 'is', null)
    .order('decidido_em', { ascending: false, nullsFirst: false })
  if (error) throw error
  return (data ?? []) as SwipeOferta[]
}

export async function fetchAdsHistorico(): Promise<Record<string, SwipeAdsPonto[]>> {
  const { data, error } = await supabaseLT
    .from('swipe_ads_historico')
    .select('oferta_id, data, ads_ativos')
    .order('data', { ascending: true })
  if (error) throw error
  const out: Record<string, SwipeAdsPonto[]> = {}
  for (const row of (data ?? []) as SwipeAdsPonto[]) {
    ;(out[row.oferta_id] ??= []).push(row)
  }
  return out
}

// ── RPCs (aprovação/descarte/curadoria) ───────────────────────────────────────

export async function aprovarProposta(
  rodada: string,
  ofertaId: string,
  veredito: Veredito,
  comentario: string | null
): Promise<string> {
  const { data, error } = await supabaseLT.rpc('aprovar_proposta', {
    p_rodada: rodada,
    p_oferta_id: ofertaId,
    p_veredito: veredito,
    p_comentario: comentario,
  })
  if (error) throw error
  return data as string
}

export async function descartarProposta(
  rodada: string,
  ofertaId: string,
  motivo: string
): Promise<void> {
  const { error } = await supabaseLT.rpc('descartar_proposta', {
    p_rodada: rodada,
    p_oferta_id: ofertaId,
    p_motivo: motivo,
  })
  if (error) throw error
}

export async function mudarStatusCuradoria(
  id: string,
  status: CuradoriaStatus,
  motivo: string | null
): Promise<void> {
  const { error } = await supabaseLT.rpc('mudar_status_curadoria', {
    p_id: id,
    p_status: status,
    p_motivo: motivo,
  })
  if (error) throw error
}

// ── Limpeza (API do STACK — exclusão nunca passa pela chave publicável) ──────

export type AlvoLimpeza =
  | 'legado_ofertas'
  | 'legado_rastros'
  | 'legado_blocklist'
  | 'legado_anuncios'
  | 'propostas_decididas'
  | 'curadoria_descartadas'

export interface LimpezaResultado {
  apagadas: number
  backup: string
}

export async function fetchLimpezaContagens(
  dias: number
): Promise<Record<string, number>> {
  const { data } = await api.get<Record<string, number>>('/lowticket/limpeza/contagens', {
    params: { dias },
  })
  return data
}

export async function fetchLimpezaExport(alvo: AlvoLimpeza, dias: number): Promise<Blob> {
  const { data } = await api.get<Blob>(`/lowticket/limpeza/${alvo}/export`, {
    params: { dias },
    responseType: 'blob',
  })
  return data
}

export async function executarLimpeza(
  alvo: AlvoLimpeza,
  confirmacao: number,
  dias: number | undefined
): Promise<LimpezaResultado> {
  const { data } = await api.post<LimpezaResultado>(`/lowticket/limpeza/${alvo}`, {
    confirmacao,
    ...(dias !== undefined ? { dias } : {}),
  })
  return data
}
