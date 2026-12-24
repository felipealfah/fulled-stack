import { useQuery } from '@tanstack/react-query'
import { fetchPropostasDecididas, SWIPE_DOSSIE_URL } from '../../lib/lowticket'
import { Carregando, Erro, Vazio, VereditoBadge } from './comum'
import { fmtData, msgErro, texto } from './util'

export function DecididasTab() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['lt-propostas-decididas'],
    queryFn: () => fetchPropostasDecididas(),
  })

  if (isLoading) return <Carregando />
  if (error) return <Erro>{msgErro(error)}</Erro>
  if (!data || data.length === 0) return <Vazio>Nenhuma proposta decidida ainda.</Vazio>

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-2xl overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-[11px] font-mono uppercase tracking-wider text-gray-500">
            <th className="px-3 py-2">Rodada</th>
            <th className="px-3 py-2">Oferta</th>
            <th className="px-3 py-2">Decisão</th>
            <th className="px-3 py-2">Veredito final</th>
            <th className="px-3 py-2">Comentário / motivo</th>
            <th className="px-3 py-2">Data</th>
          </tr>
        </thead>
        <tbody>
          {data.map(p => (
            <tr key={`${p.rodada}|${p.oferta_id}`} className="border-t border-gray-800 align-top">
              <td className="px-3 py-2.5 font-mono text-xs text-gray-400">{p.rodada}</td>
              <td className="px-3 py-2.5">
                <a href={`${SWIPE_DOSSIE_URL}${p.oferta_id}`} target="_blank" rel="noreferrer" className="text-gray-100 hover:text-cyan-300">
                  {texto(p.snapshot.titulo) || p.oferta_id}
                </a>
              </td>
              <td className="px-3 py-2.5">
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-mono border ${
                    p.status === 'aprovada'
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                      : 'bg-red-500/10 text-red-400 border-red-500/30'
                  }`}
                >
                  {p.status}
                </span>
              </td>
              <td className="px-3 py-2.5"><VereditoBadge veredito={p.veredito_final} /></td>
              <td className="px-3 py-2.5 text-xs text-gray-400 max-w-[360px]">
                {p.status === 'descartada' ? p.motivo_descarte : p.comentario}
              </td>
              <td className="px-3 py-2.5 font-mono text-xs text-gray-500">{fmtData(p.decidido_em)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
