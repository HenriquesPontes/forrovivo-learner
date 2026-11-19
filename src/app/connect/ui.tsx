"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AuthLanguageSwitch, useAuthLanguage } from "@/components/AuthLanguage";
import { connectCheckoutUrl } from "@/lib/connect-return";
import type { ConnectBooking, ConnectCompletion, ConnectOffer } from "@/lib/connect-types";
import styles from "./Connect.module.css";

class ConnectFailure extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

async function request<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  const response = await fetch(path, { method:body ? "POST" : "GET", cache:"no-store", credentials:"same-origin",
    headers:body ? { "Content-Type":"application/json" } : undefined, body:body ? JSON.stringify(body) : undefined });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new ConnectFailure(response.status,typeof data?.code === "string" ? data.code : "CONNECT_UNAVAILABLE");
  return data as T;
}

function errorText(error: unknown, pt: boolean) {
  if (error instanceof ConnectFailure) {
    if (error.status === 401 || error.status === 403) return pt ? "Entra novamente para continuar com esta conta." : "Sign in again to continue with this account.";
    if (error.status === 404) return pt ? "Não foi possível encontrar esta reserva nesta conta." : "This booking could not be found for this account.";
    if (error.code === "MODEL_CHANGED" || error.code === "OFFER_CHANGED") return pt ? "O preço ou a disponibilidade mudou. Atualiza as sessões antes de reservar." : "The price or availability changed. Refresh the sessions before booking.";
    if (error.code === "CHECKOUT_VERIFICATION_REQUIRED") return pt ? "Estamos a verificar o pagamento. Consulta o estado da reserva antes de tentar novamente." : "Payment verification is pending. Check the booking status before trying again.";
    if (error.status === 409) return pt ? "A reserva ou a conta mudou. Atualiza o estado antes de continuar." : "The booking or account changed. Refresh its status before continuing.";
    if (error.status === 429) return pt ? "Aguarda um momento antes de tentar novamente." : "Please wait a moment before trying again.";
  }
  return pt ? "Não foi possível verificar o estado. Tenta novamente dentro de momentos." : "The status could not be verified. Try again shortly.";
}

function money(amount: number, currency: string, pt: boolean) {
  return new Intl.NumberFormat(pt ? "pt-PT" : "en-GB",{ style:"currency",currency }).format(amount/100);
}
function date(value: string, pt: boolean) {
  return new Intl.DateTimeFormat(pt ? "pt-PT" : "en-GB",{ dateStyle:"medium",timeStyle:"short",timeZoneName:undefined }).format(new Date(value));
}
function statusText(booking: ConnectBooking, pt: boolean) {
  if (booking.financialHold) return pt ? "Em verificação" : "Verification pending";
  if (booking.cancellationRequested) return pt ? "Cancelamento em análise" : "Cancellation under review";
  if (booking.bookingStatus === "completed") return pt ? "Sessão concluída" : "Session completed";
  if (booking.status === "paid") return pt ? "Pagamento confirmado" : "Payment confirmed";
  if (booking.status === "released") return pt ? "Reserva encerrada" : "Booking closed";
  return pt ? "A aguardar pagamento" : "Awaiting payment";
}

function TaxNote({ mode, pt }: {mode: "none" | "automatic";pt:boolean}) {
  return <p className={styles.muted}>{mode === "automatic"
    ? (pt ? "Os impostos aplicáveis são calculados separadamente no checkout, antes do pagamento." : "Applicable tax is calculated separately at checkout, before payment.")
    : (pt ? "O checkout apresenta o total final antes do pagamento." : "Checkout shows the final total before payment.")}</p>;
}

export function ConnectSignIn({ children }: {children:ReactNode}) {
  const { locale } = useAuthLanguage(); const pt = locale === "pt";
  return <main className={styles.signIn} lang={pt ? "pt-PT" : "en"}>
    <AuthLanguageSwitch /><div className={styles.header}><p className={styles.eyebrow}>FORROVIVO CONNECT</p>
      <h1>{pt ? "Entra para ver as tuas sessões" : "Sign in to see your sessions"}</h1>
      <p>{pt ? "Usa a tua conta ForroVivo para reservar uma sessão ou confirmar uma sessão como falante." : "Use your ForroVivo account to book a session or confirm a session as a speaker."}</p></div>
    <div className={styles.card}>{children}</div>
    <Link className={styles.back} href="/home">{pt ? "Voltar ao ForroVivo" : "Back to ForroVivo"}</Link>
  </main>;
}

