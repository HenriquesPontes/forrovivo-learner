// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://learn.example.test/connect"}
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthLanguageProvider } from "@/components/AuthLanguage";
import { ConnectBookingDetail, ConnectHome } from "@/app/connect/ui";

const id = "11111111-1111-4111-8111-111111111111";
const offerId = "22222222-2222-4222-8222-222222222222";
const scope = "fixture-account-scope";
const booking = {id,speakerId:"speaker-one",speakerName:"Speaker One",startsAt:"2027-01-01T12:00:00Z",endsAt:"2027-01-01T12:30:00Z",durationMinutes:30,amountMinor:2500,currency:"EUR",taxMode:"automatic",status:"paid",bookingStatus:"confirmed",expiresAt:1798808400,financialHold:null,cancellationRequested:false};
const completion = {participantRole:"learner",ownDecision:null,otherParticipantConfirmed:false,status:"awaiting_confirmation",canConfirm:true,completedAt:null};
const fetcher = vi.fn<typeof fetch>();
let root:Root;let node:HTMLDivElement;
beforeEach(() => {
  vi.clearAllMocks();vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);vi.stubGlobal("fetch",fetcher);
  vi.stubGlobal("crypto",{randomUUID:vi.fn(() => id)});
  node = document.createElement("div");document.body.appendChild(node);root = createRoot(node);
});
afterEach(async () => {await act(async () => {root.unmount();});node.remove();vi.unstubAllGlobals();});
async function mount(element:React.ReactNode,locale:"en"|"pt"="en") {
  await act(async () => {root.render(<AuthLanguageProvider initialLocale={locale}>{element}</AuthLanguageProvider>);});
}
async function click(text:string) {
  const button = [...node.querySelectorAll("button")].find(button => button.textContent === text);
  expect(button).toBeTruthy();await act(async () => {button!.click();});
}

it("keeps own bookings accessible while paid booking is closed",async () => {
  fetcher.mockImplementation(async path => path === "/api/connect/offers" ? Response.json({code:"CONNECT_CHECKOUT_UNAVAILABLE"},{status:503}) : Response.json({available:false,bookings:[booking]}));
  await mount(<ConnectHome scope={scope}/>);
  expect(node.textContent).toContain("New paid bookings are currently unavailable.");
  expect(node.textContent).toContain("Payment confirmed");
  expect(node.querySelector(`a[href="/connect/bookings/${id}"]`)).toBeTruthy();
  expect([...node.querySelectorAll("button")].some(button => button.textContent === "Continue to payment")).toBe(false);
});

it("shows an explicit empty availability state and Portuguese prices and tax copy",async () => {
  fetcher.mockImplementation(async path => path === "/api/connect/offers" ? Response.json({available:true,offers:[{id:offerId,speakerId:"s",speakerName:"Speaker",durationMinutes:30,amountMinor:2500,currency:"EUR",taxMode:"automatic",revision:1,slots:[]}]}) : Response.json({available:true,bookings:[]}));
  await mount(<ConnectHome scope={scope}/>,"pt");
  expect(node.textContent).toContain("Ainda não há horários disponíveis.");
  expect(node.textContent).toContain("Ainda não tens reservas nesta conta.");
});

it("retains the same booking request ID after an uncertain checkout attempt",async () => {
  fetcher.mockImplementation(async (path,init) => {
    if (path === "/api/connect/offers") return Response.json({available:true,offers:[{id:offerId,speakerId:"s",speakerName:"Speaker",durationMinutes:30,amountMinor:2500,currency:"EUR",taxMode:"automatic",revision:3,slots:[{id:"slot-one",startsAt:booking.startsAt,endsAt:booking.endsAt}]}]});
    if (init?.method === "POST") throw new Error("connection lost");
    return Response.json({available:true,bookings:[]});
  });
  await mount(<ConnectHome scope={scope}/>);
  expect(node.textContent).toContain("€25.00");expect(node.textContent).toContain("Applicable tax is calculated separately");
  await click("Continue to payment");
  expect(node.querySelector(`a[href="/connect/bookings/${id}"]`)).toBeTruthy();
  await click("Retry this checkout");
  const calls = fetcher.mock.calls.filter(([,init]) => init?.method === "POST");
  expect(calls).toHaveLength(2);
  const payload = {scope,requestId:id,slotId:"slot-one",offerId,offerRevision:3,expectedAmountMinor:2500,currency:"EUR",locale:"en"};
  expect(JSON.parse(String(calls[0][1]?.body))).toEqual(payload);
  expect(calls[0][1]?.body).toBe(calls[1][1]?.body);
  expect(node.querySelector("select")?.disabled).toBe(true);
});

it("uses backend completion eligibility and participant role even when local time is different",async () => {
  fetcher.mockResolvedValue(Response.json({booking,completion:{...completion,participantRole:"speaker",status:"awaiting_session",canConfirm:false},url:null}));
  await mount(<ConnectBookingDetail id={id} scope={scope}/>);
  expect(node.textContent).toContain("You are participating as the speaker.");
  expect(node.textContent).toContain("Completion confirmation becomes available after the session ends.");
  expect([...node.querySelectorAll("button")].some(button => button.textContent === "Confirm session completed")).toBe(false);
  expect(node.querySelector("textarea")).toBeNull();
});

it("hides checkout resume while provider verification is pending",async () => {
  fetcher.mockResolvedValue(Response.json({booking:{...booking,status:"open",bookingStatus:"pending_payment"},completion:{...completion,status:"payment_required",canConfirm:false},url:"https://checkout.stripe.com/c/pay/cs_fixture",verificationPending:true}));
  await mount(<ConnectBookingDetail id={id} scope={scope}/>);
  expect(node.textContent).toContain("Payment verification pending");
  expect(node.textContent).toContain("Refresh the status before trying to pay again.");
  expect([...node.querySelectorAll("button")].some(button => button.textContent === "Resume secure checkout")).toBe(false);
});

it("posts completion without authority fields and shows a saved reconciliation hold honestly",async () => {
  fetcher.mockImplementation(async (_path,init) => init?.method === "POST" ? Response.json({ok:true,warning:"EARNINGS_RECONCILIATION_PENDING"},{status:202}) : Response.json({booking,completion,url:null}));
  await mount(<ConnectBookingDetail id={id} scope={scope}/>);
  await click("Confirm session completed");
  const call = fetcher.mock.calls.find(([,init]) => init?.method === "POST");
  expect(call?.[0]).toBe(`/api/connect/bookings/${id}/completion`);
  expect(JSON.parse(String(call?.[1]?.body))).toEqual({scope,operationId:id,decision:"completed"});
  expect(node.textContent).toContain("Confirmation saved. Earnings verification is pending.");
  expect([...node.querySelectorAll("button")].find(button => button.textContent === "Report a problem")?.disabled).toBe(true);
});

it("never infers payment from returning from checkout and explains disputed holds",async () => {
  window.history.replaceState({},"",`/connect/bookings/${id}?checkout=success`);
  fetcher.mockResolvedValue(Response.json({booking:{...booking,status:"open",bookingStatus:"pending_payment"},completion:{...completion,status:"payment_required",canConfirm:false},url:null}));
  await mount(<ConnectBookingDetail id={id} scope={scope}/>);
  expect(node.textContent).toContain("Awaiting payment");expect(node.textContent).not.toContain("Payment confirmed");
  fetcher.mockResolvedValue(Response.json({booking,completion:{...completion,status:"disputed",canConfirm:false},url:null}));
  await click("Refresh status");
  expect(node.textContent).toContain("Session earnings remain on hold for review.");
});
