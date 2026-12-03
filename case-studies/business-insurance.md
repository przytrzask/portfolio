# Launched business insurance inside Housecall Pro in about 3 months

**Code:** private (employer code, under NDA) · **Skills proven:** Partner API integration, Usage-based pricing, Full stack product engineering

## The story

### Context

At Housecall Pro I worked on business insurance offered inside the product. It came through a partner integration, with pay-as-you-go pricing driven by payroll runs.

### My role and constraints

I led it end to end, for every Housecall Pro customer running payroll: React and TypeScript on a Rails and PostgreSQL backend, monitored in Datadog and Sentry. Pay-as-you-go applies only to customers who run payroll. The constraint I can share is time: it launched in about 3 months.

### Key decisions

1. **Sell the cover inside Housecall Pro, underwritten by a partner.** Customers buy business insurance on our site through the partner integration, without leaving the product.
2. **Pay-as-you-go pricing driven by payroll runs.** The premium follows each payroll run, so pay-as-you-go applies only to customers who run payroll.

### What went wrong

Customers who already had an integration through a different partner hit a broken flow, and the third party answered with an error that didn't say what was wrong.

### Result

It launched in about 3 months.

## The evidence

- Eval results: not an AI feature.
- Screenshot or short clip: none, under NDA.