function OfferCard({ offer, scope, pt, locale }: {offer:ConnectOffer;scope:string;pt:boolean;locale:"en"|"pt"}) {
  const selectId = useId();
  const [slotId,setSlotId] = useState(offer.slots[0]?.id ?? "");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState<unknown>(null);
  const [attempt,setAttempt] = useState<string|null>(null);
  const attemptRef = useRef<{key:string;id:string}|null>(null);
  const key = `${offer.id}:${offer.revision}:${slotId}`;
  async function book() {
    if (busy || !slotId) return;
    if (attemptRef.current?.key !== key) attemptRef.current = {key,id:crypto.randomUUID()};
    const requestId = attemptRef.current.id;
    setAttempt(requestId);setBusy(true);setError(null);
    try {
      const result = await request<{url:string|null}>("/api/connect/bookings",{scope,requestId,slotId,offerId:offer.id,
        offerRevision:offer.revision,expectedAmountMinor:offer.amountMinor,currency:offer.currency,locale});
      const url = connectCheckoutUrl(result.url);
      if (!url) throw new Error("Checkout is unavailable");
      window.location.assign(url);
    } catch (failure) {setError(failure);setBusy(false);}
  }
  return <article className={styles.card}>
    <div><h3>{offer.speakerName}</h3><p className={styles.muted}>{offer.durationMinutes} {pt ? "minutos" : "minutes"}</p></div>
    <p className={styles.price}>{money(offer.amountMinor,offer.currency,pt)}</p><TaxNote mode={offer.taxMode} pt={pt}/>
    <label className={styles.field} htmlFor={selectId}>{pt ? "Horário disponível" : "Available session"}
      <select id={selectId} value={slotId} disabled={busy || !!attempt} onChange={event => setSlotId(event.target.value)}>
        {offer.slots.map(slot => <option key={slot.id} value={slot.id}>{date(slot.startsAt,pt)} · {offer.durationMinutes} min</option>)}
      </select>
    </label>
    <p className={styles.muted}>{pt ? "Os horários são apresentados no teu fuso horário. Um pagamento por sessão." : "Times are shown in your time zone. One payment per session."}</p>
    {!!error && <div className={styles.error} role="alert">{errorText(error,pt)}<p>{pt ? "Consulta a reserva antes de iniciares outra tentativa." : "Check this booking before starting another attempt."}</p></div>}
    <button className={styles.button} disabled={busy || !slotId} onClick={() => void book()}>{busy ? (pt ? "A preparar…" : "Preparing…") : attempt ? (pt ? "Tentar este checkout novamente" : "Retry this checkout") : (pt ? "Continuar para pagamento" : "Continue to payment")}</button>
    {attempt && <Link className={styles.back} href={`/connect/bookings/${attempt}`}>{pt ? "Consultar estado da reserva" : "Check booking status"}</Link>}
  </article>;
}

