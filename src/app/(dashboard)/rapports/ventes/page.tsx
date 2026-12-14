import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft, ChevronLeft, ChevronRight, Ban } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { createClient } from '@/lib/supabase/server'
import { requireStaff } from '@/lib/auth'
import { formatDate, formatDateTime, formatEuro, PAYMENT_LABELS, parisDay, parisDayOf, parisDayStartISO } from '@/lib/format'
import type { CashReport } from '@/lib/cash-report'
import { paymentBreakdown } from '@/lib/cash-report'
import { CancelSaleButton, ReprintButton } from '@/components/caisse/receipt-dialog'
import { cn } from '@/lib/utils'

type SaleRow = {
  id: string
  receipt_number: string
  finalized_at: string
  total_ttc: number
  total_ht: number
  parent_sale_id: string | null
  customer: { first_name: string; last_name: string } | null
  seller: { full_name: string } | null
  sale_lines: Array<{ label: string; quantity: number }>
  payments: Array<{ method: string; amount: number }>
}

const shiftDay = (day: string, days: number) => {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

const hour = (value: string) =>
  new Date(value).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' })

const PAGE_SIZE = 100

export default async function VentesPage({
  searchParams,
}: {
  searchParams: Promise<{ du?: string; au?: string; jour?: string; page?: string }>
}) {
  const guard = await requireStaff(['ADMIN', 'VENDEUR'])
  if (!guard.ok) redirect('/dashboard')

  const today = parisDay()
  const params = await searchParams
  const isDay = (value: string | undefined): value is string => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '')
  // ?jour=… reste accepté (anciens liens) et vaut une période d'une journée
  const start = isDay(params.jour) ? params.jour : isDay(params.du) ? params.du : today
  const end = isDay(params.jour) ? params.jour : isDay(params.au) ? params.au : today
  const page = Math.max(1, Number(params.page) || 1)

  let rangeStart: string
  let rangeEnd: string
  let valid = start <= end
  try {
    rangeStart = parisDayStartISO(start)
    rangeEnd = parisDayStartISO(shiftDay(end, 1))
  } catch {
    valid = false
    rangeStart = parisDayStartISO(today)
    rangeEnd = parisDayStartISO(shiftDay(today, 1))
  }

  const supabase = await createClient()
  const from = (page - 1) * PAGE_SIZE
  const [{ data: salesData, error, count }, { data: report }, { data: firstSale }, { count: refundsInPeriod }] = await Promise.all([
    supabase
      .from('sales')
      .select(
        'id, receipt_number, finalized_at, total_ttc, total_ht, parent_sale_id, customer:customers(first_name, last_name), seller:profiles(full_name), sale_lines(label, quantity), payments(method, amount)',
        { count: 'exact' }
      )
      .eq('status', 'FINALIZED')
      .gte('finalized_at', rangeStart)
      .lt('finalized_at', rangeEnd)
      .order('finalized_at', { ascending: false })
      .range(from, from + PAGE_SIZE - 1),
    supabase.rpc('cash_report', { p_start: rangeStart, p_end: rangeEnd }),
    supabase.from('sales').select('finalized_at').eq('status', 'FINALIZED').order('finalized_at').limit(1).maybeSingle(),
    supabase
      .from('sales')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'FINALIZED')
      .not('parent_sale_id', 'is', null)
      .gte('finalized_at', rangeStart)
      .lt('finalized_at', rangeEnd),
  ])
  if (error) throw new Error('Les ventes ne peuvent pas être chargées.')

  const sales = (salesData ?? []) as unknown as SaleRow[]
  const cash = (report ?? null) as CashReport | null
  const totalCount = count ?? sales.length
  const pageCount = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  const firstDay = firstSale?.finalized_at ? parisDayOf(firstSale.finalized_at) : today

  // Tickets annulés : les avoirs qui les référencent, même créés un autre jour
  const ids = sales.filter((s) => !s.parent_sale_id).map((s) => s.id)
  const { data: refunds } = ids.length
    ? await supabase.from('sales').select('parent_sale_id, receipt_number, finalized_at').in('parent_sale_id', ids)
    : { data: [] }
  const cancelledBy = new Map((refunds ?? []).map((r) => [r.parent_sale_id as string, { receipt: r.receipt_number as string, day: formatDate(r.finalized_at as string) }]))

  const totalTTC = cash ? Number(cash.total_ttc) : sales.reduce((s, r) => s + Number(r.total_ttc), 0)
  const totalHT = cash ? Number(cash.total_ht) : sales.reduce((s, r) => s + Number(r.total_ht), 0)
  // Un avoir n'est pas un ticket de vente, et la vente qu'il annule ne compte plus dans le panier moyen
  const refundCount = refundsInPeriod ?? 0
  const ticketCount = totalCount - refundCount
  const basket = ticketCount > refundCount ? totalTTC / (ticketCount - refundCount) : 0
  const methods = cash ? paymentBreakdown(cash).filter((m) => m.count > 0) : []

  const linkTo = (du: string, au: string, p = 1) =>
    `/rapports/ventes?du=${du}&au=${au}${p > 1 ? `&page=${p}` : ''}`
  const ranges: Array<[string, string, string]> = [
    ['Aujourd’hui', today, today],
    ['Hier', shiftDay(today, -1), shiftDay(today, -1)],
    ['7 derniers jours', shiftDay(today, -6), today],
    ['Ce mois', `${today.slice(0, 8)}01`, today],
    ['Depuis le début', firstDay, today],
  ]
  const sameDay = start === end

  return (
    <div className="space-y-6">
      <div>
        <Link href="/rapports" className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Rapports
        </Link>
        <h1 className="font-playfair text-2xl font-bold tracking-tight sm:text-3xl">
          {sameDay ? `Ventes du ${formatDate(start)}` : 'Ventes'}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {sameDay
            ? 'Toutes les ventes de la journée, de la plus récente à la plus ancienne.'
            : `Du ${formatDate(start)} au ${formatDate(end)}, dates incluses.`}
        </p>
      </div>

      <div className="scrollbar-none -mx-3 flex gap-2 overflow-x-auto px-3 sm:mx-0 sm:flex-wrap sm:px-0">
        {ranges.map(([label, du, au]) => (
          <Link
            key={label}
            href={linkTo(du, au)}
            className={cn(
              'shrink-0 rounded-full border px-3 py-1.5 text-sm whitespace-nowrap transition-colors',
              start === du && end === au ? 'border-primary bg-primary/5 font-medium' : 'hover:bg-muted'
            )}
          >
            {label}
          </Link>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        {sameDay && (
          <Link
            href={linkTo(shiftDay(start, -1), shiftDay(start, -1))}
            className="inline-flex h-10 items-center gap-1 rounded-lg border px-3 text-sm hover:bg-muted"
            aria-label="Journée précédente"
          >
            <ChevronLeft className="size-4" /> Veille
          </Link>
        )}
        <form className="flex flex-wrap items-end gap-2">
          <div className="grid gap-1.5">
            <label htmlFor="du" className="text-sm">Du</label>
            <Input id="du" name="du" type="date" defaultValue={start} max={today} required />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="au" className="text-sm">Au</label>
            <Input id="au" name="au" type="date" defaultValue={end} max={today} required />
          </div>
          <Button type="submit" className="h-10 sm:h-9">Afficher</Button>
        </form>
        {sameDay && start < today && (
          <Link
            href={linkTo(shiftDay(start, 1), shiftDay(start, 1))}
            className="inline-flex h-10 items-center gap-1 rounded-lg border px-3 text-sm hover:bg-muted"
            aria-label="Journée suivante"
          >
            Lendemain <ChevronRight className="size-4" />
          </Link>
        )}
      </div>

      {!valid && (
        <p role="alert" className="text-destructive">
          Choisissez des dates valides, la date de début devant précéder la date de fin.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Tickets', String(ticketCount)],
          ['Total TTC', formatEuro(totalTTC)],
          ['Total HT', formatEuro(totalHT)],
          ['Panier moyen', formatEuro(basket)],
        ].map(([label, value]) => (
          <Card key={label}>
            <CardHeader className="pb-1">
              <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
            </CardHeader>
            <CardContent className="text-lg font-semibold tabular-nums sm:text-2xl">{value}</CardContent>
          </Card>
        ))}
      </div>

      {methods.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {methods.map((m) => `${m.label} ${formatEuro(m.amount)}`).join(' · ')}
          {refundCount > 0 && ` · ${refundCount} annulation(s)`}
          {' · '}
          <Link
            href={`/rapports/encaissements?du=${start}&au=${end}&mode=TOUS`}
            className="text-primary underline underline-offset-4"
          >
            détail des règlements
          </Link>
        </p>
      )}

      <Card className="gap-0 py-0">
        <CardHeader className="border-b py-3">
          <CardTitle className="text-base">
            {refundCount > 0 ? `${ticketCount} vente(s) et ${refundCount} avoir(s)` : `${totalCount} vente(s)`}
            {pageCount > 1 && ` · page ${page} sur ${pageCount}`}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <ul className="divide-y md:hidden">
            {sales.length === 0 ? (
              <li className="py-10 text-center text-sm text-muted-foreground">Aucune vente sur cette période</li>
            ) : (
              sales.map((sale) => {
                const cancelled = cancelledBy.get(sale.id)
                return (
                  <li key={sale.id} className="flex items-start gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-medium">{sale.receipt_number}</span>
                        <span className="text-xs text-muted-foreground">
                          {sameDay ? hour(sale.finalized_at) : formatDateTime(sale.finalized_at)}
                        </span>
                        {sale.parent_sale_id && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                            Avoir
                          </span>
                        )}
                        {cancelled && (
                          <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-semibold text-destructive">
                            Annulée
                          </span>
                        )}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {sale.sale_lines.map((l) => `${Math.abs(l.quantity)}× ${l.label}`).join(', ') || '—'}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {sale.customer ? `${sale.customer.first_name} ${sale.customer.last_name}` : 'Comptoir'}
                        {' · '}
                        {sale.payments.map((p) => PAYMENT_LABELS[p.method] ?? p.method).join(' + ') || '—'}
                      </div>
                      {cancelled && (
                        <div className="text-xs text-destructive">
                          Annulée le {cancelled.day} · avoir {cancelled.receipt}
                        </div>
                      )}
                    </div>
                    <div className="text-right">
                      <div className={cn('font-semibold tabular-nums', Number(sale.total_ttc) < 0 && 'text-destructive', cancelled && 'text-muted-foreground line-through')}>
                        {formatEuro(sale.total_ttc)}
                      </div>
                      <div className="flex items-center justify-end">
                        {!sale.parent_sale_id && <CancelSaleButton saleId={sale.id} cancelled={Boolean(cancelled)} />}
                        <ReprintButton saleId={sale.id} />
                      </div>
                    </div>
                  </li>
                )
              })
            )}
          </ul>

          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">{sameDay ? 'Heure' : 'Date'}</TableHead>
                  <TableHead>Ticket</TableHead>
                  <TableHead>Articles</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead>Vendeur</TableHead>
                  <TableHead>Règlement</TableHead>
                  <TableHead className="text-right">Total TTC</TableHead>
                  <TableHead className="pr-4 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sales.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                      Aucune vente sur cette période
                    </TableCell>
                  </TableRow>
                ) : (
                  sales.map((sale) => {
                    const cancelled = cancelledBy.get(sale.id)
                    return (
                      <TableRow key={sale.id} className={cn(cancelled && 'text-muted-foreground')}>
                        <TableCell className="pl-4 whitespace-nowrap tabular-nums">
                          {sameDay ? hour(sale.finalized_at) : formatDateTime(sale.finalized_at)}
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          {sale.receipt_number}
                          {sale.parent_sale_id && <span className="ml-1 text-[11px] text-amber-700 dark:text-amber-400">avoir</span>}
                          {cancelled && (
                            <span className="mt-0.5 flex items-center gap-1 font-sans text-[11px] text-destructive">
                              <Ban className="size-3" /> Annulée le {cancelled.day} · avoir {cancelled.receipt}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="max-w-72 whitespace-normal">
                          {sale.sale_lines.map((l) => `${Math.abs(l.quantity)}× ${l.label}`).join(', ') || '—'}
                        </TableCell>
                        <TableCell>
                          {sale.customer ? `${sale.customer.first_name} ${sale.customer.last_name}` : 'Comptoir'}
                        </TableCell>
                        <TableCell className="text-muted-foreground">{sale.seller?.full_name ?? '—'}</TableCell>
                        <TableCell className="text-muted-foreground">
                          {sale.payments.map((p) => PAYMENT_LABELS[p.method] ?? p.method).join(' + ') || '—'}
                        </TableCell>
                        <TableCell className={cn('text-right font-medium tabular-nums', Number(sale.total_ttc) < 0 && 'text-destructive', cancelled && 'line-through')}>
                          {formatEuro(sale.total_ttc)}
                        </TableCell>
                        <TableCell className="pr-4 text-right">
                          <div className="flex items-center justify-end">
                            {!sale.parent_sale_id && <CancelSaleButton saleId={sale.id} cancelled={Boolean(cancelled)} />}
                            <ReprintButton saleId={sale.id} />
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {pageCount > 1 && (
            <div className="flex items-center justify-between gap-3 border-t px-4 py-3 text-sm">
              {page > 1 ? (
                <Link href={linkTo(start, end, page - 1)} className="inline-flex items-center gap-1 hover:underline">
                  <ChevronLeft className="size-4" /> Précédentes
                </Link>
              ) : (
                <span />
              )}
              <span className="text-muted-foreground">
                Ventes {from + 1} à {Math.min(from + PAGE_SIZE, totalCount)} sur {totalCount}
              </span>
              {page < pageCount ? (
                <Link href={linkTo(start, end, page + 1)} className="inline-flex items-center gap-1 hover:underline">
                  Suivantes <ChevronRight className="size-4" />
                </Link>
              ) : (
                <span />
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
