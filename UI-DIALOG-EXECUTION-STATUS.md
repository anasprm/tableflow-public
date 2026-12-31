# TableFlow UI and Dialog Execution Status

## Completed

- Shared premium modal/drawer primitive
- Premium modal focus and Escape handling
- Premium modal tab focus containment
- Premium bill refund/void modal
- Premium bill detail drawer
- Premium POS split/reserve/payment/cash/move/merge dialogs
- Premium QR modal
- Premium receipt preview
- Premium global search
- Premium keyboard shortcuts
- Premium staff PIN modal
- Premium customer detail drawer
- Premium menu dish drawer
- Premium public menu item/cart/bill modals
- Premium public payment split-screen
- Premium public delivery confirmation split-screen
- Premium setup split-screen
- Premium signup/recovery split-screen
- Premium landing trust structure
- Premium staff operational headers
- Day Close, Revenue, CCTV, Kitchen, Delivery, Waiter, and QR page refinements
- QR Studio URL wrapping
- Customer phone and last-order wrapping
- Settings database path wrapping
- Kitchen ticket card minimum-width and ticket-number wrapping

## Validation

- 26/26 tests pass
- Production build passes
- 284/284 role/route pages return HTTP 200
- 284-page role/route crawl passes 0 horizontal overflow
- 284-page crawl passes 0 clipped-text findings
- 284-page crawl passes 0 failed requests
- 284-page crawl leaves 1 console error
- Focused Kitchen crawl passes 0 overflow and 0 clipped text at 1366 and 1920
- Remaining console error requires route-specific follow-up

## Remaining UI/dialog work

- Rework Public Delivery checkout as one shared form for mobile and desktop
- Rework Public Menu item/cart/bill overlays across 390/768/1366/1920
- Rework Setup Wizard recovery/modal states
- Rework Settings add-printer/add-staff/audit/export dialogs
- Rework QR print layouts and Malayalam print
- Rework Delivery rider/cancel dialogs
- Rework CCTV add/manage/fullscreen dialogs
- Rework Menu category/delete/modifier dialogs
- Rework Customer anonymise/delete confirmation
- Rework Public Pay confirmation
- Rework Landing proof claims and legal links

## Remaining mutation crawl

- Every POS payment dialog
- Split bill
- Move/merge table
- Reservation
- Void/refund
- Staff PIN
- Menu add/edit/delete
- Customer anonymise/delete
- Printer add/delete/test
- CCTV add/edit/delete/fullscreen
- Public order/cart/customization
- Public payment confirmation
- Cloud backup/restore

These remain owner/role-specific mutation checks and require safe reversible test data.