export function ConnectHome({ scope }: {scope:string}) {
  const {locale} = useAuthLanguage();const pt = locale === "pt";
  const [offers,setOffers] = useState<ConnectOffer[]>([]);
  const [bookings,setBookings] = useState<ConnectBooking[]>([]);
  const [salesOpen,setSalesOpen] = useState(false);
  const [offersError,setOffersError] = useState<unknown>(null);
  const [bookingsError,setBookingsError] = useState<unknown>(null);
  const [loadingOffers,setLoadingOffers] = useState(true);
  const [loadingBookings,setLoadingBookings] = useState(true);
  const loadOffers = useCallback(() => request<{available:boolean;offers:ConnectOffer[]}>("/api/connect/offers")
    .then(data => {setOffers(data.offers);setSalesOpen(data.available);})
    .catch(error => {setOffers([]);setSalesOpen(false);if (!(error instanceof ConnectFailure && error.code === "CONNECT_CHECKOUT_UNAVAILABLE")) setOffersError(error);})
    .finally(() => {setLoadingOffers(false);}),[]);
  const loadBookings = useCallback(() => request<{bookings:ConnectBooking[]}>("/api/connect/bookings")
    .then(data => {setBookings(data.bookings);})
    .catch(error => {setBookingsError(error);})
    .finally(() => {setLoadingBookings(false);}),[]);
  useEffect(() => {void loadOffers();void loadBookings();},[loadOffers,loadBookings]);
  return <main className={styles.main}>
    <Link className={styles.back} href="/home">← {pt ? "Aprender" : "Learning"}</Link>
    <header className={styles.header}><p className={styles.eyebrow}>FORROVIVO CONNECT</p><h1>{pt ? "Conversas com quem fala a língua" : "Conversations with a speaker"}</h1>
      <p>{pt ? "Escolhe um falante, um horário e a duração da tua sessão. O preço é apresentado antes de continuares para o pagamento." : "Choose a speaker, a time and a session length. See the price before continuing to payment."}</p></header>
    <section className={styles.section} aria-busy={loadingOffers} aria-labelledby="connect-sessions"><h2 id="connect-sessions">{pt ? "Sessões disponíveis" : "Available sessions"}</h2>
      {loadingOffers ? <p role="status">{pt ? "A verificar disponibilidade…" : "Checking availability…"}</p> : offersError ? <p className={styles.error} role="alert">{errorText(offersError,pt)}</p> : !salesOpen ? <p className={styles.notice}>{pt ? "Novas reservas pagas estão indisponíveis de momento. As tuas reservas existentes continuam disponíveis abaixo." : "New paid bookings are currently unavailable. Your existing bookings remain available below."}</p> : !offers.some(offer => offer.slots.length > 0) ? <p className={styles.notice}>{pt ? "Ainda não há horários disponíveis. Volta a consultar em breve." : "No session times are available yet. Check again soon."}</p> : <div className={styles.grid}>{offers.filter(offer => offer.slots.length > 0).map(offer => <OfferCard key={`${offer.id}:${offer.revision}`} offer={offer} scope={scope} pt={pt} locale={locale}/>)}</div>}
      <div><button className={`${styles.button} ${styles.secondary}`} disabled={loadingOffers} onClick={() => {setLoadingOffers(true);setOffersError(null);void loadOffers();}}>{pt ? "Atualizar sessões" : "Refresh sessions"}</button></div>
    </section>
    <section className={styles.section} aria-busy={loadingBookings} aria-labelledby="connect-bookings"><h2 id="connect-bookings">{pt ? "As tuas reservas" : "Your bookings"}</h2>
      <p className={styles.muted}>{pt ? "Inclui as sessões em que participas como aluno ou como falante associado à tua conta." : "Includes sessions you join as a learner or as the speaker linked to your account."}</p>
      {loadingBookings ? <p role="status">{pt ? "A consultar reservas…" : "Loading bookings…"}</p> : bookingsError ? <p className={styles.error} role="alert">{errorText(bookingsError,pt)}</p> : bookings.length === 0 ? <p className={styles.notice}>{pt ? "Ainda não tens reservas nesta conta." : "You have no bookings in this account yet."}</p> : <ul className={styles.list}>{bookings.map(booking => <li key={booking.id} className={styles.item}><div><h3>{booking.speakerName}</h3><p>{date(booking.startsAt,pt)} · {booking.durationMinutes} min</p><p className={styles.muted}>{statusText(booking,pt)} · {money(booking.amountMinor,booking.currency,pt)}</p></div><Link className={`${styles.button} ${styles.secondary}`} href={`/connect/bookings/${booking.id}`}>{pt ? "Ver reserva" : "View booking"}</Link></li>)}</ul>}
      <div><button className={`${styles.button} ${styles.secondary}`} disabled={loadingBookings} onClick={() => {setLoadingBookings(true);setBookingsError(null);void loadBookings();}}>{pt ? "Atualizar reservas" : "Refresh bookings"}</button></div>
    </section>
  </main>;
}

