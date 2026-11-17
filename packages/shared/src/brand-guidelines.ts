type GuidelineCombination = {
  id: string;
  label: string;
  note: string;
  colorIds: string[];
};

type GuidelineSection = {
  id: string;
  title: string;
  kind: "files" | "text" | "combinations";
  body: string;
  images: [];
  files: [];
  combinations: GuidelineCombination[];
};

export type BrandGuidelineDocument = {
  intro: string;
  sections: GuidelineSection[];
};

function text(id: string, title: string, body: string): GuidelineSection {
  return { id, title, kind: "text", body: body.trim(), images: [], files: [], combinations: [] };
}

function downloads(id: string, title: string, body: string): GuidelineSection {
  return { id, title, kind: "files", body: body.trim(), images: [], files: [], combinations: [] };
}

function mixes(id: string, title: string, body: string, combinations: GuidelineCombination[]): GuidelineSection {
  return { id, title, kind: "combinations", body: body.trim(), images: [], files: [], combinations };
}

const logos: BrandGuidelineDocument = {
  intro:
    "The logo is the beacon of the brand. It comes from the platform “The best things in life happen around the table”. The Fork symbol is meant to feel bold, friendly and full of the energy of people gathering.",
  sections: [
    text(
      "concept",
      "Concept",
      `The symbol has three prongs, one for each reason the brand exists:

01. Bring people together
02. Feed the human spirit
03. Champion restaurant culture

It is a distinct, ownable mark with a strong and bold personality. It sits at an angle inside a circle that is perfectly imperfect. Rounded forms meet straight edges, so the Fork feels characterful rather than mechanical.`,
    ),
    text(
      "construction",
      "Construction",
      `The curves in the wordmark echo the symbol. A light stroke keeps the name refined and still full of personality.

The wordmark is never used on its own. The symbol is always present. Always use the artwork supplied.`,
    ),
    downloads(
      "primary-logo",
      "Primary logo",
      `The horizontal lock-up is the primary logo. Use it whenever the format allows, so the brand keeps its equity.

In the product it appears on the splash screen. On the website it runs throughout. In print it is the main logo on applications such as billboards.`,
    ),
    downloads(
      "logo-suite",
      "Logo suite",
      `The suite is the horizontal lock-up, the vertical lock-up and the symbol.

The vertical lock-up is the secondary arrangement. The symbol alone is reserved for small or extreme formats. Inside the product, once someone is past the splash screen, the symbol can take over.`,
    ),
    text(
      "colour-usage",
      "Colour usage",
      `Core combinations are for top-level brand moments. They give Pea the lead and keep the logo legible.

Primary: Mint on Pea.
Secondary: Pea on Mint, and Mint on Parsnip.

Where possible, the logo is always seen in one of the greens. These pairings are what give the mark its standout.`,
    ),
    text(
      "sizing",
      "Sizing",
      `Give every logo room to breathe. X is the height of the symbol. The clear space around the artwork is:

Symbol: 1/3 X
Horizontal lock-up: 1/3 X
Vertical lock-up: 1/4 X

Minimum height, so the wordmark and the symbol stay legible:

Symbol: 20 px or 6 mm
Horizontal lock-up: 20 px or 6 mm
Vertical lock-up: 40 px or 12 mm

Always use the artwork supplied. For sizes inside a layout, follow the layout system.`,
    ),
    text(
      "usage",
      "Usage",
      `Digital and print both lead with the primary lock-up. Drop back to the symbol only when the format is small or extreme.

Product: horizontal lock-up on the splash screen, symbol once inside the app.
Website: horizontal lock-up throughout.
Print: horizontal lock-up as the main asset.`,
    ),
    text(
      "sub-brands",
      "Sub-brands",
      `The architecture is built to last. Products, services and events sit under one parent brand, so TheFork grows as a single name.

Every sub-brand is the parent logo plus the sub-brand name, set in Valizas Regular. Leave a space of X between the wordmark and that name.

Primary usage is the same for all of them: Mint on a Pea background. TheFork Festival and TheFork Summer keep Pea as the background and add coloured shapes to signal that the moment is festive.

Secondary usage is for differentiation, and only where TheFork is already present, such as inside the app or in an email from TheFork. Secondary colours add personality, and each colour belongs to one sub-brand.

TheFork Manager, TheFork Festival and TheFork Summer lead with primary usage. Secondary usage is for contrast, for example alternating in a video, and there should still be more primary than secondary.`,
    ),
    text(
      "partner-lockups",
      "Partner lock-ups",
      `A partner logo is separated from TheFork by a 1 pt stroke, the same height as the wordmark, with 2X of space on each side. The partner logo matches the height of the wordmark.

Partnerships use the primary lock-up and the primary colours.

If a full Pea background does not meet the partner’s own rules, a white or Parsnip shape can sit behind their logo. If a full Pea background is not possible, a Pea shape can sit under TheFork so the primary combination stays intact.`,
    ),
    text(
      "dos-and-donts",
      "Do’s and don’ts",
      `Do not change the proportions or the position of a lock-up.
Do not stretch a logo.
Do not rotate a logo.
Do not outline a logo.
Do not use a colour combination that is hard to read.
Do not replace the wordmark with another typeface.`,
    ),
  ],
};

