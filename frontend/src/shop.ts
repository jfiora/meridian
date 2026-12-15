// A demo company's online shop (shop.html?c=demo-hoy) and the page the customer
// comes back to after paying (paid.html). The cart is paid on the company's own
// Mercado Pago checkout; products and prices come from the API.
import { esc } from "./format";

type Product = { id: string; name: string; detail: string; price: number };
type Shop = { name: string; title: string; intro: string; cover: string; accent: string; open: boolean; sections: { name: string; products: Product[] }[] };

const params = new URLSearchParams(location.search);
const id = params.get("c") ?? params.get("shop") ?? "demo-hoy";
const KEY = `cart-${id}`;
const $ = <T extends HTMLElement = HTMLElement>(x: string) => document.getElementById(x) as T;
const ars = (n: number) => `$ ${n.toLocaleString("es-AR")}`;
const photo = (x: string) => `/shop/${x}.jpg`;
const home = `/shop.html?c=${encodeURIComponent(id)}`;
let cart: Record<string, number> = JSON.parse(sessionStorage.getItem(KEY) ?? "{}");

async function api<T>(path = "", body?: unknown): Promise<T> {
  const r = await fetch(`/demo-api/shop/${encodeURIComponent(id)}${path}`, body === undefined ? {}
    : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await r.json().catch(() => ({})) as T & { error?: string };
  if (!r.ok) throw new Error(json.error ?? "No pudimos conectarnos con la tienda. Probá de nuevo.");
  return json;
}

const stepper = (p: Product) => `<span class="qty"><button type="button" data-add="-1" data-id="${p.id}" aria-label="Quitar uno: ${esc(p.name)}">−</button><span>${cart[p.id]}</span><button type="button" data-add="1" data-id="${p.id}" aria-label="Agregar uno: ${esc(p.name)}">+</button></span>`;

function storefront(shop: Shop) {
  const products = shop.sections.flatMap(s => s.products);
  const dialog = $<HTMLDialogElement>("cart"), pay = $<HTMLButtonElement>("pay");
  const anchor = (i: number) => `seccion-${i + 1}`;
  $("shop").innerHTML = `<p class="notice">Pedí online y retirá en el local sin cargo</p>
    <header class="top"><div class="wrap"><a class="brand" href="${home}">${esc(shop.name)}</a>
      <nav>${shop.sections.map((s, i) => `<a href="#${anchor(i)}">${esc(s.name)}</a>`).join("")}</nav>
      <button type="button" class="open-cart" data-open>Carrito <span class="count" id="count"></span></button></div></header>
    <div class="cover"><div><h1>${esc(shop.title)}</h1><p>${esc(shop.intro)}</p><a class="main" href="#${anchor(0)}">Ver productos</a></div><img src="${photo(shop.cover)}" alt="" /></div>
    <main class="wrap">${shop.sections.map((s, i) => `<section id="${anchor(i)}"><h2>${esc(s.name)}</h2><div class="grid">${s.products.map(p => `<article class="product">
      <img src="${photo(p.id)}" alt="${esc(p.name)}" /><strong>${esc(p.name)}</strong><span class="muted">${esc(p.detail)}</span>
      <div class="buy"><span class="price">${ars(p.price)}</span><span data-slot="${p.id}"></span></div></article>`).join("")}</div></section>`).join("")}</main>
    <footer><div class="wrap muted"><span>${esc(shop.name)}</span><span>Pagos con Mercado Pago</span></div></footer>`;

  const paint = () => {
    sessionStorage.setItem(KEY, JSON.stringify(cart));
    const lines = products.filter(p => cart[p.id] > 0);
    $("count").textContent = String(lines.reduce((n, p) => n + cart[p.id], 0));
    for (const p of products) document.querySelector(`[data-slot="${p.id}"]`)!.innerHTML = cart[p.id] > 0 ? stepper(p)
      : `<button type="button" class="add" data-add="1" data-id="${p.id}" aria-label="Agregar ${esc(p.name)}">Agregar</button>`;
    $("lines").innerHTML = lines.map(p => `<div class="line"><img src="${photo(p.id)}" alt="" /><div><strong>${esc(p.name)}</strong><br />${stepper(p)}</div><span>${ars(p.price * cart[p.id])}</span></div>`).join("")
      || `<p class="muted" style="padding:24px 0">Tu carrito está vacío.</p>`;
    $("total").textContent = ars(lines.reduce((n, p) => n + p.price * cart[p.id], 0));
    $("foot").hidden = !lines.length;
    pay.disabled = !shop.open;
    $("error").textContent = shop.open ? "" : "Por el momento la tienda no está tomando pagos.";
  };

  document.addEventListener("click", event => {
    const target = event.target as HTMLElement;
    if (target.closest("[data-open]")) return dialog.showModal();
    if (target.closest("[data-close]") || target === dialog) return dialog.close();
    const b = target.closest<HTMLButtonElement>("button[data-id]");
    if (!b) return;
    const product = b.dataset.id!, inCart = !!b.closest("dialog");
    cart[product] = Math.min(20, Math.max(0, (cart[product] ?? 0) + Number(b.dataset.add)));
    paint();
    // The buttons were painted again: keep the keyboard where it was.
    const again = document.querySelectorAll<HTMLButtonElement>(`${inCart ? "dialog" : "#shop"} button[data-id="${product}"]`);
    (Array.from(again).find(x => x.dataset.add === b.dataset.add) ?? again[0])?.focus({ preventScroll: true });
  });
  pay.addEventListener("click", async () => {
    $("error").textContent = "";
    pay.disabled = true;
    pay.textContent = "Abriendo Mercado Pago…";
    try {
      const { url } = await api<{ url: string }>("/checkout", { items: cart });
      const lines = products.filter(p => cart[p.id] > 0).map(p => ({ name: p.name, quantity: cart[p.id], price: p.price }));
      sessionStorage.setItem(`order-${id}`, JSON.stringify(lines));
      location.href = url;
    } catch (e) {
      $("error").textContent = (e as Error).message;
      pay.textContent = "Pagar con Mercado Pago";
      pay.disabled = false;
    }
  });
  // The browser's back button from Mercado Pago restores the page mid-payment.
  addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
  paint();
}

function receipt(shop: Shop) {
  const status = params.get("status"), approved = status === "approved";
  const order = JSON.parse(sessionStorage.getItem(`order-${id}`) ?? "[]") as { name: string; quantity: number; price: number }[];
  if (approved) sessionStorage.removeItem(KEY);
  const [title, text] = approved ? ["¡Gracias por tu compra!", "Recibimos tu pago. Ya estamos preparando tu pedido."]
    : status === "pending" || status === "in_process" ? ["Tu pago está pendiente", "Mercado Pago te avisa cuando se apruebe."]
    : ["El pago no se completó", "No te cobramos nada. Tu carrito sigue guardado."];
  const number = params.get("payment_id");
  $("paid").innerHTML = `<header class="top"><div class="wrap"><a class="brand" href="${home}">${esc(shop.name)}</a></div></header>
    <main class="receipt"><h1>${title}</h1><p class="muted">${text}</p>
      ${order.length ? `<div class="box">${order.map(x => `<p class="sum"><span>${x.quantity} × ${esc(x.name)}</span><span>${ars(x.quantity * x.price)}</span></p>`).join("")}
        <p class="sum total"><span>Total</span><span>${ars(order.reduce((n, x) => n + x.quantity * x.price, 0))}</span></p>
        ${approved && number ? `<p class="muted">Pago de Mercado Pago n.º ${esc(number)}</p>` : ""}</div>` : `<div style="height:32px"></div>`}
      <a class="main" href="${home}">${approved ? "Volver a la tienda" : "Volver al carrito"}</a></main>`;
}

try {
  const shop = await api<Shop>();
  document.title = shop.name;
  document.documentElement.style.setProperty("--accent", shop.accent);
  if ($("paid")) receipt(shop); else storefront(shop);
} catch (e) {
  ($("shop") ?? $("paid")).innerHTML = `<p class="wrap error" style="padding:64px 0">${esc((e as Error).message)}</p>`;
}