type Detail = {booking:ConnectBooking;completion:ConnectCompletion|null;url:string|null;verificationPending:boolean};
function completionText(completion: ConnectCompletion, pt: boolean) {
  switch(completion.status) {
    case "payment_required":return pt ? "É necessário confirmar o pagamento antes da sessão." : "Payment must be confirmed before the session.";
    case "awaiting_session":return pt ? "A confirmação de conclusão fica disponível depois do fim da sessão." : "Completion confirmation becomes available after the session ends.";
    case "disputed":return pt ? "Foi comunicado um problema. Os ganhos da sessão ficam retidos até à análise." : "A problem was reported. Session earnings remain on hold for review.";
    case "verification_hold":return pt ? "A verificação do pagamento está pendente. Os ganhos da sessão continuam retidos." : "Payment verification is pending. Session earnings remain on hold.";
    case "completed":return pt ? "Ambos os participantes confirmaram a conclusão. A elegibilidade dos ganhos é verificada separadamente." : "Both participants confirmed completion. Earnings eligibility is checked separately.";
    default:return completion.ownDecision === "completed" ? (pt ? "Confirmaste a conclusão. Falta a confirmação do outro participante." : "You confirmed completion. The other participant still needs to confirm.") : completion.otherParticipantConfirmed ? (pt ? "O outro participante já confirmou. Confirma a conclusão ou comunica um problema." : "The other participant has confirmed. Confirm completion or report a problem.") : (pt ? "Aluno e falante precisam de confirmar a conclusão da sessão." : "The learner and speaker both need to confirm session completion.");
  }
}

