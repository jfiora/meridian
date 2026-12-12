// Photos of the demo companies, bundled with the app so they show at once and
// offline. From Wikimedia Commons under free licenses: the credit is shown with
// the photo on the company page (see assets/companies/CREDITS.md).
import type { ImageSourcePropType } from "react-native";

export const PHOTOS: Record<string, { src: ImageSourcePropType; credit: string }> = {
  "Pampa Foods": { src: require("../../assets/companies/pampa-foods.jpg"), credit: "U.S. Department of Agriculture, CC BY 2.0" },
  "Café Altura": { src: require("../../assets/companies/cafe-altura.jpg"), credit: "Rramirezj, CC0" },
  "Kiri Solar": { src: require("../../assets/companies/kiri-solar.jpg"), credit: "Marta Victoria, CC BY-SA 4.0" },
  "Taller Norte": { src: require("../../assets/companies/taller-norte.jpg"), credit: "Visitor7, CC BY-SA 3.0" },
  "Sur Logistics": { src: require("../../assets/companies/sur-logistics.jpg"), credit: "Kgbo, CC BY-SA 4.0" },
  "Andina Dental": { src: require("../../assets/companies/andina-dental.jpg"), credit: "AuliRaha, CC BY-SA 4.0" },
  "Nodo Health": { src: require("../../assets/companies/nodo-health.jpg"), credit: "Делфина, CC BY-SA 4.0" },
  "Acme Route Optimizer": { src: require("../../assets/companies/acme.jpg"), credit: "Stephen Craven, CC BY-SA 2.0" },
};
