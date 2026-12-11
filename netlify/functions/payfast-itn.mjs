// Payfast payment notifications (ITN) for the UV DTF gang sheet orders.
// Payfast needs a plain "200 OK" answer, which a Google Apps Script web app can't give
// (it always answers with a redirect), so this passes the notification on to the script.
// The script checks it (signature + asks Payfast to confirm) and marks the order Paid.
const SCRIPTS = {
  live: "https://script.google.com/macros/s/AKfycbzniHEkCr3HPp_GoMbUbZ4nHMYdaF8C5l5061MFTVIY1DlRU8kczoOjEN-2pSGN6-21/exec",
  test: "https://script.google.com/macros/s/AKfycbzwz805Q2BimDPS6xsK4yZbTpD1fsEXgWdnWoK2imeW91QEYmNs9GUumTrHt4BezjMZ/exec" // TEST deployment of the same script (Version 9, Payfast sandbox orders)
};

export default async (req) => {
  if (req.method !== "POST") return new Response("OK");
  const to = new URL(req.url).searchParams.get("to") === "test" ? "test" : "live";
  const target = SCRIPTS[to] || SCRIPTS.live;
  const body = await req.text();
  try {
    const r = await fetch(target, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "payfast_itn", body, ip: req.headers.get("x-nf-client-connection-ip") || "" }),
      redirect: "follow"
    });
    console.log("ITN " + to + ": " + (await r.text()).slice(0, 300));
  } catch (e) {
    console.error("ITN forward failed: " + e.message);
  }
  return new Response("OK", { status: 200 });
};
