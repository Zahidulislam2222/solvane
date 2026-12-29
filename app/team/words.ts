/** What the server writes into the activity list, in plain words. */
export const ACTION: Record<string, string> = {
  'order-prepared': 'Prepared', 'order-sent': 'Sent', 'tracking-corrected': 'Tracking corrected', 'order-closed': 'Finished', 'order-cancelled': 'Cancelled', refund: 'Refund', 'address-changed': 'Address corrected',
  'return-asked': 'Return asked', 'return-accepted': 'Return accepted', 'return-refused': 'Return refused', 'return-received': 'Return arrived', 'stock-changed': 'Stock changed', 'message-answered': 'Message answered',
  'review-shown': 'Review shown', 'review-hidden': 'Review hidden', 'review-deleted': 'Review deleted', 'settings-changed': 'Settings changed', 'code-made': 'Code made', 'code-on': 'Code switched on', 'code-off': 'Code switched off',
  'person-invited': 'Invited to the team', 'person-changed': 'Team access changed', 'password-link': 'Password link made', 'customer-locked': 'Customer locked', 'customer-unlocked': 'Customer unlocked', 'customer-erased': 'Personal data deleted on request', 'customer-two-step-off': 'Two-step sign-in of a customer turned off',
  'product-added': 'Product added', 'product-changed': 'Product changed', 'product-deleted': 'Product deleted', 'orders-exported': 'Orders exported', 'own-email-changed': 'Own email address changed', 'own-password-changed': 'Own password changed',
  'two-step-on': 'Two-step sign-in on', 'two-step-off': 'Two-step sign-in off',
}