const color: BrandGuidelineDocument = {
  intro:
    "TheFork is a green brand. Pea leads, with Kale and Mint beside it. The secondary palette adds the warm and cool colours. Squid and Parsnip are the neutrals. Maximising Pea is the golden rule.",
  sections: [
    downloads(
      "primary-palette",
      "Primary palette",
      `Pea is the hero green, inspired by fresh food. It is distinctive and full of energy, and it needs to be used consistently.

Kale is the mid green and Mint is the dark green. Together they give the green world flex and variation.`,
    ),
    downloads(
      "secondary-palette",
      "Secondary palette",
      `The secondary palette adds depth and flexibility. It stands for the range of experiences and flavours TheFork offers. Each family has a light, mid and dark tone. Use these colours in secondary brand moments, not as the lead of a hero moment.`,
    ),
    downloads(
      "neutral-palette",
      "Neutral palette",
      `Squid is an off-black and Parsnip is an off-white. They are warmer than a pure black and white. They are mainly for internal communications, such as presentations, and for illustration.

Never use Squid as a full background. It is only for type, outlines and strokes. There is no Pantone for either neutral. Use CMYK.`,
    ),
    mixes(
      "two-colour",
      "Two-colour combinations",
      `Two-colour combinations are for backgrounds and type. They use the light tone and the dark tone. A mid-tone is never a background and never type.

Primary: Mint on Pea. Maximise this pairing. It is how the brand becomes recognisable.
Secondary: Pea on Mint. Use it only when the primary pairing is not possible, or to contrast with a previous frame. In a video the two can alternate, as long as the primary pairing still takes the larger share.`,
      [
        { id: "two-primary", label: "Primary", note: "Maximise this pairing. It is how the brand becomes recognisable.", colorIds: ["Pea", "Mint"] },
        { id: "two-secondary", label: "Secondary", note: "Use it only when the primary pairing is not possible.", colorIds: ["Mint", "Pea"] },
      ],
    ),
    mixes(
      "three-colour",
      "Three-colour combinations",
      `Three-colour combinations belong to the radiating graphic device. The light tone is the first layer, the dark tone is the second, and the mid tone is the third. They can sit on a light or dark background, never on a mid-tone background.

Primary: Pea, Mint and Kale on Pea.
Secondary: Pea, Mint and Kale on Mint.

In a secondary brand moment, a green radiating device can sit on any light or dark background. A radiating device in complementary colours can only sit on a complementary background.`,
      [
        { id: "three-primary", label: "Primary", note: "Pea, Mint and Kale on Pea.", colorIds: ["Pea", "Mint", "Kale"] },
        { id: "three-secondary", label: "Secondary", note: "Pea, Mint and Kale on Mint.", colorIds: ["Mint", "Pea", "Kale"] },
      ],
    ),
    mixes(
      "tonal",
      "Tonal combinations",
      `Tonal combinations are for the singular graphic device.

Green, light: Kale over a Pea background, with type in Mint. For very small type, switch to Squid so it stays readable.
Green, dark: Kale over a Mint background, with type in Pea. For very small type, switch to Parsnip.

Complementary tonal combinations are for secondary brand moments only.
Light: the light tone over a mid-tone background, with type in the dark tone.
Dark: the dark tone over a mid-tone background, with type in Parsnip.

A mid-tone is never a background colour.`,
      [
        { id: "tonal-light", label: "Green, light", note: "Kale over a Pea background, with type in Mint.", colorIds: ["Pea", "Kale", "Mint"] },
        { id: "tonal-dark", label: "Green, dark", note: "Kale over a Mint background, with type in Pea.", colorIds: ["Mint", "Kale", "Pea"] },
      ],
    ),
    text(
      "hierarchy",
      "Hierarchy",
      `Communications lead with the hero green, with the neutral palette and the supporting greens alongside it. They support the visual. They are never the core. Complementary colours stay sparing, once the audience already knows the parent brand, for example in a presentation or a brochure. They can also introduce a new offer, service or deal when it needs to stand out.

A marketing layout is about half hero and supporting greens, a quarter neutral, and a quarter complementary.

Digital, in the app and on the website, still leads with Pea and the supporting greens in hero moments and calls to action, then uses them more sparingly so they keep their impact. Neutrals carry type and backgrounds, so the experience stays clear. Complementary colours add short moments of impact after the brand has already been introduced, and they bring focus back to calls to action together with the greens.

A digital screen is about half neutral, a quarter core palette, and a quarter complementary.`,
    ),
    text(
      "dos-and-donts",
      "Do’s and don’ts",
      `Do not lead a hero moment with complementary colours.
Do not invent two-colour or three-colour combinations.
Do not use a mid-tone as a background or for type.
Do not create new colours or tints.
Do not use gradients.`,
    ),
  ],
};

