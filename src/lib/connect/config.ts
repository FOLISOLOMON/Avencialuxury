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
    deepBurgundy: "#451E2D",
    warmIvory: "#F3EBDD",
  },
  defaultWhatsAppMessage:
    "Hello Avencia! I discovered your brand and would love to explore your fragrances.",
  phoneLines: [
    {
      id: "phone-1",
      label: "CONTACT NUMBER",
      localNumber: "0556703281",
    },
    {
      id: "phone-2",
      label: "CONTACT NUMBER",
      localNumber: "0557513558",
    },
  ] as readonly ConnectPhoneLine[],
} as const;
