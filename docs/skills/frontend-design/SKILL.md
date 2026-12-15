---
name: frontend-design
description: A design process for distinctive, subject-specific web interfaces with deliberate typography, layout, motion, accessibility, and content choices.
license: Apache-2.0; see LICENSE.txt
---

# Frontend Design

This NEXORA copy is adapted from the open-source frontend-design skill by Anthropic. Its purpose is to help reshape existing interfaces without losing their product meaning or real data.

## Ground the design in the product

Start with the actual audience, job, and content of the interface. Use established product and user preferences as constraints. Treat labels and explanatory copy as part of the interaction design.

## Make deliberate visual choices

- Define a compact set of colors, type roles, spacing, and layout principles before coding.
- Use the most characteristic real product content as the visual anchor.
- Let headings, dividers, labels, and numbering communicate useful structure rather than decorate.
- Favor a distinct composition over a default collection of identical cards.
- Spend visual emphasis on one memorable feature and keep supporting surfaces calm.

## Respect trustworthy product behavior

- Charts and totals must come from real application data. Show a clear empty state when the source provides no series.
- Do not invent prices, inventory, availability, payment states, or customer activity.
- Use short, plain labels that describe what happens when a control is used.
- Keep link destinations, active states, and loading or error feedback explicit.

## Motion and accessibility

- Use non-interactive motion sparingly and only when it helps explain a state change.
- Honor prefers-reduced-motion and preserve keyboard access and visible focus.
- Keep readable contrast, useful image descriptions, and layouts that work on narrow screens.

## Review

Build on the existing framework and design tokens. Review the finished interface at desktop and mobile widths, compare it with the brief, and remove any decoration that does not help a user understand or act.

## Upstream source

This file is a NEXORA adaptation of Anthropic's frontend-design skill. The original source is linked in SOURCE.txt. Adaptation and project-specific additions were made on 2026-12-15.