const typography: BrandGuidelineDocument = {
  intro:
    "Our typography is a visual representation of our brand voice; it is flavoursome, distinctive and full of personality. A simple typographic system allows us to dial up or down the level of expression across the brand.",
  sections: [
    downloads(
      "primary-typeface",
      "Primary typeface",
      `Our brand typeface is Valizas by Luzi Type. Valizas is a characterful and unique sans serif with curves that reflect the forms within our Fork symbol.

We use four weights across our communications: Regular, Semibold, Semibold Italic and Black.`,
    ),
    text(
      "hero-type",
      "Hero type",
      `Our typographic system consists of Hero type, Headline type and Helpful type.

Hero type is sensory and 3-dimensional. It brings to life our onomatopoeic words and plosive sounds and heroes singular titles. It is used as a hero graphic element within top level brand moments to entice and build anticipation in both digital and communications.

For a more refined effect, use semibold. For a more impactful effect, use black.

We create Hero type in Adobe Illustrator using the Plane tool within the Extrude and Materials panel. Play with the custom rotation presets until you get the desired effect.`,
    ),
    text(
      "headline-type",
      "Headline type",
      `In Headline type we lead with Valizas Semibold. This is our base weight.

We use Semibold italic to emphasise the natural stresses in our tone of voice and Black to add impact. Per headline, there should be a maximum of one word in each of these weights.

If using multiple weights is not appropriate for the touchpoint, use Semibold only.`,
    ),
    text(
      "helpful-type",
      "Helpful type",
      `Within communications, Helpful type is used in functional moments like sub copy, body copy, CTAs and URLs.

Within the website, Helpful type is used in intros only. We use Valizas Semibold only. Our alternate typeface is used for body copy.`,
    ),
    downloads(
      "montserrat",
      "Alternate typeface",
      `Our alternate typeface is Montserrat. It is a vertically centred Google font that has been created for use in digital. It has been selected for its visual similarities to our brand typeface, Valizas.

The Montserrat family includes a wide variety of weights. We use Medium, Semibold, Semibold Italic and Black.

Montserrat is used for product and as an alternative brand typeface when the touchpoint does not support Valizas.

Within communications, we use Montserrat in Google Slides for all copy. We can recreate our Headline type using the different weights of Montserrat.
Within the website, we use Montserrat for body copy, buttons and functional type.
Within product, we use Montserrat everywhere except H1, where we use Valizas Semibold.`,
    ),
    text(
      "dos-and-donts",
      "Do’s and don’ts",
      `Follow this guide so the typefaces are displayed properly.

Do not stretch, distort or add any effects to the type.
Do not use headline type styles in body or sub copy.
Do not use hero type styles for long sentences.
Do not use tracking or leading outside of this guidance.
Do not use the alternate typeface in top-level brand moments.`,
    ),
  ],
};

