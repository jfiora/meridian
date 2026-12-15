// A demo company's shop (shop.html?c=demo-hoy): a cart that is paid on the
// company's own Mercado Pago checkout. Prices come from the API.
import { esc } from "./format";

type Shop = { name: string; tagline: string; open: boolean; products: { id: string; icon: string; name: string; price: number }[] };

const id = new URLSearchParams(location.search).get("c") ?? "demo-hoy";
const KEY = `cart-${id}`;
const $ = (x: string) => document.getElementById(x)!;
const ars = (n: number) => `$ ${n.toLocaleString("es-AR")}`;
const pay = $("pay") as HTMLButtonElement;
let shop: Shop;
let cart: Record<string, number> = JSON.parse(sessionStorage.getItem(KEY) ?? "{}");

async function api<T>(path = "", body?: unknown): Promise<T> {
  const r = await fetch(`/demo-api/shop/${encodeURIComponent(id)}${path}`, body === undefined ? {}
    : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await r.json().catch(() => ({})) as T & { error?: string };
  if (!r.ok) throw new Error(json.error ?? "La tienda no responde. Probá de nuevo.");
  return json;
}

function paint() {
  sessionStorage.setItem(KEY, JSON.stringify(cart));
  const lines = shop.products.filter(p => cart[p.id] > 0);
  $("cart").innerHTML = lines.length ? `${lines.map(p => `<div class="line"><span>${esc(p.name)}</span><span>${ars(p.price * cart[p.id])}</span>
      <div class="qty"><button type="button" data-add="-1" data-id="${p.id}" aria-label="Quitar uno: ${esc(p.name)}">−</button><span>${cart[p.id]}</span>
      <button type="button" data-add="1" data-id="${p.id}" aria-label="Agregar uno: ${esc(p.name)}">+</button></div></div>`).join("")}
    <div class="total"><span>Total</span><span>${ars(lines.reduce((n, p) => n + p.price * cart[p.id], 0))}</span></div>` : `<p class="muted">Todavía no agregaste nada.</p>`;
  pay.disabled = !lines.length || !shop.open;
}

document.addEventListener("click", event => {
  const b = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-id]");
  if (!b) return;
  const product = b.dataset.id!;
  cart[product] = Math.min(20, Math.max(0, (cart[product] ?? 0) + Number(b.dataset.add)));
  paint();
});

pay.addEventListener("click", async () => {
  $("error").textContent = "";
  pay.disabled = true;
  pay.textContent = "Abriendo Mercado Pago…";
  try {
    location.href = (await api<{ url: string }>("/checkout", { items: cart })).url;
  } catch (e) {
    $("error").textContent = (e as Error).message;
    pay.textContent = "Pagar con Mercado Pago";
    pay.disabled = false;
  }
});
// Coming back from Mercado Pago with the browser's back button restores the page as it was left.
addEventListener("pageshow", e => { if (e.persisted) location.reload(); });

try {
  shop = await api<Shop>();
  document.title = shop.name;
  $("name").textContent = shop.name;
  $("tagline").textContent = shop.tagline;
  $("products").innerHTML = shop.products.map(p => `<article><span class="icon" aria-hidden="true">${p.icon}</span><strong>${esc(p.name)}</strong>
    <span class="price muted">${ars(p.price)}</span><button type="button" data-add="1" data-id="${p.id}" aria-label="Agregar ${esc(p.name)}">Agregar</button></article>`).join("");
  if (!shop.open) $("error").textContent = "La tienda todavía no puede cobrar: falta conectar Mercado Pago.";
  paint();
} catch (e) {
  $("error").textContent = (e as Error).message;
}
