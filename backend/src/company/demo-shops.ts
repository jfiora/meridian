// What the demo companies sell (frontend/shop.html). Prices in pesos are only
// ever read from here, never from the browser. Photos: frontend/public/shop.
export type Product = { id: string; name: string; detail: string; price: number };
export type Shop = { title: string; intro: string; cover: string; accent: string; sections: { name: string; products: Product[] }[] };

const campo = { id: "campo", name: "Pan de campo", detail: "Masa madre, 600 g", price: 3200 };
const baguette = { id: "baguette", name: "Baguette", detail: "Corteza crocante, 250 g", price: 1600 };
const semillas = { id: "semillas", name: "Pan de semillas", detail: "Sésamo, lino y amapola, 700 g", price: 3900 };

export const SHOPS: Record<string, Shop> = {
  "demo-hoy": {
    title: "Pan recién horneado, todos los días", intro: "Elegí lo que quieras, pagá online y pasá a buscarlo por el local.", cover: "portada-lucia", accent: "#8c3b1f",
    sections: [
      { name: "Facturas y café", products: [
        { id: "medialuna", name: "Medialuna de manteca", detail: "Por unidad", price: 900 },
        { id: "surtido", name: "Media docena de facturas", detail: "Surtidas, del día", price: 4800 },
        { id: "cafe", name: "Café con leche", detail: "Taza de 250 ml", price: 2600 },
      ] },
      { name: "Panes", products: [
        campo, baguette, semillas,
      ] },
      { name: "Tortas", products: [
        { id: "torta", name: "Torta de chocolate", detail: "Porción", price: 4200 },
        { id: "cheesecake", name: "Cheesecake de frutos rojos", detail: "Porción", price: 4600 },
        { id: "brownie", name: "Brownie con nueces", detail: "Porción", price: 3700 },
      ] },
    ],
  },
  "demo-manana": {
    title: "Lo rico del almacén, sin hacer fila", intro: "Hacé tu pedido, pagá online y pasá a buscarlo por el local.", cover: "portada-norte", accent: "#23513a",
    sections: [
      { name: "Almacén", products: [
        { id: "miel", name: "Miel pura de abejas", detail: "Frasco de 500 g", price: 4900 },
        { id: "spaghetti", name: "Spaghetti", detail: "Paquete de 500 g", price: 1900 },
        { id: "pasta", name: "Pasta fresca", detail: "Hecha en el día, 500 g", price: 3800 },
      ] },
      { name: "Frescos", products: [
        { id: "picada", name: "Picada de quesos y fiambres", detail: "Para dos personas", price: 9800 },
        { id: "leche", name: "Leche entera", detail: "Botella de 1 litro", price: 1700 },
        { id: "manzanas", name: "Manzanas rojas", detail: "1 kg", price: 2500 },
      ] },
      { name: "Panes", products: [campo, baguette, semillas] },
    ],
  },
};
SHOPS["demo-ensayo"] = SHOPS["demo-hoy"];