const graphicDevice: BrandGuidelineDocument = {
  intro:
    "Our graphic device represents the human spirit. Fed by experiences of good food and good company, it radiates out from people, places and things.",
  sections: [
    text(
      "concept",
      "The three whys",
      `Each shape within our graphic device represents one of our 3 whys:

1. Bring people together. One shape formed of multiple circles.
2. Feed the human spirit. An imperfect form with rounded curves that feel inclusive and warm.
3. Champion restaurant culture. Our interpretation of a star, signifying quality and integrity.`,
    ),
    text(
      "construction",
      "Construction",
      `The forms of our graphic devices are inspired by the angles, straights and curves of our symbol.`,
    ),
    text(
      "usage",
      "How to use it",
      `Our graphic device can be used in two ways.

Together: the shapes represent coming together. They can be used on their own, with imagery, type or as pattern.

Radiating: the forms represent sharing experiences. They radiate out from people, food and drinks.`,
    ),
    downloads(
      "singular-forms",
      "Singular forms",
      `Singular forms use our two-colour combinations for imagery and tonal combinations for type and pattern.

When creating clusters, use multiple colour combinations. Any light, mid or dark tone can sit on any background. The central form should always be in the light or dark tone that complements the background colour.

The primary combination leads with the hero green. The secondary combination leads with the supporting greens.`,
    ),
    downloads(
      "radiating-forms",
      "Radiating forms",
      `Radiating forms use our three-colour combinations. They can be applied on all dark and light backgrounds. We never use a mid-tone as a background.

The light tone is the first layer, the dark tone is the second, and the mid tone is the third.

Primary: Pea, Mint and Kale on Pea.
Secondary: Pea, Mint and Kale on Mint.

In a secondary brand moment, a green radiating device can sit on any light or dark background. A radiating device in complementary colours can only sit on a complementary background.`,
    ),
    text(
      "dos-and-donts",
      "Do’s and don’ts",
      `Follow this clear Do's & Don'ts guide to ensure you display properly our graphic device.

Do not use a mid-tone as a background.
Do not set the central form in a tone other than the light or dark tone that complements the background.
Do not replace the shapes supplied in this folder.`,
    ),
  ],
};

