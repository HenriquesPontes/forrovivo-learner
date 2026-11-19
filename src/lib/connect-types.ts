export type ConnectCurrency = "EUR" | "GBP";
export type ConnectOffer = {
  id: string; speakerId: string; speakerName: string; durationMinutes: 10 | 30 | 60;
  amountMinor: number; currency: ConnectCurrency; taxMode: "none" | "automatic"; revision: number;
  slots: { id: string; startsAt: string; endsAt: string }[];
};
export type ConnectBooking = {
  id: string; speakerId: string; speakerName: string; startsAt: string; endsAt: string;
  durationMinutes: 10 | 30 | 60; amountMinor: number; currency: ConnectCurrency;
  taxMode: "none" | "automatic"; status: "reserved" | "open" | "paid" | "released";
  bookingStatus: string; expiresAt: number; financialHold: string | null; cancellationRequested: boolean;
};
export type ConnectCompletion = {
  participantRole: "learner" | "speaker";
  ownDecision: "completed" | "disputed" | null;
  otherParticipantConfirmed: boolean;
  status: "payment_required" | "awaiting_session" | "awaiting_confirmation" | "completed" | "disputed" | "verification_hold";
  canConfirm: boolean; completedAt: string | null;
};
