const bookingId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export type ConnectReturnPath = "/connect" | `/connect/bookings/${string}`;

/** A sign-in return path is a local route, never a URL supplied to navigation. */
export function connectReturnPath(value: unknown): ConnectReturnPath {
  if (value === "/connect") return value;
  if (typeof value === "string" && value.startsWith("/connect/bookings/") && bookingId.test(value.slice(18))) {
    return `/connect/bookings/${value.slice(18).toLowerCase()}`;
  }
  return "/connect";
}

export function safeSocialReturnPath(value: unknown): "/home" | "/account" | ConnectReturnPath {
  if (value === "/home" || value === "/account") return value;
  return connectReturnPath(value);
}

export function isConnectBookingId(value: unknown): value is string {
  return typeof value === "string" && bookingId.test(value);
}

/** Hosted checkout is the only external destination the booking UI can open. */
export function connectCheckoutUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 4096) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "checkout.stripe.com" && !url.username && !url.password &&
      url.port === "" && url.pathname.startsWith("/c/pay/") ? url.href : null;
  } catch { return null; }
}
