# Launch checklist (do these before real customers pay)

Nothing in this project has run against a live Supabase project yet. Do these in order, in a test business, and fix anything that fails.

1. [ ] Create the Supabase project, apply migrations 0001-0005, set auth options (docs/SETUP.md).
2. [ ] Register, confirm the email, finish onboarding. Sign out and back in. Reset the password.
3. [ ] Settings: upload a logo, set tax, add a second branch.
4. [ ] Products: add one product with two variants, an image, a barcode and opening stock.
5. [ ] Stock: adjust, transfer, stocktake. Check the movement history.
6. [ ] Sell (test mode): cash with change, split cash + mobile money, a credit sale to a customer, scanning a USB barcode scanner.
7. [ ] Print the receipt on the actual printer you will use (browser print), and save a PDF.
8. [ ] Dashboard shows the test sales only after ticking "Include test-mode sales".
9. [ ] Check on the actual devices: a phone, a tablet, the shop's computer.
10. [ ] Offline (use the PRODUCTION build: `npm run build && npm start`, or the deployed site; the service worker is off in `npm run dev`):
    - [ ] Sign in and open **Sell** once online. Wait ~10 seconds (this saves the products and prepares the offline checkout).
    - [ ] Install to the home screen (recommended on iPhone/iPad: Safari ▸ Share ▸ Add to Home Screen).
    - [ ] Switch to aeroplane mode, reload. The offline checkout should open. Make 2 sales (one cash, one split). Print the provisional receipt.
    - [ ] Check the badge says "Offline · 2 to sync", then go online with the app open. Badge should reach "Synced"; check the sales, receipts, stock and dashboard.
    - [ ] Sell the last unit on two devices while offline, then sync both: the second shows under Sync issues.
    - [ ] Kill the connection in the middle of pressing "Complete sale" (online). The sale must be saved on the device, and must appear exactly once after sync.
11. [ ] Only then: switch the business to live mode, make one small real sale, and compare the receipt, dashboard and stock to what you expect.

## Not built: do not rely on these yet
Refunds and sale cancellation, cash-register shifts, expenses screens, suppliers and purchase orders, customer list/statements, staff invitations,
reports and exports, Bluetooth/ESC-POS printing, M-Pesa/EcoCash integration, email receipts. Offline selling exists but has never been run in a real browser: treat step 10 as mandatory.
