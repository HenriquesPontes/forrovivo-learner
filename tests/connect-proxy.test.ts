import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
const session = vi.hoisted(() => ({ requireAccount:vi.fn() }));
vi.mock("@/lib/session",() => session);
vi.mock("next/navigation",() => ({redirect:(url:string) => {throw new Error(`REDIRECT:${url}`);}}));
import { connectRead, connectWrite } from "@/lib/connect-proxy";
import { connectCheckoutUrl, connectReturnPath, safeSocialReturnPath } from "@/lib/connect-return";
import { requireConnectPage } from "@/lib/connect-page";
import { RequestError } from "@/lib/http";

const origin = "https://learn.example.test";
const id = "11111111-1111-4111-8111-111111111111";
const offerId = "22222222-2222-4222-8222-222222222222";
const token = "private-fixture-token";
const scope = "account-cache-scope";
const url = "https://checkout.stripe.com/c/pay/cs_fixture#fixture";
const booking = {id,speakerId:"speaker-one",speakerName:"Speaker One",startsAt:"2027-01-01T12:00:00Z",endsAt:"2027-01-01T12:30:00Z",
  durationMinutes:30,amountMinor:2500,currency:"EUR",taxMode:"automatic",status:"open",bookingStatus:"pending_payment",
  expiresAt:1798808400,financialHold:null,cancellationRequested:false};
const completion = {participantRole:"learner",ownDecision:null,otherParticipantConfirmed:false,status:"payment_required",canConfirm:false,completedAt:null};
const offer = {id:offerId,speakerId:booking.speakerId,speakerName:booking.speakerName,durationMinutes:30,amountMinor:2500,currency:"EUR",taxMode:"automatic",revision:1,
  slots:[{id:"slot-one",startsAt:booking.startsAt,endsAt:booking.endsAt}]};
const book = {scope,requestId:id,slotId:"slot-one",offerId,offerRevision:1,expectedAmountMinor:2500,currency:"EUR",locale:"en"};
const request = (body:unknown,headers:Record<string,string>={}) => new Request(`${origin}/api/connect/bookings`,{
  method:"POST",headers:{Origin:origin,"Content-Type":"application/json",...headers},body:JSON.stringify(body)});
let fetcher:Mock<typeof fetch>;
beforeEach(() => {
  vi.clearAllMocks();vi.stubEnv("API_ORIGIN","https://api.example.test");
  session.requireAccount.mockResolvedValue({token,scope,account:{appLanguage:"en"}});
  fetcher = vi.fn(async () => Response.json({booking,url}));vi.stubGlobal("fetch",fetcher);
});
afterEach(() => {vi.unstubAllEnvs();vi.unstubAllGlobals();});

