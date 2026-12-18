export interface ConnectPhoneLine {
  id: string;
  label: string;
  localNumber: string;
}

export const AVENCIA_CONNECT_CONFIG = {
  brandName: "AVENCIA",
  displayName: "Avencia",
  category: "Luxury Fragrances",
  tagline: "A Scent Worth Remembering.",
  colors: {
    obsidian: "#000000",
    carbon: "#0A0A0A",
    galleryWhite: "#FFFFFF",
    alabasterPlinth: "#F4F4F4",
  },
  defaultWhatsAppMessage:
    "Hello Avencia! I discovered your brand and would love to explore your fragrances.",
  phoneLines: [
    {
      id: "phone-1",
      label: "CONTACT NUMBER",
      localNumber: "0557513558",
    },
    {
      id: "phone-2",
      label: "CONTACT NUMBER",
      localNumber: "0556703281",
    },
  ] as readonly ConnectPhoneLine[],
} as const;
