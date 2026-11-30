# Built a stroller brand's online shop end to end, from headless commerce to the warehouse

**Live:** [future-design.pl](https://www.future-design.pl) · **Code:** private repo · **Skills proven:** Next.js, Headless commerce (BigCommerce), Headless CMS (DatoCMS), Payment integration (Przelewy24), Warehouse integration (BaseLinker), Vercel, Web performance, Full stack product engineering

## The story

### Context

Future Design is a Polish stroller brand, built by people with more than 18 years in the children's products market. It needed its own shop: a catalogue of strollers in several colours, a cart and checkout that Polish parents trust (BLIK, cards, bank transfer and instalments), delivery by courier, and pages the brand team can edit without a developer. [ask: why the brand wanted its own shop instead of selling only through dealers, in 1-2 sentences]

### My role and constraints

I built it end to end, solo: the Next.js storefront, the headless commerce and CMS integration, payments, and the BaseLinker integration that connects the shop to the warehouse. [ask: how long it took]

### Key decisions

1. **Headless commerce instead of a hosted shop theme.** Products, prices and the cart live in BigCommerce, and a Next.js storefront on Vercel renders them. I chose headless for safety and flexibility. [ask: one example of each, e.g. what stays safe because checkout and payments run on BigCommerce, and what the custom storefront let you build that a theme would not]
2. **A separate headless CMS for brand content.** DatoCMS holds the home page, brand story, reviews and blog, so the brand team edits marketing content without touching the product catalogue. [ask: what the brand team edits most, and how content and products meet on one page]
3. **Payments through Przelewy24.** It covers what Polish customers expect at checkout: BLIK, cards, online bank transfers and instalments. [ask: how the payment result reaches the order (webhooks, verification), and how you handle a payment that succeeds after the customer closed the tab]
4. **Warehouse integration through BaseLinker.** BaseLinker connects the shop to the warehouse. [ask: what flows each way (orders out, stock and tracking back), and how stock stays in sync with BigCommerce]

### What went wrong

[ask: a real problem, for example a payment or stock mismatch, how you found it, and what you changed]

### Result

The shop is live at future-design.pl. Products, content, payments and the warehouse run as four systems behind one storefront, and orders ship by DPD. At launch it scored 90 or above in every Lighthouse category. Measured again in November 2026, it scores 84 for Performance, 85 for Accessibility, 73 for Best Practices and 91 for SEO.

## The evidence

- Live site: [future-design.pl](https://www.future-design.pl)
- Architecture diagram: [ask: OK to add a diagram of storefront, BigCommerce, DatoCMS, Przelewy24 and the warehouse?]
- Tests and CI: [ask: how it was tested and deployed]
- Eval results: not an AI feature.
- Lighthouse, November 2026: Performance 84, Accessibility 85, Best Practices 73, SEO 91. At launch: 90+ in every category.
- What I'd do next: [ask: what you would do next, e.g. win back the 90+ scores]
