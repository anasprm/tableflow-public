# Autonomous Improvement Decisions

- Existing duplicate order numbers remain untouched; unique constraint is partial and excludes old duplicate numbers.
- New order numbers are reserved transactionally; old duplicate numbers are listed for owner review.
- Table permanent QR token remains stable; session token rotates on bill close.
- Old table sessions refuse orders; permanent code scan creates a new session.
- Delivery kitchen served canonical status is `out_for_delivery`; pickup served is `delivered`.
- Stale close uses `stale_closed` and reason, never delete/complete.
- Network address selection tests private LAN URL health before applying.
- Playwright crawl is route/screenshot/console/overflow evidence, not dialog mutation testing.
- Full UI feature backlog and backend audit are blocked by scope/external prerequisites, not reported done.
- No real database, paid bill, order deletion, order renumbering, push, deploy, buy, send, secret print, or real-data repair performed.
