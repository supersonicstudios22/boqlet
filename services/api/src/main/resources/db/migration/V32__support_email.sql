-- Review D-11: the platform's support address, shown on every page (the Help menu, the sign-in pages,
-- error messages that say "contact us"). Not set: the pages say to ask the boqlet team.
ALTER TABLE platform_settings
    ADD COLUMN support_email text CHECK (support_email IS NULL OR (char_length(support_email) <= 254 AND support_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'));
