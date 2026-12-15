'use client'

import { useEffect, useState, useSyncExternalStore, useTransition } from 'react'
import { Check, Copy, MessageCircle, Monitor, Send, Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { checkSavSmsDelivery, confirmSavWhatsApp, sendSavSms, updateSavCustomerPhone } from '@/app/actions/sav'
import { whatsappTargets } from '@/lib/whatsapp'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Dernier SMS envoyé au client (référence AllMySMS) et son accusé de réception, lus dans l'historique. */
export type LastSms = { smsId: string; sentAt: string; report: string | null }

/** Vrai sur ordinateur : on y propose WhatsApp Web ou l'application installée. */
function useIsDesktop() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia('(min-width: 1024px)')
      mq.addEventListener('change', cb)
      return () => mq.removeEventListener('change', cb)
    },
    () => window.matchMedia('(min-width: 1024px)').matches,
    () => true
  )
}

export function SavWhatsApp({
  id,
  status,
  phone,
  message,
  smsReady = false,
  smsMessage,
  lastSms = null,
}: {
  id: string
  status: string
  phone: string | null
  message: string
  /** Vrai si la clé d'API SMS est configurée sur le serveur */
  smsReady?: boolean
  smsMessage?: string
  lastSms?: LastSms | null
}) {
  const [smsSent, setSmsSent] = useState<string | null>(null)
  const [delivery, setDelivery] = useState<{ smsId: string; status: string; label: string } | null>(null)
  const [checking, startCheck] = useTransition()
  const [smsError, setSmsError] = useState<string | null>(null)
  const [sendingSms, startSms] = useTransition()
  const [opened, setOpened] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editingPhone, setEditingPhone] = useState(false)
  const [phoneInput, setPhoneInput] = useState(phone ?? '')
  const [pending, startTransition] = useTransition()
  const targets = whatsappTargets(phone, message)
  const isDesktop = useIsDesktop()
  const confirmed = status === 'CLIENT_PREVENU'

  const confirm = () =>
    startTransition(async () => {
      setError(null)
      try {
        const result = await confirmSavWhatsApp(id)
        if (!result.success) setError(result.error)
        else setOpened(false)
      } catch {
        setError('Confirmation impossible. Réessayez.')
      }
    })

  const savePhone = () =>
    startTransition(async () => {
      setError(null)
      try {
        const result = await updateSavCustomerPhone(id, phoneInput)
        if (!result.success) setError(result.error)
        else {
          setEditingPhone(false)
          setOpened(false)
        }
      } catch {
        setError('Enregistrement impossible. Réessayez.')
      }
    })

  const copyMessage = async () => {
    try {
      await navigator.clipboard.writeText(message)
      setCopied(true)
      setOpened(true)
    } catch {
      setError('Copie impossible : sélectionnez le texte du message à la main.')
    }
  }

  // Accusé de réception : demandé une fois quelques secondes après l'ouverture, puis à la demande
  const lastSmsId = lastSms?.smsId ?? null
  const awaitingReport = lastSms !== null && lastSms.report === null
  const checkDelivery = (smsId: string) =>
    startCheck(async () => {
      try {
        const result = await checkSavSmsDelivery(id, smsId)
        setDelivery(result.success ? { smsId, status: result.status, label: result.label } : { smsId, status: 'unknown', label: result.error })
      } catch {
        setDelivery({ smsId, status: 'unknown', label: 'Vérification impossible pour le moment. Réessayez.' })
      }
    })
  useEffect(() => {
    if (!lastSmsId || !awaitingReport) return
    const timer = setTimeout(() => {
      startCheck(async () => {
        const result = await checkSavSmsDelivery(id, lastSmsId).catch(() => null)
        if (result?.success) setDelivery({ smsId: lastSmsId, status: result.status, label: result.label })
      })
    }, 8000)
    return () => clearTimeout(timer)
  }, [id, lastSmsId, awaitingReport])

  const report = delivery && delivery.smsId === lastSmsId ? delivery : null
  const reportText = report?.label ?? lastSms?.report ?? 'Réception pas encore confirmée par l’opérateur.'
  const delivered = report ? report.status === 'delivered' : /^Délivré/.test(lastSms?.report ?? '')
  const failed = report ? report.status === 'undelivered' || report.status === 'refused' : /^(Non délivré|Refusé)/.test(lastSms?.report ?? '')

  const sendSms = () =>
    startSms(async () => {
      setSmsError(null)
      const result = await sendSavSms(id)
      if (!result.success) {
        setSmsError(result.error)
        return
      }
      setSmsSent(
        result.sandbox
          ? 'Mode test : le SMS n’a pas été envoyé et rien n’a été débité.'
          : `SMS envoyé${result.cost !== null ? ` (${result.cost.toFixed(3).replace('.', ',')} €)` : ''}.`
      )
    })

  const linkClass =
    'inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800'

  return (
    <div className="space-y-3">
      <p className="rounded-lg bg-muted/60 p-3 text-sm leading-relaxed whitespace-pre-line">{message}</p>

      {targets && !editingPhone ? (
        <>
          <div className="flex flex-wrap gap-2">
            {isDesktop ? (
              <>
                <a href={targets.web} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)} className={linkClass}>
                  <Monitor className="size-4" /> WhatsApp Web
                </a>
                <a href={targets.app} onClick={() => setOpened(true)} className={linkClass}>
                  <MessageCircle className="size-4" /> Application WhatsApp
                </a>
              </>
            ) : (
              <a href={targets.mobile} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)} className={linkClass}>
                <Smartphone className="size-4" /> Envoyer par WhatsApp
              </a>
            )}
            <Button type="button" variant="outline" className="min-h-10" onClick={copyMessage}>
              {copied ? <Check /> : <Copy />} {copied ? 'Message copié' : 'Copier le message'}
            </Button>
          </div>

          {smsReady && (
            <div className="rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium">Envoyer un SMS à la place</span>
                <Button type="button" variant="outline" className="min-h-10" disabled={sendingSms || smsSent !== null} onClick={sendSms}>
                  {smsSent ? <Check /> : <Send />} {sendingSms ? 'Envoi…' : smsSent ? 'SMS envoyé' : 'Envoyer le SMS'}
                </Button>
              </div>
              {smsMessage && !smsSent && (
                <p className="mt-2 rounded bg-muted/60 p-2 text-xs leading-relaxed">{smsMessage}</p>
              )}
              <p className="mt-2 text-xs text-muted-foreground">
                Départ immédiat vers {phone}, sans rien faire d’autre. Environ 5 centimes par SMS, débités de votre crédit
                AllMySMS.
              </p>
              {smsSent && <p className="mt-2 text-sm text-emerald-700">{smsSent}</p>}
              {smsError && (
                <p role="alert" className="mt-2 text-sm text-destructive">
                  {smsError}
                </p>
              )}
            </div>
          )}

          {lastSms && (
            <div
              role="status"
              className={cn(
                'flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm',
                delivered && 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200',
                failed && 'border-destructive/40 bg-destructive/5 text-destructive'
              )}
            >
              <span>
                <strong>SMS du {formatDateTime(lastSms.sentAt)}</strong> : {reportText}
                {failed && !reportText.includes('pas été prévenu') && ' Le client n’a pas été prévenu : appelez-le ou passez par WhatsApp.'}
              </span>
              {!delivered && !failed && (
                <Button type="button" variant="outline" size="sm" disabled={checking} onClick={() => checkDelivery(lastSms.smsId)}>
                  {checking ? 'Vérification…' : 'Vérifier la réception'}
                </Button>
              )}
            </div>
          )}

          <p className="text-xs text-muted-foreground">
            {isDesktop
              ? `La conversation avec ${phone} s’ouvre directement, message déjà écrit : il reste à cliquer sur Envoyer. WhatsApp Web demande d’être connecté (QR code scanné depuis le téléphone) ; sinon utilisez l’application WhatsApp installée sur l’ordinateur.`
              : `Ouvre WhatsApp avec le message préparé pour ${phone}. Touchez Envoyer dans WhatsApp, puis confirmez ici.`}
          </p>

          <button
            type="button"
            className="block text-xs text-muted-foreground underline"
            onClick={() => {
              setPhoneInput(phone ?? '')
              setEditingPhone(true)
            }}
          >
            Modifier le numéro du client
          </button>

          {opened && !confirmed && (
            <Button variant="outline" disabled={pending} onClick={confirm}>
              <Check /> {pending ? 'Confirmation…' : 'J’ai envoyé le message'}
            </Button>
          )}
        </>
      ) : (
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            savePhone()
          }}
        >
          {!targets && (
            <p className="text-sm text-amber-800">
              {phone ? 'Le numéro du client est invalide.' : 'Aucun numéro de téléphone pour ce client.'}
            </p>
          )}
          <label htmlFor="whatsapp-phone" className="text-sm font-medium">
            Téléphone du client
          </label>
          <Input
            id="whatsapp-phone"
            type="tel"
            placeholder="06 12 34 56 78 ou +33…"
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
            required
          />
          <p className="text-xs text-muted-foreground">Ce numéro sera enregistré sur la fiche client.</p>
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              Enregistrer le numéro
            </Button>
            {targets && (
              <Button type="button" variant="ghost" onClick={() => setEditingPhone(false)}>
                Annuler
              </Button>
            )}
          </div>
        </form>
      )}

      {confirmed && (
        <p className="flex items-center gap-2 text-sm text-emerald-700">
          <Check className="size-4" /> Client marqué comme prévenu.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
