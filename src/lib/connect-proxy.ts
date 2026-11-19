import { apiOrigin } from "./auth";
import { requireAccount } from "./session";
import { json, readJson, RequestError, routeError } from "./http";
import { connectCheckoutUrl, isConnectBookingId } from "./connect-return";
import type { ConnectBooking, ConnectCompletion, ConnectOffer } from "./connect-types";

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const identifier = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown, max: number): value is string => typeof value === "string" && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
const time = (value: unknown): value is string => typeof value === "string" && value.length < 40 && Number.isFinite(Date.parse(value));
const amount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const duration = (value: unknown): value is 10 | 30 | 60 => value === 10 || value === 30 || value === 60;
const currency = (value: unknown): value is "EUR" | "GBP" => value === "EUR" || value === "GBP";
const taxMode = (value: unknown): value is "none" | "automatic" => value === "none" || value === "automatic";

function invalid(): never { throw new RequestError(502, "Connect returned an invalid response. Try again shortly."); }

/** Explicit DTO projection keeps server identities and provider payloads private. */
export function connectBookingDto(value: unknown): ConnectBooking {
  if (!record(value) || !isConnectBookingId(value.id) || !text(value.speakerId,128) || !text(value.speakerName,200) ||
      !time(value.startsAt) || !time(value.endsAt) || Date.parse(value.endsAt) <= Date.parse(value.startsAt) ||
      !duration(value.durationMinutes) || !amount(value.amountMinor) || !currency(value.currency) || !taxMode(value.taxMode) ||
      Date.parse(value.endsAt) - Date.parse(value.startsAt) !== value.durationMinutes * 60_000 ||
      !["reserved", "open", "paid", "released"].includes(String(value.status)) || !text(value.bookingStatus,80) ||
      typeof value.expiresAt !== "number" || !Number.isSafeInteger(value.expiresAt) || value.expiresAt <= 0 ||
      !(value.financialHold === null || text(value.financialHold,200)) || typeof value.cancellationRequested !== "boolean") return invalid();
  return { id:value.id, speakerId:value.speakerId, speakerName:value.speakerName, startsAt:value.startsAt, endsAt:value.endsAt,
    durationMinutes:value.durationMinutes, amountMinor:value.amountMinor, currency:value.currency, taxMode:value.taxMode,
    status:value.status as ConnectBooking["status"], bookingStatus:value.bookingStatus, expiresAt:value.expiresAt,
    financialHold:value.financialHold, cancellationRequested:value.cancellationRequested };
}

export function connectCompletionDto(value: unknown): ConnectCompletion | null {
  if (value === null || value === undefined) return null;
  if (!record(value) || !["learner", "speaker"].includes(String(value.participantRole)) ||
      !(value.ownDecision === null || value.ownDecision === "completed" || value.ownDecision === "disputed") ||
      typeof value.otherParticipantConfirmed !== "boolean" || typeof value.canConfirm !== "boolean" ||
      !["payment_required", "awaiting_session", "awaiting_confirmation", "completed", "disputed", "verification_hold"].includes(String(value.status)) ||
      !(value.completedAt === null || time(value.completedAt))) return invalid();
  return { participantRole:value.participantRole as ConnectCompletion["participantRole"], ownDecision:value.ownDecision,
    otherParticipantConfirmed:value.otherParticipantConfirmed, status:value.status as ConnectCompletion["status"],
    canConfirm:value.canConfirm, completedAt:value.completedAt };
}

function offerDto(value: unknown): ConnectOffer {
  if (!record(value) || !isConnectBookingId(value.id) || !text(value.speakerId,128) || !text(value.speakerName,200) ||
      !duration(value.durationMinutes) || !amount(value.amountMinor) || !currency(value.currency) || !taxMode(value.taxMode) ||
      !amount(value.revision) || !Array.isArray(value.slots) || value.slots.length > 200) return invalid();
  const minutes = value.durationMinutes;
  const slots = value.slots.map(slot => {
    if (!record(slot) || !text(slot.id,128) || !identifier.test(slot.id) || !time(slot.startsAt) || !time(slot.endsAt) ||
        Date.parse(slot.endsAt) - Date.parse(slot.startsAt) !== minutes * 60_000) return invalid();
    return { id:slot.id, startsAt:slot.startsAt, endsAt:slot.endsAt };
  });
  return { id:value.id, speakerId:value.speakerId, speakerName:value.speakerName, durationMinutes:value.durationMinutes,
    amountMinor:value.amountMinor, currency:value.currency, taxMode:value.taxMode, revision:value.revision, slots };
}

class ConnectUpstreamError extends RequestError {
  constructor(status: number, readonly code: string) {
    super(status, status === 401 ? "Sign in again to continue." : status === 403 ? "This booking is unavailable for this account." :
      status === 404 ? "This booking was not found." : status === 429 ? "Please wait before trying again." :
      status === 409 ? "The booking changed. Refresh its status before trying again." : "Connect is unavailable. Try again shortly.");
  }
}

async function upstream(token: string, path: string, body?: Record<string, unknown>) {
  let response: Response;
  try {
    response = await fetch(`${apiOrigin()}${path}`, { method:body ? "POST" : "GET", cache:"no-store", redirect:"error",
      headers:{ Accept:"application/json", Authorization:`Bearer ${token}`, ...(body ? { "Content-Type":"application/json" } : {}) },
      body:body ? JSON.stringify(body) : undefined, signal:AbortSignal.timeout(25_000) });
  } catch { throw new ConnectUpstreamError(503,"CONNECT_UPSTREAM_UNAVAILABLE"); }
  let data: unknown;
  try { data = await response.json(); } catch { return invalid(); }
  if (!record(data)) return invalid();
  if (!response.ok) {
    const status = [400,401,403,404,409,413,429,503].includes(response.status) ? response.status : 502;
    const code = typeof data.code === "string" && /^[A-Z0-9_]{1,80}$/.test(data.code) ? data.code : "CONNECT_UPSTREAM_UNAVAILABLE";
    throw new ConnectUpstreamError(status,code);
  }
  return { data, status:response.status };
}