export function ConnectBookingDetail({id,scope}: {id:string;scope:string}) {
  const {locale} = useAuthLanguage();const pt = locale === "pt";
  const [detail,setDetail] = useState<Detail|null>(null);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState<unknown>(null);
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const [reason,setReason] = useState("");
  const operation = useRef<{decision:"completed"|"disputed";id:string}|null>(null);
  const [lockedDecision,setLockedDecision] = useState<"completed"|"disputed"|null>(null);
  const load = useCallback(() => request<Detail>(`/api/connect/bookings/${id}`)
    .then(data => {setDetail(data);})
    .catch(error => {setError(error);setDetail(null);})
    .finally(() => {setLoading(false);}),[id]);
  useEffect(() => {void load();},[load]);
  async function cancel() {
    if (busy || reason.trim().length < 4) return;
    setBusy(true);setError(null);setNotice("");
    try {
      const data = await request<{requiresReview:boolean}>(`/api/connect/bookings/${id}/cancel`,{scope,reason:reason.trim()});
      setNotice(data.requiresReview ? "cancellation_review" : "cancelled");await load();
    } catch(error) {setError(error);}
    finally {setBusy(false);}
  }
  async function confirm(decision: "completed"|"disputed") {
    if (busy || (lockedDecision && lockedDecision !== decision)) return;
    if (operation.current?.decision !== decision) operation.current = {decision,id:crypto.randomUUID()};
    setLockedDecision(decision);setBusy(true);setError(null);setNotice("");
    try {
      const data = await request<{warning?:string}>(`/api/connect/bookings/${id}/completion`,{scope,operationId:operation.current.id,decision});
      setNotice(data.warning ? "reconciliation_pending" : "confirmation_saved");await load();
    } catch(error) {setError(error);}
    finally {setBusy(false);}
  }
  const booking = detail?.booking;const completion = detail?.completion;
  return <main className={styles.main}>
    <Link className={styles.back} href="/connect">← {pt ? "Todas as sessões" : "All sessions"}</Link>
    <header className={styles.header}><p className={styles.eyebrow}>FORROVIVO CONNECT</p><h1>{pt ? "A tua reserva" : "Your booking"}</h1><p>{pt ? "Consulta aqui a confirmação do pagamento. Depois do checkout, atualiza o estado da reserva." : "Check your payment confirmation here. After checkout, refresh the booking status."}</p></header>
    {!!error && <p className={styles.error} role="alert">{errorText(error,pt)}{error instanceof ConnectFailure && [401,403].includes(error.status) && <> <Link href={`/connect/sign-in?next=${encodeURIComponent(`/connect/bookings/${id}`)}`}>{pt ? "Entrar" : "Sign in"}</Link></>}</p>}
    {notice && <p className={styles.notice} role="status">{notice === "cancellation_review" ? (pt ? "Pedido de cancelamento enviado para análise. Este pedido não emite um reembolso automático." : "Cancellation was requested for review. This request does not issue an automatic refund.") : notice === "cancelled" ? (pt ? "O checkout foi encerrado e a reserva libertada." : "Checkout was closed and the booking released.") : notice === "reconciliation_pending" ? (pt ? "Confirmação guardada. A verificação dos ganhos está pendente." : "Confirmation saved. Earnings verification is pending.") : (pt ? "Confirmação guardada." : "Confirmation saved.")}</p>}
    {loading && <p role="status">{pt ? "A verificar reserva…" : "Checking booking…"}</p>}
    {booking && <div className={styles.section}><section className={styles.card} aria-label={pt ? "Detalhes da reserva" : "Booking details"}>
      <h2>{booking.speakerName}</h2><p className={styles.notice}>{detail.verificationPending ? (pt ? "Verificação do pagamento pendente" : "Payment verification pending") : statusText(booking,pt)}</p>
      <dl className={styles.meta}><div><dt>{pt ? "Início" : "Starts"}</dt><dd>{date(booking.startsAt,pt)}</dd></div><div><dt>{pt ? "Fim" : "Ends"}</dt><dd>{date(booking.endsAt,pt)}</dd></div><div><dt>{pt ? "Duração" : "Length"}</dt><dd>{booking.durationMinutes} min</dd></div><div><dt>{pt ? "Preço da sessão" : "Session price"}</dt><dd>{money(booking.amountMinor,booking.currency,pt)}</dd></div></dl>
      <TaxNote mode={booking.taxMode} pt={pt}/><p className={styles.muted}>{pt ? "Horários no teu fuso horário." : "Times are shown in your time zone."}</p>
      {(booking.financialHold || detail.verificationPending) && <p className={styles.notice}>{pt ? "A verificação do pagamento está pendente. Atualiza o estado antes de tentar pagar novamente. Os ganhos desta sessão ficam retidos." : "Payment verification is pending. Refresh the status before trying to pay again. Earnings for this session remain on hold."}</p>}
      {detail.url && !detail.verificationPending && <button className={styles.button} disabled={busy || loading} onClick={() => {const url = connectCheckoutUrl(detail.url);if (url) window.location.assign(url);}}>{pt ? "Retomar pagamento seguro" : "Resume secure checkout"}</button>}
    </section>
    {completion && <section className={styles.card}><h2>{pt ? "Conclusão da sessão" : "Session completion"}</h2>
      <p className={styles.muted}>{completion.participantRole === "speaker" ? (pt ? "Participas como falante." : "You are participating as the speaker.") : (pt ? "Participas como aluno." : "You are participating as the learner.")}</p>
      <p>{completionText(completion,pt)}</p>
      {completion.canConfirm && <><p className={styles.muted}>{pt ? "A tua decisão fica registada. Se algo correu mal, comunica um problema para análise." : "Your decision is recorded. If something went wrong, report a problem for review."}</p><div className={styles.actions}>
        <button className={styles.button} disabled={busy || loading || (!!lockedDecision && lockedDecision !== "completed")} onClick={() => void confirm("completed")}>{pt ? "Confirmar sessão concluída" : "Confirm session completed"}</button>
        <button className={`${styles.button} ${styles.danger}`} disabled={busy || loading || (!!lockedDecision && lockedDecision !== "disputed")} onClick={() => void confirm("disputed")}>{pt ? "Comunicar um problema" : "Report a problem"}</button>
      </div></>}
    </section>}
    {booking.status !== "released" && booking.bookingStatus !== "completed" && !booking.cancellationRequested && completion?.participantRole === "learner" && <section className={styles.card}><h2>{pt ? "Cancelar reserva" : "Cancel booking"}</h2>
      <p>{booking.status === "paid" ? (pt ? "Um cancelamento pago precisa de análise. Enviar o pedido não emite um reembolso automático." : "A paid cancellation needs review. Sending a request does not issue an automatic refund.") : (pt ? "O cancelamento só liberta a reserva depois de verificar que o checkout foi encerrado sem pagamento." : "Cancellation releases the booking only after verifying that checkout closed without payment.")}</p>
      <label className={styles.field}>{pt ? "Motivo" : "Reason"}<textarea value={reason} maxLength={500} minLength={4} rows={3} disabled={busy} onChange={event => setReason(event.target.value)}/></label>
      <div><button className={`${styles.button} ${styles.secondary}`} disabled={busy || loading || reason.trim().length < 4} onClick={() => void cancel()}>{booking.status === "paid" ? (pt ? "Pedir cancelamento" : "Request cancellation") : (pt ? "Cancelar checkout e reserva" : "Cancel checkout and booking")}</button></div>
    </section>}</div>}
    <div className={styles.section}><div><button className={`${styles.button} ${styles.secondary}`} disabled={loading || busy} onClick={() => {setLoading(true);setError(null);void load();}}>{pt ? "Atualizar estado" : "Refresh status"}</button></div></div>
  </main>;
}