const toneOfVoice: BrandGuidelineDocument = {
  intro:
    "Our voice carries the brand’s values. Words are one of the key ingredients: they bring people together, open a connection and brighten a day. The voice can move from punchy to poetic, and it stays human.",
  sections: [
    text(
      "our-voice",
      "Our voice",
      `We embrace the rhythm of life.
We love to celebrate conversation, connection and culinary sensation.
At the core is a passion for the real and the raw. A distinctly human spirit lets the voice flex and flow, from the punchy to the poetic.`,
    ),
    text(
      "principles",
      "Our principles",
      `Familiar — Warm, wholesome, inviting.
Write with a welcoming tone. The language is inclusive and uncomplicated, and it invites everyone to the table. The wording should feel warm, confident and like good company.

Spirited — Energetic, passionate, honest.
Write from the heart. Share genuine passion, pride and a point of view. Capture real moments with real emotion. Use an active voice that invites participation. Be bold, and stay positive and bright.

Irresistible — Sensory, vivid, evocative.
Use mouthwatering language. From tastes to textures, tantalise the senses. Mix imperatives with long and short sentences that tease, intrigue and build anticipation. TheFork feeds the human spirit, so dining should always feel worth looking forward to.

Playful — Playful, uplifting, inspiring.
Write with a playful and slightly poetic tone. The voice should make someone smile. Make it memorable: repetitive sounds can sit and simmer, a foodie pun can land just for fun, and onomatopoeia or rhyme can appear. Neither is required every time.`,
    ),
    text(
      "attitude",
      "Our attitude",
      `We bring everyone to the table.
Optimistic, inspirational language invites people in. Let positivity and anticipation show. Keep headlines short and simple. Words like “we” and “let’s” bring everyone to the table. Speak with pride and passion. Playfulness and punchy sentences keep the writing warm, not weak.

We’re playful but punchy.
Indulge in the playful and the poetic, and know when to keep it short and sweet. A playful tone can mix with a defiant spirit so the line cuts through and gets attention.

We’re full of heart.
Share the real and the raw. Short sentences and plosive sounds build excitement and pace. A point of view does not need to be shouted. Speak with confidence and use punctuation on purpose. An exclamation mark can be great. Used in every other sentence, it loses its power and feels insincere.`,
    ),
    text(
      "personality",
      "Our personality",
      `Onomatopoeia and playful plosive sounds carry the human spirit. Sensory language that is perfectly imperfect is something the brand can own. It brings distinctive moments to life across the user journey.

Use onomatopoeia to tell stories and to make the booking experience feel rich and full of flavour. Pair that expressive language with functional, stripped-back copy so delight and connection show up through the whole experience.`,
    ),
    text(
      "persona",
      "Our brand persona",
      `Think of TheFork as a globe-trotting friend. They are a polyglot, at ease in any situation, shaped by a global identity.

They are approachable, warm and inclusive, and they always pull up another chair. They look after the table, and they take pride in organising things for other people. They know the places worth trying, and they can also be trusted for the local favourite and the traditional spot in any city.

They are trustworthy and loyal, with helpful advice and honest recommendations. They are spirited about what matters to them, and they stand up for the industry. They are the friend you want in your corner, and every time you dine out.`,
    ),
    text(
      "the-name",
      "The name",
      `The brand name is always written TheFork. Capitalise the T and the F only. There is never a space between The and Fork.

Sub-brands follow the same pattern. Capitalise only the first letter of the sub-brand name.

TheFork Pay
TheFork Yums
TheFork Manager
TheFork Insider`,
    ),
    text(
      "spelling-and-format",
      "Spelling and format",
      `External communication uses UK English, so the brand reads as one voice.

Flavour, not flavor.
Savour, not savor.
Optimise, not optimize.
Cancelled, not canceled.
Catalogue, not catalog.

Use sentence case. The exceptions are settings, and product or feature names that are already capitalised in the product.

Sign up with TheFork to gain access to the widest community of loyal diners.
Give the gift of an incredible restaurant experience with TheFork Gift Card.`,
    ),
    text(
      "dates-and-numbers",
      "Dates, time and numbers",
      `Dates use DD/MM/YYYY.
This offer expires 21/11/2023, don’t miss out!

Time uses the 24-hour clock.
Your reservation is set for 19:30 tonight. Bring your appetite…

Percentages do not take a minus sign.
Get 50% off your meal.
Enjoy up to 50% off during summer.`,
    ),
    text(
      "emojis",
      "Emojis",
      `Less is more. A short text gets one emoji at most. A longer text gets two at most.

Emojis can appear in social posts (Instagram, Meta, LinkedIn), product marketing such as push notifications, B2C emails and ad campaigns. The emoji has to belong to the topic.`,
    ),
    text(
      "bold-and-italics",
      "Bold and italics",
      `In a headline, bold one word or phrase at most, and italicise one word or phrase at most. More than that clutters the line and weakens it. This applies to ad campaigns, TheFork Festival and Direct Discount offers.

Italics draw attention to one point, or mark a foreign word or phrase in the headline.

Bold emphasises an adjective. If there are several, prioritise taste. If there is no adjective, bold can mark abundance or generosity: more, plenty, a lot.

Bold and italics can share a phrase when each one follows those rules. In the English source, mark the words that should be bold or italic. Translators apply the same rules in their language, where it still makes sense.`,
    ),
    text(
      "b2c",
      "B2C",
      `B2C flexes by channel, and the voice stays fun and dynamic. Food imagery and food expressions make moments to savour and give people food for thought.`,
    ),
    text(
      "b2b",
      "B2B",
      `B2B is professional and clear, and it is not as polished or as precise as Michelin. Aim for clarity and trust. The copy should be easy to read and straightforward.

The relationship is mutual. Be honest, professional and solution-orientated. Call B2B clients restaurateurs, restaurant owners or partners. Never call them restaurants.

Wordplay, idioms and puns can work. Avoid jargon or slang that would leave a restaurateur out. Think of meeting a doctor at a dinner party: polite, and still friendly.`,
    ),
    text(
      "internal",
      "Internal",
      `Champion the industry and each other. Speak in a familiar, open tone that brings everyone to the table, with passion, positivity, purpose and a point of view. An active voice helps every Forkie feel like an essential ingredient from day one.

Internal communication should feel genuine, as if we are talking straight to each other. Inclusive, energetic language unites and inspires. Stay optimistic, and make an internal opportunity feel full of potential.

Don’t take it too seriously. Playful words can make the culture feel fun and fulfilling. A memo or an email signature can be worth reading to the end.

When the message is serious, urgent or technical, strip it back. Function comes before fun.`,
    ),
  ],
};

export const BRAND_GUIDELINE_PAGES: Record<string, BrandGuidelineDocument> = {
  Logos: logos,
  Color: color,
  Typography: typography,
  "Graphic Device": graphicDevice,
  "Tone of Voice": toneOfVoice,
};

export const BRAND_GUIDELINE_VERSION = "2024.1";
