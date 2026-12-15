// The demo control panel (demo.html): drives the demo companies from a second
// window while the company portal and the investor app are on screen.
type Status = {
  id: string; name: string; noteId: string | null; login: string | null; standing: string | null; accepted: boolean;
  connection: string; subscription: { status: string; amountMinor: number; currency: string } | null;
  salesThisMonthCents: number; sales: { at: number; status: string; gross_minor: number; currency: string; description: string }[];
  remainingCents: number | null; totalCents: number | null;
  installments: { period: string; amountCents: number; salesCents: number | null; state: string }[];
  charges: { id: number; state: string; usdCents: number; creditedCents: number; cardanoTx: string | null }[];
  progress: { running: boolean; step: string; error?: string } | null;
};

const fromUrl = new URLSearchParams(location.search).get("key");
if (fromUrl) { localStorage.setItem("demo-key", fromUrl); history.replaceState(null, "", location.pathname); }
const key = localStorage.getItem("demo-key") ?? "";
const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ars = (minor: number) => `ARS ${(minor / 100).toLocaleString("es-AR", { maximumFractionDigits: 0 })}`;
const scan = (tx: string) => `https://preprod.cardanoscan.io/transaction/${tx}`;
const STATE: Record<string, string> = {
  collected: "Cobrado", bridged: "Convertido a dólares digitales", depositing: "Depositándose en Cardano", deposited: "Pagado a los inversores", review: "En revisión",
};

async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/demo-api${path}`, {
    headers: { "x-demo-key": key, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((json as { error?: string }).error ?? `Error ${r.status}`);
  return json as T;
}

const amounts = new Map<string, string>();
function card(s: Status) {
  const sub = s.subscription?.status === "authorized" || s.subscription?.status === "completed";
  const step = (done: boolean, text: string) => `<li class="${done ? "done" : ""}">${text}</li>`;
  const p = s.progress;
  const deposited = s.charges.find((c) => c.cardanoTx && c.state === "deposited");
  return `<section class="card" data-id="${s.id}">
    <h2>${esc(s.name)}</h2>
    <p class="muted small">Login: ${esc(s.login ?? "—")} · ${s.remainingCents === null ? "" : `debe ${usd(s.remainingCents)} de ${usd(s.totalCents!)}`}</p>
    <div class="row"><a class="button secondary" href="/#/company" target="_blank" rel="noopener">Abrir portal de la empresa</a>
</div>
    <ol class="steps">
      ${step(!!s.noteId, "Nota activa en Cardano preprod, con un inversor")}
      ${step(s.accepted, "La empresa aceptó la deuda")}
      ${step(s.connection === "connected", "Mercado Pago conectado")}
      ${step(s.sales.some((x) => x.status === "paid"), "Primera venta cobrada")}
      ${step(sub, `Suscripción autorizada${s.subscription ? ` (${s.subscription.status})` : ""}`)}
      ${step(!!deposited, "Pago depositado a los inversores")}
    </ol>
    <div class="box"><h3>1 · Un cliente le compra a la empresa</h3>
      <div class="row"><input id="amount-${s.id}" inputmode="numeric" value="${amounts.get(s.id) ?? "290000"}" aria-label="Monto en pesos" />
        <button data-act="sale" ${s.connection === "connected" ? "" : "disabled"}>Crear venta de prueba</button>
        <button class="secondary" data-act="sync">Leer ventas ahora</button></div>
      <p class="muted small">Abre el checkout de Mercado Pago de la empresa: pagá con la cuenta compradora de prueba.</p>
      ${s.sales.length ? `<table>${s.sales.map((x) => `<tr><td>${esc(x.description)} · ${new Date(x.at).toLocaleString("es-AR")}</td><td>${x.currency === "ARS" ? ars(x.gross_minor) : esc(x.currency)} · ${esc(x.status)}</td></tr>`).join("")}</table>
        <p class="small">Ventas del mes: <strong>${usd(s.salesThisMonthCents)}</strong></p>` : ""}
    </div>
    <div class="box"><h3>2 · Pasa un mes</h3>
      <button class="big" data-act="month" ${p?.running || !sub ? "disabled" : ""}>Adelantar un mes</button>
      <p class="muted small">Cierra el mes, Mercado Pago cobra la suscripción (simulado), se convierte y se deposita en la nota.</p>
      ${p ? `<div class="progress ${p.error ? "error" : ""}">${p.running ? "⏳ " : ""}${esc(p.error ?? p.step)}</div>` : ""}
      ${s.installments.length ? `<table>${s.installments.map((i) => `<tr><td>Cuota ${i.period}${i.salesCents === null ? "" : ` · ventas ${usd(i.salesCents)}`}</td><td>${usd(i.amountCents)} · ${i.state}</td></tr>`).join("")}</table>` : ""}
      ${s.charges.length ? `<table>${s.charges.map((c) => `<tr><td>${STATE[c.state] ?? c.state}</td><td>${usd(c.state === "deposited" ? c.creditedCents : c.usdCents)}${c.cardanoTx ? ` · <a href="${scan(c.cardanoTx)}" target="_blank" rel="noopener">ver en Cardano</a>` : ""}</td></tr>`).join("")}</table>` : ""}
    </div>
    <div class="box"><h3>Al terminar</h3>
      <button class="secondary" data-act="release" ${s.connection === "none" && !s.subscription ? "disabled" : ""}>Liberar la cuenta de Mercado Pago</button>
      <button class="secondary" data-act="reset">Reiniciar demo</button>
      <p class="muted small">Liberar: desconecta Mercado Pago y cancela la suscripción, para usar las mismas cuentas de prueba en otra empresa. Reiniciar: además borra términos, ventas y cuotas, para hacer la demo de nuevo con esta empresa.</p>
    </div>
  </section>`;
}

async function load() {
  try {
    const list = await api<Status[]>("/companies");
    for (const s of list) {
      const input = document.getElementById(`amount-${s.id}`) as HTMLInputElement | null;
      if (input) amounts.set(s.id, input.value);
    }
    if (document.activeElement?.tagName !== "INPUT") $("panel").innerHTML = list.map(card).join("") || `<p class="muted">No hay empresas de demo.</p>`;
    $("notice").textContent = "";
  } catch (e) {
    $("panel").innerHTML = `<div class="key card"><h2>Clave del panel</h2><p class="muted">Abrí el link con <code>?key=…</code>.</p></div>`;
    $("notice").textContent = (e as Error).message;
  }
}

document.addEventListener("click", async (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-act]");
  if (!button) return;
  const id = button.closest<HTMLElement>("[data-id]")!.dataset.id!;
  button.disabled = true;
  $("notice").textContent = "";
  try {
    switch (button.dataset.act) {
      case "sale": {
        const amount = Number((document.getElementById(`amount-${id}`) as HTMLInputElement).value.replace(/\D/g, ""));
        window.open((await api<{ url: string }>(`/${id}/sale`, { amount })).url, "_blank", "noopener");
        break;
      }
      case "sync": await api(`/${id}/sync`, {}); break;
      case "month": await api(`/${id}/month`, {}); break;
      case "release":
      case "reset":
        if (button.dataset.sure !== "1") { button.dataset.sure = "1"; button.textContent = "¿Seguro? Tocá de nuevo"; button.disabled = false; return; }
        await api(`/${id}/${button.dataset.act}`, {});
    }
  } catch (e) {
    $("notice").textContent = (e as Error).message;
  }
  await load();
});

void load();
setInterval(() => void load(), 4_000);
