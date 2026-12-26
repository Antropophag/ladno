# Today surface brief

Updated 2026-11-24. This is an Operate surface for the existing application. The user selected a modern app direction and explicitly requested daily streaks and achievements. Reuse the visual system in `DESIGN.md`.

At the primary 390 × 844px viewport, show Today and its date, a visible “Спасибо” entry, and the partner avatars. Include the gratitude preview only when there are unread incoming reactions. Follow with the compact personal streak, seven-day strip, and achievements link. Keep this area short enough that frequent actions remain easy to reach.

Next show four favorite quick actions in two columns, an “Все действия” catalogue entry and a one-off action entry, then today's planned and recurring tasks. Each quick action separates completion from details. At 320–340px the implemented grid uses one column to preserve readable context and touch targets.

On wider screens, retain actions and tasks on the left and gratitude and recent actions on the right, with the monthly contribution summary following the activity content. At 1024px and above, replace bottom navigation with the sidebar. At mobile widths, those columns read sequentially with gratitude and recent activity below tasks.

Use explicit actual performer names for recorded events and sender names for thanks. A newly recorded event becomes successful only after the server confirms it; show the short check confirmation, repeat, and undo. Reduced-motion users receive the same status without movement.

`/activity` shows the paginated gratitude feed first, followed by the expanded personal progress view and six achievements. Reading is explicit and bounded by the feed's server snapshot. An empty feed offers a route to the journal; it must not imply nonexistent gratitude.

Do not add a marketing hero, decorative cover, partner leaderboard, debt calculation, or a fairness target. This surface changes presentation and adds recognition; contribution mathematics and independent personal ratings remain intact.
