# Built a stroller brand's online shop end to end, from headless commerce to the warehouse

**Live:** [future-design.pl](https://www.future-design.pl) · **Code:** private repo · **Skills proven:** Next.js, Headless commerce (BigCommerce), Headless CMS (DatoCMS), Payment integration (Przelewy24), Warehouse integration (BaseLinker), Vercel, Web performance, Full stack product engineering

## The story

### Context

Future Design is a Polish stroller brand, built by people with more than 18 years in the children's products market. It needed its own shop: a catalogue of strollers in several colours, a cart and checkout that Polish parents trust (BLIK, cards, bank transfer and instalments), delivery by courier, and pages the brand team can edit without a developer.

### My role and constraints

I built it end to end, solo: the Next.js storefront, the headless commerce and CMS integration, payments, and the BaseLinker integration that connects the shop to the warehouse.

### Key decisions

1. **Headless commerce instead of a hosted shop theme.** Products, prices and the cart live in BigCommerce, and a Next.js storefront on Vercel renders them. I chose headless for safety and flexibility.
2. **A separate headless CMS for brand content.** DatoCMS holds the home page, brand story, reviews and blog, so the brand team edits marketing content without touching the product catalogue.
3. **Payments through Przelewy24.** It covers what Polish customers expect at checkout: BLIK, cards, online bank transfers and instalments.
4. **Warehouse integration through BaseLinker.** BaseLinker connects the shop to the warehouse.

### What went wrong

The shop launched with 90 or above in every Lighthouse category. Measured again in November 2026, the scores had slipped to 84 for Performance, 85 for Accessibility and 73 for Best Practices, with SEO at 91.

### Result

The shop is live at future-design.pl. Products, content, payments and the warehouse run as four systems behind one storefront, and orders ship by DPD. At launch it scored 90 or above in every Lighthouse category. Measured again in November 2026, it scores 84 for Performance, 85 for Accessibility, 73 for Best Practices and 91 for SEO.

## The evidence

- Live site: [future-design.pl](https://www.future-design.pl)
- Eval results: not an AI feature.
- Lighthouse, November 2026: Performance 84, Accessibility 85, Best Practices 73, SEO 91. At launch: 90+ in every category.
