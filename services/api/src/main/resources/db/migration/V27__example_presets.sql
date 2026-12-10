-- Review C-42 (DEC-57): the shipped demonstration presets are examples. Their ids, slugs and files stay (tests,
-- the CLI default and the review baseline use them); pickers, the setup wizard and the Library hide them
-- unless "Show examples" is ticked. "Duplex project answers" is attached to the sample project only.
ALTER TABLE presets ADD COLUMN example boolean NOT NULL DEFAULT false;

UPDATE presets SET example = true
WHERE layer = 'system' AND slug IN (
    'acme-house-rules', 'demo-custom', 'demo-tweaked', 'standard-style-example',
    'acme-cost-codes', 'demo-trades',
    'acme-company', 'project-duplex'
);
