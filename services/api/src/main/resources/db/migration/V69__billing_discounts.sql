-- DEC-437: one price list for everyone; a regional discount (e.g. western-balkans) only for an org a platform admin has
-- checked (company ID and invoice address). The name is the core's; the payment provider maps it to its own discount
-- (Paddle: BOQLET_PADDLE_DISCOUNTS) and attaches it to the org's checkouts, plan changes and running subscription.
ALTER TABLE subscriptions ADD COLUMN discount text CHECK (discount ~ '^[a-z0-9][a-z0-9-]{0,39}$');