export function connectRouteError(error: unknown) {
  if (error instanceof ConnectUpstreamError) return json({ code:error.code, message:error.message },error.status);
  return routeError(error);
}

export async function connectRead(kind: "offers" | "bookings" | "booking", id?: string) {
  try {
    if (kind === "booking" && !isConnectBookingId(id)) throw new RequestError(400,"Invalid booking reference.");
    const { token } = await requireAccount();
    const path = kind === "offers" ? "/app/v1/connect/offers" : `/app/v1/connect/bookings${kind === "booking" ? `/${id}` : ""}`;
    const { data } = await upstream(token,path);
    if (kind === "offers") {
      if (typeof data.available !== "boolean" || !Array.isArray(data.offers) || data.offers.length > 200) return invalid();
      return json({ available:data.available, offers:data.offers.map(offerDto) });
    }
    if (kind === "bookings") {
      if (typeof data.available !== "boolean" || !Array.isArray(data.bookings) || data.bookings.length > 200) return invalid();
      return json({ available:data.available, bookings:data.bookings.map(connectBookingDto) });
    }
    const checkoutUrl = data.url === null || data.url === undefined ? null : connectCheckoutUrl(data.url);
    if ((data.url != null && !checkoutUrl) || (data.verificationPending != null && typeof data.verificationPending !== "boolean")) return invalid();
    const verificationPending = data.verificationPending === true;
    const booking = connectBookingDto(data.booking);
    if (booking.id !== id || (checkoutUrl && booking.status !== "open")) return invalid();
    return json({ booking, completion:connectCompletionDto(data.completion), url:verificationPending ? null : checkoutUrl, verificationPending });
  } catch (error) { return connectRouteError(error); }
}

function exactKeys(body: Record<string, unknown>, keys: string[]) {
  if (Object.keys(body).length !== keys.length || Object.keys(body).some(key => !keys.includes(key))) {
    throw new RequestError(400,"Invalid booking request.");
  }
}

export async function connectWrite(request: Request, action: "book" | "cancel" | "completion", id?: string) {
  try {
    if (action !== "book" && !isConnectBookingId(id)) throw new RequestError(400,"Invalid booking reference.");
    const body = await readJson(request,4096);
    const { token, scope } = await requireAccount();
    if (body.scope !== scope) throw new RequestError(409,"Your account changed. Reload this page before continuing.");
    let payload: Record<string, unknown>;
    if (action === "book") {
      exactKeys(body,["scope","requestId","slotId","offerId","offerRevision","expectedAmountMinor","currency","locale"]);
      if (!isConnectBookingId(body.requestId) || !isConnectBookingId(body.offerId) || typeof body.slotId !== "string" ||
          !identifier.test(body.slotId) || !amount(body.offerRevision) || !amount(body.expectedAmountMinor) ||
          !currency(body.currency) || (body.locale !== "en" && body.locale !== "pt")) throw new RequestError(400,"Choose an available session and current price.");
      payload = { requestId:body.requestId,slotId:body.slotId,offerId:body.offerId,offerRevision:body.offerRevision,
        expectedAmountMinor:body.expectedAmountMinor,currency:body.currency,locale:body.locale };
    } else if (action === "completion") {
      exactKeys(body,["scope","operationId","decision"]);
      if (typeof body.operationId !== "string" || !uuid.test(body.operationId) ||
          (body.decision !== "completed" && body.decision !== "disputed")) throw new RequestError(400,"Choose a valid session confirmation.");
      payload = { operationId:body.operationId,decision:body.decision };
    } else {
      exactKeys(body,["scope","reason"]);
      const reason = typeof body.reason === "string" ? body.reason.trim() : "";
      if (!text(reason,500) || reason.length < 4) throw new RequestError(400,"Enter a short reason for cancellation.");
      payload = { reason };
    }
    const path = `/app/v1/connect/bookings${action === "book" ? "" : `/${id}/${action === "completion" ? "completion" : "cancel"}`}`;
    const { data, status } = await upstream(token,path,payload);
    if (action === "completion") {
      if (data.ok !== true || data.bookingId !== id || typeof data.replayed !== "boolean") return invalid();
      const completion = connectCompletionDto(data.completion);
      if (!completion) return invalid();
      return json({ ok:true, bookingId:id, replayed:data.replayed, completion,
        ...(data.warning === "EARNINGS_RECONCILIATION_PENDING" ? { warning:data.warning } : {}) },status);
    }
    const checkoutUrl = data.url == null ? null : connectCheckoutUrl(data.url);
    if (data.url != null && !checkoutUrl) return invalid();
    const booking = connectBookingDto(data.booking);
    if ((action === "book" && booking.id !== payload.requestId) || (action === "cancel" && booking.id !== id) ||
        (checkoutUrl && booking.status !== "open")) return invalid();
    return json({ booking,url:checkoutUrl,
      cancellationRequested:data.cancellationRequested === true,requiresReview:data.requiresReview === true },status);
  } catch (error) { return connectRouteError(error); }
}