describe("Connect browser boundary",() => {
  it("requires a verified server session for reads and writes",async () => {
    session.requireAccount.mockRejectedValue(new RequestError(401,"Sign in to continue."));
    expect((await connectRead("offers")).status).toBe(401);
    expect((await connectWrite(request(book),"book")).status).toBe(401);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("rejects missing and foreign Origin, cross-site metadata, malformed JSON and bounded actual bytes before authentication",async () => {
    const cases = [request(book,{Origin:"https://evil.example"}),request(book,{Origin:""}),request(book,{"Sec-Fetch-Site":"cross-site"})];
    for (const item of cases) expect((await connectWrite(item,"book")).status).toBe(403);
    expect((await connectWrite(request(book,{"Content-Type":"text/plain"}),"book")).status).toBe(415);
    expect((await connectWrite(request({value:"é".repeat(2100)}),"book")).status).toBe(413);
    expect((await connectWrite(request([]),"book")).status).toBe(400);
    expect(session.requireAccount).not.toHaveBeenCalled();expect(fetcher).not.toHaveBeenCalled();
  });
  it("rejects stale account tabs and client identity, role, amount or authority additions",async () => {
    expect((await connectWrite(request({...book,scope:"old-account"}),"book")).status).toBe(409);
    for (const extra of [{accountKey:"attacker"},{role:"speaker"},{paid:true},{token:"attacker"},{amountMinor:1}]) {
      expect((await connectWrite(request({...book,...extra}),"book")).status).toBe(400);
    }
    expect((await connectWrite(request({scope,operationId:id,decision:"completed",role:"speaker"}),"completion",id)).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("forwards one exact quote and idempotent request ID using only the private session bearer",async () => {
    const response = await connectWrite(request(book),"book");
    expect(response.status).toBe(200);expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    const {scope:ignored,...expected} = book;void ignored;
    expect(fetcher).toHaveBeenCalledWith("https://api.example.test/app/v1/connect/bookings",expect.objectContaining({method:"POST",redirect:"error",cache:"no-store",headers:expect.objectContaining({Authorization:`Bearer ${token}`}),body:JSON.stringify(expected)}));
    expect(JSON.stringify(await response.json())).not.toContain(token);
    const retry = await connectWrite(request(book),"book");expect(retry.status).toBe(200);
    expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body)).requestId).toBe(id);
  });
  it("rejects invalid path IDs and quote fields before any upstream request",async () => {
    expect((await connectRead("booking","../../account")).status).toBe(400);
    expect((await connectWrite(request({scope,reason:"cancel please"}),"cancel","not-uuid")).status).toBe(400);
    for (const invalid of [{expectedAmountMinor:-1},{currency:"USD"},{offerRevision:1.5},{requestId:"x"},{slotId:"../x"},{locale:"de"}]) {
      expect((await connectWrite(request({...book,...invalid}),"book")).status).toBe(400);
    }
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("projects public DTOs and discards account keys, bearer tokens and provider payloads",async () => {
    fetcher.mockResolvedValue(Response.json({booking:{...booking,learnerAccountKey:"private-account",token,providerPayload:{secret:"secret"}},completion:{...completion,accountKey:"private-account"},url}));
    const response = await connectRead("booking",id);const data = await response.json();
    expect(data).toEqual({booking,completion,url,verificationPending:false});
    fetcher.mockResolvedValue(Response.json({available:true,offers:[{...offer,accountKey:"private"}]}));
    expect(await (await connectRead("offers")).json()).toEqual({available:true,offers:[offer]});
    fetcher.mockResolvedValue(Response.json({available:false,bookings:[booking]}));
    expect(await (await connectRead("bookings")).json()).toEqual({available:false,bookings:[booking]});
  });
  it("rejects mismatched session durations and unsafe hosted checkout responses",async () => {
    fetcher.mockResolvedValue(Response.json({available:true,offers:[{...offer,slots:[{...offer.slots[0],endsAt:"2027-01-01T12:10:00Z"}]}]}));
    expect((await connectRead("offers")).status).toBe(502);
    fetcher.mockResolvedValue(Response.json({booking:{...booking,durationMinutes:10},url}));
    expect((await connectWrite(request(book),"book")).status).toBe(502);
    for (const bad of ["https://evil.example/c/pay/x","http://checkout.stripe.com/c/pay/x","https://checkout.stripe.com@evil.example/c/pay/x","https://checkout.stripe.com/other"]) {
      fetcher.mockResolvedValue(Response.json({booking,url:bad}));expect((await connectWrite(request(book),"book")).status).toBe(502);
    }
  });
  it("suppresses checkout resume when provider verification is pending",async () => {
    fetcher.mockResolvedValue(Response.json({booking,completion,url,verificationPending:true}));
    expect(await (await connectRead("booking",id)).json()).toEqual({booking,completion,url:null,verificationPending:true});
  });
  it("preserves completion facts and reconciliation warning without accepting a client role",async () => {
    const saved = {...completion,status:"awaiting_confirmation",ownDecision:"completed"};
    fetcher.mockResolvedValue(Response.json({ok:true,bookingId:id,replayed:false,completion:saved,warning:"EARNINGS_RECONCILIATION_PENDING"},{status:202}));
    const response = await connectWrite(request({scope,operationId:offerId,decision:"completed"}),"completion",id);
    expect(response.status).toBe(202);expect(await response.json()).toMatchObject({ok:true,completion:saved,warning:"EARNINGS_RECONCILIATION_PENDING"});
    expect(fetcher).toHaveBeenCalledWith(`https://api.example.test/app/v1/connect/bookings/${id}/completion`,expect.objectContaining({body:JSON.stringify({operationId:offerId,decision:"completed"})}));
    fetcher.mockResolvedValue(Response.json({ok:true,bookingId:id,replayed:false,completion:null}));
    expect((await connectWrite(request({scope,operationId:offerId,decision:"completed"}),"completion",id)).status).toBe(502);
  });
  it("sends cancellation reason only and preserves paid review without claiming a refund",async () => {
    fetcher.mockResolvedValue(Response.json({booking:{...booking,status:"paid",cancellationRequested:true},cancellationRequested:true,requiresReview:true},{status:202}));
    const response = await connectWrite(request({scope,reason:"  Cannot attend this session  "}),"cancel",id);
    expect(response.status).toBe(202);expect(await response.json()).toMatchObject({requiresReview:true,cancellationRequested:true});
    expect(fetcher).toHaveBeenCalledWith(`https://api.example.test/app/v1/connect/bookings/${id}/cancel`,expect.objectContaining({body:JSON.stringify({reason:"Cannot attend this session"})}));
  });
  it("exposes only stable errors and keeps closed sales explicit",async () => {
    fetcher.mockResolvedValue(Response.json({code:"CONNECT_CHECKOUT_UNAVAILABLE",message:"private upstream token"},{status:503}));
    const response = await connectRead("offers");expect(response.status).toBe(503);
    const body = await response.text();expect(body).toContain("CONNECT_CHECKOUT_UNAVAILABLE");expect(body).not.toContain("private upstream token");
  });
});

describe("Connect destinations",() => {
  it("allows only canonical local Connect returns and preserves existing home/account routes",() => {
    expect(connectReturnPath(`/connect/bookings/${id.toUpperCase()}`)).toBe(`/connect/bookings/${id}`);
    expect(safeSocialReturnPath("/home")).toBe("/home");expect(safeSocialReturnPath("/account")).toBe("/account");
    for (const invalid of ["https://evil.example","//evil.example","javascript:alert(1)","/connect?next=//evil.example",`/connect/bookings/${id}?x=1`,`/connect/bookings/${id}#x`,`/connect/bookings/${id}/../x`,"/connect/bookings/%2f%2fevil.example","/connect/bookings/not-a-uuid"]) expect(connectReturnPath(invalid)).toBe("/connect");
  });
  it("returns to the exact allowlisted booking after session expiry",async () => {
    session.requireAccount.mockRejectedValue(new RequestError(401,"expired"));
    await expect(requireConnectPage(`/connect/bookings/${id}`)).rejects.toThrow(`REDIRECT:/connect/sign-in?next=${encodeURIComponent(`/connect/bookings/${id}`)}`);
    await expect(requireConnectPage("https://evil.example")).rejects.toThrow("REDIRECT:/connect/sign-in?next=%2Fconnect");
  });
  it("restricts external checkout navigation to HTTPS Stripe hosted checkout",() => {
    expect(connectCheckoutUrl(url)).toBe(url);
    for (const invalid of ["//checkout.stripe.com/c/pay/x","https://checkout.stripe.com.evil.example/c/pay/x","https://user:pass@checkout.stripe.com/c/pay/x","https://checkout.stripe.com:8443/c/pay/x","https://checkout.stripe.com/","javascript:alert(1)",null]) expect(connectCheckoutUrl(invalid)).toBeNull();
  });
});
