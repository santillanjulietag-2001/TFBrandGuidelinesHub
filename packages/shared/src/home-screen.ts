import { z } from "zod";

const homeHexSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

export const homeCardSchema = z.object({
  title: z.string().trim().min(1).max(80),
  body: z.string().trim().min(1).max(400),
  button: z.string().trim().min(1).max(40),
  titleColor: homeHexSchema.default("#020F19"),
  bodyColor: homeHexSchema.default("#020F19"),
  buttonColor: homeHexSchema.default("#8BFF6E"),
  buttonFill: homeHexSchema.default("#020F19"),
});

export const homeScreenInputSchema = z.object({
  eyebrow: z.string().trim().min(1).max(40),
  eyebrowKind: z.enum(["text", "image", "asset"]).default("text"),
  eyebrowAssetId: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    z.string().trim().min(1).max(80).nullable().default(null),
  ),
  title: z.string().trim().min(1).max(120),
  intro: z.string().trim().min(1).max(400),
  eyebrowColor: homeHexSchema.default("#00665A"),
  titleColor: homeHexSchema.default("#020F19"),
  introColor: homeHexSchema.default("#020F19"),
  background: z.enum(["color", "image", "video"]),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  cards: z.tuple([homeCardSchema, homeCardSchema]),
});

export type HomeCard = z.infer<typeof homeCardSchema>;
export type HomeScreenInput = z.infer<typeof homeScreenInputSchema>;

export const defaultHomeScreen: HomeScreenInput = {
  eyebrow: "TheFork",
  eyebrowKind: "text",
  eyebrowAssetId: null,
  title: "TheFork Brand Guidelines Hub",
  intro: "The library for TheFork brand files. Open the admin to organize them, or the library to look them up.",
  eyebrowColor: "#00665A",
  titleColor: "#020F19",
  introColor: "#020F19",
  background: "color",
  color: "#8BFF6E",
  cards: [
    {
      title: "Manage the brand",
      body: "For the person who organizes categories and resource records. It asks for the local admin password.",
      button: "Open admin",
      titleColor: "#020F19",
      bodyColor: "#020F19",
      buttonColor: "#8BFF6E",
      buttonFill: "#020F19",
    },
    {
      title: "Look up the brand",
      body: "For everyone else. Browse the published files, read the guidelines, and download what you need.",
      button: "Open library",
      titleColor: "#020F19",
      bodyColor: "#020F19",
      buttonColor: "#8BFF6E",
      buttonFill: "#020F19",
    },
  ],
};
