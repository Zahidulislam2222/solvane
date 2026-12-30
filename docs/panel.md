# Guide for the shop team

The panel is at `/staff`. It works on a computer and on a phone, in English.

![First page of the panel: what waits, and sales of the last 30 days](img/panel-today.webp)

## Who may do what

| | Staff | Owner |
|---|---|---|
| See what waits today | yes | yes |
| Prepare, send and finish orders, correct an address, write notes | yes | yes |
| Cancel paid orders and pay money back | if the owner allows it | yes |
| Returns, stock, messages, reviews | yes | yes |
| Send a customer a link for a new password, lock an account | yes | yes |
| Sales, reports, bookkeeping file | no | yes |
| Prices, products, offers, codes, settings | no | yes |
| Invite people, change roles, see who changed what | no | yes |
| Delete a person's data, remove a lost second step | no | yes |

The server checks this on every request.

## First sign-in

1. An owner invites you under **Team**. You get an email with a link that works once and for 7 days.
2. Choose a password with at least 10 characters. A few words in a row are easy to remember and hard to guess.
3. Turn on two-step sign-in under **My sign-in**, and keep the eight recovery codes in a safe place. The owner can require this for everybody.

You are signed out after 12 hours.

## An order, from paid to finished

![An order that is ready to send](img/panel-order.webp)

| Step | Button | What the customer sees |
|---|---|---|
| Paid | - | confirmation on the page and by email |
| Pack it | **Mark as prepared**, or **Mark as ready for pickup**; **Print the packing slip** | "Prepared", and for pickup an email. From now on the customer cannot cancel it alone |
| Send it | **Send the parcel** with courier and tracking number. Not needed for pickup | an email, with the tracking number |
| Done | **Mark as delivered**, or **Handed over** | "Finished"; can write a review and ask for a return |

An order marked as needing a person comes first: its payment arrived late, or the amount did not match. Compare it with Stripe, then press **Keep it and finish** or cancel it. If the amount did not match, cancelling pays nothing back by itself: refund it in Stripe.

**Correcting an address** is possible until the parcel is sent, inside the same postal area, because another area can cost another fee.

## Returns and refunds

1. The customer asks on the order page, within 14 days after the order is finished, but not longer than the order is kept. The number of days is a setting.
2. **Accept the return**, or write why not and press **Refuse with this answer**. The customer gets an email.
3. When the parcel is back, press **It arrived**. Leave the tick at "It can be sold again" only if that is true.
4. Press **Pay back**. The button shows the price that was paid for these pieces with tax, without the delivery fee.

**Refund a part** pays back any amount up to what is left. If the connection breaks while you press, press again: it is paid only once.

## Stock

Stock is counted per part or color. Fulmar, the goggle that customers build, has 11 parts: 4 lenses, 3 frames and 4 straps. **Can be sold** is what is left; **In open orders** is already reserved. Every correction needs a reason and is listed with your name. When something is back, customers who asked for it get one email.

## For owners

| Page | What it is for |
|---|---|
| Products and prices | price, texts and visibility of each product; **Add a product** with your own photos, sizes and colors. It has photos but no 3D view |
| Offers and codes | "any two sunglasses for one price", and codes in percent or dollars with a smallest amount, last day and number of uses |
| Reports | sales, taxes, refunds, best sellers of the last 30 days. **Download all orders** every two weeks: each order is deleted 30 days after it was placed, and the file has no names or addresses |
| Team | invite, change a role, take away access, send a new link. The last owner cannot be removed |
| Settings | pause the shop, line at the top, delivery fees, pickup text, days for returns, low stock warning, what staff may do |
| Activity | who changed what, for 180 days |

A change of a price counts at once, also for carts that are already full: the customer sees the new total and has to agree. Finished orders keep their price.

## When a customer asks about their data

| Question | Where |
|---|---|
| "What do you have about me?" | the customer: account, "Your data". A guest: look under Customers |
| "Delete everything" | the customer: account, "Delete the account". An owner: **Erase this person** on the customer's page, or for a guest **Delete the data** under Customers |

Be sure that you talk to the right person before you send a link or delete something: write only to the address that is stored.

## If something does not work

| What you see | What to do |
|---|---|
| "Too many tries" at sign-in | wait a minute. After 10 wrong passwords the sign-in is closed for 15 minutes |
| Phone lost | use a recovery code; without one, ask an owner |
| "This changed in the meantime" | someone else was faster. The page shows the newest state; decide again |
| A notice at the top of the first page | read it, take care of it, then press "I took care of it" |
